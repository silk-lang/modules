import { Context, Effect, Layer } from 'effect'
import { FetchHttpClient, HttpClient } from 'effect/http'
import * as Err from '../core/Error.ts'

export interface AssetLoaderService {
  readonly loadBytes: (url: string) => Effect.Effect<Uint8Array, Err.GfxError>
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

  return { loadBytes } satisfies AssetLoaderService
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
  Layer.succeed(AssetLoader, {
    loadBytes: (url) => {
      const hit = Object.hasOwn(entries, url) ? entries[url] : undefined
      return hit === undefined
        ? Effect.fail(toAssetFetchError(url, 404, new Error(`Missing memory asset: ${url}`)))
        : Effect.succeed(hit)
    },
  })
