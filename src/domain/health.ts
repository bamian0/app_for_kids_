// Health (SPEC §13.3): a day of water, food and training, the week around it, and what may tick a task. Pure.
import { DateTime } from 'luxon'
import type { UID, WeekId } from './types.ts'

/** A day on the device's own calendar, 'YYYY-MM-DD'. */
export type DateId = string

export interface HealthTargets {
  /** Water a day and one glass of it, in ml. */
  water: number
  glass: number
  /** Counted sugar a day, in g. */
  sugar: number
  kcal: number
  countKcal: boolean
  /** Training days a week. */
  train: number
}

/** Where everyone starts. The sugar limit is the owner's (SPEC §13.7): five cubes, under the WHO's 25 g. */
export const DEFAULT_TARGETS: HealthTargets = Object.freeze({ water: 2000, glass: 250, sugar: 20, kcal: 2000, countKcal: true, train: 4 })

/** Lowest calorie target the app takes: below it is one for a doctor. */
export const MIN_KCAL = 1200
/** One sugar cube, about a teaspoon. */
export const CUBE_G = 4
/** A food with this much counted sugar or more is offered a swap. */
export const SWEET_G = 8

export const MAX_EATEN = 60
export const MAX_EXERCISES = 25
export const MAX_WORKOUTS = 20
export const MAX_AIM_LOG = 400
export const MAX_FOODS = 200
export const MAX_WATER = 20_000

export interface Eaten {
  key: string
  food: string
  name: string
  portion: string
  /** For the amount eaten, whole numbers: what a row shows is what the day adds up. */
  kcal: number
  sugar: number
  total: number
  qty: number
  /** 'HH:MM' on the device it was logged with. */
  at: string
}

export interface Exercise {
  id: string
  name: string
  sets?: number
  reps?: number
  kg?: number
  min?: number
  km?: number
  /** In a saved workout: the day these numbers were done. */
  on?: DateId
}

export interface DayWorkout {
  from: string | null
  name: string
  exercises: Exercise[]
  done: Record<string, boolean>
}

export interface HealthDay {
  date: DateId
  water: number
  workout: DayWorkout | null
  rest: boolean
  targets: { water: number; train: number }
}

export interface HealthFood {
  date: DateId
  eaten: Eaten[]
  targets: { sugar: number; kcal: number | null }
}

export interface Workout {
  id: string
  name: string
  exercises: Exercise[]
  createdAt: number
}

export interface Aim {
  id: string
  name: string
  unit: 'kg' | 'km'
  from: number
  target: number
  /** One value a day, oldest first. */
  log: { date: DateId; value: number }[]
  createdAt: number
}

export type LinkKind = 'train' | 'water' | 'sugar'

/** "Ticks itself from health": the tasks with this title in this space (SPEC §13.8). */
export interface HealthLink {
  id: string
  spaceId: string
  title: string
  kind: LinkKind
  days: number
  /** The last week it ticked: once a week, then the tick is yours. */
  week: WeekId | null
}

export type ShareLevel = 'training' | 'all'

export interface HealthShare {
  owner: UID
  viewer: UID
  level: ShareLevel
  /** The friendship it belongs to: that pair's `at`. */
  pairAt: number
  at: number
}

// ---------- Days ----------

const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/

export function isDateId(v: unknown): v is DateId {
  if (typeof v !== 'string' || !DATE.test(v)) return false
  const [y, m, d] = v.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).getUTCDate() === d
}

/** The day `ms` falls on in `tz`. */
export function dateIdFor(ms: number, tz: string): DateId {
  const dt = DateTime.fromMillis(ms, { zone: tz })
  if (!dt.isValid) throw new RangeError(`Invalid time ${ms} in zone ${tz}`)
  return dt.toFormat('yyyy-MM-dd')
}

