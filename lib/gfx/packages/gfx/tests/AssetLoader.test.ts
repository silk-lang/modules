import { assert, describe, it } from '@effect/vitest'
import { Effect, Exit, Layer } from 'effect'
import { HttpClient, HttpClientError, HttpClientResponse } from 'effect/http'
import * as AssetLoader from '../src/effect/AssetLoader.ts'
import type * as Err from '../src/core/Error.ts'

const extractGfxError = (exit: Exit.Exit<unknown, Err.GfxError>): Err.GfxError | undefined => {
  if (Exit.isSuccess(exit)) return undefined
  const reason = exit.cause.reasons[0]
  return reason?._tag === 'Fail' ? reason.error : undefined
}

const mockHttpLayer = (
  handler: (request: Parameters<Parameters<typeof HttpClient.make>[0]>[0]) => Response,
): Layer.Layer<HttpClient.HttpClient> =>
  Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request) =>
      Effect.succeed(HttpClientResponse.fromWeb(request, handler(request))),
    ),
  )

describe('AssetLoader', () => {
  const payload = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])
  it.layer(
    AssetLoader.layer.pipe(
      Layer.provide(mockHttpLayer(() => new Response(payload, { status: 200 }))),
    ),
  )('HTTP 200', (sub) => {
    sub.effect('loads binary bytes cleanly', () =>
      Effect.gen(function* () {
        const loader = yield* AssetLoader.AssetLoader
        const bytes = yield* loader.loadBytes('https://example.test/gfx-scene.wasm')
        assert.deepStrictEqual(Array.from(bytes), Array.from(payload))
      }),
    )
  })

  it.layer(
    AssetLoader.layer.pipe(
      Layer.provide(mockHttpLayer(() => new Response('Not found', { status: 404 }))),
    ),
  )('HTTP 404', (sub) => {
    sub.effect('maps non-2xx HTTP status into AssetFetchFailed with status code', () =>
      Effect.gen(function* () {
        const loader = yield* AssetLoader.AssetLoader
        const exit = yield* Effect.exit(loader.loadBytes('https://example.test/missing.wasm'))
        const err = extractGfxError(exit)
        assert.isDefined(err)
        assert.strictEqual(err?.reason._tag, 'AssetFetchFailed')
        if (err?.reason._tag === 'AssetFetchFailed') {
          assert.strictEqual(err.reason.status, 404)
          assert.strictEqual(err.reason.url, 'https://example.test/missing.wasm')
        }
      }),
    )
  })

  const failingHttp = Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request) =>
      Effect.fail(
        new HttpClientError.HttpClientError({
          reason: new HttpClientError.TransportError({ request, description: 'offline' }),
        }),
      ),
    ),
  )

  it.layer(AssetLoader.layer.pipe(Layer.provide(failingHttp)))('Transport error', (sub) => {
    sub.effect('maps transport failure into AssetFetchFailed without HTTP status', () =>
      Effect.gen(function* () {
        const loader = yield* AssetLoader.AssetLoader
        const exit = yield* Effect.exit(loader.loadBytes('https://example.test/offline.ttf'))
        const err = extractGfxError(exit)
        assert.isDefined(err)
        assert.strictEqual(err?.reason._tag, 'AssetFetchFailed')
        if (err?.reason._tag === 'AssetFetchFailed') {
          assert.isUndefined(err.reason.status)
        }
      }),
    )
  })
})
