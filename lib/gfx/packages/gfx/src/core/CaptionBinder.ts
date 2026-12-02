/** Timed caption cue in seconds. */
export interface CaptionCue {
  readonly id: string
  readonly startSec: number
  readonly endSec: number
  readonly text: string
}

/** Evaluated state of a caption timeline at a single timestamp. */
export interface CaptionSnapshot {
  readonly activeIndex: number
  readonly activeId: string | undefined
  readonly text: string
  readonly progress: number
  readonly visible: boolean
}

export interface CaptionBinder {
  readonly sample: (timeSec: number) => CaptionSnapshot
  readonly cueAt: (timeSec: number) => CaptionCue | undefined
  readonly setCues: (cues: readonly CaptionCue[]) => void
  readonly cues: () => readonly CaptionCue[]
}

const clamp01 = (v: number): number => (v <= 0 ? 0 : v >= 1 ? 1 : v)

const emptySnapshot: CaptionSnapshot = {
  activeIndex: -1,
  activeId: undefined,
  text: '',
  progress: 0,
  visible: false,
}

/** Samples sorted caption cues at `timeSec` (`[startSec, endSec)`). */
export const sampleCaption = (cues: readonly CaptionCue[], timeSec: number): CaptionSnapshot => {
  if (!Number.isFinite(timeSec) || cues.length === 0) return emptySnapshot
  for (let i = 0; i < cues.length; i++) {
    const cue = cues[i]
    if (cue === undefined || cue.endSec <= cue.startSec) continue
    if (timeSec >= cue.startSec && timeSec < cue.endSec) {
      const span = cue.endSec - cue.startSec
      return {
        activeIndex: i,
        activeId: cue.id,
        text: cue.text,
        progress: clamp01((timeSec - cue.startSec) / span),
        visible: true,
      }
    }
  }
  return emptySnapshot
}

/** Creates a mutable timeline controller binding cue ranges to live text and progress. */
export const createCaptionBinder = (initialCues: readonly CaptionCue[] = []): CaptionBinder => {
  let list: readonly CaptionCue[] = initialCues.slice()
  const sample = (timeSec: number): CaptionSnapshot => sampleCaption(list, timeSec)
  return {
    sample,
    cueAt: (timeSec) => {
      const snap = sample(timeSec)
      return snap.activeIndex >= 0 ? list[snap.activeIndex] : undefined
    },
    setCues: (cues) => {
      list = cues.slice()
    },
    cues: () => list,
  }
}
