import rawSchema from './generatedSchema.ts'

const encoder = new TextEncoder()
const decoder = new TextDecoder()

interface SchemaField {
  readonly name: string
  readonly type: string
  readonly offset: number
}

interface SchemaLayout {
  readonly size: number
  readonly align: number
  readonly fields: ReadonlyArray<SchemaField>
}

interface SchemaFunction {
  readonly name: string
  readonly result: string
  readonly args: ReadonlyArray<{ readonly name: string; readonly type: string }>
}

interface SchemaMethod {
  readonly owner: string
  readonly method: string
}

interface SchemaData {
  readonly layouts: Record<string, SchemaLayout>
  readonly scalarRecords: Record<string, { readonly path: ReadonlyArray<string> }>
  readonly flags: ReadonlyArray<string>
  readonly objects: Record<string, string>
  readonly enums: Record<string, Record<string, string>>
  readonly constants: Record<string, number>
  readonly functions: ReadonlyArray<SchemaFunction>
  readonly methods: Record<string, SchemaMethod>
  readonly callbackExports: ReadonlyArray<readonly [number, string]>
}

const schema: SchemaData = rawSchema as unknown as SchemaData
const C = schema.constants

const constOf = (key: string): number => {
  const val = C[key]
  if (val === undefined) throw new TypeError(`Missing WebGPU schema constant ${key}`)
  return val
}

const pointee = (typeName: string): string =>
  typeName.replace(/^\?\[\*\](?:const|mut) |^\?\*(?:const|mut) /, '')

interface ObjectEntry {
  readonly object: unknown
  readonly type: string
  refs: number
  readonly transient?: boolean | undefined
  readonly instance?: number | undefined
  readonly adapterInfo?: Record<string, unknown> | undefined
  lostFuture?: { readonly id: bigint } | undefined
  errorListener?: ((event: GPUUncapturedErrorEvent) => void) | undefined
  dispose?: (() => void) | undefined
  source?: string | undefined
  textureBindingViewDimension?: number | undefined
  mapMode?: number | undefined
  mapOffset?: number | undefined
  ranges?: Array<{
    readonly array: ArrayBuffer
    readonly size: number
    base: number
    ptr: number
    writable: boolean
  }>
}

/** Refcounted WebGPU objects addressed by non-recycled integer handles. */
export class ObjectTable {
  private next = 1
  private readonly slots: Array<ObjectEntry | undefined> = [undefined]
  private liveCount = 0
  private readonly identities = new WeakMap<object, number>()

  add(
    object: unknown,
    type: string,
    extra: Partial<Omit<ObjectEntry, 'object' | 'type' | 'refs'>> = {},
  ): number {
    if (object === null || object === undefined) return 0
    if (typeof object === 'object' || typeof object === 'function') {
      const old = this.identities.get(object)
      if (old !== undefined && this.slots[old] !== undefined) {
        this.entry(old, type).refs++
        return old
      }
    }
    const id = this.next++
    if (id > 0xffffffff) throw new RangeError('WebGPU handle space exhausted')
    this.slots[id] = { object, type, refs: 1, ...extra }
    this.liveCount++
    if (typeof object === 'object' || typeof object === 'function') {
      this.identities.set(object, id)
    }
    return id
  }

  addTransient(object: unknown, type: string, instance?: number): number {
    if (object === null || object === undefined) return 0
    const id = this.next++
    if (id > 0xffffffff) throw new RangeError('WebGPU handle space exhausted')
    this.slots[id] =
      instance === undefined
        ? { object, type, refs: 1, transient: true }
        : { object, type, refs: 1, transient: true, instance }
    this.liveCount++
    return id
  }

  has(id: number): boolean {
    return this.slots[id] !== undefined
  }

  getEntry(id: number): ObjectEntry | undefined {
    return this.slots[id]
  }

  entry(id: number, type?: string): ObjectEntry {
    const entry = this.slots[id]
    if (entry === undefined || (type !== undefined && entry.type !== type)) {
      throw new TypeError(`Invalid ${type ?? 'WebGPU'} handle ${id}`)
    }
    return entry
  }

  getObj<T>(id: number, type: string): T {
    const entry = this.slots[id]
    if (entry === undefined || entry.type !== type) {
      throw new TypeError(`Invalid ${type} handle ${id}`)
    }
    return entry.object as T
  }

  get<T>(id: number, type?: string): T | undefined {
    if (id === 0) return undefined
    return this.entry(id, type).object as T
  }

  retain(id: number): void {
    this.entry(id).refs++
  }

  release(id: number): void {
    const entry = this.entry(id)
    if (--entry.refs === 0) {
      this.slots[id] = undefined
      this.liveCount--
      if (entry.transient !== true && typeof entry.object === 'object' && entry.object !== null) {
        this.identities.delete(entry.object)
      }
      entry.dispose?.()
    }
  }

  get size(): number {
    return this.liveCount
  }
}

export interface WebGPUHostOptions {
  readonly gpu?: GPU | undefined
  readonly onWake?: (() => void) | undefined
  readonly onPresent?:
    | ((selector: string, canvas: HTMLCanvasElement | OffscreenCanvas) => void)
    | undefined
  readonly onDeviceLost?: ((reason: string, message: string) => void) | undefined
  readonly onUncapturedError?: ((message: string) => void) | undefined
}

interface CallbackInfoRaw {
  readonly mode?: number | undefined
  readonly callback: number
  readonly userdata1: number
  readonly userdata2: number
}

interface PendingCallback {
  readonly id: bigint
  readonly info: CallbackInfoRaw
  readonly owner: number
  readonly instance: number | undefined
  ready: boolean
  result:
    | { readonly ok: true; readonly value: unknown }
    | { readonly ok: false; readonly value: unknown }
    | undefined
  readonly success: (value: unknown) => ReadonlyArray<unknown>
  readonly failure: (error: unknown) => ReadonlyArray<unknown>
  readonly discard?: ((value: unknown) => void) | undefined
  cancel?: (() => void) | undefined
}

interface CanvasSurface {
  readonly canvas: HTMLCanvasElement | OffscreenCanvas
  readonly context: GPUCanvasContext
  readonly selector: string
  configured: boolean
  label?: string | undefined
}

interface WasmExports {
  readonly memory: WebAssembly.Memory
  readonly webgpu_alloc?: ((size: number) => number) | undefined
  readonly webgpu_free?: ((ptr: number, size: number) => void) | undefined
  readonly webgpu_wake?: (() => void) | undefined
  readonly [key: string]: unknown
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null

const errorMessage = (err: unknown): string => {
  if (err instanceof Error) return err.message
  if (isRecord(err) && typeof err.message === 'string') return err.message
  return String(err)
}

/** An adapter and device requested ahead of the module that will use them. */
export interface GpuPrewarm {
  readonly adapter: Promise<GPUAdapter | null>
  readonly device: Promise<GPUDevice>
  resolvedAdapter: GPUAdapter | undefined
  adapterTaken: boolean
  deviceTaken: boolean
}

/**
 * Requests the default adapter and device now, so they are ready by the time a module that is
 * still downloading asks for them.
 */
export const prewarmGpu = (gpu: GPU): GpuPrewarm => {
  const adapter = gpu.requestAdapter()
  const prewarm: GpuPrewarm = {
    adapter,
    device: adapter.then((found) => {
      if (found === null) throw new Error('No matching browser adapter')
      prewarm.resolvedAdapter = found
      return found.requestDevice()
    }),
    resolvedAdapter: undefined,
    adapterTaken: false,
    deviceTaken: false,
  }
  // A failure is reported to whoever takes the device; unclaimed, it must not be unhandled.
  prewarm.device.catch(() => {})
  return prewarm
}

/**
 * TypeScript Silk browser WebGPU host.
 * Splits unexpected `device.lost` (`onDeviceLost`, ignoring normal `"destroyed"`)
 * from non-fatal validation/internal `uncapturederror` (`onUncapturedError`).
 */
export class WebGPUHost {
  readonly gpu: GPU
  readonly table = new ObjectTable()
  readonly imports: WebAssembly.ModuleImports = {}
  private exports: WasmExports | undefined
  private renderFn: ((handle: number, ptr: number, len: number) => number) | undefined
  private cachedBuf: ArrayBuffer | undefined
  private cachedU8!: Uint8Array
  private cachedU32!: Uint32Array
  private cachedDV!: DataView
  private readonly loadOpLoad = constOf('WGPULoadOp_Load')
  private readonly loadOpClear = constOf('WGPULoadOp_Clear')
  private readonly storeOpStore = constOf('WGPUStoreOp_Store')
  private readonly storeOpDiscard = constOf('WGPUStoreOp_Discard')
  private readonly rpClearValue = { r: 0, g: 0, b: 0, a: 1 }
  private readonly rpColorAtt: GPURenderPassColorAttachment = {
    view: undefined as unknown as GPUTextureView,
    loadOp: 'clear',
    storeOp: 'store',
    clearValue: this.rpClearValue,
  }
  private readonly rpColorArr: [GPURenderPassColorAttachment] = [this.rpColorAtt]
  private readonly rpEmptyColors: Array<GPURenderPassColorAttachment | null> = []
  private readonly rpDsAtt: GPURenderPassDepthStencilAttachment = {
    view: undefined as unknown as GPUTextureView,
    depthClearValue: 1,
    depthReadOnly: false,
    stencilClearValue: 0,
    stencilReadOnly: false,
  }
  private readonly rpDescEmpty: GPURenderPassDescriptor = { colorAttachments: this.rpEmptyColors }
  private readonly rpDescColorOnly: GPURenderPassDescriptor = { colorAttachments: this.rpColorArr }
  private readonly rpDescDepthOnly: GPURenderPassDescriptor = {
    colorAttachments: this.rpEmptyColors,
    depthStencilAttachment: this.rpDsAtt,
  }
  private readonly rpDescColorDepth: GPURenderPassDescriptor = {
    colorAttachments: this.rpColorArr,
    depthStencilAttachment: this.rpDsAtt,
  }
  private readonly singleCmd: [GPUCommandBuffer] = [undefined as unknown as GPUCommandBuffer]
  private readonly pending = new Map<bigint, PendingCallback>()
  private events: Array<PendingCallback> = []
  private nextFuture = 1n
  private depth = 0
  private scheduled = false
  private pumping = false
  private readonly allocations = new Map<number, number>()
  private readonly canvases = new Map<string, HTMLCanvasElement | OffscreenCanvas>()
  private readonly callbacks = new Map<
    number,
    string | ((...args: ReadonlyArray<unknown>) => void)
  >()

  onWake: (() => void) | undefined
  onPresent: ((selector: string, canvas: HTMLCanvasElement | OffscreenCanvas) => void) | undefined
  onDeviceLost: ((reason: string, message: string) => void) | undefined
  onUncapturedError: ((message: string) => void) | undefined
  readonly failures: Array<string> = []
  private readonly liveDevices: Array<GPUDevice> = []
  private prewarm: GpuPrewarm | undefined

