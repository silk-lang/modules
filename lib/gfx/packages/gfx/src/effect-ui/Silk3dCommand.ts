import { Command, Component } from '@effect/ui'
import type * as Err from '../core/Error.ts'
import { Effect, Redacted, Schema } from 'effect'
import * as Silk3d from './Silk3d.ts'

export type CommandOutcome =
  | { readonly ok: true }
  | { readonly ok: false; readonly error: Err.GfxError }

const toOutcome = (effect: Effect.Effect<void, Err.GfxError>): Effect.Effect<CommandOutcome> =>
  effect.pipe(
    Effect.match({
      onSuccess: (): CommandOutcome => ({ ok: true }),
      onFailure: (error): CommandOutcome => ({ ok: false, error }),
    }),
  )

export const LoadFontBytes = Command.make(
  'Silk3dCommand.loadFontBytes',
  {
    args: {
      bytes: Schema.Redacted(Schema.Uint8Array),
    },
  },
  ({ bytes }) => Silk3d.Host.use((host) => toOutcome(host.loadFontBytes(Redacted.value(bytes)))),
)

export const LoadFontUrl = Command.make(
  'Silk3dCommand.loadFontUrl',
  {
    args: {
      url: Schema.String,
    },
  },
  ({ url }) => Silk3d.Host.use((host) => toOutcome(host.loadFontUrl(url))),
)

export const ResizeViewport = Command.make(
  'Silk3dCommand.resizeViewport',
  {
    args: {
      width: Schema.Finite,
      height: Schema.Finite,
    },
  },
  ({ width, height }) => Silk3d.Host.use((host) => toOutcome(host.resizeViewport(width, height))),
)

export const RequestRender = Command.make('Silk3dCommand.requestRender', {}, () =>
  Silk3d.Host.useSync((host) => {
    host.requestRender()
    return Component.noop
  }),
)
