import { describe, expect, it } from 'vitest'
import { FOODS, FOOD_BY_ID } from '../../data/foods.ts'
import { DEFAULT_TARGETS, dayTargets, emptyDay } from '../../domain/health.ts'
import type { HealthDay } from '../../domain/health.ts'
import { aimLine, amountText, clockText, cubesText, dayLine, dayName, dayTitle, eatenLine, foodLine, litres, lowDaysLine, numbersLine, parseNumber, portionSize, qtyText, seenBy, shortDate, sugarLine, waterLine, weekTitle, weekdayLetter } from './copy.ts'

const TODAY = '2026-12-24'
const day = (patch: Partial<HealthDay> = {}): HealthDay => ({ ...emptyDay(TODAY, dayTargets(DEFAULT_TARGETS)), ...patch })
const workout = (done: number, of = 5) => ({
  from: null,
  name: 'Push Day',
  exercises: Array.from({ length: of }, (_, i) => ({ id: `e${i}`, name: 'x' })),
  done: Object.fromEntries(Array.from({ length: done }, (_, i) => [`e${i}`, true])),
})

describe('days and times', () => {
  it('names a day, a week and its days', () => {
    expect(dayTitle(TODAY, TODAY)).toBe('Today, December 24')
    expect(dayTitle('2026-12-23', TODAY)).toBe('Yesterday, December 23')
    expect(dayTitle('2026-12-21', TODAY)).toBe('Monday, December 21')
    expect(dayName('2026-12-31', '2027-01-01')).toBe('Yesterday')
    expect([weekTitle('2026-12-21', TODAY), weekTitle('2026-12-14', TODAY), weekTitle('2026-12-07', TODAY), weekTitle('2026-11-30', TODAY)]).toEqual(['This Week', 'Last Week', 'Dec 7 – 13', 'Nov 30 – Dec 6'])
    expect(weekTitle('2026-12-28', '2027-01-03')).toBe('This Week')
    expect(['2026-12-21', '2026-12-24', '2026-12-27'].map(weekdayLetter)).toEqual(['M', 'T', 'S'])
    expect(shortDate('2026-12-10', TODAY)).toBe('Dec 10')
    expect(shortDate('2025-12-10', TODAY)).toBe('Dec 10, 2025')
  })

  it('writes the time of day the way the device does', () => {
    expect(['00:05', '09:30', '12:00', '14:05'].map((t) => clockText(t, 'h12'))).toEqual(['12:05 AM', '9:30 AM', '12:00 PM', '2:05 PM'])
    expect(['00:05', '09:30', '14:05'].map((t) => clockText(t, 'h23'))).toEqual(['0:05', '9:30', '14:05'])
    expect(clockText('', 'h12')).toBe('')
  })
})

it('reads a typed number with a point or a comma', () => {
  expect(['12', ' 7,5 ', '7.', '.5', '62.25'].map(parseNumber)).toEqual([12, 7.5, 7, 0.5, 62.25])
  for (const bad of ['', '-3', '1.2.3', '1,000.5', '12kg', '1e3', '.']) expect(parseNumber(bad), bad).toBeNull()
})

