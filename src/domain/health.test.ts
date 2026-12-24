import { describe, expect, it } from 'vitest'
import {
  DEFAULT_TARGETS,
  addDays,
  aimEntry,
  aimNow,
  aimShare,
  carried,
  dateIdFor,
  dayTargets,
  dayValue,
  daysReached,
  emptyDay,
  emptyFood,
  entryKey,
  foodTargets,
  foodTotals,
  isDateId,
  linkDaysFor,
  linkDue,
  linkId,
  linkMaxDays,
  linkTasks,
  linkWindow,
  lowSugarDays,
  measured,
  mondayOf,
  pushedOut,
  sameTask,
  sharesView,
  startOf,
  sugarSources,
  trained,
  usualFoods,
  weekDates,
} from './health.ts'
import type { Aim, Eaten, Exercise, HealthDay, HealthFood, HealthShare } from './health.ts'
import { weekBounds } from './time.ts'

const T = DEFAULT_TARGETS
const day = (patch: Partial<HealthDay> = {}, date = '2026-12-24'): HealthDay => ({ ...emptyDay(date, dayTargets(T)), ...patch })
let n = 0
const ate = (sugar: number, kcal = 500, patch: Partial<Eaten> = {}): Eaten => ({ key: `k${String(++n).padStart(4, '0')}`, food: 'cola', name: 'Cola', portion: '1', kcal, sugar, total: sugar, qty: 1, at: '12:00', ...patch })
const food = (eaten: Eaten[], date = '2026-12-24', targets = foodTargets(T)): HealthFood => ({ date, eaten, targets })
const workout = (done: number, of: number) => ({
  from: 'w1',
  name: 'Push Day',
  exercises: Array.from({ length: of }, (_, i) => ({ id: `e${i}`, name: `Exercise ${i}` })),
  done: Object.fromEntries(Array.from({ length: done }, (_, i) => [`e${i}`, true])),
})

