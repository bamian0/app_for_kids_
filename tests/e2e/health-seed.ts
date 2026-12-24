// Seeding for the health e2e (SPEC §13.2), with admin rights: days, food, workouts, goals and who may see them, as the
// app writes them.
import { readFileSync } from 'node:fs'
import { eatenOf, foodsById } from '../../src/domain/foods.ts'
import type { Food } from '../../src/domain/foods.ts'
import { DEFAULT_TARGETS, addDays, dateIdFor, dayTargets, entryKey, foodTargets, linkId, mondayOf, shareId } from '../../src/domain/health.ts'
import type { DateId, Exercise, HealthTargets, LinkKind, ShareLevel } from '../../src/domain/health.ts'
import { db, ts } from './emulator.ts'

const FOODS = foodsById(JSON.parse(readFileSync(new URL('../../src/data/foods.json', import.meta.url), 'utf8')) as Food[])

export const TZ = 'Europe/Rome'
/** The phones' calendar day, now. */
export const today = (): DateId => dateIdFor(Date.now(), TZ)
export const monday = (): DateId => mondayOf(today())
export { addDays }

export async function setTargets(uid: string, patch: Partial<HealthTargets> = {}): Promise<HealthTargets> {
  const t = { ...DEFAULT_TARGETS, ...patch }
  await db.doc(`users/${uid}/health/targets`).set({ ...t, updatedAt: ts(Date.now()) })
  return t
}

export interface SeedHealthDay {
  water?: number
  workout?: { from?: string; name: string; exercises: Exercise[]; done?: string[] }
  rest?: boolean
  /** What was eaten: the time, the built-in food's id, how many portions. */
  eaten?: [at: string, food: string, qty?: number][]
}

export async function setDay(uid: string, date: DateId, day: SeedHealthDay, targets: HealthTargets = DEFAULT_TARGETS): Promise<void> {
  const at = ts(Date.now())
  const w = day.workout
  if (day.water !== undefined || w || day.rest) {
    await db.doc(`users/${uid}/healthDays/${date}`).set({
      ...(day.water === undefined ? {} : { water: day.water }),
      ...(w || day.rest
        ? { workout: w ? { from: w.from ?? null, name: w.name, exercises: w.exercises, done: Object.fromEntries((w.done ?? []).map((id) => [id, true])) } : null, rest: !!day.rest }
        : {}),
      t: dayTargets(targets),
      updatedAt: at,
    })
  }
  if (day.eaten) {
    const eaten = Object.fromEntries(
      day.eaten.map(([time, id, qty = 1], i) => {
        const food = FOODS.get(id)
        if (!food) throw new Error(`No food ${id}`)
        const e = eatenOf(food, qty)
        const [h, m] = time.split(':').map(Number)
        const key = entryKey(Date.parse(`${date}T00:00:00Z`) + (h * 60 + m) * 60_000, i / 100)
        return [key, { f: e.food, n: e.name, p: e.portion, k: e.kcal, s: e.sugar, g: e.total, q: e.qty, at: time }]
      }),
    )
    await db.doc(`users/${uid}/healthFood/${date}`).set({ eaten, t: foodTargets(targets), updatedAt: at })
  }
}

export async function setWorkout(uid: string, id: string, name: string, exercises: Exercise[]): Promise<void> {
  await db.doc(`users/${uid}/workouts/${id}`).set({ name, exercises, createdAt: ts(Date.now()), updatedAt: ts(Date.now()) })
}

export async function setAim(uid: string, id: string, aim: { name: string; unit: 'kg' | 'km'; from: number; target: number; log?: Record<DateId, number> }): Promise<void> {
  await db.doc(`users/${uid}/aims/${id}`).set({ log: {}, ...aim, createdAt: ts(Date.now()) })
}

/** `owner` shows `viewer` their health; `pairAt` is when they became friends. */
export async function setShare(owner: string, viewer: string, level: ShareLevel, pairAt: number): Promise<void> {
  await db.doc(`healthShares/${shareId(owner, viewer)}`).set({ owner, viewer, level, pairAt: ts(pairAt), at: ts(Date.now()) })
}

export async function setLink(uid: string, spaceId: string, title: string, kind: LinkKind, days: number, week: string | null = null): Promise<void> {
  await db.doc(`users/${uid}/healthLinks/${linkId(spaceId, title)}`).set({ spaceId, title, kind, days, week, updatedAt: ts(Date.now()) })
}

/** One doc of someone's health as stored, or null. */
export async function readHealth(path: string): Promise<Record<string, unknown> | null> {
  const snap = await db.doc(path).get()
  return snap.exists ? (snap.data() as Record<string, unknown>) : null
}
