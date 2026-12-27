// The pre-deals oracle sweep (SPEC §12.15), zones 7–8 of 8: see scripts/reminders-deals-sweep.ts (split over four
// files so they run in parallel).
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { memoizeFormatToParts } from './reminders-deals-sweep-memo.ts'
import { sweepOctober, SWEEP_ZONES } from './reminders-deals-sweep.ts'

// A speed-up only: the oracle and the planner both use these pure time functions, memoized.
vi.mock(import('../src/domain/time.ts'), async (importOriginal) => (await import('./reminders-deals-sweep-memo.ts')).memoTime(await importOriginal()))

let restore = () => {}
beforeAll(() => {
  restore = memoizeFormatToParts()
})
afterAll(() => restore())

const zones = SWEEP_ZONES.slice(6, 8)

it(`decides what the pre-deals planner decided, every hour of October 2026: ${zones.join(', ')}`, () => {
  const { mismatches, checks, decided, dealEntries, early } = sweepOctober(zones)
  expect(mismatches.slice(0, 5)).toEqual([])
  expect(checks).toBe(zones.length * (744 * 3 + 186 * 3))
  expect(decided).toBeGreaterThan(500)
  expect(dealEntries).toBeGreaterThan(0)
  // The evening nudges' new hours (09:00 on), left out of the comparison above, were really there.
  expect(early).toBeGreaterThan(0)
}, 180_000)
