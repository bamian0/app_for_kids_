import { describe, expect, it } from 'vitest'
import { DEFAULT_TARGETS, dayTargets, foodTargets } from './health.ts'
import { decodeAim, decodeDay, decodeFood, decodeLink, decodeOwnFood, decodeShare, decodeTargets, decodeWorkout } from './healthDecode.ts'

const toMs = (v: unknown) => (typeof v === 'number' ? v : null)
const D = dayTargets(DEFAULT_TARGETS)
const F = foodTargets(DEFAULT_TARGETS)
const JUNK: unknown[] = [undefined, null, 0, NaN, Infinity, -5, '', 'x', [], [1], {}, { a: { b: 1 } }, true, () => 1]
const ANA = 'A'.repeat(28)
const BEN = 'B'.repeat(28)

describe('targets', () => {
  it('fill in what is missing or out of range', () => {
    expect(decodeTargets(undefined)).toEqual(DEFAULT_TARGETS)
    expect(decodeTargets({ sugar: 15, kcal: 900, train: 9, water: 'lots', countKcal: false })).toEqual({ ...DEFAULT_TARGETS, sugar: 15, countKcal: false })
  })
})

describe('days', () => {
  it('read what two devices merged, field by field', () => {
    expect(decodeDay('2026-12-24', { water: 750, t: { water: 2500, train: 3 } }, D)).toEqual({ date: '2026-12-24', water: 750, workout: null, rest: false, targets: { water: 2500, train: 3 } })
    expect(decodeDay('2026-12-24', undefined, D)).toEqual({ date: '2026-12-24', water: 0, workout: null, rest: false, targets: D })
  })

  it('keep only ticks of exercises that are there', () => {
    const d = decodeDay('2026-12-24', { workout: { from: 'w', name: 'Push', exercises: [{ id: 'a', name: 'Bench', sets: 3, reps: 8, kg: 80, on: '2026-12-10' }, { id: 'a', name: 'Twice' }, { id: 'b', name: '' }, 7], done: { a: true, zz: true, b: 1 } } }, D)
    expect(d.workout).toEqual({ from: 'w', name: 'Push', exercises: [{ id: 'a', name: 'Bench', sets: 3, reps: 8, kg: 80, on: '2026-12-10' }], done: { a: true } })
  })

  it('know the time before, when it has a day', () => {
    const ex = (last: unknown) => decodeDay('2026-12-24', { workout: { name: 'Push', exercises: [{ id: 'a', name: 'Bench', kg: 80, last }] } }, D).workout?.exercises[0].last
    expect(ex({ sets: 4, reps: 8, kg: 77.5, on: '2026-12-10' })).toEqual({ sets: 4, reps: 8, kg: 77.5, on: '2026-12-10' })
    expect(ex({ kg: 77.5 })).toBeUndefined()
    expect(ex('4 × 8')).toBeUndefined()
  })

  it('treat a tick that outlived its workout as no workout', () => {
    expect(decodeDay('2026-12-24', { workout: { done: { a: true } } }, D).workout).toBeNull()
  })
})

describe('food', () => {
  const entry = { f: 'cola', n: 'Cola', p: '330 ml can', k: 145, s: 34, g: 34, q: 1, at: '14:05' }

  it('sorts by when it was logged and drops what is malformed', () => {
    const f = decodeFood('2026-12-24', { eaten: { b: entry, a: { ...entry, n: 'Tea', s: 0, g: 0 }, c: { ...entry, q: 0 }, d: null, e: { ...entry, n: ' ' } }, t: { sugar: 20, kcal: null } }, F)
    expect(f.eaten.map((e) => e.name)).toEqual(['Tea', 'Cola'])
    expect(f.targets).toEqual({ sugar: 20, kcal: null })
  })

  it('never shows less sugar in all than counts, nor a time that is none', () => {
    const [e] = decodeFood('2026-12-24', { eaten: { a: { ...entry, g: 2, at: '27:99' } } }, F).eaten
    expect(e.total).toBe(34)
    expect(e.at).toBe('')
  })

  it('cuts texts and lists to their size, whoever wrote them', () => {
    const many = Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`k${i}`, { ...entry, n: 'x'.repeat(5000), p: 'y'.repeat(5000) }]))
    const f = decodeFood('2026-12-24', { eaten: many }, F)
    expect(f.eaten).toHaveLength(60)
    expect(f.eaten[0].name).toHaveLength(60)
    expect(f.eaten[0].portion).toHaveLength(40)
  })
})

describe('the rest', () => {
  it('reads your own foods, workouts, goals and links', () => {
    expect(decodeOwnFood('x', { name: ' Bar ', portion: '1 bar', kcal: 210, sugar: 2, total: 1 })).toEqual({ id: 'own-x', name: 'Bar', portion: '1 bar', kcal: 210, sugar: 2, total: 2, own: true })
    expect(decodeWorkout('w', { name: 'Legs', exercises: [{ id: 'a', name: 'Squat' }], createdAt: 5 }, toMs)).toEqual({ id: 'w', name: 'Legs', exercises: [{ id: 'a', name: 'Squat' }], createdAt: 5 })
    expect(decodeWorkout('w', { name: 'Legs', exercises: [] }, toMs)).toBeNull()
    expect(decodeAim('a', { name: 'Run', unit: 'km', from: 2, target: 10, log: { '2026-12-10': 5, '2026-12-01': 4, soon: 9, '2026-12-11': 'far' } }, toMs)?.log).toEqual([{ date: '2026-12-01', value: 4 }, { date: '2026-12-10', value: 5 }])
    expect(decodeLink('l', { spaceId: 's', title: 'Gym', kind: 'train', days: 4, week: null })).toEqual({ id: 'l', spaceId: 's', title: 'Gym', kind: 'train', days: 4, week: null })
    expect(decodeLink('l', { spaceId: 's', title: 'Eat less', kind: 'kcal', days: 4, week: null })).toBeNull()
  })

  it('takes a share only under its own id', () => {
    const d = { owner: ANA, viewer: BEN, level: 'training', pairAt: 10, at: 20 }
    expect(decodeShare(`${ANA}_${BEN}`, d, toMs)).toEqual(d)
    expect(decodeShare(`${BEN}_${ANA}`, d, toMs)).toBeNull()
    expect(decodeShare(`${ANA}_${BEN}`, { ...d, level: 'some' }, toMs)).toBeNull()
    expect(decodeShare(`${ANA}_${BEN}`, { ...d, pairAt: null }, toMs)).toBeNull()
  })

  it('never throws on junk', () => {
    const boom = () => {
      throw new Error('not a time')
    }
    for (const j of JUNK) {
      expect(() => {
        decodeTargets(j)
        decodeDay('2026-12-24', j, D)
        decodeDay('2026-12-24', { water: j, workout: j, rest: j, t: j }, D)
        decodeDay('2026-12-24', { workout: { name: j, exercises: j, done: j } }, D)
        decodeDay('2026-12-24', { workout: { name: 'x', exercises: [{ id: j, name: j }, j], done: j } }, D)
        decodeFood('2026-12-24', j, F)
        decodeFood('2026-12-24', { eaten: j, t: j }, F)
        decodeFood('2026-12-24', { eaten: { a: j }, t: { sugar: j, kcal: j } }, F)
        decodeOwnFood('x', j)
        decodeWorkout('x', { name: 'x', exercises: j, createdAt: j }, boom)
        decodeAim('x', { name: 'x', unit: 'kg', from: j, target: j, log: j }, boom)
        decodeLink('x', j)
        decodeShare('x', j, boom)
      }).not.toThrow()
    }
  })
})
