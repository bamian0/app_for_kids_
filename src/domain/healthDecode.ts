// Health docs → domain types (SPEC §13.2). Defensive: friends read healthDays, healthFood and aims that someone else's
// app wrote, so a malformed value decodes as absent, never throws, and no text or list is longer than it may be.
import type { ToMs } from './decode.ts'
import type { Food } from './foods.ts'
import { OWN_PREFIX } from './foods.ts'
import {
  DEFAULT_TARGETS,
  MAX_AIM_LOG,
  MAX_EATEN,
  MAX_EXERCISES,
  MAX_WATER,
  MIN_KCAL,
  isDateId,
  shareId,
} from './health.ts'
import type { Aim, DateId, DayWorkout, Eaten, Exercise, HealthDay, HealthFood, HealthLink, HealthShare, HealthTargets, Numbers, Workout } from './health.ts'
import { isUid } from './ids.ts'

type Obj = Record<string, unknown>

function obj(v: unknown): Obj | null {
  return v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : null
}

/** A number in range, or null. */
function within(v: unknown, min: number, max: number): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null
}

function whole(v: unknown, min: number, max: number): number | null {
  const n = within(v, min, max)
  return n === null ? null : Math.round(n)
}

function text(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null
  const clean = v.trim()
  return clean === '' ? null : clean.slice(0, max)
}

function time(v: unknown, toMs: ToMs): number | null {
  try {
    const ms = toMs(v)
    return typeof ms === 'number' && Number.isFinite(ms) && ms > 0 ? ms : null
  } catch {
    return null
  }
}

export const NAME_MAX = 60
export const PORTION_MAX = 40
export const WORKOUT_NAME_MAX = 40

export function decodeTargets(d: unknown): HealthTargets {
  const o = obj(d) ?? {}
  const t = DEFAULT_TARGETS
  return {
    water: whole(o.water, 100, MAX_WATER) ?? t.water,
    glass: whole(o.glass, 50, 2000) ?? t.glass,
    sugar: whole(o.sugar, 0, 200) ?? t.sugar,
    kcal: whole(o.kcal, MIN_KCAL, 6000) ?? t.kcal,
    countKcal: typeof o.countKcal === 'boolean' ? o.countKcal : t.countKcal,
    train: whole(o.train, 1, 7) ?? t.train,
  }
}

function decodeNumbers(o: Obj): Numbers {
  const n: Numbers = {}
  const sets = whole(o.sets, 1, 99)
  const reps = whole(o.reps, 1, 999)
  const kg = within(o.kg, 0.01, 1000)
  const min = within(o.min, 0.01, 1440)
  const km = within(o.km, 0.01, 1000)
  if (sets !== null) n.sets = sets
  if (reps !== null) n.reps = reps
  if (kg !== null) n.kg = kg
  if (min !== null) n.min = min
  if (km !== null) n.km = km
  return n
}

function decodeExercise(v: unknown): Exercise | null {
  const o = obj(v)
  const id = o && text(o.id, 40)
  const name = o && text(o.name, NAME_MAX)
  if (!o || !id || !name) return null
  const e: Exercise = { id, name, ...decodeNumbers(o) }
  if (isDateId(o.on)) e.on = o.on
  const last = obj(o.last)
  if (last && isDateId(last.on)) e.last = { ...decodeNumbers(last), on: last.on }
  return e
}

function decodeExercises(v: unknown): Exercise[] {
  if (!Array.isArray(v)) return []
  const seen = new Set<string>()
  const list: Exercise[] = []
  for (const item of v.slice(0, MAX_EXERCISES)) {
    const e = decodeExercise(item)
    if (!e || seen.has(e.id)) continue
    seen.add(e.id)
    list.push(e)
  }
  return list
}

function decodeDayWorkout(v: unknown): DayWorkout | null {
  const o = obj(v)
  const name = o && text(o.name, WORKOUT_NAME_MAX)
  if (!o || !name) return null
  const exercises = decodeExercises(o.exercises)
  if (exercises.length === 0) return null
  const ticks = obj(o.done) ?? {}
  const done = Object.fromEntries(exercises.filter((e) => ticks[e.id] === true).map((e) => [e.id, true]))
  return { from: text(o.from, 40), name, exercises, done }
}

export function decodeDay(date: DateId, d: unknown, fallback: HealthDay['targets']): HealthDay {
  const o = obj(d) ?? {}
  const t = obj(o.t) ?? {}
  return {
    date,
    water: whole(o.water, 0, MAX_WATER) ?? 0,
    workout: decodeDayWorkout(o.workout),
    rest: o.rest === true,
    targets: { water: whole(t.water, 100, MAX_WATER) ?? fallback.water, train: whole(t.train, 1, 7) ?? fallback.train },
  }
}