  constructor(options: WebGPUHostOptions = {}) {
    const gpu = options.gpu ?? globalThis.navigator?.gpu
    if (gpu === undefined) {
      throw new Error(
        'navigator.gpu is unavailable: use a secure context and a WebGPU-enabled browser',
      )
    }
    this.gpu = gpu
    this.onWake = options.onWake
    this.onPresent = options.onPresent
    this.onDeviceLost = options.onDeviceLost
    this.onUncapturedError = options.onUncapturedError

    for (const [token, name] of schema.callbackExports) {
      this.callbacks.set(token, name)
    }
    for (const fn of schema.functions) {
      this.imports[fn.name] = (...args: ReadonlyArray<unknown>) => this.invoke(fn, args)
    }
    this.imports.webgpu_cancel_future = (id: bigint | number) => {
      this.cancelFuture(id)
    }
    this.imports.webgpu_cancel_device_callbacks = (id: number) => {
      this.cancelDeviceCallbacks(id)
    }
    this.imports.webgpu_live_handles = () => this.table.size
    this.installFastPaths()
  }

  attach(instance: WebAssembly.Instance | { readonly exports: WasmExports }): this {
    const exportsObj = 'exports' in instance ? instance.exports : instance
    const wasmExports = exportsObj as unknown as WasmExports
    if (!(wasmExports.memory instanceof WebAssembly.Memory)) {
      throw new TypeError('Silk wasm must export memory')
    }
    this.exports = wasmExports
    const rawRender = wasmExports.gfx_scene_render
    this.renderFn =
      typeof rawRender === 'function'
        ? (rawRender as (handle: number, ptr: number, len: number) => number)
        : undefined
    this.cachedBuf = undefined
    return this
  }

  getDepth(): number {
    return this.depth
  }

  callRender(handle: number, ptr: number, len: number): number {
    const fn = this.renderFn
    if (fn === undefined) return this.call<number>('gfx_scene_render', handle, ptr, len)
    this.depth++
    try {
      return fn(handle, ptr, len)
    } finally {
      this.depth--
    }
  }

  call<T = unknown>(name: string, ...args: ReadonlyArray<unknown>): T {
    const fn = this.exports?.[name]
    if (typeof fn !== 'function') throw new TypeError(`Missing Silk export ${name}`)
    this.depth++
    try {
      return (fn as (...callArgs: ReadonlyArray<unknown>) => T)(...args)
    } finally {
      this.depth--
    }
  }

  private scheduleWake(): void {
    if (this.scheduled || this.depth > 0) return
    this.scheduled = true
    queueMicrotask(() => {
      this.scheduled = false
      if (this.depth > 0) {
        this.scheduleWake()
        return
      }
      if (typeof this.exports?.webgpu_wake === 'function') {
        this.call('webgpu_wake')
      }
      this.onWake?.()
    })
  }

  private syncMem(): ArrayBuffer {
    if (this.exports === undefined) throw new TypeError('WebGPUHost is not attached')
    const buf = this.exports.memory.buffer
    if (buf !== this.cachedBuf) {
      this.cachedBuf = buf
      this.cachedU8 = new Uint8Array(buf)
      this.cachedU32 = new Uint32Array(buf)
      this.cachedDV = new DataView(buf)
    }
    return buf
  }

  private view(): DataView {
    this.syncMem()
    return this.cachedDV
  }

  private bytes(ptr: number, length: number): Uint8Array {
    const buf = this.syncMem()
    if (
      !Number.isSafeInteger(ptr) ||
      !Number.isSafeInteger(length) ||
      ptr < 0 ||
      length < 0 ||
      ptr + length > buf.byteLength
    ) {
      throw new RangeError('WebGPU memory span is outside wasm memory')
    }
    return this.cachedU8.subarray(ptr, ptr + length)
  }

  private string(ptr: number, length: number): string {
    if (ptr === 0) return ''
    if (length === 0xffffffff) {
      const memBytes = this.bytes(ptr, this.syncMem().byteLength - ptr)
      const end = memBytes.indexOf(0)
      if (end < 0) throw new RangeError('Unterminated WGPUStringView')
      return decoder.decode(memBytes.subarray(0, end))
    }
    return decoder.decode(this.bytes(ptr, length))
  }

  private alloc(size: number): number {
    if (size === 0) return 0
    const allocFn = this.exports?.webgpu_alloc
    if (typeof allocFn !== 'function') {
      throw new TypeError('Silk must export webgpu_alloc(size)')
    }
    const ptr = Number(allocFn(size))
    if (ptr === 0) throw new RangeError('Silk allocation failed')
    this.bytes(ptr, size).fill(0)
    this.allocations.set(ptr, size)
    return ptr
  }

  private free(ptr: number): void {
    if (ptr === 0) return
    const size = this.allocations.get(ptr)
    if (size === undefined) throw new TypeError(`Unknown browser allocation ${ptr}`)
    const freeFn = this.exports?.webgpu_free
    if (typeof freeFn !== 'function') throw new TypeError('Silk must export webgpu_free')
    this.allocations.delete(ptr)
    freeFn(ptr, size)
  }

  private size(typeName: string): number {
    if (typeName.startsWith('?') || typeName.endsWith('Callback') || typeName in schema.objects) {
      return 4
    }
    const layout = schema.layouts[typeName]
    if (layout !== undefined) return layout.size
    if (typeName === 'u8' || typeName === 'i8') return 1
    if (typeName === 'u16' || typeName === 'i16') return 2
    return typeName === 'u64' ||
      typeName === 'i64' ||
      typeName === 'f64' ||
      schema.flags.includes(typeName)
      ? 8
      : 4
  }

  private raw(typeName: string, ptr: number): Record<string, unknown> | number | bigint {
    const view = this.view()
    const layout = schema.layouts[typeName]
    if (layout !== undefined) {
      const value: Record<string, unknown> = {}
      for (const field of layout.fields) {
        value[field.name] = this.raw(field.type, ptr + field.offset)
      }
      return value
    }
    if (typeName === 'u64' || schema.flags.includes(typeName)) return view.getBigUint64(ptr, true)
    if (typeName === 'i64') return view.getBigInt64(ptr, true)
    if (typeName === 'f64') return view.getFloat64(ptr, true)
    if (typeName === 'f32') return view.getFloat32(ptr, true)
    if (typeName === 'i32') return view.getInt32(ptr, true)
    if (typeName === 'u16') return view.getUint16(ptr, true)
    if (typeName === 'i16') return view.getInt16(ptr, true)
    if (typeName === 'u8') return view.getUint8(ptr)
    if (typeName === 'i8') return view.getInt8(ptr)
    return view.getUint32(ptr, true)
  }

  private rawRecord(typeName: string, ptr: number): Record<string, unknown> {
    const value = this.raw(typeName, ptr)
    if (!isRecord(value)) throw new TypeError(`Expected struct layout for ${typeName}`)
    return value
  }

  private enumName(typeName: string, value: number | bigint): string | undefined {
    const table = schema.enums[typeName]
    const name = table?.[String(Number(value))]
    if (name === 'undefined') return undefined
    if (name === undefined) throw new RangeError(`Unknown ${typeName} value ${String(value)}`)
    return name
  }

  private enumValue(typeName: string, value: string): number {
    const table = schema.enums[typeName] ?? {}
    for (const [numStr, name] of Object.entries(table)) {
      if (name === value) return Number(numStr)
    }
    throw new RangeError(`Browser value ${value} has no ${typeName} representation`)
  }

  private decode(typeName: string, value: unknown): unknown {
    if (typeName === 'WGPUStringView' && isRecord(value)) {
      return this.string(Number(value.data), Number(value.length))
    }
    if (typeName === 'WGPUBool') return Boolean(value)
    if (typeName === 'WGPUOptionalBool') return Number(value) === 2 ? undefined : Boolean(value)
    if (typeName.startsWith('?') && pointee(typeName) === 'u8') return Number(value)
    if (typeName in schema.objects) return this.table.get(Number(value), typeName)
    if (typeName in schema.enums) return this.enumName(typeName, value as number)
    if (schema.flags.includes(typeName)) return Number(value)
    if (typeName === 'u64') {
      const big = BigInt(value as number | bigint)
      return big === -1n || big === 0xffffffffffffffffn ? undefined : this.safeNumber(big)
    }
    if (typeName.startsWith('?')) {
      const ptr = Number(value)
      if (ptr === 0) return undefined
      const inner = pointee(typeName)
      return this.decode(inner, this.raw(inner, ptr))
    }
    if (typeName in schema.layouts && isRecord(value)) {
      return this.descriptor(typeName, value)
    }
    return value
  }

  private safeNumber(value: bigint | number): number {
    const result = Number(value)
    if (!Number.isSafeInteger(result)) {
      throw new RangeError('WebGPU integer exceeds JavaScript exact integer range')
    }
    return result
  }

  private descriptor(typeName: string, rawObj: Record<string, unknown>): Record<string, unknown> {
    const result: Record<string, unknown> = {}
    const layout = schema.layouts[typeName]
    if (layout === undefined) throw new TypeError(`Unknown WebGPU layout ${typeName}`)
    const fields = layout.fields
    for (let i = 0; i < fields.length; i++) {
      const field = fields[i]
      if (field === undefined) continue
      if (
        field.name === 'nextInChain' ||
        field.name === 'chain' ||
        field.name.endsWith('CallbackInfo')
      ) {
        continue
      }
      const next = fields[i + 1]
      if (field.name.endsWith('Count') && next !== undefined && next.type.startsWith('?[*]')) {
        i++
        const itemType = pointee(next.type)
        const itemSize = this.size(itemType)
        const count = Number(rawObj[field.name])
        const pointer = Number(rawObj[next.name])
        result[next.name] = Array.from({ length: count }, (_, idx) =>
          this.decode(itemType, this.raw(itemType, pointer + idx * itemSize)),
        )
        continue
      }
      result[field.name] = this.decode(field.type, rawObj[field.name])
    }

    let chain = Number(rawObj.nextInChain ?? 0)
    const seen = new Set<number>()
    while (chain !== 0) {
      if (seen.has(chain)) throw new TypeError('Cyclic WebGPU descriptor chain')
      seen.add(chain)
      const head = this.rawRecord('WGPUChainedStruct', chain)
      const sType = Number(head.sType)
      const entry = Object.entries(C).find(
        ([name, value]) => name.startsWith('WGPUSType_') && value === sType,
      )
      if (entry === undefined) throw new TypeError(`Unknown chained structure ${sType}`)
      const chainType = entry[0].replace('WGPUSType_', 'WGPU')
      if (chainType === 'WGPUShaderSourceSPIRV') {
        throw new TypeError('Browser WebGPU accepts WGSL, not native SPIR-V')
      }
      if (!(chainType in schema.layouts)) {
        throw new TypeError(`Unsupported browser extension ${chainType}`)
      }
      Object.assign(result, this.descriptor(chainType, this.rawRecord(chainType, chain)))
      chain = Number(head.next ?? 0)
    }

    return this.normalize(typeName, result, rawObj)
  }