export function addDays(date: DateId, n: number): DateId {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

/** The Monday of the week `date` is in. */
export function mondayOf(date: DateId): DateId {
  const [y, m, d] = date.split('-').map(Number)
  return addDays(date, -((new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7))
}

/** Monday to Sunday. */
export function weekDates(monday: DateId): DateId[] {
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i))
}

export function dayTargets(t: HealthTargets): HealthDay['targets'] {
  return { water: t.water, train: t.train }
}

export function foodTargets(t: HealthTargets): HealthFood['targets'] {
  return { sugar: t.sugar, kcal: t.countKcal ? t.kcal : null }
}

export function emptyDay(date: DateId, targets: HealthDay['targets']): HealthDay {
  return { date, water: 0, workout: null, rest: false, targets }
}

export function emptyFood(date: DateId, targets: HealthFood['targets']): HealthFood {
  return { date, eaten: [], targets }
}

// ---------- A day ----------

export function foodTotals(food: HealthFood): { kcal: number; sugar: number; total: number } {
  const sum = { kcal: 0, sugar: 0, total: 0 }
  for (const e of food.eaten) {
    sum.kcal += e.kcal
    sum.sugar += e.sugar
    sum.total += e.total
  }
  return sum
}

export function doneCount(workout: DayWorkout): number {
  return workout.exercises.filter((e) => workout.done[e.id]).length
}

/** A training day: at least one exercise ticked. */
export function trained(day: HealthDay): boolean {
  return !!day.workout && doneCount(day.workout) > 0
}

export function waterMet(day: HealthDay): boolean {
  return day.targets.water > 0 && day.water >= day.targets.water
}

export function sugarKept(food: HealthFood): boolean {
  return food.eaten.length > 0 && foodTotals(food).sugar <= food.targets.sugar
}

/** Full from 80% to 105% of the target and in proportion below; half above. Eating too little never fills it. */
function kcalShare(kcal: number, target: number): number {
  const r = kcal / target
  return r > 1.05 ? 0.5 : r >= 0.8 ? 1 : r / 0.8
}

/**
 * How full a day's ring is, 0 to 100: every target has an equal share. Null when nothing was logged. `food` is null
 * for a friend who is shown training and water only: the ring is then those two.
 */
export function dayValue(day: HealthDay, food: HealthFood | null): number | null {
  if (day.water === 0 && !day.workout && !day.rest && !food?.eaten.length) return null
  const parts = [Math.min(1, day.water / day.targets.water), day.workout ? doneCount(day.workout) / day.workout.exercises.length : day.rest ? 1 : 0]
  if (food) {
    parts.push(sugarKept(food) ? 1 : 0)
    if (food.targets.kcal !== null) parts.push(food.eaten.length > 0 ? kcalShare(foodTotals(food).kcal, food.targets.kcal) : 0)
  }
  return (100 * parts.reduce((a, b) => a + b, 0)) / parts.length
}

// ---------- A week of sugar ----------

/** Finished days with something logged: how many there were, and how many kept their limit. Today isn't over yet. */
export function lowSugarDays(foods: HealthFood[], today: DateId): { kept: number; of: number } {
  const over = foods.filter((f) => f.date < today && f.eaten.length > 0)
  return { kept: over.filter(sugarKept).length, of: over.length }
}

export interface SugarSource {
  food: string
  name: string
  grams: number
  times: number
}

/** Where the counted sugar came from, the biggest first. */
export function sugarSources(foods: HealthFood[]): SugarSource[] {
  const by = new Map<string, SugarSource>()
  for (const day of foods) {
    for (const e of day.eaten) {
      if (e.sugar <= 0) continue
      const s = by.get(e.food) ?? { food: e.food, name: e.name, grams: 0, times: 0 }
      by.set(e.food, { ...s, grams: s.grams + e.sugar, times: s.times + 1 })
    }
  }
  return [...by.values()].sort((a, b) => b.grams - a.grams || a.name.localeCompare(b.name))
}

