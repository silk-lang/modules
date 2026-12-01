import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pairedEstimate } from './browser-compile.mjs'

test('the one-sided paired t bound uses log-ratios, with each pair as a replication', () => {
  const pairs = [1, 2, 3, 4, 5].map((baseline, i) => ({ baseline, candidate: baseline * Math.exp((i - 2) / 10) }))
  const { ratio, upper95, lower025, upper975 } = pairedEstimate(pairs)
  assert.ok(Math.abs(ratio - 1) < 1e-12)
  assert.ok(Math.abs(upper95 - Math.exp(2.131846786 * Math.sqrt(0.025 / 5))) < 1e-6)
  assert.ok(Math.abs(lower025 * upper975 - 1) < 1e-12)
  assert.ok(upper975 > upper95)
  assert.throws(() => pairedEstimate(pairs.slice(1)), /5 to 15/)
  assert.throws(() => pairedEstimate([...pairs.slice(1), { baseline: 0, candidate: 1 }]), /invalid/)
})
