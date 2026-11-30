# `@silkui/gfx`

WebGPU 3D graphics engine compiled from Silk (`lib/gfx/modules/engine`) to WebAssembly SIMD, with four progressive entrypoints in a single package:

| Subpath | Runtime dependencies | Purpose |
| --- | --- | --- |
| `@silkui/gfx` | **None** | Plain TypeScript main-thread engine (`createEngine`), retained `InstanceTable`, math & scene value modules (`Vec3`, `Mat4`, `Transform`, `Ray`, `Material`, `Geometry`, `Camera`, `Light`, `PostFx`, `SceneFrame`, `FramePacket`, `Error`), bundled WASM default |
| `@silkui/gfx/worker` | **None** | OffscreenCanvas dedicated Web Worker render thread (`connect`, `serve`) over `SharedArrayBuffer` |
| `@silkui/gfx/effect` | Optional peer: `effect` (`^4.1.0`) | Effect v4 `GfxEngine` service/layer, `AssetLoader`, `nextFrame` / `frameStream`, and deterministic `TestGfxEngine` |
| `@silkui/gfx/effect-ui` | Optional peers: `effect`, `@effect/ui` | Declarative `@effect/ui` 3D component DSL (`Gfx3d` / `Silk3d`), `GfxHost` / `mount`, commands, subscriptions, and test harness |
| `@silkui/gfx/wasm` | — | Bundled `gfx-scene.wasm` asset |

## Quick start (plain TypeScript — zero dependencies)

```ts
import { Camera, createEngine, Light, Material, PostFx, TRANSFORM_FLOATS } from '@silkui/gfx'

const canvas = document.querySelector('canvas')!
const engine = await createEngine({
  canvas,
  width: canvas.width,
  height: canvas.height,
})

engine.instances.reserve(1)
engine.instances.set(0, { geometry: 'torus', material: Material.defaultPhysicalMaterial })
engine.instances.setTransform?.(0, 0, 1, 0, 0, 0.5, 0, 1, 1, 1)
engine.instances.compose(1)
engine.instances.render(
  {
    timeSec: 0,
    aspect: canvas.width / canvas.height,
    camera: Camera.defaultCamera,
    sun: Light.defaultSunLight,
    postfx: PostFx.defaultPostFx,
    lights: [],
  },
  1,
)

engine.dispose()
```

## Regenerating WASM & bindings

From the repository root:

```sh
silk task --manifest-path lib/gfx/modules/engine/silk.toml sync-wasm
```