  private normalize(
    typeName: string,
    value: Record<string, unknown>,
    rawObj: Record<string, unknown>,
  ): Record<string, unknown> {
    if (typeName === 'WGPUBindGroupEntry') {
      const resource = value.buffer
        ? { buffer: value.buffer, offset: value.offset, size: value.size }
        : (value.sampler ?? value.textureView ?? value.externalTexture)
      return { binding: value.binding, resource }
    }
    if (typeName === 'WGPUBindGroupLayoutEntry') {
      const pairs: ReadonlyArray<readonly [string, string]> = [
        ['buffer', 'type'],
        ['sampler', 'type'],
        ['texture', 'sampleType'],
        ['storageTexture', 'access'],
      ]
      for (const [key, disc] of pairs) {
        const sub = rawObj[key]
        if (isRecord(sub) && Number(sub[disc] ?? 0) === 0) {
          delete value[key]
        }
      }
      if (Number(value.bindingArraySize ?? 0) !== 0) {
        throw new TypeError('Native binding arrays are not exposed by browser WebGPU')
      }
      delete value.bindingArraySize
    }
    if (typeName === 'WGPUSamplerDescriptor') {
      const raw = Number(value.maxAnisotropy);
      const clamped = Number.isFinite(raw) ? Math.max(1, Math.min(16, Math.floor(raw))) : 1;
      return { ...value, maxAnisotropy: clamped };
    }
    if (
      typeName === 'WGPUVertexState' ||
      typeName === 'WGPUFragmentState' ||
      typeName === 'WGPUComputeState'
    ) {
      if (Array.isArray(value.constants)) {
        value.constants = Object.fromEntries(
          (value.constants as Array<Record<string, unknown>>).map((entry) => [
            entry.key,
            entry.value,
          ]),
        )
      }
      if (!value.entryPoint) delete value.entryPoint
    }
    if (
      typeName === 'WGPUComputePipelineDescriptor' ||
      typeName === 'WGPURenderPipelineDescriptor'
    ) {
      value.layout ??= 'auto'
    }
    if (
      typeName === 'WGPUVertexBufferLayout' &&
      !rawObj.attributeCount &&
      !rawObj.arrayStride &&
      !rawObj.stepMode
    ) {
      return null as unknown as Record<string, unknown>
    }
    if (typeName === 'WGPURenderPassColorAttachment' && !rawObj.view) {
      return null as unknown as Record<string, unknown>
    }
    if (typeName === 'WGPUColorTargetState' && !rawObj.format) {
      return null as unknown as Record<string, unknown>
    }
    if (typeName === 'WGPUExternalTextureBindingLayout') return { externalTexture: {} }
    if (typeName === 'WGPUTextureComponentSwizzle') {
      return ['r', 'g', 'b', 'a']
        .map((key) => {
          const v = String(value[key] ?? key)
          if (v === 'zero') return '0'
          if (v === 'one') return '1'
          return v
        })
        .join('') as unknown as Record<string, unknown>
    }
    if (typeName === 'WGPUSurfaceColorManagement') {
      return { colorSpace: value.colorSpace, toneMapping: { mode: value.toneMappingMode } }
    }
    if (typeName === 'WGPUTextureViewDescriptor') {
      for (const key of ['mipLevelCount', 'arrayLayerCount']) {
        if (Number(rawObj[key]) === 0xffffffff) delete value[key]
      }
    }
    if (typeName === 'WGPURenderPassColorAttachment' && Number(rawObj.depthSlice) === 0xffffffff) {
      delete value.depthSlice
    }
    if (typeName === 'WGPURenderPassDepthStencilAttachment') {
      const rawDepth = Number(value.depthClearValue)
      if (!Number.isFinite(rawDepth)) {
        if (value.depthLoadOp === 'clear') value.depthClearValue = 1
        else delete value.depthClearValue
      }
    }
    if (typeName === 'WGPUTexelCopyBufferInfo' && isRecord(value.layout)) {
      Object.assign(value, value.layout)
      delete value.layout
    }
    if (typeName === 'WGPUTexelCopyBufferLayout') {
      if (Number(rawObj.bytesPerRow) === 0xffffffff) delete value.bytesPerRow
      if (Number(rawObj.rowsPerImage) === 0xffffffff) delete value.rowsPerImage
    }
    if (typeName === 'WGPULimits') {
      const layout = schema.layouts[typeName]
      if (layout !== undefined) {
        for (const field of layout.fields) {
          const rawVal = rawObj[field.name]
          if (rawVal === 0xffffffff || rawVal === 0xffffffffffffffffn) {
            delete value[field.name]
          }
        }
      }
    }
    if (typeName === 'WGPURequestAdapterOptions') {
      if (value.backendType !== undefined && value.backendType !== 'webgpu') {
        throw new TypeError('Browser adapters do not expose native backend selection')
      }
      delete value.backendType
      delete value.compatibleSurface
    }
    return value
  }

  private put(typeName: string, ptr: number, value: unknown, owned: Array<number> = []): void {
    const view = this.view()
    if (typeName === 'WGPUStringView') {
      const encoded = encoder.encode(typeof value === 'string' ? value : '')
      const data = this.alloc(encoded.length)
      if (data !== 0) {
        this.bytes(data, encoded.length).set(encoded)
        owned.push(data)
      }
      this.view().setUint32(ptr, data, true)
      this.view().setUint32(ptr + 4, encoded.length, true)
      return
    }
    const layout = schema.layouts[typeName]
    if (layout !== undefined) {
      const obj = isRecord(value) ? value : {}
      const fields = layout.fields
      for (let i = 0; i < fields.length; i++) {
        const field = fields[i]
        if (field === undefined) continue
        const next = fields[i + 1]
        if (field.name.endsWith('Count') && next !== undefined && next.type.startsWith('?[*]')) {
          i++
          const items = Array.isArray(obj[next.name]) ? (obj[next.name] as Array<unknown>) : []
          const itemType = pointee(next.type)
          const itemSize = this.size(itemType)
          const data = this.alloc(items.length * itemSize)
          if (data !== 0) owned.push(data)
          this.put('usize', ptr + field.offset, items.length, owned)
          this.put(next.type, ptr + next.offset, data, owned)
          items.forEach((item, idx) => {
            this.put(itemType, data + idx * itemSize, item, owned)
          })
        } else {
          this.put(field.type, ptr + field.offset, obj[field.name] ?? 0, owned)
        }
      }
      return
    }
    let resolved = value
    if (typeof resolved === 'string' && typeName in schema.enums) {
      resolved = this.enumValue(typeName, resolved)
    }
    if (typeName === 'u64' || schema.flags.includes(typeName)) {
      view.setBigUint64(ptr, BigInt(resolved as number | bigint), true)
    } else if (typeName === 'f64') {
      view.setFloat64(ptr, Number(resolved), true)
    } else if (typeName === 'f32') {
      view.setFloat32(ptr, Number(resolved), true)
    } else if (typeName === 'i32') {
      view.setInt32(ptr, Number(resolved), true)
    } else if (typeName === 'i64') {
      view.setBigInt64(ptr, BigInt(resolved as number | bigint), true)
    } else if (typeName === 'u16') {
      view.setUint16(ptr, Number(resolved), true)
    } else if (typeName === 'i16') {
      view.setInt16(ptr, Number(resolved), true)
    } else if (typeName === 'u8') {
      view.setUint8(ptr, Number(resolved))
    } else if (typeName === 'i8') {
      view.setInt8(ptr, Number(resolved))
    } else {
      view.setUint32(ptr, Number(resolved), true)
    }
  }

  private output(typeName: string, ptr: number, value: unknown): void {
    if (ptr === 0) throw new TypeError(`Null ${typeName} output pointer`)
    this.put(typeName, ptr, value, [])
  }

  private dispatchCallback(info: CallbackInfoRaw, values: ReadonlyArray<unknown>): void {
    if (info.callback === 0) return
    const fn = this.callbacks.get(info.callback)
    if (fn === undefined) throw new TypeError(`Unregistered Silk callback token ${info.callback}`)
    const owned: Array<number> = []
    const args: Array<unknown> = []
    try {
      for (const value of values) {
        if (typeof value === 'string') {
          const encoded = encoder.encode(value)
          const ptr = this.alloc(encoded.length)
          if (ptr !== 0) {
            owned.push(ptr)
            this.bytes(ptr, encoded.length).set(encoded)
          }
          args.push(ptr, encoded.length)
        } else if (isRecord(value) && 'pointerValue' in value) {
          const ptr = this.alloc(4)
          owned.push(ptr)
          this.put('u32', ptr, value.pointerValue)
          args.push(ptr)
        } else if (isRecord(value) && 'structType' in value) {
          const st = String(value.structType)
          const ptr = this.alloc(this.size(st))
          owned.push(ptr)
          this.put(st, ptr, value.value, owned)
          args.push(ptr)
        } else {
          args.push(value)
        }
      }
      args.push(info.userdata1, info.userdata2)
      if (typeof fn === 'string') {
        this.call(fn, ...args)
      } else {
        fn(...args)
      }
    } finally {
      for (const ptr of owned.reverse()) this.free(ptr)
    }
  }

  private start<T>(
    info: CallbackInfoRaw,
    promise: Promise<T>,
    success: (value: T) => ReadonlyArray<unknown>,
    failure: (error: unknown) => ReadonlyArray<unknown>,
    owner = 0,
    discard?: (value: T) => void,
  ): { readonly id: bigint } {
    if (info.mode === constOf('WGPUCallbackMode_AllowSpontaneous')) {
      throw new TypeError('Spontaneous callbacks violate Silk deferred-callback contract')
    }
    const id = this.nextFuture++
    const source = this.table.getEntry(owner)
    const instance = source?.type === 'WGPUInstance' ? owner : source?.instance
    const pending: PendingCallback = {
      id,
      info: { ...info },
      owner,
      instance,
      ready: false,
      result: undefined,
      success: (val) => success(val as T),
      failure,
      discard:
        discard === undefined
          ? undefined
          : (val) => {
              discard(val as T)
            },
    }
    this.pending.set(id, pending)
    Promise.resolve(promise).then(
      (value) => {
        if (!this.pending.has(id)) {
          discard?.(value)
          return
        }
        pending.ready = true
        pending.result = { ok: true, value }
        this.enqueue(pending)
      },
      (error: unknown) => {
        if (!this.pending.has(id)) return
        pending.ready = true
        pending.result = { ok: false, value: error }
        this.enqueue(pending)
      },
    )
    return { id }
  }

  private enqueue(pending: PendingCallback): void {
    if (!this.pending.has(pending.id)) return
    this.events.push(pending)
    this.scheduleWake()
  }

  cancelFuture(id: bigint | number): void {
    const key = BigInt(id)
    const pending = this.pending.get(key)
    this.pending.delete(key)
    this.events = this.events.filter((ev) => ev.id !== key)
    if (pending?.result?.ok === true) {
      pending.discard?.(pending.result.value)
    }
    if (pending !== undefined) {
      pending.result = undefined
      pending.cancel?.()
    }
  }

  cancelDeviceCallbacks(id: number): void {
    for (const pending of this.pending.values()) {
      if (pending.owner === Number(id)) this.cancelFuture(pending.id)
    }
    const entry = this.table.getEntry(Number(id))
    if (entry?.errorListener !== undefined) {
      const dev = entry.object as GPUDevice
      dev.removeEventListener('uncapturederror', entry.errorListener)
      entry.errorListener = undefined
    }
  }