const AT = /^([01]\d|2[0-3]):[0-5]\d$/

function decodeEaten(key: string, v: unknown): Eaten | null {
  const o = obj(v)
  const name = o && text(o.n, NAME_MAX)
  const food = o && text(o.f, 60)
  const qty = o && within(o.q, 0.25, 20)
  if (!o || !name || !food || !qty) return null
  const sugar = whole(o.s, 0, 5000) ?? 0
  return {
    key,
    food,
    name,
    portion: text(o.p, PORTION_MAX) ?? '',
    kcal: whole(o.k, 0, 50_000) ?? 0,
    sugar,
    total: Math.max(sugar, whole(o.g, 0, 5000) ?? 0),
    qty,
    at: typeof o.at === 'string' && AT.test(o.at) ? o.at : '',
  }
}

export function decodeFood(date: DateId, d: unknown, fallback: HealthFood['targets']): HealthFood {
  const o = obj(d) ?? {}
  const t = obj(o.t) ?? {}
  const map = obj(o.eaten) ?? {}
  const eaten = Object.keys(map)
    .sort()
    .slice(0, MAX_EATEN)
    .flatMap((key) => decodeEaten(key, map[key]) ?? [])
  return {
    date,
    eaten,
    targets: {
      sugar: whole(t.sugar, 0, 200) ?? fallback.sugar,
      kcal: t.kcal === null ? null : (whole(t.kcal, MIN_KCAL, 6000) ?? fallback.kcal),
    },
  }
}

export function decodeOwnFood(id: string, d: unknown): Food | null {
  const o = obj(d)
  const name = o && text(o.name, NAME_MAX)
  if (!o || !name) return null
  const sugar = within(o.sugar, 0, 5000) ?? 0
  return {
    id: OWN_PREFIX + id,
    name,
    portion: text(o.portion, PORTION_MAX) ?? '1 portion',
    kcal: whole(o.kcal, 0, 50_000) ?? 0,
    sugar,
    total: Math.max(sugar, within(o.total, 0, 5000) ?? 0),
    own: true,
  }
}

export function decodeWorkout(id: string, d: unknown, toMs: ToMs): Workout | null {
  const o = obj(d)
  const name = o && text(o.name, WORKOUT_NAME_MAX)
  if (!o || !name) return null
  const exercises = decodeExercises(o.exercises)
  return exercises.length === 0 ? null : { id, name, exercises, createdAt: time(o.createdAt, toMs) ?? 0 }
}

export function decodeAim(id: string, d: unknown, toMs: ToMs): Aim | null {
  const o = obj(d)
  const name = o && text(o.name, NAME_MAX)
  const from = o && within(o.from, 0, 100_000)
  const target = o && within(o.target, 0, 100_000)
  if (!o || !name || from === null || target === null || (o.unit !== 'kg' && o.unit !== 'km')) return null
  const log = Object.entries(obj(o.log) ?? {})
    .flatMap(([date, v]) => {
      const value = within(v, 0, 100_000)
      return isDateId(date) && value !== null ? [{ date, value }] : []
    })
    .sort((a, b) => (a.date < b.date ? -1 : 1))
    .slice(-MAX_AIM_LOG)
  return { id, name, unit: o.unit, from, target, log, createdAt: time(o.createdAt, toMs) ?? 0 }
}

export function decodeLink(id: string, d: unknown): HealthLink | null {
  const o = obj(d)
  const title = o && text(o.title, 200)
  const spaceId = o && text(o.spaceId, 128)
  const days = o && whole(o.days, 1, 7)
  if (!o || !title || !spaceId || !days || (o.kind !== 'train' && o.kind !== 'water' && o.kind !== 'sugar')) return null
  return { id, spaceId, title, kind: o.kind, days, week: isDateId(o.week) ? o.week : null }
}

export function decodeShare(id: string, d: unknown, toMs: ToMs): HealthShare | null {
  const o = obj(d)
  if (!o || !isUid(o.owner) || !isUid(o.viewer) || o.owner === o.viewer || id !== shareId(o.owner, o.viewer)) return null
  const pairAt = time(o.pairAt, toMs)
  if (pairAt === null || (o.level !== 'training' && o.level !== 'all')) return null
  return { owner: o.owner, viewer: o.viewer, level: o.level, pairAt, at: time(o.at, toMs) ?? 0 }
}
