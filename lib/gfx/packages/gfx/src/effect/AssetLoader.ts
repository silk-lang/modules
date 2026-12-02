import { Context, Effect, Layer } from 'effect'
import { FetchHttpClient, HttpClient } from 'effect/http'
import * as Err from '../core/Error.ts'

export interface AssetLoaderService {
  readonly loadBytes: (url: string) => Effect.Effect<Uint8Array, Err.GfxError>
  readonly loadSvg: (url: string) => Effect.Effect<string, Err.GfxError>
  readonly loadFont: (url: string) => Effect.Effect<Uint8Array, Err.GfxError>
}

export class AssetLoader extends Context.Service<AssetLoader, AssetLoaderService>()(
  '@silkui/gfx/AssetLoader',
) {}

const toAssetFetchError = (url: string, status: number | undefined, cause: unknown): Err.GfxError =>
  Err.gfxError(
    new Err.AssetFetchFailed({
      url,
      ...(status === undefined ? {} : { status }),
      cause,
    }),
  )

const utf8Decoder = new TextDecoder('utf-8')

const isValidFontHeader = (bytes: Uint8Array): boolean => {
  if (bytes.byteLength < 12) return false
  const tag =
    ((bytes[0]! << 24) | (bytes[1]! << 16) | (bytes[2]! << 8) | bytes[3]!) >>> 0
  return (
    tag === 0x00010000 || // TrueType sfnt
    tag === 0x4f54544f || // OTTO (OpenType CFF)
    tag === 0x74727565 || // true (Apple TrueType)
    tag === 0x74746366 || // ttcf (TrueType Collection)
    tag === 0x774f4646 || // wOFF
    tag === 0x774f4632 // wOF2
  )
}

const isLikelySvg = (markup: string): boolean => {
  const lower = markup.trimStart().toLowerCase()
  return lower.length > 0 && lower.includes('<svg')
}

const wrapLoaders = (
  loadBytes: (url: string) => Effect.Effect<Uint8Array, Err.GfxError>,
): AssetLoaderService => ({
  loadBytes,
  loadSvg: (url) =>
    Effect.flatMap(loadBytes(url), (bytes) => {
      const markup = utf8Decoder.decode(bytes)
      return isLikelySvg(markup)
        ? Effect.succeed(markup)
        : Effect.fail(
            Err.gfxError(
              new Err.InvalidSvg({ detail: `Asset at ${url} does not contain valid SVG markup` }),
            ),
          )
    }),
  loadFont: (url) =>
    Effect.flatMap(loadBytes(url), (bytes) =>
      isValidFontHeader(bytes)
        ? Effect.succeed(bytes)
        : Effect.fail(
            Err.gfxError(
              new Err.FontInvalid({ detail: `Asset at ${url} does not have a valid font header` }),
            ),
          ),
    ),
})

export const make = Effect.gen(function* () {
  const client = (yield* HttpClient.HttpClient).pipe(HttpClient.filterStatusOk)

  const loadBytes: AssetLoaderService['loadBytes'] = Effect.fnUntraced(function* (url: string) {
    const response = yield* client
      .get(url)
      .pipe(Effect.mapError((err) => toAssetFetchError(url, err.response?.status, err)))
    const buffer = yield* response.arrayBuffer.pipe(
      Effect.mapError((err) => toAssetFetchError(url, err.response?.status, err)),
    )
    return new Uint8Array(buffer)
  })

  return wrapLoaders(loadBytes)
})

export const layer: Layer.Layer<AssetLoader, never, HttpClient.HttpClient> = Layer.effect(
  AssetLoader,
  make,
)

export const layerNoDeps: Layer.Layer<AssetLoader> = layer.pipe(
  Layer.provide(FetchHttpClient.layer),
)

export const layerMemory = (
  entries: Readonly<Record<string, Uint8Array>>,
): Layer.Layer<AssetLoader> =>
  Layer.succeed(
    AssetLoader,
    wrapLoaders((url) => {
      const hit = Object.hasOwn(entries, url) ? entries[url] : undefined
      return hit === undefined
        ? Effect.fail(toAssetFetchError(url, 404, new Error(`Missing memory asset: ${url}`)))
        : Effect.succeed(hit)
    }),
  )