  pump(only: Set<bigint> | undefined, instanceId: number | undefined): number {
    if (this.pumping) throw new TypeError('Nested WebGPU callback pump')
    this.pumping = true
    let completed = 0
    try {
      const events = this.events
      this.events = []
      const waitAnyOnly = constOf('WGPUCallbackMode_WaitAnyOnly')
      for (const ev of events) {
        if (!this.pending.has(ev.id)) continue
        if (instanceId !== undefined && ev.instance !== undefined && ev.instance !== instanceId) {
          this.events.push(ev)
          continue
        }
        const shouldDefer = only === undefined ? ev.info.mode === waitAnyOnly : !only.has(ev.id)
        if (shouldDefer) {
          this.events.push(ev)
          continue
        }
        this.pending.delete(ev.id)
        const result = ev.result
        if (result === undefined) continue
        const values = result.ok ? ev.success(result.value) : ev.failure(result.value)
        this.dispatchCallback(ev.info, values)
        completed++
      }
    } finally {
      this.pumping = false
    }
    return completed
  }

  private errorType(error: unknown): number {
    if (error === null || error === undefined) return constOf('WGPUErrorType_NoError')
    const ctorName = isRecord(error) ? error.constructor?.name : undefined
    if (ctorName === 'GPUValidationError') return constOf('WGPUErrorType_Validation')
    if (ctorName === 'GPUOutOfMemoryError') return constOf('WGPUErrorType_OutOfMemory')
    return constOf('WGPUErrorType_Internal')
  }

  /**
   * Hands the host an adapter and device requested before the module was ready. The module's own
   * requests are answered from them when they ask for nothing the defaults do not give.
   */
  adoptPrewarm(prewarm: GpuPrewarm): void {
    this.prewarm = prewarm
  }

  private takePrewarmedAdapter(
    options: GPURequestAdapterOptions,
  ): Promise<GPUAdapter | null> | undefined {
    const { prewarm } = this
    if (prewarm === undefined || prewarm.adapterTaken) return undefined
    if (options.powerPreference !== undefined || options.forceFallbackAdapter === true) {
      return undefined
    }
    prewarm.adapterTaken = true
    return prewarm.adapter
  }

  private takePrewarmedDevice(
    adapter: GPUAdapter,
    descriptor: GPUDeviceDescriptor,
  ): Promise<GPUDevice> | undefined {
    const { prewarm } = this
    if (prewarm === undefined || prewarm.deviceTaken || prewarm.resolvedAdapter !== adapter) {
      return undefined
    }
    prewarm.deviceTaken = true
    const features = [...(descriptor.requiredFeatures ?? [])]
    const limits = Object.keys(descriptor.requiredLimits ?? {})
    if (features.length === 0 && limits.length === 0) return prewarm.device
    // The prewarmed device used up its adapter: start over with what was asked for.
    void prewarm.device.then((device) => {
      device.destroy()
    })
    return this.gpu.requestAdapter().then((fresh) => {
      if (fresh === null) throw new Error('No matching browser adapter')
      return fresh.requestDevice(descriptor)
    })
  }

  /** Resolves when every command buffer submitted so far has finished on the GPU. */
  async idle(): Promise<void> {
    await Promise.all(this.liveDevices.map((device) => device.queue.onSubmittedWorkDone()))
  }

  private installDevice(
    device: GPUDevice,
    rawDescriptor: Record<string, unknown>,
    instance: number | undefined,
    adapterInfo: Record<string, unknown> | undefined,
  ): number {
    const id = this.table.add(device, 'WGPUDevice', { instance, adapterInfo })
    this.liveDevices.push(device)
    void device.lost.then(() => {
      const at = this.liveDevices.indexOf(device)
      if (at !== -1) this.liveDevices.splice(at, 1)
    })
    const lost = rawDescriptor.deviceLostCallbackInfo as CallbackInfoRaw | undefined
    const uncaptured = rawDescriptor.uncapturedErrorCallbackInfo as CallbackInfoRaw | undefined
    const entry = this.table.entry(id)
    const allowProcessEvents = constOf('WGPUCallbackMode_AllowProcessEvents')

    entry.lostFuture = this.start(
      lost ?? { callback: 0, mode: allowProcessEvents, userdata1: 0, userdata2: 0 },
      device.lost,
      (info) => {
        if (info.reason !== 'destroyed') {
          const msg = info.message || 'WebGPU device lost'
          this.failures.push(`WebGPU device lost: ${msg}`)
          this.onDeviceLost?.(info.reason || 'unknown', msg)
        }
        const reasonEnum = info.reason === 'destroyed' ? 'destroyed' : 'unknown'
        return [
          { pointerValue: this.table.has(id) ? id : 0 },
          this.enumValue('WGPUDeviceLostReason', reasonEnum),
          info.message,
        ]
      },
      (error) => {
        const msg = errorMessage(error)
        this.failures.push(`WebGPU device lost: ${msg}`)
        this.onDeviceLost?.('unknown', msg)
        return [{ pointerValue: id }, constOf('WGPUDeviceLostReason_Unknown'), msg]
      },
      id,
    )

    entry.errorListener = (event: GPUUncapturedErrorEvent) => {
      const msg = event.error.message || 'WebGPU uncaptured error'
      this.failures.push(msg)
      this.onUncapturedError?.(msg)
      if (uncaptured === undefined || uncaptured.callback === 0) return
      const pending: PendingCallback = {
        id: this.nextFuture++,
        info: { ...uncaptured },
        owner: id,
        instance,
        ready: true,
        result: { ok: true, value: event.error },
        success: (err) => [
          { pointerValue: this.table.has(id) ? id : 0 },
          this.errorType(err),
          errorMessage(err),
        ],
        failure: () => [],
      }
      this.pending.set(pending.id, pending)
      this.enqueue(pending)
    }
    device.addEventListener('uncapturederror', entry.errorListener)
    entry.dispose = () => {
      this.cancelDeviceCallbacks(id)
      if (entry.errorListener !== undefined) {
        device.removeEventListener('uncapturederror', entry.errorListener)
      }
      device.destroy()
    }
    return id
  }

  private invoke(fn: SchemaFunction, incoming: ReadonlyArray<unknown>): unknown {
    const args = [...incoming]
    const scalarResult = schema.scalarRecords[fn.result]
    const hasStructReturn = fn.result in schema.layouts && scalarResult === undefined
    const sret = hasStructReturn ? Number(args.shift()) : 0
    if (args.length !== fn.args.length) {
      throw new TypeError(`${fn.name}: ABI arg count ${args.length}, expected ${fn.args.length}`)
    }
    const rawArgs: Record<string, unknown> = {}
    for (let i = 0; i < args.length; i++) {
      const arg = fn.args[i]
      if (arg === undefined) continue
      const scalar = schema.scalarRecords[arg.type]
      if (scalar !== undefined) {
        rawArgs[arg.name] = scalar.path.reduceRight<unknown>(
          (value, field) => ({ [field]: value }),
          args[i],
        )
      } else if (arg.type in schema.layouts) {
        rawArgs[arg.name] = this.raw(arg.type, Number(args[i]))
      } else {
        rawArgs[arg.name] = args[i]
      }
    }
    const result = this.operation(fn, rawArgs)
    if (sret !== 0) {
      this.put(fn.result, sret, result)
      return undefined
    }
    if (scalarResult !== undefined) {
      return scalarResult.path.reduce<unknown>(
        (acc, field) => (isRecord(acc) ? acc[field] : undefined),
        result,
      )
    }
    if (fn.result === 'u64' || schema.flags.includes(fn.result)) {
      return BigInt(result as number | bigint)
    }
    return result
  }