/** Small and seeded, so a failure repeats. */
function random(seed: number): () => number {
  let s = seed
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

describe('days', () => {
  it('knows a real date from a made-up one', () => {
    for (const ok of ['2026-12-24', '2028-02-29', '2026-01-01']) expect(isDateId(ok)).toBe(true)
    for (const bad of ['2026-02-29', '2026-13-01', '2026-1-1', '2026-04-31', '', null, 20261224, '2026-12-24T00:00']) expect(isDateId(bad)).toBe(false)
  })

  it('is the day on the device, not in UTC', () => {
    const at = Date.parse('2026-12-24T23:30:00Z')
    expect(dateIdFor(at, 'UTC')).toBe('2026-12-24')
    expect(dateIdFor(at, 'Europe/Berlin')).toBe('2026-12-25')
    expect(dateIdFor(at, 'America/Los_Angeles')).toBe('2026-12-24')
  })

  it('counts days and weeks across months, years and clock changes', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
    expect(addDays('2026-03-28', 2)).toBe('2026-03-30')
    expect(mondayOf('2026-12-24')).toBe('2026-12-21')
    expect(mondayOf('2026-12-21')).toBe('2026-12-21')
    expect(mondayOf('2026-12-27')).toBe('2026-12-21')
    expect(weekDates('2026-12-28')).toEqual(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03'])
  })
})

describe('the ring', () => {
  it('has none for a day with nothing logged', () => {
    expect(dayValue(day(), food([]))).toBeNull()
    expect(dayValue(day(), null)).toBeNull()
  })

  it('is full only when every target was met', () => {
    const full = dayValue(day({ water: 2000, workout: workout(5, 5) }), food([ate(12, 1900)]))
    expect(full).toBe(100)
    expect(dayValue(day({ water: 2000, rest: true }), food([ate(20, 1900)]))).toBe(100)
    expect(dayValue(day({ water: 2000, workout: workout(5, 5) }), food([ate(21, 1900)]))).toBe(75)
  })

  it('gives every target an equal share', () => {
    expect(dayValue(day({ water: 1000 }), food([]))).toBe(12.5)
    expect(dayValue(day({ workout: workout(1, 4) }), food([]))).toBe(6.25)
  })

  it('never fills for eating too little, and halves for well over', () => {
    const value = (kcal: number) => dayValue(day({ water: 2000, rest: true }), food([ate(0, kcal)]))!
    expect(value(800)).toBe((100 * (3 + 0.5)) / 4)
    expect(value(1600)).toBe(100)
    expect(value(2100)).toBe(100)
    expect(value(2101)).toBe((100 * 3.5) / 4)
  })

  it('leaves calories out when they are not counted', () => {
    const t = foodTargets({ ...T, countKcal: false })
    expect(t.kcal).toBeNull()
    expect(dayValue(day({ water: 2000, rest: true }), food([ate(4, 100)], '2026-12-24', t))).toBe(100)
  })

  it('is training and water only for a friend who sees no food', () => {
    expect(dayValue(day({ water: 2000 }), null)).toBe(50)
    expect(dayValue(day({ water: 2000, workout: workout(2, 2) }), null)).toBe(100)
  })

  it('stays within 0 and 100 for any day', () => {
    const r = random(7)
    for (let i = 0; i < 3000; i++) {
      const of = 1 + Math.floor(r() * 25)
      const d = day({ water: Math.floor(r() * 20000), workout: r() < 0.5 ? workout(Math.floor(r() * (of + 1)), of) : null, rest: r() < 0.3 })
      const f = food(Array.from({ length: Math.floor(r() * 12) }, () => ate(Math.floor(r() * 60), Math.floor(r() * 1500))), '2026-12-24', r() < 0.5 ? foodTargets(T) : { sugar: 0, kcal: null })
      const v = dayValue(d, r() < 0.2 ? null : f)
      if (v !== null) {
        expect(v).toBeGreaterThanOrEqual(0)
        expect(v).toBeLessThanOrEqual(100)
      }
    }
  })
})

describe('a week of sugar', () => {
  const week = [food([ate(10)], '2026-12-21'), food([ate(30)], '2026-12-22'), food([], '2026-12-23'), food([ate(20)], '2026-12-24'), food([ate(90)], '2026-12-25')]

  it('counts finished days that had something logged, and never today', () => {
    expect(lowSugarDays(week, '2026-12-25')).toEqual({ kept: 2, of: 3 })
    expect(lowSugarDays(week, '2026-12-21')).toEqual({ kept: 0, of: 0 })
  })

  it('judges a day by the limit it had, not by today’s', () => {
    expect(lowSugarDays([food([ate(24)], '2026-12-21', { sugar: 25, kcal: null }), food([ate(24)], '2026-12-22')], '2026-12-24')).toEqual({ kept: 1, of: 2 })
  })

  it('adds up where it came from, biggest first, and leaves out what has none', () => {
    const sources = sugarSources([food([ate(34), ate(12, 90, { food: 'latte', name: 'Vanilla Latte' }), ate(0, 90, { food: 'eggs', name: 'Eggs' })]), food([ate(34)], '2026-12-25')])
    expect(sources).toEqual([
      { food: 'cola', name: 'Cola', grams: 68, times: 2 },
      { food: 'latte', name: 'Vanilla Latte', grams: 12, times: 1 },
    ])
  })

  it('has your usuals by how often, then how recently', () => {
    const e = (id: string) => ate(0, 1, { food: id, name: id })
    const list = usualFoods([food([e('eggs'), e('tea')], '2026-12-22'), food([e('soup')], '2026-12-24'), food([e('eggs')], '2026-12-21')])
    expect(list.map((x) => x.food)).toEqual(['eggs', 'soup', 'tea'])
    expect(usualFoods([food(Array.from({ length: 20 }, (_, i) => e(`f${i}`)))], 5)).toHaveLength(5)
  })

  it('totals what the rows show', () => {
    expect(foodTotals(food([ate(3, 100, { total: 9 }), ate(4, 50)]))).toEqual({ kcal: 150, sugar: 7, total: 13 })
    expect(foodTotals(emptyFood('2026-12-24', foodTargets(T)))).toEqual({ kcal: 0, sugar: 0, total: 0 })
  })
})

describe('training goals', () => {
  const aim = (patch: Partial<Aim> = {}): Aim => ({ id: 'a', name: 'Bench Press', unit: 'kg', from: 60, target: 100, log: [], createdAt: 0, ...patch })

  it('keeps the best, not the last', () => {
    const a = aim({ log: [{ date: '2026-12-01', value: 80 }, { date: '2026-12-08', value: 75 }] })
    expect(aimNow(a)).toBe(80)
    expect(aimShare(a)).toBe(0.5)
    expect(aimShare(aim())).toBe(0)
    expect(aimShare(aim({ log: [{ date: '2026-12-01', value: 120 }] }))).toBe(1)
  })

  it('counts downwards for a target below the start', () => {
    const a = aim({ from: 90, target: 80, log: [{ date: '2026-12-01', value: 85 }, { date: '2026-12-08', value: 88 }] })
    expect(aimNow(a)).toBe(85)
    expect(aimShare(a)).toBe(0.5)
    expect(aimShare(aim({ from: 90, target: 90 }))).toBe(1)
  })

  it('reads the number that goal is about', () => {
    expect(measured({ id: 'e', name: 'Bench Press', sets: 3, reps: 8, kg: 80 }, 'kg')).toBe(80)
    expect(measured({ id: 'e', name: 'Run', km: 5, min: 30 }, 'km')).toBe(5)
    expect(measured({ id: 'e', name: 'Dips', sets: 3, reps: 8 }, 'kg')).toBeNull()
  })

  it('is a training day from the first exercise ticked', () => {
    expect(trained(day())).toBe(false)
    expect(trained(day({ workout: workout(0, 3) }))).toBe(false)
    expect(trained(day({ workout: workout(1, 3) }))).toBe(true)
    // A tick left behind by an exercise that is gone doesn't make one.
    expect(trained(day({ workout: { ...workout(0, 2), done: { gone: true } } }))).toBe(false)
  })
})

describe('a goal’s entry for the day', () => {
  const D = '2026-12-24'
  const aim = (value: number | null, from = 60, target = 100): Aim => ({ id: 'a', name: 'Bench Press', unit: 'kg', from, target, log: value === null ? [] : [{ date: D, value }], createdAt: 0 })

  it('appears with a tick and goes with it', () => {
    expect(aimEntry(aim(null), D, null, 80)).toBe(80)
    expect(aimEntry(aim(80), D, 80, null)).toBeNull()
    expect(aimEntry(aim(null), D, 80, null)).toBeUndefined()
  })

  it('follows corrected numbers, up or down', () => {
    expect(aimEntry(aim(80), D, 80, 82.5)).toBe(82.5)
    expect(aimEntry(aim(80), D, 80, 75)).toBe(75)
    expect(aimEntry(aim(80), D, 80, 80)).toBeUndefined()
  })

  it('keeps a better number that came from elsewhere', () => {
    expect(aimEntry(aim(90), D, null, 80)).toBeUndefined()
    expect(aimEntry(aim(90), D, 80, null)).toBeUndefined()
    expect(aimEntry(aim(90), D, null, 95)).toBe(95)
    // Aiming down: less is better.
    expect(aimEntry(aim(70, 90, 60), D, null, 75)).toBeUndefined()
    expect(aimEntry(aim(70, 90, 60), D, null, 65)).toBe(65)
  })

  it('keeps the latest 400 results: a full one lets its oldest day go', () => {
    const log = Array.from({ length: 400 }, (_, i) => ({ date: addDays(D, i - 400), value: 80 }))
    const full: Aim = { ...aim(null), log }
    expect(pushedOut(full, D)).toBe(addDays(D, -400))
    expect(pushedOut(full, addDays(D, -1))).toBeNull()
    expect(pushedOut({ ...full, log: log.slice(1) }, D)).toBeNull()
  })
})

describe('a workout’s numbers', () => {
  const bench: Exercise = { id: 'e1', name: 'Bench Press', sets: 4, reps: 8, kg: 77.5, on: '2026-12-10' }
  const dips: Exercise = { id: 'e2', name: 'Dips', sets: 3, reps: 12 }
  const saved = { id: 'w1', name: 'Push Day', exercises: [bench, dips] }

  it('start from last time, which stays there to beat', () => {
    expect(startOf(saved, '2026-12-24')).toEqual({
      from: 'w1',
      name: 'Push Day',
      exercises: [
        { id: 'e1', name: 'Bench Press', sets: 4, reps: 8, kg: 77.5, last: { sets: 4, reps: 8, kg: 77.5, on: '2026-12-10' } },
        { id: 'e2', name: 'Dips', sets: 3, reps: 12 },
      ],
      done: {},
    })
    // Filling in an earlier day: what came after isn't "last time".
    expect(startOf(saved, '2026-12-09').exercises[0].last).toBeUndefined()
    expect(startOf(saved, '2026-12-10').exercises[0].last).toBeUndefined()
  })

  it('go back into the saved workout with a tick, and come out again with it', () => {
    const today = { ...startOf(saved, '2026-12-24').exercises[0], kg: 80 }
    const ticked = carried(saved.exercises, today, '2026-12-24', true)!
    expect(ticked).toEqual([{ id: 'e1', name: 'Bench Press', sets: 4, reps: 8, kg: 80, on: '2026-12-24' }, dips])
    expect(carried(ticked, today, '2026-12-24', true)).toBeNull()
    expect(carried(ticked, today, '2026-12-24', false)).toEqual(saved.exercises)
  })

  it('have no “last time” to go back to the first time', () => {
    const first = startOf(saved, '2026-12-24').exercises[1]
    const ticked = carried(saved.exercises, first, '2026-12-24', true)!
    expect(ticked[1]).toEqual({ ...dips, on: '2026-12-24' })
    expect(carried(ticked, first, '2026-12-24', false)).toEqual(saved.exercises)
  })

  it('never overwrite a later day, nor an exercise that is gone', () => {
    expect(carried(saved.exercises, { ...bench, kg: 60 }, '2026-12-08', true)).toBeNull()
    expect(carried(saved.exercises, { ...bench, kg: 60 }, '2026-12-08', false)).toBeNull()
    expect(carried(saved.exercises, { id: 'extra', name: 'Plank', min: 2 }, '2026-12-24', true)).toBeNull()
  })

  it('switch from sets to time without leaving the sets behind', () => {
    expect(carried([dips], { id: 'e2', name: 'Dips', min: 5 }, '2026-12-24', true)).toEqual([{ id: 'e2', name: 'Dips', min: 5, on: '2026-12-24' }])
  })
})

describe('who sees it', () => {
  const share = (owner: string, viewer: string, pairAt: number, level: HealthShare['level'] = 'training'): HealthShare => ({ owner, viewer, level, pairAt, at: 50 })
  const friends = [{ uid: 'bob', at: 10 }, { uid: 'cleo', at: 20 }]

  it('counts approvals of this friendship only, each way on its own', () => {
    expect(sharesView([share('me', 'bob', 10, 'all'), share('cleo', 'me', 20)], friends, 'me')).toEqual({ mine: { bob: 'all' }, theirs: { cleo: 'training' } })
    // Left over from a friendship that ended and began again, or that ended.
    expect(sharesView([share('me', 'bob', 9), share('cleo', 'me', 19), share('me', 'dana', 10), share('dana', 'me', 10)], friends, 'me')).toEqual({ mine: {}, theirs: {} })
  })
})

describe('tasks that tick themselves', () => {
  const tz = 'Europe/Berlin'
  const week = weekBounds('2026-12-21', tz)
  const at = (iso: string) => Date.parse(iso)

  it('finds next week’s task by its title, whatever the case and spaces', () => {
    expect(linkId('space1', ' Gym  4 Times ')).toBe(linkId('space1', 'gym 4 times'))
    expect(linkId('space1', 'Gym')).not.toBe(linkId('space2', 'Gym'))
    expect(linkId('space1', 'Gym')).not.toBe(linkId('space1', 'Gym 2'))
    expect(linkId('space1', 'Պարապել 💪')).toMatch(/^space1_[0-9a-z]+$/)
    const ids = new Set(Array.from({ length: 5000 }, (_, i) => linkId('s', `task ${i}`)))
    expect(ids.size).toBe(5000)
  })

  it('counts from the week’s start to now, and never past the deadline', () => {
    expect(linkWindow(week, at('2026-12-23T12:00:00+01:00'), tz)).toEqual({ from: '2026-12-21', to: '2026-12-23', before: '2026-12-23' })
    // The usual deadline is Friday at midnight: Saturday isn't in it, and Friday is over only then.
    expect(linkWindow(week, at('2026-12-27T12:00:00+01:00'), tz)).toEqual({ from: '2026-12-21', to: '2026-12-25', before: '2026-12-26' })
    expect(linkWindow({ startAt: week.startAt, deadlineAt: at('2026-12-25T18:00:00+01:00') }, at('2026-12-27T12:00:00+01:00'), tz)).toEqual({ from: '2026-12-21', to: '2026-12-25', before: '2026-12-25' })
  })

  it('starts on Monday in a space a few time zones away, either way', () => {
    // Monday 00:00 in Yerevan is still Sunday evening in Berlin; Monday 00:00 in New York is Monday morning there.
    for (const zone of ['Asia/Yerevan', 'America/New_York']) {
      expect(linkWindow(weekBounds('2026-12-21', zone), at('2026-12-23T12:00:00+01:00'), tz).from).toBe('2026-12-21')
    }
  })

  it('stands for tasks with its title, without steps, not crossed out', () => {
    const link = { id: linkId('s1', 'Gym'), spaceId: 's1' }
    const cancel = { cancelled: true, undoes: 0 } as never
    const tasks = [{ id: 'a', title: 'gym ' }, { id: 'b', title: 'Gym', subtasks: [{ id: 'x', title: 'Warm up' }] }, { id: 'c', title: 'Gym', cancel }, { id: 'd', title: 'Gym bag' }, { id: 'e', title: 'Gym', subtasks: [] }]
    expect(linkTasks(tasks, link).map((t) => t.id)).toEqual(['a', 'e'])
    expect(linkTasks(tasks, { ...link, spaceId: 's2' })).toEqual([])
  })

  it('offers only as many days as can count', () => {
    expect(linkMaxDays('train', week, tz)).toBe(5)
    expect(linkMaxDays('water', week, tz)).toBe(5)
    expect(linkMaxDays('sugar', week, tz)).toBe(4)
    expect(linkMaxDays('sugar', weekBounds('2026-12-21', tz, { lock: 1440, reviewOpen: 5760, deadline: 10080 }), tz)).toBe(6)
    expect(linkMaxDays('train', weekBounds('2026-12-21', tz, { lock: 1440, reviewOpen: 5760, deadline: 10080 }), tz)).toBe(7)
  })

  it('counts a day when its target was met, and a sugar day only once it is over', () => {
    const days = ['2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23'].map((date, i) => day({ water: i === 2 ? 1999 : 2000, workout: workout(i % 2, 2) }, date))
    const foods = [food([ate(5)], '2026-12-20'), food([ate(5)], '2026-12-21'), food([], '2026-12-22'), food([ate(5)], '2026-12-23')]
    const window = linkWindow(week, at('2026-12-23T12:00:00+01:00'), tz)
    expect(daysReached('water', days, foods, window)).toBe(2)
    expect(daysReached('train', days, foods, window)).toBe(2)
    // Monday counts; Tuesday had nothing logged; Wednesday isn't over.
    expect(daysReached('sugar', days, foods, window)).toBe(1)
  })

  it('asks for a tick once the days are there, and only for the tasks still open', () => {
    const window = linkWindow(week, at('2026-12-23T12:00:00+01:00'), tz)
    const health = { days: ['2026-12-21', '2026-12-22', '2026-12-23'].map((date) => day({ water: 2000 }, date)), foods: [] }
    const link = { id: linkId('s1', 'Water'), spaceId: 's1', title: 'Water', kind: 'water' as const, days: 3, week: null }
    const tasks = [{ id: 'a', title: 'Water' }, { id: 'b', title: 'water' }, { id: 'c', title: 'Read' }]
    expect(linkDue(link, { tasks, done: {} }, health, window)).toEqual(['a', 'b'])
    expect(linkDue(link, { tasks, done: { a: true, b: false } }, health, window)).toEqual(['b'])
    expect(linkDue(link, { tasks, done: { a: true, b: true } }, health, window)).toEqual([])
    expect(linkDue({ ...link, days: 4 }, { tasks, done: {} }, health, window)).toBeNull()
    expect(linkDue(link, { tasks: [tasks[2]], done: {} }, health, window)).toBeNull()
  })

  it('starts with the days the title says', () => {
    const said: [string, number][] = [['Gym 4 times', 4], ['3x run', 3], ['Run 3 × 5 km', 3], ['5 days without sugar', 4], ['Drink 2 L', 3], ['Gym', 3], ['Walk 10 times', 3], ['Swim 2 timeless laps', 3]]
    for (const [title, days] of said) expect(linkDaysFor(title, 3, 4), title).toBe(days)
    expect(linkDaysFor('Gym', 3, 0)).toBe(1)
  })

  it('knows a corrected title from another task', () => {
    for (const [a, b] of [['Gym 4 time', 'Gym 4 times'], ['Traning', 'Training'], ['drink water', 'Water every day'], ['Պարապել', 'պարապել 4 անգամ']]) expect(sameTask(a, b), `${a} → ${b}`).toBe(true)
    for (const [a, b] of [['Gym 4 times', 'Read a book'], ['Gym 4 times', 'Read 4 pages'], ['Gym', '']]) expect(sameTask(a, b), `${a} → ${b}`).toBe(false)
  })
})

describe('entry keys', () => {
  it('sort by when they were logged and rarely meet', () => {
    const t = Date.parse('2026-12-24T12:00:00Z')
    expect(entryKey(t, 0) < entryKey(t + 1, 0)).toBe(true)
    expect(entryKey(t, 0.999999)).toHaveLength(entryKey(t, 0).length)
    expect(entryKey(t, 0.1)).not.toBe(entryKey(t, 0.9))
  })
})
