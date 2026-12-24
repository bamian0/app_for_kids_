// Health (SPEC §13.3): a day of water, food and training, the week around it, and what may tick a task. Pure.
import { DateTime } from 'luxon'
import { isCancelled } from './cancel.ts'
import type { Task, UID, WeekId } from './types.ts'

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

export interface Numbers {
  sets?: number
  reps?: number
  kg?: number
  min?: number
  km?: number
}

export interface Exercise extends Numbers {
  id: string
  name: string
  /** In a saved workout: the day these numbers were done. */
  on?: DateId
  /** In a day: the numbers of the time before, copied when the workout was started. */
  last?: Numbers & { on: DateId }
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

// ---------- A workout and its numbers ----------

const NUMBERS = ['sets', 'reps', 'kg', 'min', 'km'] as const

/** Only the numbers, and only those that are set. */
export function numbersOf(e: Numbers): Numbers {
  const n: Numbers = {}
  for (const key of NUMBERS) if (e[key] !== undefined) n[key] = e[key]
  return n
}

/** A saved workout as `date` starts it: the numbers of last time to beat, nothing ticked. */
export function startOf(workout: Pick<Workout, 'id' | 'name' | 'exercises'>, date: DateId): DayWorkout {
  return {
    from: workout.id,
    name: workout.name,
    exercises: workout.exercises.map((e) => ({
      id: e.id,
      name: e.name,
      ...numbersOf(e),
      ...(e.on !== undefined && e.on < date ? { last: { ...numbersOf(e), on: e.on } } : {}),
    })),
    done: {},
  }
}

/**
 * A saved workout's exercises once `e` was ticked on `date` (its numbers are the last ones now) or unticked (the ones
 * before come back). Null when there is nothing to write: it isn't in there, or a later day's numbers are.
 */
export function carried(exercises: Exercise[], e: Exercise, date: DateId, done: boolean): Exercise[] | null {
  const saved = exercises.find((x) => x.id === e.id)
  if (!saved || (done ? saved.on !== undefined && saved.on > date : saved.on !== date)) return null
  const next: Exercise = { id: saved.id, name: saved.name, ...(done ? { ...numbersOf(e), on: date } : (e.last ?? numbersOf(saved))) }
  if (next.on === saved.on && NUMBERS.every((key) => next[key] === saved[key])) return null
  return exercises.map((x) => (x === saved ? next : x))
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

/**
 * What a goal's entry for `date` becomes when an exercise's number goes from `was` to `is` (null: not ticked): the best
 * of the day, without what this exercise had put there. Null deletes it; undefined when it stays as it is.
 */
export function aimEntry(aim: Aim, date: DateId, was: number | null, is: number | null): number | null | undefined {
  const now = aim.log.find((l) => l.date === date)?.value ?? null
  const rest = now === was ? null : now
  const best = aim.target >= aim.from ? Math.max : Math.min
  const next = is === null ? rest : rest === null ? is : best(rest, is)
  return next === now ? undefined : next
}

/** A goal keeps its latest MAX_AIM_LOG results: the day that has to go for a new one on `date`, or null. */
export function pushedOut(aim: Aim, date: DateId): DateId | null {
  return aim.log.length >= MAX_AIM_LOG && !aim.log.some((l) => l.date === date) ? aim.log[0].date : null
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

/** Your tasks a link stands for: with its title, without steps, not crossed out. */
export function linkTasks(tasks: Task[], link: Pick<HealthLink, 'id' | 'spaceId'>): Task[] {
  return tasks.filter((t) => !t.subtasks?.length && !isCancelled(t) && linkId(link.spaceId, t.title) === link.id)
}

/**
 * The days a link may count, on this device's calendar: from the week's first day to now, at most to its deadline.
 * `before`: only finished days. The first day is the one its first noon falls on, so a space a few time zones away
 * still starts on Monday.
 */
export function linkWindow(week: { startAt: number; deadlineAt: number }, nowMs: number, tz: string): { from: DateId; to: DateId; before: DateId } {
  const end = Math.min(nowMs, week.deadlineAt)
  return { from: dateIdFor(week.startAt + 12 * 3_600_000, tz), to: dateIdFor(end === week.deadlineAt ? end - 1 : end, tz), before: dateIdFor(end, tz) }
}

/** How many days of the week `kind` can reach its target on: a sugar day counts once it's over, before the deadline. */
export function linkMaxDays(kind: LinkKind, week: { startAt: number; deadlineAt: number }, tz: string): number {
  const { from, to } = linkWindow(week, week.deadlineAt, tz)
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1
  return Math.max(0, Math.min(7, kind === 'sugar' ? days - 1 : days))
}

/**
 * What a link asks for now: the tasks to tick once its days are reached ([]: they're ticked already, so only the week is
 * left to mark), or null while there's nothing to do.
 */
export function linkDue(
  link: HealthLink,
  list: { tasks: Task[]; done: Record<string, boolean> },
  health: { days: HealthDay[]; foods: HealthFood[] },
  window: { from: DateId; to: DateId; before: DateId },
): string[] | null {
  const tasks = linkTasks(list.tasks, link)
  if (tasks.length === 0 || daysReached(link.kind, health.days, health.foods, window) < link.days) return null
  return tasks.filter((t) => list.done[t.id] !== true).map((t) => t.id)
}

/** The days a new link starts with: what the title says ("Gym 4 times", "3x run"), else `usual`, at most `max`. */
export function linkDaysFor(title: string, usual: number, max: number): number {
  const said = /(?:^|\D)([1-7])\s*(?:x\b|×|times\b|days\b)/i.exec(title)
  return Math.max(1, Math.min(max, said ? Number(said[1]) : usual))
}

/** Whether a title still means the same task after an edit: a word of the old one is in the new one, typos aside. */
export function sameTask(before: string, after: string): boolean {
  const starts = (title: string) => plain(title).split(/[^\p{L}\p{N}]+/u).filter((w) => /\p{L}/u.test(w)).map((w) => w.slice(0, 3))
  const now = new Set(starts(after))
  return starts(before).some((w) => now.has(w))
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

// ---------- Who sees it ----------

export interface SharesView {
  /** The friends you show yours to, and how much of it. */
  mine: Record<UID, ShareLevel>
  /** The friends who show you theirs. */
  theirs: Record<UID, ShareLevel>
}

/** Approvals that count: between people who are friends now, given in this friendship (SPEC §13.4). */
export function sharesView(shares: HealthShare[], friends: { uid: UID; at: number }[], me: UID): SharesView {
  const since = new Map(friends.map((f) => [f.uid, f.at]))
  const view: SharesView = { mine: {}, theirs: {} }
  for (const s of shares) {
    if (s.owner === me && since.get(s.viewer) === s.pairAt) view.mine[s.viewer] = s.level
    if (s.viewer === me && since.get(s.owner) === s.pairAt) view.theirs[s.owner] = s.level
  }
  return view
}