  private operation(fn: SchemaFunction, rawArgs: Record<string, unknown>): unknown {
    const name = fn.name
    if (name.endsWith('AddRef')) {
      this.table.retain(Number(Object.values(rawArgs)[0]))
      return undefined
    }
    if (name.endsWith('Release')) {
      this.table.release(Number(Object.values(rawArgs)[0]))
      return undefined
    }
    if (name.endsWith('FreeMembers')) {
      const releaseMembers = (typeName: string, obj: Record<string, unknown>): void => {
        const layout = schema.layouts[typeName]
        if (layout === undefined) return
        for (const field of layout.fields) {
          const val = obj[field.name]
          if (
            field.type.startsWith('?') &&
            Number(val ?? 0) !== 0 &&
            this.allocations.has(Number(val))
          ) {
            this.free(Number(val))
          } else if (field.type in schema.layouts && isRecord(val)) {
            releaseMembers(field.type, val)
          }
        }
      }
      const firstType = fn.args[0]?.type
      const firstVal = Object.values(rawArgs)[0]
      if (firstType !== undefined && isRecord(firstVal)) {
        releaseMembers(firstType, firstVal)
      }
      return undefined
    }
    if (name === 'wgpuCreateInstance') {
      const descPtr = Number(rawArgs.descriptor ?? 0)
      if (descPtr !== 0) {
        const descriptor = this.rawRecord('WGPUInstanceDescriptor', descPtr)
        if (
          Number(descriptor.nextInChain ?? 0) !== 0 ||
          Number(descriptor.requiredFeatureCount ?? 0) !== 0
        ) {
          return 0
        }
        const reqLim = Number(descriptor.requiredLimits ?? 0)
        if (
          reqLim !== 0 &&
          Number(this.rawRecord('WGPUInstanceLimits', reqLim).timedWaitAnyMaxCount ?? 0) !== 0
        ) {
          return 0
        }
      }
      return this.table.add({ gpu: this.gpu }, 'WGPUInstance')
    }
    if (name === 'wgpuGetInstanceFeatures') {
      this.output('WGPUSupportedInstanceFeatures', Number(rawArgs.features), { features: [] })
      return undefined
    }
    if (name === 'wgpuHasInstanceFeature') return 0
    if (name === 'wgpuGetInstanceLimits') {
      this.output('WGPUInstanceLimits', Number(rawArgs.limits), { timedWaitAnyMaxCount: 0 })
      return constOf('WGPUStatus_Success')
    }

    const method = schema.methods[name]
    if (method === undefined) throw new TypeError(`Unknown generated WebGPU function ${name}`)
    const ownerArg = fn.args[0]?.name
    if (ownerArg === undefined) throw new TypeError(`Missing owner argument on ${name}`)
    const id = Number(rawArgs[ownerArg])
    const entry = this.table.entry(id, method.owner)
    const obj = entry.object as Record<string, unknown>
    const op = method.method

    if (op === 'processEvents') {
      this.pump(undefined, id)
      return undefined
    }
    if (op === 'waitAny') {
      if (BigInt(rawArgs.timeoutNS as bigint | number) !== 0n) {
        return constOf('WGPUWaitStatus_Error')
      }
      const selected = new Set<bigint>()
      const size = this.size('WGPUFutureWaitInfo')
      const futureCount = Number(rawArgs.futureCount)
      const futuresPtr = Number(rawArgs.futures)
      for (let i = 0; i < futureCount; i++) {
        const item = this.rawRecord('WGPUFutureWaitInfo', futuresPtr + i * size)
        const future = item.future as Record<string, unknown>
        selected.add(BigInt(future.id as bigint | number))
      }
      for (const future of selected) {
        const pend = this.pending.get(future)
        if (
          future <= 0n ||
          future >= this.nextFuture ||
          (pend?.instance !== undefined && pend.instance !== id)
        ) {
          return constOf('WGPUWaitStatus_Error')
        }
      }
      const ready = new Set<bigint>()
      for (const future of selected) {
        const pend = this.pending.get(future)
        if (pend === undefined || pend.ready) ready.add(future)
      }
      this.pump(selected, id)
      for (let i = 0; i < futureCount; i++) {
        const ptr = futuresPtr + i * size
        const val = this.rawRecord('WGPUFutureWaitInfo', ptr)
        const future = val.future as Record<string, unknown>
        const fid = BigInt(future.id as bigint | number)
        this.put('WGPUFutureWaitInfo', ptr, { ...val, completed: ready.has(fid) ? 1 : 0 })
      }
      return ready.size > 0 ? constOf('WGPUWaitStatus_Success') : constOf('WGPUWaitStatus_TimedOut')
    }
    if (op === 'requestAdapter') {
      const optsPtr = Number(rawArgs.options ?? 0)
      const options =
        optsPtr === 0
          ? {}
          : (this.decode(
              'WGPURequestAdapterOptions',
              this.rawRecord('WGPURequestAdapterOptions', optsPtr),
            ) as GPURequestAdapterOptions)
      return this.start(
        rawArgs.callbackInfo as CallbackInfoRaw,
        this.takePrewarmedAdapter(options) ?? this.gpu.requestAdapter(options),
        (adapter) =>
          adapter === null
            ? [constOf('WGPURequestAdapterStatus_Unavailable'), 0, 'No matching browser adapter']
            : [
                constOf('WGPURequestAdapterStatus_Success'),
                this.table.add(adapter, 'WGPUAdapter', { instance: id }),
                '',
              ],
        (error) => [constOf('WGPURequestAdapterStatus_Error'), 0, errorMessage(error)],
        id,
      )
    }
    if (op === 'requestDevice') {
      const adapter = obj as unknown as GPUAdapter
      const descPtr = Number(rawArgs.descriptor ?? 0)
      const descriptor = descPtr === 0 ? {} : this.rawRecord('WGPUDeviceDescriptor', descPtr)
      const decoded =
        descPtr === 0
          ? {}
          : (this.decode('WGPUDeviceDescriptor', descriptor) as GPUDeviceDescriptor)
      return this.start(
        rawArgs.callbackInfo as CallbackInfoRaw,
        this.takePrewarmedDevice(adapter, decoded) ?? adapter.requestDevice(decoded),
        (device) => [
          constOf('WGPURequestDeviceStatus_Success'),
          this.installDevice(
            device,
            descriptor,
            entry.instance,
            adapter.info as unknown as Record<string, unknown>,
          ),
          '',
        ],
        (error) => [constOf('WGPURequestDeviceStatus_Error'), 0, errorMessage(error)],
        id,
        (device) => {
          device.destroy()
        },
      )
    }
    if (op === 'mapAsync') {
      const buf = obj as unknown as GPUBuffer
      const offset = Number(rawArgs.offset)
      const rawSize = Number(rawArgs.size)
      const size = rawSize === 0xffffffff ? undefined : rawSize
      const mode = Number(rawArgs.mode)
      const mapping = buf.mapAsync(mode, offset, size).then(() => {
        if (buf.mapState === 'mapped') {
          entry.mapMode = mode
          entry.mapOffset = offset
        }
      })
      const future = this.start(
        rawArgs.callbackInfo as CallbackInfoRaw,
        mapping,
        () => [constOf('WGPUMapAsyncStatus_Success'), ''],
        (error) => [constOf('WGPUMapAsyncStatus_Error'), errorMessage(error)],
        id,
      )
      const pend = this.pending.get(future.id)
      if (pend !== undefined) {
        pend.cancel = () => this.mappingOperation('unmap', entry, {})
      }
      return future
    }
    if (op === 'onSubmittedWorkDone') {
      const queue = obj as unknown as GPUQueue
      return this.start(
        rawArgs.callbackInfo as CallbackInfoRaw,
        queue.onSubmittedWorkDone(),
        () => [constOf('WGPUQueueWorkDoneStatus_Success'), ''],
        (error) => [constOf('WGPUQueueWorkDoneStatus_Error'), errorMessage(error)],
        id,
      )
    }
    if (op === 'popErrorScope') {
      const dev = obj as unknown as GPUDevice
      return this.start(
        rawArgs.callbackInfo as CallbackInfoRaw,
        dev.popErrorScope(),
        (error) => [
          constOf('WGPUPopErrorScopeStatus_Success'),
          this.errorType(error),
          error?.message ?? '',
        ],
        (error) => [
          constOf('WGPUPopErrorScopeStatus_Error'),
          constOf('WGPUErrorType_NoError'),
          errorMessage(error),
        ],
        id,
      )
    }
    if (op === 'getCompilationInfo') {
      const mod = obj as unknown as GPUShaderModule
      return this.start(
        rawArgs.callbackInfo as CallbackInfoRaw,
        mod.getCompilationInfo(),
        (info) => [
          constOf('WGPUCompilationInfoRequestStatus_Success'),
          {
            structType: 'WGPUCompilationInfo',
            value: {
              messages: info.messages.map((message) => {
                const source = entry.source ?? ''
                const lineStart = source.lastIndexOf('\n', Math.max(0, message.offset - 1)) + 1
                return {
                  message: message.message,
                  type: message.type,
                  lineNum: message.lineNum,
                  linePos: message.linePos
                    ? encoder.encode(source.slice(lineStart, message.offset)).length + 1
                    : 0,
                  offset: encoder.encode(source.slice(0, message.offset)).length,
                  length: encoder.encode(
                    source.slice(message.offset, message.offset + message.length),
                  ).length,
                }
              }),
            },
          },
        ],
        (error) => {
          this.onUncapturedError?.(errorMessage(error))
          return [constOf('WGPUCompilationInfoRequestStatus_CallbackCancelled'), 0]
        },
        id,
      )
    }
    if (op === 'createComputePipelineAsync' || op === 'createRenderPipelineAsync') {
      const typeName =
        op === 'createComputePipelineAsync' ? 'WGPUComputePipeline' : 'WGPURenderPipeline'
      const desc = this.decode(
        `${typeName}Descriptor`,
        this.rawRecord(`${typeName}Descriptor`, Number(rawArgs.descriptor)),
      )
      const device = obj as unknown as GPUDevice
      const onSuccess = (
        pipeline: GPUComputePipeline | GPURenderPipeline,
      ): ReadonlyArray<unknown> => [
        constOf('WGPUCreatePipelineAsyncStatus_Success'),
        this.table.add(pipeline, typeName, { instance: entry.instance }),
        '',
      ]
      const onFailure = (error: unknown): ReadonlyArray<unknown> => {
        const reason = isRecord(error) ? error.reason : undefined
        const status =
          reason === 'validation'
            ? constOf('WGPUCreatePipelineAsyncStatus_ValidationError')
            : constOf('WGPUCreatePipelineAsyncStatus_InternalError')
        return [status, 0, errorMessage(error)]
      }
      if (op === 'createComputePipelineAsync') {
        return this.start(
          rawArgs.callbackInfo as CallbackInfoRaw,
          device.createComputePipelineAsync(desc as GPUComputePipelineDescriptor),
          onSuccess,
          onFailure,
          id,
        )
      }
      return this.start(
        rawArgs.callbackInfo as CallbackInfoRaw,
        device.createRenderPipelineAsync(desc as GPURenderPipelineDescriptor),
        onSuccess,
        onFailure,
        id,
      )
    }
    if (op === 'getLimits') {
      this.output('WGPULimits', Number(rawArgs.limits), obj.limits)
      return constOf('WGPUStatus_Success')
    }
    if (op === 'getFeatures') {
      const featureTable = schema.enums.WGPUFeatureName ?? {}
      const featSet = obj.features as Iterable<string>
      const features: Array<number> = []
      for (const value of featSet) {
        const found = Object.entries(featureTable).find(([, fName]) => fName === value)
        if (found !== undefined) features.push(Number(found[0]))
      }
      this.output('WGPUSupportedFeatures', Number(rawArgs.features), { features })
      return undefined
    }
    if (op === 'hasFeature') {
      const featSet = obj.features as Set<string>
      const featName = this.enumName('WGPUFeatureName', Number(rawArgs.feature))
      return featName !== undefined && featSet.has(featName) ? 1 : 0
    }
    if (op === 'getWGSLLanguageFeatures' || op === 'hasWGSLLanguageFeature') {
      const features = this.gpu.wgslLanguageFeatures
      if (op === 'hasWGSLLanguageFeature') {
        const featName = this.enumName('WGPUWGSLLanguageFeatureName', Number(rawArgs.feature))
        return featName !== undefined && features.has(featName) ? 1 : 0
      }
      const wgslTable = schema.enums.WGPUWGSLLanguageFeatureName ?? {}
      const entries: Array<number> = []
      for (const value of features) {
        const found = Object.entries(wgslTable).find(([, fName]) => fName === value)
        if (found !== undefined) entries.push(Number(found[0]))
      }
      this.output('WGPUSupportedWGSLLanguageFeatures', Number(rawArgs.features), {
        features: entries,
      })
      return undefined
    }
    if (op === 'getInfo' || op === 'getAdapterInfo') {
      const info = (obj.info ?? obj.adapterInfo ?? entry.adapterInfo ?? {}) as Record<
        string,
        unknown
      >
      this.output('WGPUAdapterInfo', Number(rawArgs.info ?? rawArgs.adapterInfo), {
        vendor: info.vendor ?? '',
        architecture: info.architecture ?? '',
        device: info.device ?? '',
        description: info.description ?? '',
        backendType: constOf('WGPUBackendType_WebGPU'),
        adapterType: constOf('WGPUAdapterType_Unknown'),
        subgroupMinSize: info.subgroupMinSize ?? 0,
        subgroupMaxSize: info.subgroupMaxSize ?? 0,
      })
      return constOf('WGPUStatus_Success')
    }
    if (op === 'getQueue') {
      return this.table.add(obj.queue, 'WGPUQueue', { instance: entry.instance })
    }
    if (op === 'getLostFuture') {
      return entry.lostFuture ?? { id: 0n }
    }
    if (op === 'setLabel') {
      obj.label = this.decode('WGPUStringView', rawArgs.label)
      return undefined
    }
    if (method.owner === 'WGPUSurface' || op === 'createSurface') {
      return this.surfaceOperation(op, id, rawArgs)
    }
    if (
      method.owner === 'WGPUBuffer' &&
      [
        'getMappedRange',
        'getConstMappedRange',
        'readMappedRange',
        'writeMappedRange',
        'unmap',
        'destroy',
      ].includes(op)
    ) {
      return this.mappingOperation(op, entry, rawArgs)
    }
    if (op === 'getTextureBindingViewDimension') {
      return entry.textureBindingViewDimension ?? constOf('WGPUTextureViewDimension_Undefined')
    }
    if (op.startsWith('get') && fn.args.length === 1) {
      const firstChar = op[3]
      if (firstChar === undefined) throw new TypeError(`Invalid getter ${op}`)
      const property = firstChar.toLowerCase() + op.slice(4)
      const value = obj[property]
      if (value === undefined) {
        throw new TypeError(`Browser does not expose ${method.owner}.${property}`)
      }
      return fn.result in schema.enums ? this.enumValue(fn.result, String(value)) : value
    }

    const decoded: Array<unknown> = []
    for (let i = 1; i < fn.args.length; i++) {
      const arg = fn.args[i]
      if (arg === undefined) continue
      const next = fn.args[i + 1]
      if (arg.name.endsWith('Count') && next !== undefined && next.type.startsWith('?[*]')) {
        i++
        const typeName = pointee(next.type)
        const itemSize = this.size(typeName)
        const count = Number(rawArgs[arg.name])
        const basePtr = Number(rawArgs[next.name])
        decoded.push(
          Array.from({ length: count }, (_, idx) =>
            this.decode(typeName, this.raw(typeName, basePtr + idx * itemSize)),
          ),
        )
      } else {
        decoded.push(this.decode(arg.type, rawArgs[arg.name]))
      }
    }

    if (op === 'writeBuffer') {
      const queue = obj as unknown as GPUQueue
      const buffer = this.table.get<GPUBuffer>(Number(rawArgs.buffer), 'WGPUBuffer')
      if (buffer === undefined) throw new TypeError('Missing WGPUBuffer in writeBuffer')
      const slice = this.bytes(Number(rawArgs.data), Number(rawArgs.size))
      const copy = new Uint8Array(slice.byteLength)
      copy.set(slice)
      queue.writeBuffer(buffer, this.safeNumber(rawArgs.bufferOffset as number | bigint), copy)
      return undefined
    }
    if (op === 'writeTexture') {
      const queue = obj as unknown as GPUQueue
      const slice = this.bytes(Number(rawArgs.data), Number(rawArgs.dataSize))
      const copy = new Uint8Array(slice.byteLength)
      copy.set(slice)
      queue.writeTexture(
        decoded[0] as GPUTexelCopyTextureInfo,
        copy,
        decoded[3] as GPUTexelCopyBufferLayout,
        decoded[4] as GPUExtent3DStrict,
      )
      return undefined
    }
    if (op === 'setImmediates') {
      throw new TypeError('This browser does not expose the WebGPU immediates feature')
    }

    const callable = obj[op]
    if (typeof callable !== 'function') {
      throw new TypeError(`This browser does not expose ${method.owner}.${op}`)
    }
    const result = (callable as (...callArgs: ReadonlyArray<unknown>) => unknown).apply(
      obj,
      decoded,
    )
    if (fn.result in schema.objects) {
      const metadata: Partial<Omit<ObjectEntry, 'object' | 'type' | 'refs'>> = {
        instance: entry.instance,
      }
      if (fn.result === 'WGPUShaderModule' && isRecord(decoded[0])) {
        metadata.source = String(decoded[0].code ?? '')
      }
      if (fn.result === 'WGPUTexture' && isRecord(decoded[0])) {
        const tvd = decoded[0].textureBindingViewDimension
        metadata.textureBindingViewDimension =
          typeof tvd === 'string'
            ? this.enumValue('WGPUTextureViewDimension', tvd)
            : constOf('WGPUTextureViewDimension_Undefined')
      }
      if (fn.result === 'WGPUBuffer') {
        const desc = this.rawRecord('WGPUBufferDescriptor', Number(rawArgs.descriptor))
        metadata.mapMode = desc.mappedAtCreation ? constOf('WGPUMapMode_Write') : 0
        metadata.mapOffset = 0
      }
      const handle = this.table.add(result, fn.result, metadata)
      if (fn.result === 'WGPUBuffer') {
        const bufEntry = this.table.entry(handle)
        bufEntry.dispose = () => this.mappingOperation('unmap', bufEntry, {})
      }
      return handle
    }
    return result
  }