describe('sugar and food', () => {
  it('says what is left, and over the limit just how much', () => {
    expect(sugarLine(0, 20, true)).toBe('20 g left, 5 cubes')
    expect(sugarLine(12, 20, true)).toBe('8 g left, 2 cubes')
    expect(sugarLine(17, 20, true)).toBe('3 g left, 1 cube')
    expect(sugarLine(19, 20, true)).toBe('1 g left')
    expect(sugarLine(20, 20, true)).toBe('That’s your 20 g for today')
    expect(sugarLine(28, 20, true)).toBe('8 g over. Tomorrow starts at zero.')
    expect([sugarLine(12, 20, false), sugarLine(20, 20, false), sugarLine(28, 20, false)]).toEqual(['8 g under 20', 'Exactly 20 g', '8 g over 20'])
    expect([cubesText(1), cubesText(4), cubesText(34)]).toEqual(['under 1 sugar cube', '1 sugar cube', '9 sugar cubes'])
  })

  it('counts only days that are over, and never scolds', () => {
    expect(lowDaysLine({ kept: 0, of: 0 }, true)).toBeNull()
    expect(lowDaysLine({ kept: 0, of: 3 }, true)).toBeNull()
    expect(lowDaysLine({ kept: 3, of: 4 }, true)).toBe('3 of 4 days this week stayed under your limit.')
    expect(lowDaysLine({ kept: 7, of: 7 }, false)).toBe('All 7 days that week stayed under your limit.')
  })

  it('shows amounts and what counts of the sugar', () => {
    expect([0.5, 1, 1.5, 2, 2.25, 10].map(qtyText)).toEqual(['½', '1', '1½', '2', '2¼', '10'])
    expect(amountText(1, '330 ml can')).toBe('330 ml can')
    expect(amountText(0.5, '330 ml can')).toBe('½ × 330 ml can')
    expect(amountText(155 / 120, '1 breast, 120 g')).toBe('155 g')
    expect(amountText(1.3, '2 eggs')).toBe('1.3 × 2 eggs')
    expect([portionSize('1 cup, 240 ml'), portionSize('100 g'), portionSize('2 eggs'), portionSize('0 g')]).toEqual([{ amount: 240, unit: 'ml' }, { amount: 100, unit: 'g' }, null, null])
    const by = (id: string) => FOOD_BY_ID.get(id)!
    expect([foodLine(by('cola'), true), foodLine(by('cola'), false)]).toEqual(['330 ml can · 145 kcal', '330 ml can'])
    expect([eatenLine(by('cola'), 2, true), eatenLine(by('cola'), 0.5, false)]).toEqual(['290 kcal · 69 g sugar', '17 g sugar'])
    expect([eatenLine(by('banana'), 1, false), eatenLine(by('eggs'), 1, false)]).toEqual(['Natural sugar', 'No sugar'])
  })

  // About what a row holds beside its sugar and its + on a 375 pt phone, at 15 pt; the screenshots check the pixels.
  it('keeps every food on one line', () => {
    expect(FOODS.map((f) => foodLine(f, true)).filter((l) => l.length > 30)).toEqual([])
  })
})

describe('water and training', () => {
  it('counts glasses down', () => {
    expect(waterLine(day(), 250, true)).toBe('8 glasses to go')
    expect(waterLine(day({ water: 1750 }), 250, true)).toBe('One glass to go')
    expect(waterLine(day({ water: 1800 }), 250, true)).toBe('One glass to go')
    expect(waterLine(day({ water: 2000 }), 250, true)).toBe('That’s your water for today')
    expect(waterLine(day({ water: 1750 }), 250, false)).toBe('0.25 L short')
    expect(litres(1250)).toBe('1.25')
  })

  it('writes an exercise’s numbers', () => {
    expect(numbersLine({ sets: 4, reps: 8, kg: 77.5 })).toBe('4 × 8 · 77.5 kg')
    expect(numbersLine({ sets: 3, reps: 10, kg: 0 })).toBe('3 × 10')
    expect(numbersLine({ min: 28, km: 5 })).toBe('5 km · 28 min')
    expect(numbersLine({ sets: 3, min: 1 })).toBe('3 × 1 min')
    expect(numbersLine({ sets: 3, min: 1, kg: 10 })).toBe('3 × 1 min · 10 kg')
    expect(numbersLine({ sets: 1 })).toBe('1 set')
    expect(numbersLine({})).toBe('')
  })

  it('says how far a goal is, up or down', () => {
    const aim = { id: 'a', name: 'Squat', unit: 'kg' as const, from: 60, target: 100, log: [{ date: '2026-12-22', value: 85 }], createdAt: 1 }
    expect(aimLine(aim, TODAY)).toBe('15 kg to go · last Dec 22')
    expect(aimLine({ ...aim, log: [...aim.log, { date: '2026-12-23', value: 100 }] }, TODAY)).toBe('You’re there · last yesterday')
    expect(aimLine({ ...aim, name: 'Body Weight', from: 82, target: 78, log: [] }, TODAY)).toBe('4 kg to go')
  })

  it('sums up a friend’s day', () => {
    expect(dayLine(day({ workout: workout(3) }), true)).toBe('Push Day, 3 of 5')
    expect(dayLine(day({ workout: workout(5) }), true)).toBe('Push Day, all done')
    expect(dayLine(day({ workout: workout(0), water: 500 }), false)).toBe('Push Day planned')
    expect(dayLine(day({ rest: true }), false)).toBe('Rest day')
    expect(dayLine(day({ water: 1500 }), false)).toBe('1.5 L of water')
    expect([dayLine(day(), true), dayLine(day(), false)]).toEqual(['Food logged', 'Nothing logged yet'])
  })
})

it('says who sees it', () => {
  expect([[], ['Ana'], ['Ana', 'Ben'], ['Ana', 'Ben', 'Cleo']].map(seenBy)).toEqual(['Only you see this.', 'Shared with Ana', 'Shared with Ana and Ben', 'Shared with Ana and 2 more'])
})