/** What you log most, for one-tap logging: by how often, then by how recently. Food ids. */
export function usualFoods(foods: HealthFood[], max = 8): Eaten[] {
  const by = new Map<string, { last: Eaten; date: DateId; times: number }>()
  for (const day of [...foods].sort((a, b) => a.date.localeCompare(b.date))) {
    for (const e of day.eaten) by.set(e.food, { last: e, date: day.date, times: (by.get(e.food)?.times ?? 0) + 1 })
  }
  return [...by.values()]
    .sort((a, b) => b.times - a.times || b.date.localeCompare(a.date) || b.last.key.localeCompare(a.last.key))
    .slice(0, max)
    .map((x) => x.last)
}

// ---------- Training goals ----------

/** What an exercise's numbers say about a goal in `unit`. */
export function measured(e: Exercise, unit: Aim['unit']): number | null {
  const v = unit === 'kg' ? e.kg : e.km
  return typeof v === 'number' && v > 0 ? v : null
}

/** The best so far. A target below the start (a lighter time, a lower number) counts downwards. */
export function aimNow(aim: Aim): number {
  const values = [aim.from, ...aim.log.map((l) => l.value)]
  return aim.target >= aim.from ? Math.max(...values) : Math.min(...values)
}

/** 0 to 1 of the way from the start to the target. */
export function aimShare(aim: Aim): number {
  const way = aim.target - aim.from
  if (way === 0) return 1
  return Math.min(1, Math.max(0, (aimNow(aim) - aim.from) / way))
}

/** The exercises a goal belongs to have its name, whatever the case. */
export function sameName(a: string, b: string): boolean {
  return plain(a) === plain(b)
}

// ---------- Tasks that tick themselves ----------

function plain(text: string): string {
  return text.trim().replace(/\s+/g, ' ').toLowerCase()
}

/** A small, stable hash (cyrb53) in base 36, so a title of any length and alphabet fits an id. */
function hash(text: string): string {
  let a = 0xdeadbeef
  let b = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    a = Math.imul(a ^ c, 2654435761)
    b = Math.imul(b ^ c, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36)
}

/** The link's doc id: the space and the task's title, so next week's task with the same title is linked by itself. */
export function linkId(spaceId: string, title: string): string {
  return `${spaceId}_${hash(plain(title))}`
}

/** The days a link may count: from the week's start to now, at most to its deadline. `before`: finished days only. */
export function linkWindow(week: { startAt: number; deadlineAt: number }, nowMs: number, tz: string): { from: DateId; to: DateId; before: DateId } {
  const end = Math.min(nowMs, week.deadlineAt)
  return { from: dateIdFor(week.startAt, tz), to: dateIdFor(end === week.deadlineAt ? end - 1 : end, tz), before: dateIdFor(end, tz) }
}

/** How many days of the week `kind` can reach its target on: a sugar day counts once it's over, before the deadline. */
export function linkMaxDays(kind: LinkKind, week: { startAt: number; deadlineAt: number }, tz: string): number {
  const { from, to } = linkWindow(week, week.deadlineAt, tz)
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1
  return Math.max(0, Math.min(7, kind === 'sugar' ? days - 1 : days))
}

/** The days in the window on which `kind`'s target was met. */
export function daysReached(kind: LinkKind, days: HealthDay[], foods: HealthFood[], window: { from: DateId; to: DateId; before: DateId }): number {
  if (kind === 'sugar') return foods.filter((f) => f.date >= window.from && f.date < window.before && sugarKept(f)).length
  return days.filter((d) => d.date >= window.from && d.date <= window.to && (kind === 'train' ? trained(d) : waterMet(d))).length
}

// ---------- Writing ----------

const TWO = 36 ** 2

/** When it was logged plus two random characters: unique across your devices, and it sorts by time. */
export function entryKey(ms: number, random: number): string {
  return ms.toString(36) + Math.floor(random * TWO).toString(36).padStart(2, '0')
}

export function shareId(owner: UID, viewer: UID): string {
  return `${owner}_${viewer}`
}