  private mappingOperation(
    op: string,
    entry: ObjectEntry,
    rawArgs: Record<string, unknown>,
  ): unknown {
    const buffer = entry.object as GPUBuffer
    entry.ranges ??= []
    if (op === 'unmap' || op === 'destroy') {
      try {
        if (op === 'unmap' && buffer.mapState === 'mapped') {
          for (const range of entry.ranges) {
            if (range.writable) {
              new Uint8Array(range.array).set(this.bytes(range.ptr, range.size))
            }
          }
        }
      } finally {
        for (const range of entry.ranges) {
          if (range.base !== 0) this.free(range.base)
        }
        entry.ranges = []
        entry.mapMode = 0
        entry.mapOffset = 0
      }
      if (op === 'destroy') {
        buffer.destroy()
      } else {
        buffer.unmap()
      }
      return undefined
    }
    const pointerResult = op === 'getMappedRange' || op === 'getConstMappedRange'
    const failure = pointerResult ? 0 : constOf('WGPUStatus_Error')
    const writable = op === 'getMappedRange' || op === 'writeMappedRange'
    const mapWrite = constOf('WGPUMapMode_Write')
    if (writable && ((entry.mapMode ?? 0) & mapWrite) === 0) return failure
    const offset = Number(rawArgs.offset)
    const rawSize = Number(rawArgs.size)
    const wholeSize = rawSize === 0xffffffff
    if (!pointerResult && wholeSize) return failure
    const size = wholeSize ? buffer.size - offset : rawSize
    let array: ArrayBuffer
    try {
      array = buffer.getMappedRange(offset, size)
    } catch (error) {
      if (
        (error instanceof Error && error.name === 'OperationError') ||
        error instanceof RangeError
      ) {
        return failure
      }
      throw error
    }
    const range = { array, size, base: 0, ptr: 0, writable: false }
    entry.ranges.push(range)
    entry.dispose ??= () => this.mappingOperation('unmap', entry, {})
    if (op === 'readMappedRange') {
      this.bytes(Number(rawArgs.data), size).set(new Uint8Array(array))
      return constOf('WGPUStatus_Success')
    }
    if (op === 'writeMappedRange') {
      new Uint8Array(array).set(this.bytes(Number(rawArgs.data), size))
      return constOf('WGPUStatus_Success')
    }
    const shift = ((entry.mapOffset ?? 0) + offset) % 16
    range.base = this.alloc(Math.max(1, size) + (shift === 0 ? 0 : 15))
    range.ptr = range.base + shift
    this.bytes(range.ptr, size).set(new Uint8Array(array))
    range.writable = op === 'getMappedRange'
    return range.ptr
  }

  registerCanvas(selector: string, canvas: HTMLCanvasElement | OffscreenCanvas): void {
    if (typeof canvas.getContext !== 'function') {
      throw new TypeError('Surface must be an HTMLCanvasElement or OffscreenCanvas')
    }
    this.canvases.set(selector, canvas)
  }

  private createSurface(instance: number, selector: string, byId: boolean): number {
    this.table.entry(Number(instance), 'WGPUInstance')
    let canvas = this.canvases.get(selector)
    if (canvas === undefined && globalThis.document !== undefined) {
      const el = byId
        ? globalThis.document.querySelector(`#${selector}`)
        : globalThis.document.querySelector(selector)
      if (el !== null && 'getContext' in el) {
        canvas = el as HTMLCanvasElement
      }
    }
    if (canvas === undefined) throw new TypeError(`No canvas matches ${selector}`)
    const context = canvas.getContext('webgpu')
    if (context === null) throw new TypeError('Canvas WebGPU context is unavailable')
    const surf: CanvasSurface = { canvas, context, selector, configured: false }
    return this.table.add(surf, 'WGPUSurface')
  }

  private surfaceOperation(op: string, id: number, rawArgs: Record<string, unknown>): unknown {
    if (op === 'createSurface') {
      const descriptor = this.rawRecord('WGPUSurfaceDescriptor', Number(rawArgs.descriptor))
      const chain = Number(descriptor.nextInChain ?? 0)
      const sourceType = chain === 0 ? 0 : Number(this.rawRecord('WGPUChainedStruct', chain).sType)
      if (sourceType !== 0x00040000 && sourceType !== 0x00040001) {
        throw new TypeError('Browser surfaces require CanvasHTMLSelector or CanvasHTMLId')
      }
      const selector = String(
        this.decode('WGPUStringView', this.rawRecord('WGPUStringView', chain + 8)),
      )
      const surfaceHandle = this.createSurface(id, selector, sourceType === 0x00040001)
      const surf = this.table.get<CanvasSurface>(surfaceHandle)
      if (surf !== undefined) {
        surf.label = String(this.decode('WGPUStringView', descriptor.label))
      }
      return surfaceHandle
    }
    const surface = this.table.get<CanvasSurface>(id, 'WGPUSurface')
    if (surface === undefined) throw new TypeError(`Missing WGPUSurface ${id}`)
    if (op === 'configure') {
      const config = this.decode(
        'WGPUSurfaceConfiguration',
        this.rawRecord('WGPUSurfaceConfiguration', Number(rawArgs.config)),
      )
      if (!isRecord(config)) {
        throw new TypeError('Invalid WGPUSurfaceConfiguration')
      }
      if (config.presentMode !== undefined && config.presentMode !== 'fifo') {
        throw new TypeError('Browser canvas presentation is FIFO')
      }
      if (config.alphaMode === 'auto') config.alphaMode = 'opaque'
      if (config.alphaMode === 'inherit') {
        throw new TypeError('Browser canvas does not support inherited composite alpha')
      }
      surface.canvas.width = Number(config.width)
      surface.canvas.height = Number(config.height)
      delete config.width
      delete config.height
      delete config.presentMode
      surface.context.configure(config as unknown as GPUCanvasConfiguration)
      surface.configured = true
      return undefined
    }
    if (op === 'unconfigure') {
      surface.context.unconfigure()
      surface.configured = false
      return undefined
    }
    if (op === 'present') {
      if (!surface.configured) return constOf('WGPUStatus_Error')
      this.onPresent?.(surface.selector, surface.canvas)
      return constOf('WGPUStatus_Success')
    }
    if (op === 'getCurrentTexture') {
      const texture = surface.context.getCurrentTexture()
      this.output('WGPUSurfaceTexture', Number(rawArgs.surfaceTexture), {
        texture: this.table.add(texture, 'WGPUTexture'),
        status: constOf('WGPUSurfaceGetCurrentTextureStatus_SuccessOptimal'),
      })
      return undefined
    }
    if (op === 'getCapabilities') {
      this.table.entry(Number(rawArgs.adapter), 'WGPUAdapter')
      this.output('WGPUSurfaceCapabilities', Number(rawArgs.capabilities), {
        usages:
          constOf('WGPUTextureUsage_RenderAttachment') |
          constOf('WGPUTextureUsage_CopySrc') |
          constOf('WGPUTextureUsage_CopyDst') |
          constOf('WGPUTextureUsage_TextureBinding'),
        formats: [
          ...new Set([
            this.gpu.getPreferredCanvasFormat(),
            'rgba8unorm',
            'bgra8unorm',
            'rgba16float',
          ]),
        ],
        presentModes: ['fifo'],
        alphaModes: ['opaque', 'premultiplied'],
      })
      return constOf('WGPUStatus_Success')
    }
    throw new TypeError(`Unknown surface operation ${op}`)
  }

  private fillDepthStencilFast(
    u32: Uint32Array,
    dv: DataView,
    dsPtr: number,
  ): GPURenderPassDepthStencilAttachment | undefined {
    const ds4 = dsPtr >>> 2
    if ((u32[ds4] ?? 0) !== 0) return undefined
    const dsAtt = this.rpDsAtt
    dsAtt.view = this.table.getObj<GPUTextureView>(u32[ds4 + 1] ?? 0, 'WGPUTextureView')
    const depthLoadCode = u32[ds4 + 2] ?? 0
    const rawDepthClear = dv.getFloat32(dsPtr + 16, true)
    if (Number.isFinite(rawDepthClear)) {
      dsAtt.depthClearValue = rawDepthClear
    } else if (depthLoadCode === this.loadOpClear) {
      dsAtt.depthClearValue = 1
    } else if (dsAtt.depthClearValue !== undefined) {
      delete dsAtt.depthClearValue
    }
    dsAtt.depthReadOnly = Boolean(u32[ds4 + 5] ?? 0)
    dsAtt.stencilClearValue = u32[ds4 + 8] ?? 0
    dsAtt.stencilReadOnly = Boolean(u32[ds4 + 9] ?? 0)
    const depthStoreCode = u32[ds4 + 3] ?? 0
    const stencilLoadCode = u32[ds4 + 6] ?? 0
    const stencilStoreCode = u32[ds4 + 7] ?? 0
    if (depthLoadCode === this.loadOpClear) dsAtt.depthLoadOp = 'clear'
    else if (depthLoadCode === this.loadOpLoad) dsAtt.depthLoadOp = 'load'
    else if (dsAtt.depthLoadOp !== undefined) delete dsAtt.depthLoadOp
    if (depthStoreCode === this.storeOpStore) dsAtt.depthStoreOp = 'store'
    else if (depthStoreCode === this.storeOpDiscard) dsAtt.depthStoreOp = 'discard'
    else if (dsAtt.depthStoreOp !== undefined) delete dsAtt.depthStoreOp
    if (stencilLoadCode === this.loadOpClear) dsAtt.stencilLoadOp = 'clear'
    else if (stencilLoadCode === this.loadOpLoad) dsAtt.stencilLoadOp = 'load'
    else if (dsAtt.stencilLoadOp !== undefined) delete dsAtt.stencilLoadOp
    if (stencilStoreCode === this.storeOpStore) dsAtt.stencilStoreOp = 'store'
    else if (stencilStoreCode === this.storeOpDiscard) dsAtt.stencilStoreOp = 'discard'
    else if (dsAtt.stencilStoreOp !== undefined) delete dsAtt.stencilStoreOp
    return dsAtt
  }

  private decodeRenderPassDescriptorFast(descPtr: number): GPURenderPassDescriptor | undefined {
    if (descPtr === 0) return this.rpDescEmpty
    this.syncMem()
    const u32 = this.cachedU32
    const dv = this.cachedDV
    const d4 = descPtr >>> 2
    if (u32[d4] !== 0 || u32[d4 + 6] !== 0 || u32[d4 + 7] !== 0) return undefined

    const loadOpLoad = this.loadOpLoad
    const loadOpClear = this.loadOpClear
    const storeOpStore = this.storeOpStore
    const storeOpDiscard = this.storeOpDiscard

    const colorCount = u32[d4 + 3] ?? 0
    const colorPtr = u32[d4 + 4] ?? 0
    const dsPtr = u32[d4 + 5] ?? 0

    if (colorCount === 0) {
      if (dsPtr === 0) return this.rpDescEmpty
      return this.fillDepthStencilFast(u32, dv, dsPtr) === undefined
        ? undefined
        : this.rpDescDepthOnly
    }

    if (colorCount === 1) {
      const ca4 = colorPtr >>> 2
      if ((u32[ca4] ?? 0) === 0) {
        const viewId = u32[ca4 + 1] ?? 0
        const depthSlice = u32[ca4 + 2] ?? 0xffffffff
        const resolveId = u32[ca4 + 3] ?? 0
        if (viewId !== 0 && depthSlice === 0xffffffff && resolveId === 0) {
          const loadCode = u32[ca4 + 4] ?? 0
          const storeCode = u32[ca4 + 5] ?? 0
          let loadOp: GPULoadOp
          if (loadCode === loadOpClear) loadOp = 'clear'
          else if (loadCode === loadOpLoad) loadOp = 'load'
          else return undefined
          let storeOp: GPUStoreOp
          if (storeCode === storeOpStore) storeOp = 'store'
          else if (storeCode === storeOpDiscard) storeOp = 'discard'
          else return undefined
          this.rpColorAtt.view = this.table.getObj<GPUTextureView>(viewId, 'WGPUTextureView')
          this.rpColorAtt.loadOp = loadOp
          this.rpColorAtt.storeOp = storeOp
          this.rpClearValue.r = dv.getFloat64(colorPtr + 24, true)
          this.rpClearValue.g = dv.getFloat64(colorPtr + 32, true)
          this.rpClearValue.b = dv.getFloat64(colorPtr + 40, true)
          this.rpClearValue.a = dv.getFloat64(colorPtr + 48, true)
          if (dsPtr === 0) return this.rpDescColorOnly
          return this.fillDepthStencilFast(u32, dv, dsPtr) === undefined
            ? undefined
            : this.rpDescColorDepth
        }
      }
    }

    const colorAttachments: Array<GPURenderPassColorAttachment | null> = []
    for (let i = 0; i < colorCount; i++) {
      const caPtr = colorPtr + i * 56
      const ca4 = caPtr >>> 2
      if ((u32[ca4] ?? 0) !== 0) return undefined
      const viewId = u32[ca4 + 1] ?? 0
      if (viewId === 0) {
        colorAttachments.push(null)
        continue
      }
      const loadCode = u32[ca4 + 4] ?? 0
      const storeCode = u32[ca4 + 5] ?? 0
      let loadOp: GPULoadOp
      if (loadCode === loadOpClear) loadOp = 'clear'
      else if (loadCode === loadOpLoad) loadOp = 'load'
      else return undefined

      let storeOp: GPUStoreOp
      if (storeCode === storeOpStore) storeOp = 'store'
      else if (storeCode === storeOpDiscard) storeOp = 'discard'
      else return undefined

      const att: GPURenderPassColorAttachment = {
        view: this.table.getObj<GPUTextureView>(viewId, 'WGPUTextureView'),
        loadOp,
        storeOp,
        clearValue: {
          r: dv.getFloat64(caPtr + 24, true),
          g: dv.getFloat64(caPtr + 32, true),
          b: dv.getFloat64(caPtr + 40, true),
          a: dv.getFloat64(caPtr + 48, true),
        },
      }
      const depthSlice = u32[ca4 + 2] ?? 0xffffffff
      if (depthSlice !== 0xffffffff) att.depthSlice = depthSlice
      const resolveId = u32[ca4 + 3] ?? 0
      if (resolveId !== 0) {
        att.resolveTarget = this.table.getObj<GPUTextureView>(resolveId, 'WGPUTextureView')
      }
      colorAttachments.push(att)
    }

    if (dsPtr === 0) return { colorAttachments }
    const dsAtt = this.fillDepthStencilFast(u32, dv, dsPtr)
    return dsAtt === undefined ? undefined : { colorAttachments, depthStencilAttachment: dsAtt }
  }

  private decodeBindGroupDescriptorFast(descPtr: number): GPUBindGroupDescriptor | undefined {
    if (descPtr === 0) return undefined
    this.syncMem()
    const u32 = this.cachedU32
    const dv = this.cachedDV
    const d4 = descPtr >>> 2
    if ((u32[d4] ?? 0) !== 0) return undefined
    const layoutId = u32[d4 + 3] ?? 0
    const entryCount = u32[d4 + 4] ?? 0
    const entriesPtr = u32[d4 + 5] ?? 0
    const layout = this.table.getObj<GPUBindGroupLayout>(layoutId, 'WGPUBindGroupLayout')
    const entries: Array<GPUBindGroupEntry> = []
    for (let i = 0; i < entryCount; i++) {
      const ep = entriesPtr + i * 40
      const ep4 = ep >>> 2
      if ((u32[ep4] ?? 0) !== 0) return undefined
      const binding = u32[ep4 + 1] ?? 0
      const bufId = u32[ep4 + 2] ?? 0
      const sampId = u32[ep4 + 8] ?? 0
      const viewId = u32[ep4 + 9] ?? 0
      let resource: GPUBindingResource
      if (bufId !== 0) {
        const rawOffset = dv.getBigUint64(ep + 16, true)
        const rawSize = dv.getBigUint64(ep + 24, true)
        resource = {
          buffer: this.table.getObj<GPUBuffer>(bufId, 'WGPUBuffer'),
          offset: rawOffset === 0xffffffffffffffffn ? 0 : this.safeNumber(rawOffset),
          ...(rawSize === 0xffffffffffffffffn ? {} : { size: this.safeNumber(rawSize) }),
        }
      } else if (sampId === 0) {
        resource = this.table.getObj<GPUTextureView>(viewId, 'WGPUTextureView')
      } else {
        resource = this.table.getObj<GPUSampler>(sampId, 'WGPUSampler')
      }
      entries.push({ binding, resource })
    }
    return { layout, entries }
  }

  private installFastPaths(): void {
    const fallbackMap = new Map<string, (...args: ReadonlyArray<unknown>) => unknown>()
    for (const fn of schema.functions) {
      const existing = this.imports[fn.name] as (...args: ReadonlyArray<unknown>) => unknown
      fallbackMap.set(fn.name, existing)
      if (fn.name.endsWith('AddRef')) {
        this.imports[fn.name] = (id: number): void => {
          this.table.retain(id)
        }
      } else if (fn.name.endsWith('Release')) {
        this.imports[fn.name] = (id: number): void => {
          this.table.release(id)
        }
      }
    }

    const statusSuccess = constOf('WGPUStatus_Success')
    const statusError = constOf('WGPUStatus_Error')
    const surfOptimal = constOf('WGPUSurfaceGetCurrentTextureStatus_SuccessOptimal')
    const idxU16 = constOf('WGPUIndexFormat_Uint16')
    const idxU32 = constOf('WGPUIndexFormat_Uint32')

    const fallbackCmdEnc = fallbackMap.get('wgpuDeviceCreateCommandEncoder')!
    const fallbackFinish = fallbackMap.get('wgpuCommandEncoderFinish')!
    const fallbackComputePass = fallbackMap.get('wgpuCommandEncoderBeginComputePass')!
    const fallbackRenderPass = fallbackMap.get('wgpuCommandEncoderBeginRenderPass')!
    const fallbackCreateView = fallbackMap.get('wgpuTextureCreateView')!
    const fallbackCreateBg = fallbackMap.get('wgpuDeviceCreateBindGroup')!

    this.imports.wgpuInstanceProcessEvents = (id: number): void => {
      this.table.entry(id, 'WGPUInstance')
      this.pump(undefined, id)
    }

    this.imports.wgpuBufferGetSize = (bufId: number): bigint =>
      BigInt(this.table.getObj<GPUBuffer>(bufId, 'WGPUBuffer').size)

    this.imports.wgpuQueueWriteBuffer = (
      queueId: number,
      bufferId: number,
      bufferOffset: bigint | number,
      dataPtr: number,
      size: number,
    ): void => {
      const queue = this.table.getObj<GPUQueue>(queueId, 'WGPUQueue')
      const buffer = this.table.getObj<GPUBuffer>(bufferId, 'WGPUBuffer')
      const memBuf = this.syncMem()
      if (!(dataPtr >= 0 && size >= 0 && dataPtr + size <= memBuf.byteLength)) {
        throw new RangeError('WebGPU memory span is outside wasm memory')
      }
      const off = bufferOffset === 0n || bufferOffset === 0 ? 0 : this.safeNumber(bufferOffset)
      queue.writeBuffer(
        buffer,
        off,
        this.cachedU8 as unknown as GPUAllowSharedBufferSource,
        dataPtr,
        size,
      )
    }

    this.imports.wgpuQueueSubmit = (queueId: number, count: number, cmdsPtr: number): void => {
      const queue = this.table.getObj<GPUQueue>(queueId, 'WGPUQueue')
      if (count === 0) {
        queue.submit(this.rpEmptyColors as unknown as ReadonlyArray<GPUCommandBuffer>)
        return
      }
      this.syncMem()
      const u32 = this.cachedU32
      const base = cmdsPtr >>> 2
      if (count === 1) {
        this.singleCmd[0] = this.table.getObj<GPUCommandBuffer>(u32[base] ?? 0, 'WGPUCommandBuffer')
        try {
          queue.submit(this.singleCmd)
        } finally {
          this.singleCmd[0] = undefined as unknown as GPUCommandBuffer
        }
        return
      }
      const cmds: Array<GPUCommandBuffer> = []
      for (let i = 0; i < count; i++) {
        cmds.push(this.table.getObj<GPUCommandBuffer>(u32[base + i] ?? 0, 'WGPUCommandBuffer'))
      }
      queue.submit(cmds)
    }

    this.imports.wgpuDeviceCreateCommandEncoder = (devId: number, descPtr: number): number => {
      if (descPtr !== 0) {
        this.syncMem()
        if ((this.cachedU32[descPtr >>> 2] ?? 0) !== 0) {
          return Number(fallbackCmdEnc(devId, descPtr))
        }
      }
      const devEntry = this.table.entry(devId, 'WGPUDevice')
      const enc = (devEntry.object as GPUDevice).createCommandEncoder()
      return this.table.addTransient(enc, 'WGPUCommandEncoder', devEntry.instance)
    }

    this.imports.wgpuCommandEncoderFinish = (encId: number, descPtr: number): number => {
      if (descPtr !== 0) {
        this.syncMem()
        if ((this.cachedU32[descPtr >>> 2] ?? 0) !== 0) {
          return Number(fallbackFinish(encId, descPtr))
        }
      }
      const encEntry = this.table.entry(encId, 'WGPUCommandEncoder')
      const cmd = (encEntry.object as GPUCommandEncoder).finish()
      return this.table.addTransient(cmd, 'WGPUCommandBuffer', encEntry.instance)
    }

    this.imports.wgpuCommandEncoderBeginComputePass = (encId: number, descPtr: number): number => {
      if (descPtr !== 0) {
        this.syncMem()
        const d4 = descPtr >>> 2
        if ((this.cachedU32[d4] ?? 0) !== 0 || (this.cachedU32[d4 + 3] ?? 0) !== 0) {
          return Number(fallbackComputePass(encId, descPtr))
        }
      }
      const encEntry = this.table.entry(encId, 'WGPUCommandEncoder')
      const pass = (encEntry.object as GPUCommandEncoder).beginComputePass()
      return this.table.addTransient(pass, 'WGPUComputePassEncoder', encEntry.instance)
    }

    this.imports.wgpuCommandEncoderBeginRenderPass = (encId: number, descPtr: number): number => {
      const desc = this.decodeRenderPassDescriptorFast(descPtr)
      if (desc === undefined) return Number(fallbackRenderPass(encId, descPtr))
      const encEntry = this.table.entry(encId, 'WGPUCommandEncoder')
      const pass = (encEntry.object as GPUCommandEncoder).beginRenderPass(desc)
      return this.table.addTransient(pass, 'WGPURenderPassEncoder', encEntry.instance)
    }

    this.imports.wgpuRenderPassEncoderSetPipeline = (passId: number, pipeId: number): void => {
      const pass = this.table.getObj<GPURenderPassEncoder>(passId, 'WGPURenderPassEncoder')
      const pipe = this.table.getObj<GPURenderPipeline>(pipeId, 'WGPURenderPipeline')
      pass.setPipeline(pipe)
    }

    this.imports.wgpuRenderPassEncoderSetBindGroup = (
      passId: number,
      groupIndex: number,
      groupId: number,
      dynCount: number,
      dynPtr: number,
    ): void => {
      const pass = this.table.getObj<GPURenderPassEncoder>(passId, 'WGPURenderPassEncoder')
      const group = groupId === 0 ? null : this.table.getObj<GPUBindGroup>(groupId, 'WGPUBindGroup')
      if (dynCount === 0) {
        pass.setBindGroup(groupIndex, group)
      } else {
        this.syncMem()
        const d4 = dynPtr >>> 2
        pass.setBindGroup(groupIndex, group, this.cachedU32.subarray(d4, d4 + dynCount))
      }
    }

    this.imports.wgpuRenderPassEncoderSetVertexBuffer = (
      passId: number,
      slot: number,
      bufId: number,
      offset: bigint | number,
      size: bigint | number,
    ): void => {
      const pass = this.table.getObj<GPURenderPassEncoder>(passId, 'WGPURenderPassEncoder')
      const buf = bufId === 0 ? null : this.table.getObj<GPUBuffer>(bufId, 'WGPUBuffer')
      const off = offset === 0n || offset === 0 ? 0 : this.safeNumber(offset)
      pass.setVertexBuffer(
        slot,
        buf,
        off,
        size === -1n || size === 0xffffffffffffffffn ? undefined : this.safeNumber(size),
      )
    }

    this.imports.wgpuRenderPassEncoderSetIndexBuffer = (
      passId: number,
      bufId: number,
      fmt: number,
      offset: bigint | number,
      size: bigint | number,
    ): void => {
      let idxFmt: GPUIndexFormat
      if (fmt === idxU32) idxFmt = 'uint32'
      else if (fmt === idxU16) idxFmt = 'uint16'
      else throw new RangeError(`Unknown WGPUIndexFormat value ${fmt}`)
      const pass = this.table.getObj<GPURenderPassEncoder>(passId, 'WGPURenderPassEncoder')
      const buf = this.table.getObj<GPUBuffer>(bufId, 'WGPUBuffer')
      const off = offset === 0n || offset === 0 ? 0 : this.safeNumber(offset)
      pass.setIndexBuffer(
        buf,
        idxFmt,
        off,
        size === -1n || size === 0xffffffffffffffffn ? undefined : this.safeNumber(size),
      )
    }

    this.imports.wgpuRenderPassEncoderDraw = (
      passId: number,
      vertexCount: number,
      instanceCount: number,
      firstVertex: number,
      firstInstance: number,
    ): void => {
      this.table
        .getObj<GPURenderPassEncoder>(passId, 'WGPURenderPassEncoder')
        .draw(vertexCount, instanceCount, firstVertex, firstInstance)
    }

    this.imports.wgpuRenderPassEncoderDrawIndexed = (
      passId: number,
      indexCount: number,
      instanceCount: number,
      firstIndex: number,
      baseVertex: number,
      firstInstance: number,
    ): void => {
      this.table
        .getObj<GPURenderPassEncoder>(passId, 'WGPURenderPassEncoder')
        .drawIndexed(indexCount, instanceCount, firstIndex, baseVertex, firstInstance)
    }

    this.imports.wgpuRenderPassEncoderEnd = (passId: number): void => {
      this.table.getObj<GPURenderPassEncoder>(passId, 'WGPURenderPassEncoder').end()
    }

    this.imports.wgpuComputePassEncoderSetPipeline = (passId: number, pipeId: number): void => {
      const pass = this.table.getObj<GPUComputePassEncoder>(passId, 'WGPUComputePassEncoder')
      const pipe = this.table.getObj<GPUComputePipeline>(pipeId, 'WGPUComputePipeline')
      pass.setPipeline(pipe)
    }

    this.imports.wgpuComputePassEncoderSetBindGroup = (
      passId: number,
      groupIndex: number,
      groupId: number,
      dynCount: number,
      dynPtr: number,
    ): void => {
      const pass = this.table.getObj<GPUComputePassEncoder>(passId, 'WGPUComputePassEncoder')
      const group = groupId === 0 ? null : this.table.getObj<GPUBindGroup>(groupId, 'WGPUBindGroup')
      if (dynCount === 0) {
        pass.setBindGroup(groupIndex, group)
      } else {
        this.syncMem()
        const d4 = dynPtr >>> 2
        pass.setBindGroup(groupIndex, group, this.cachedU32.subarray(d4, d4 + dynCount))
      }
    }

    this.imports.wgpuComputePassEncoderDispatchWorkgroups = (
      passId: number,
      x: number,
      y: number,
      z: number,
    ): void => {
      this.table
        .getObj<GPUComputePassEncoder>(passId, 'WGPUComputePassEncoder')
        .dispatchWorkgroups(x, y, z)
    }

    this.imports.wgpuComputePassEncoderEnd = (passId: number): void => {
      this.table.getObj<GPUComputePassEncoder>(passId, 'WGPUComputePassEncoder').end()
    }

    this.imports.wgpuSurfaceGetCurrentTexture = (surfId: number, outPtr: number): void => {
      const surf = this.table.getObj<CanvasSurface>(surfId, 'WGPUSurface')
      if (outPtr === 0) throw new TypeError('Null WGPUSurfaceTexture output pointer')
      const tex = surf.context.getCurrentTexture()
      const texId = this.table.addTransient(tex, 'WGPUTexture')
      this.syncMem()
      const base = outPtr >>> 2
      this.cachedU32[base] = 0
      this.cachedU32[base + 1] = texId
      this.cachedU32[base + 2] = surfOptimal
    }

    this.imports.wgpuSurfacePresent = (surfId: number): number => {
      const surf = this.table.getObj<CanvasSurface>(surfId, 'WGPUSurface')
      if (!surf.configured) return statusError
      this.onPresent?.(surf.selector, surf.canvas)
      return statusSuccess
    }

    this.imports.wgpuTextureCreateView = (texId: number, descPtr: number): number => {
      if (descPtr !== 0) {
        this.syncMem()
        const d4 = descPtr >>> 2
        const u32 = this.cachedU32
        const isDefault =
          (u32[d4] ?? 0) === 0 &&
          (u32[d4 + 3] ?? 0) === 0 &&
          (u32[d4 + 4] ?? 0) === 0 &&
          (u32[d4 + 5] ?? 0) === 0 &&
          (u32[d4 + 6] ?? 0) === 0xffffffff &&
          (u32[d4 + 7] ?? 0) === 0 &&
          (u32[d4 + 8] ?? 0) === 0xffffffff &&
          ((u32[d4 + 9] ?? 0) === 0 || (u32[d4 + 9] ?? 0) === 1) &&
          (u32[d4 + 10] ?? 0) === 0 &&
          (u32[d4 + 11] ?? 0) === 0
        if (!isDefault) return Number(fallbackCreateView(texId, descPtr))
      }
      const texEntry = this.table.entry(texId, 'WGPUTexture')
      const view = (texEntry.object as GPUTexture).createView()
      return this.table.addTransient(view, 'WGPUTextureView', texEntry.instance)
    }

    this.imports.wgpuDeviceCreateBindGroup = (devId: number, descPtr: number): number => {
      const desc = this.decodeBindGroupDescriptorFast(descPtr)
      if (desc === undefined) return Number(fallbackCreateBg(devId, descPtr))
      const devEntry = this.table.entry(devId, 'WGPUDevice')
      const bg = (devEntry.object as GPUDevice).createBindGroup(desc)
      return this.table.add(bg, 'WGPUBindGroup', { instance: devEntry.instance })
    }
  }
}
