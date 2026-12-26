// Health (SPEC §13): a day's water, food and training, what you aim for, and the friends you approve to see it.
// Private like the money: it all lives under users/{uid}. Only an approval (healthShares/{owner}_{viewer}) lets one
// friend read your days and training goals, and your food at the level 'all'.
//
// A day is written field by field (merges), so two devices, or one that was offline, don't overwrite each other. Every
// write but the sharing ones queues offline; they resolve once the server has them, so screens don't wait for them.
import { useMemo } from 'react'
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  documentId,
  getDocFromCache,
  getDocs,
  getDocsFromCache,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type DocumentReference,
  type Query,
  type QueryDocumentSnapshot,
} from 'firebase/firestore'
import { now } from '../domain/clock.ts'
import type { Food } from '../domain/foods.ts'
import { OWN_PREFIX, ownProductId, eatenOf } from '../domain/foods.ts'
import { pairId } from '../domain/friends.ts'
import {
  DEFAULT_TARGETS,
  MAX_EATEN,
  MAX_EXERCISES,
  MAX_FOODS,
  MAX_WATER,
  MAX_WORKOUTS,
  addDays,
  aimEntry,
  carried,
  dateIdFor,
  dayTargets,
  emptyDay,
  emptyFood,
  entryKey,
  foodTargets,
  linkId,
  measured,
  numbersOf,
  pushedOut,
  sameName,
  shareId,
  sharesView,
  startOf,
  usualFoods,
  weekDates,
} from '../domain/health.ts'
import type {
  Aim,
  DateId,
  Eaten,
  Exercise,
  HealthDay,
  HealthFood,
  HealthLink,
  HealthShare,
  HealthTargets,
  LinkKind,
  ShareLevel,
  SharesView,
  Workout,
} from '../domain/health.ts'
import {
  NAME_MAX,
  PORTION_MAX,
  WORKOUT_NAME_MAX,
  decodeAim,
  decodeDay,
  decodeFood,
  decodeLink,
  decodeOwnFood,
  decodeShare,
  decodeTargets,
  decodeWorkout,
} from '../domain/healthDecode.ts'
import { isUid, newTaskId } from '../domain/ids.ts'
import type { FriendsView, UID, WeekId } from '../domain/types.ts'
import { getFirebase } from '../firebase/app.ts'
import type { Live } from './api.ts'
import { ms } from './convert.ts'
import { humanError, MSG } from './errors.ts'
import { startFriendships } from './friends.ts'
import { inBackground, useUid } from './money.ts'
import { requireServer, requireUser } from './session.ts'
import { forgetWhere, peek, useLive, type Start } from './store.ts'
import { oneLine } from './tasks.ts'

/** Writes per batch when deleting everything (Firestore allows 500). */
const BATCH_SIZE = 400
/** Your usuals come from what you logged in these days, today included. */
export const USUAL_DAYS = 14

export const HEALTH_MSG = {
  full: `A day holds ${MAX_EATEN} entries, and this one is full.`,
  exercises: `A workout can have up to ${MAX_EXERCISES} exercises.`,
  workouts: `You can save up to ${MAX_WORKOUTS} workouts. Delete one you don’t use.`,
  foods: `You can save up to ${MAX_FOODS} foods of your own. Delete one you don’t use.`,
  notFriends: 'You can only share with friends.',
  gone: 'This no longer exists.',
}

// ---------- References and store keys ----------

const COLLECTIONS = ['health', 'healthDays', 'healthFood', 'foods', 'workouts', 'aims', 'healthLinks'] as const

function userCol(uid: UID, name: (typeof COLLECTIONS)[number]) {
  return collection(getFirebase().db, 'users', uid, name)
}

const targetsRef = (uid: UID) => doc(userCol(uid, 'health'), 'targets')
const dayRef = (uid: UID, date: DateId) => doc(userCol(uid, 'healthDays'), date)
const foodRef = (uid: UID, date: DateId) => doc(userCol(uid, 'healthFood'), date)
const shareRef = (owner: UID, viewer: UID) => doc(getFirebase().db, 'healthShares', shareId(owner, viewer))

// Prefixed by the uid like every store key, so another account never sees these. `who` is whose it is: you or a friend.
export const healthKeys = {
  targets: (me: UID) => `${me}|health|targets`,
  days: (me: UID, who: UID, monday: DateId) => `${me}|health|days|${who}|${monday}`,
  food: (me: UID, who: UID, monday: DateId) => `${me}|health|food|${who}|${monday}`,
  recent: (me: UID, today: DateId) => `${me}|health|recent|${today}`,
  aims: (me: UID, who: UID) => `${me}|health|aims|${who}`,
  workouts: (me: UID) => `${me}|health|workouts`,
  foods: (me: UID) => `${me}|health|foods`,
  links: (me: UID) => `${me}|health|links`,
  shares: (me: UID, side: 'owner' | 'viewer') => `${me}|health|shares|${side}`,
}

/** Whether a store key holds health that `who` shows `me` (dropped when they stop). */
export function isHealthOf(key: string, me: UID, who: UID): boolean {
  return key === healthKeys.aims(me, who) || key.startsWith(`${me}|health|days|${who}|`) || key.startsWith(`${me}|health|food|${who}|`)
}

// ---------- Live data ----------

const estimate = (snap: { data: (o: { serverTimestamps: 'estimate' }) => DocumentData | undefined }) => snap.data({ serverTimestamps: 'estimate' })

function startList<T>(source: () => Query, convert: (docs: QueryDocumentSnapshot[]) => T): Start<T> {
  return (emit) =>
    onSnapshot(
      source(),
      (snap) => emit({ data: convert(snap.docs), loading: false, error: null }),
      (error) => emit({ data: undefined, loading: false, error: humanError(error, MSG.noAccess) }),
    )
}

const present = <T>(x: T | null): x is T => x !== null
const byCreated = (a: { id: string; createdAt: number }, b: { id: string; createdAt: number }) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1)

export function startHealthTargets(uid: UID): Start<HealthTargets | null> {
  return (emit) =>
    onSnapshot(
      targetsRef(uid),
      (snap) => emit({ data: snap.exists() ? decodeTargets(estimate(snap)) : null, loading: false, error: null }),
      (error) => emit({ data: undefined, loading: false, error: humanError(error, MSG.noAccess) }),
    )
}

/** The docs of a collection of days from `from` to `to`, both included. */
const between = (uid: UID, name: 'healthDays' | 'healthFood', from: DateId, to: DateId) =>
  query(userCol(uid, name), where(documentId(), '>=', from), where(documentId(), '<=', to))

/** The days of a week that have a doc. */
export const startHealthDays = (uid: UID, monday: DateId): Start<HealthDay[]> =>
  startList(() => between(uid, 'healthDays', monday, addDays(monday, 6)), (docs) => docs.map((d) => decodeDay(d.id, estimate(d), dayTargets(DEFAULT_TARGETS))))

const startFoodDays = (uid: UID, from: DateId, to: DateId): Start<HealthFood[]> =>
  startList(() => between(uid, 'healthFood', from, to), (docs) => docs.map((d) => decodeFood(d.id, estimate(d), foodTargets(DEFAULT_TARGETS))))

export const startHealthFood = (uid: UID, monday: DateId) => startFoodDays(uid, monday, addDays(monday, 6))
export const startRecentFood = (uid: UID, today: DateId) => startFoodDays(uid, addDays(today, 1 - USUAL_DAYS), today)

export const startWorkouts = (uid: UID): Start<Workout[]> =>
  startList(() => userCol(uid, 'workouts'), (docs) => docs.map((d) => decodeWorkout(d.id, estimate(d), ms)).filter(present).sort(byCreated))

export const startAims = (uid: UID): Start<Aim[]> =>
  startList(() => userCol(uid, 'aims'), (docs) => docs.map((d) => decodeAim(d.id, estimate(d), ms)).filter(present).sort(byCreated))

export const startMyFoods = (uid: UID): Start<Food[]> =>
  startList(() => userCol(uid, 'foods'), (docs) => docs.map((d) => decodeOwnFood(d.id, estimate(d))).filter(present).sort((a, b) => a.name.localeCompare(b.name)))

export const startHealthLinks = (uid: UID): Start<HealthLink[]> =>
  startList(() => userCol(uid, 'healthLinks'), (docs) => docs.map((d) => decodeLink(d.id, estimate(d))).filter(present).sort((a, b) => a.title.localeCompare(b.title) || (a.id < b.id ? -1 : 1)))

/**
 * The approvals you gave ('owner') or got ('viewer'), left-over ones included (sharesView leaves them out). When one you
 * got starts, ends or changes, what's loaded of that friend's health is dropped at once: nothing of theirs stays after
 * they stop, and a refused listener starts over.
 */
export function startShares(uid: UID, side: 'owner' | 'viewer'): Start<HealthShare[]> {
  const list: Start<HealthShare[]> = startList(
    () => query(collection(getFirebase().db, 'healthShares'), where(side, '==', uid)),
    (docs) => docs.map((d) => decodeShare(d.id, estimate(d), ms)).filter(present),
  )
  if (side === 'owner') return list
  return (emit) => {
    let known: Map<UID, string> | null = null
    return list((next) => {
      if (next.data) {
        const before = known
        const after = new Map(next.data.map((s) => [s.owner, `${s.level}|${s.pairAt}`]))
        known = after
        const changed = before ? [...new Set([...before.keys(), ...after.keys()])].filter((who) => before.get(who) !== after.get(who)) : []
        // After this emit: forgetting restarts listeners, which must not happen inside the store's own update.
        if (changed.length > 0) setTimeout(() => forgetWhere((key) => changed.some((who) => isHealthOf(key, uid, who))), 0)
      }
      emit(next)
    })
  }
}

/** Null until you have set them (then DEFAULT_TARGETS apply). */
export function useHealthTargets(): Live<HealthTargets | null> {
  const me = useUid()
  return useLive<HealthTargets | null>(me ? healthKeys.targets(me) : null, (emit) => startHealthTargets(me as UID)(emit))
}

export interface HealthWeek {
  /** Monday to Sunday, days without a doc included. */
  days: HealthDay[]
  /** The same days' food; null when a friend shows you training and water only. */
  foods: HealthFood[] | null
}

/**
 * A week of yours, or of a friend who shows you theirs (`level`: how much). A day of yours without a doc has your
 * current targets; a friend's has the default ones, since theirs are private (a day with nothing logged shows none).
 */
export function useHealthWeek(who: UID, monday: DateId, level: ShareLevel = 'all'): Live<HealthWeek> {
  const me = useUid()
  const on = me !== null && who !== ''
  const days = useLive<HealthDay[]>(on ? healthKeys.days(me, who, monday) : null, (emit) => startHealthDays(who, monday)(emit))
  const foods = useLive<HealthFood[]>(on && level === 'all' ? healthKeys.food(me, who, monday) : null, (emit) => startHealthFood(who, monday)(emit))
  const targets = useHealthTargets()
  const mine = who === me
  return useMemo(() => {
    const parts: Live<unknown>[] = [days, ...(level === 'all' ? [foods] : []), ...(mine ? [targets] : [])]
    const error = parts.find((p) => p.error)?.error ?? null
    if (!days.data || (level === 'all' && !foods.data) || (mine && targets.data === undefined && !targets.error)) {
      return { data: undefined, loading: !error, error }
    }
    const current = (mine && targets.data) || DEFAULT_TARGETS
    const dates = weekDates(monday)
    return {
      data: {
        days: dates.map((date) => days.data?.find((d) => d.date === date) ?? emptyDay(date, dayTargets(current))),
        foods: level === 'all' ? dates.map((date) => foods.data?.find((f) => f.date === date) ?? emptyFood(date, foodTargets(current))) : null,
      },
      loading: false,
      error,
    }
  }, [days, foods, targets, level, mine, monday])
}

export function useWorkouts(): Live<Workout[]> {
  const me = useUid()
  return useLive<Workout[]>(me ? healthKeys.workouts(me) : null, (emit) => startWorkouts(me as UID)(emit))
}

/** Your training goals, or those of a friend who shows you theirs. */
export function useAims(who: UID): Live<Aim[]> {
  const me = useUid()
  return useLive<Aim[]>(me && who ? healthKeys.aims(me, who) : null, (emit) => startAims(who)(emit))
}

export function useMyFoods(): Live<Food[]> {
  const me = useUid()
  return useLive<Food[]>(me ? healthKeys.foods(me) : null, (emit) => startMyFoods(me as UID)(emit))
}

/** What you log most (the last two weeks), each as last logged. */
export function useUsuals(today: DateId): Live<Eaten[]> {
  const me = useUid()
  const live = useLive<HealthFood[]>(me ? healthKeys.recent(me, today) : null, (emit) => startRecentFood(me as UID, today)(emit))
  return useMemo(() => ({ ...live, data: live.data && usualFoods(live.data) }), [live])
}

export function useHealthLinks(): Live<HealthLink[]> {
  const me = useUid()
  return useLive<HealthLink[]>(me ? healthKeys.links(me) : null, (emit) => startHealthLinks(me as UID)(emit))
}

/** Who sees your health and whose you see, by friend: only approvals of friendships as they are now. */
export function useHealthShares(): Live<SharesView> {
  const me = useUid()
  const given = useLive<HealthShare[]>(me ? healthKeys.shares(me, 'owner') : null, (emit) => startShares(me as UID, 'owner')(emit))
  const got = useLive<HealthShare[]>(me ? healthKeys.shares(me, 'viewer') : null, (emit) => startShares(me as UID, 'viewer')(emit))
  const friends = useLive<FriendsView>(me ? `${me}|friends` : null, (emit) => startFriendships(me as UID)(emit))
  return useMemo(() => {
    const error = given.error ?? got.error ?? friends.error
    if (!me || !given.data || !got.data || !friends.data) return { data: undefined, loading: !error, error }
    return { data: sharesView([...given.data, ...got.data], friends.data.friends, me), loading: false, error }
  }, [me, given, got, friends])
}

// ---------- Writing a day ----------

const failed = (e: unknown) => humanError(e, MSG.generic)

/** What changed of a day, and that day's targets: what another device wrote stays. */
function mergeDay(ref: DocumentReference, day: { targets: object }, fields: DocumentData): Promise<void> {
  return setDoc(ref, { ...fields, t: day.targets, updatedAt: serverTimestamp() }, { merge: true })
}

const queues = new Map<string, Promise<unknown>>()

/**
 * Adds `ml` to a day's water (or takes it back), from what this device has now, one tap after the other: the total is
 * stored, not the step, since a write whose answer got lost is sent again.
 */
export async function addWater(day: HealthDay, ml: number): Promise<void> {
  const ref = dayRef(requireUser().uid, day.date)
  let sent: Promise<void> | undefined
  const turn = (queues.get(ref.path) ?? Promise.resolve()).then(async () => {
    // Includes the taps still on their way; a day this device hasn't cached is as the screen shows it.
    const snap = await getDocFromCache(ref).catch(() => null)
    const had = snap?.exists() ? decodeDay(day.date, estimate(snap), day.targets).water : day.water
    sent = mergeDay(ref, day, { water: Math.min(MAX_WATER, Math.max(0, Math.round(had + ml))) })
    sent.catch(() => {})
  })
  queues.set(ref.path, turn)
  void turn.then(() => {
    if (queues.get(ref.path) === turn) queues.delete(ref.path)
  })
  await turn
  try {
    await sent
  } catch (e) {
    throw failed(e)
  }
}

/** A new entry for `qty` portions of a food, as logged now. `clock`: the time of day it shows ('' on another day). */
export function newEaten(food: Food, qty: number, clock: string): Eaten {
  return { key: entryKey(now(), Math.random()), at: clock, ...eatenOf(food, qty) }
}

/** Logs entries, or changes them (the same `key`). */
export async function eat(day: HealthFood, entries: Eaten[]): Promise<void> {
  const uid = requireUser().uid
  const added = entries.filter((e) => !day.eaten.some((x) => x.key === e.key)).length
  if (added > 0 && day.eaten.length + added > MAX_EATEN) throw new Error(HEALTH_MSG.full)
  const eaten = Object.fromEntries(entries.map((e) => [e.key, { f: e.food, n: e.name, p: e.portion, k: e.kcal, s: e.sugar, g: e.total, q: e.qty, at: e.at }]))
  try {
    await mergeDay(foodRef(uid, day.date), day, { eaten })
  } catch (e) {
    throw failed(e)
  }
}

export async function uneat(day: HealthFood, key: string): Promise<void> {
  const uid = requireUser().uid
  try {
    await mergeDay(foodRef(uid, day.date), day, { eaten: { [key]: deleteField() } })
  } catch (e) {
    throw failed(e)
  }
}

// ---------- Training ----------

/** As stored: Firestore takes no undefined. */
function exerciseData(e: Exercise): DocumentData {
  return { id: e.id, name: e.name, ...numbersOf(e), ...(e.on ? { on: e.on } : {}), ...(e.last ? { last: { ...numbersOf(e.last), on: e.last.on } } : {}) }
}

/**
 * After an exercise of a day was ticked (`is`), changed while ticked, or unticked (`was` alone): its numbers become the
 * saved workout's last ones, and the day's entry of the goal with its name; unticking takes both back. Best effort and
 * apart from the tick, so a workout or goal deleted on another device can't cost you the tick. Reads only this device.
 */
function carry(uid: UID, day: HealthDay, was: Exercise | null, is: Exercise | null): Promise<void> {
  return inBackground(`${uid}|health|carry`, async () => {
    const e = (is ?? was) as Exercise
    const ignore = () => {}
    if (day.workout?.from) {
      const ref = doc(userCol(uid, 'workouts'), day.workout.from)
      const snap = await getDocFromCache(ref).catch(() => null)
      const saved = snap?.exists() ? decodeWorkout(snap.id, estimate(snap), ms) : null
      const next = saved && carried(saved.exercises, e, day.date, is !== null)
      if (next) updateDoc(ref, { exercises: next.map(exerciseData), updatedAt: serverTimestamp() }).catch(ignore)
    }
    const aims = await getDocsFromCache(userCol(uid, 'aims')).catch(() => null)
    for (const d of aims?.docs ?? []) {
      const aim = decodeAim(d.id, estimate(d), ms)
      if (!aim || !sameName(aim.name, e.name)) continue
      const entry = aimEntry(aim, day.date, was && measured(was, aim.unit), is && measured(is, aim.unit))
      if (entry !== undefined) updateDoc(d.ref, logFields(aim, day.date, entry)).catch(ignore)
    }
  })
}

/** Takes back what the day's ticked exercises passed on, before they go. */
function uncarry(uid: UID, day: HealthDay): void {
  for (const e of day.workout?.exercises ?? []) if (day.workout?.done[e.id]) void carry(uid, day, e, null)
}

async function writeWorkout(day: HealthDay, workout: DocumentData | null, rest: boolean): Promise<void> {
  const uid = requireUser().uid
  uncarry(uid, day)
  try {
    // Replaced as a whole, unlike a tick: nothing of the workout before may stay in it.
    await setDoc(dayRef(uid, day.date), { workout, rest, t: day.targets, updatedAt: serverTimestamp() }, { mergeFields: ['workout', 'rest', 't', 'updatedAt'] })
  } catch (e) {
    throw failed(e)
  }
}

/** Puts a copy of a saved workout into the day, with the numbers of last time. */
export function startWorkout(day: HealthDay, workout: Pick<Workout, 'id' | 'name' | 'exercises'>): Promise<void> {
  const copy = startOf(workout, day.date)
  return writeWorkout(day, { ...copy, exercises: copy.exercises.map(exerciseData) }, false)
}

/** No workout and no rest day: back to "What are you training?". */
export function clearWorkout(day: HealthDay): Promise<void> {
  return writeWorkout(day, null, false)
}

export function setRestDay(day: HealthDay): Promise<void> {
  return writeWorkout(day, null, true)
}

export async function tickExercise(day: HealthDay, id: string, on: boolean): Promise<void> {
  const uid = requireUser().uid
  const exercise = day.workout?.exercises.find((e) => e.id === id)
  if (!exercise) return
  const write = mergeDay(dayRef(uid, day.date), day, { workout: { done: { [id]: on ? true : deleteField() } } })
  void carry(uid, day, on ? null : exercise, on ? exercise : null)
  try {
    await write
  } catch (e) {
    throw failed(e)
  }
}

/** Changes an exercise's numbers in the day, or adds an extra one to it. */
export async function saveExercise(day: HealthDay, exercise: Exercise): Promise<void> {
  const uid = requireUser().uid
  if (!day.workout) return
  const name = oneLine(exercise.name).slice(0, NAME_MAX)
  if (!name) throw new Error('Give the exercise a name.')
  const next = { ...exercise, name }
  const was = day.workout.exercises.find((e) => e.id === exercise.id)
  const exercises = was ? day.workout.exercises.map((e) => (e === was ? next : e)) : [...day.workout.exercises, next]
  if (exercises.length > MAX_EXERCISES) throw new Error(HEALTH_MSG.exercises)
  const write = mergeDay(dayRef(uid, day.date), day, { workout: { exercises: exercises.map(exerciseData) } })
  if (was && day.workout.done[was.id]) void carry(uid, day, was, next)
  try {
    await write
  } catch (e) {
    throw failed(e)
  }
}

/** Takes an exercise out of the day; the saved workout keeps it. The last one takes the day's workout with it. */
export async function removeExercise(day: HealthDay, id: string): Promise<void> {
  const uid = requireUser().uid
  const exercise = day.workout?.exercises.find((e) => e.id === id)
  if (!day.workout || !exercise) return
  const left = day.workout.exercises.filter((e) => e !== exercise)
  if (left.length === 0) return clearWorkout(day)
  if (day.workout.done[id]) void carry(uid, day, exercise, null)
  try {
    await mergeDay(dayRef(uid, day.date), day, { workout: { exercises: left.map(exerciseData), done: { [id]: deleteField() } } })
  } catch (e) {
    throw failed(e)
  }
}

/** What was made, at once, and when it's saved: offline that is later. */
export interface Created<T> {
  item: T
  saved: Promise<void>
}

const settled = (write: Promise<void>): Promise<void> =>
  write.catch((e: unknown) => {
    throw failed(e)
  })

function checkWorkout(name: string, exercises: Exercise[]): { name: string; exercises: Exercise[] } {
  const clean = oneLine(name).slice(0, WORKOUT_NAME_MAX)
  if (!clean) throw new Error('Give the workout a name.')
  if (exercises.length === 0) throw new Error('Add at least one exercise.')
  if (exercises.length > MAX_EXERCISES) throw new Error(HEALTH_MSG.exercises)
  return { name: clean, exercises: exercises.map((e) => ({ ...e, name: oneLine(e.name).slice(0, NAME_MAX) })) }
}

export function createWorkout(input: { name: string; exercises: Exercise[] }): Created<Workout> {
  const uid = requireUser().uid
  const { name, exercises } = checkWorkout(input.name, input.exercises)
  if ((peek<Workout[]>(healthKeys.workouts(uid)).data?.length ?? 0) >= MAX_WORKOUTS) throw new Error(HEALTH_MSG.workouts)
  const ref = doc(userCol(uid, 'workouts'))
  const write = setDoc(ref, { name, exercises: exercises.map(exerciseData), createdAt: serverTimestamp(), updatedAt: serverTimestamp() })
  return { item: { id: ref.id, name, exercises, createdAt: now() }, saved: settled(write) }
}

/** The day it is in today keeps its copy. */
export async function changeWorkout(id: string, input: { name: string; exercises: Exercise[] }): Promise<void> {
  const uid = requireUser().uid
  const { name, exercises } = checkWorkout(input.name, input.exercises)
  try {
    await updateDoc(doc(userCol(uid, 'workouts'), id), { name, exercises: exercises.map(exerciseData), updatedAt: serverTimestamp() })
  } catch (e) {
    throw humanError(e, HEALTH_MSG.gone)
  }
}

/** Days it was done on keep it. */
export async function deleteWorkout(id: string): Promise<void> {
  const uid = requireUser().uid
  try {
    await deleteDoc(doc(userCol(uid, 'workouts'), id))
  } catch (e) {
    throw failed(e)
  }
}

/** An id for a new exercise: unique across workouts, so a tick can never land on another one's exercise. */
export const newExerciseId = newTaskId

// ---------- Training goals ----------

const aimRef = (uid: UID, id: string) => doc(userCol(uid, 'aims'), id)

/** A goal's result for a day, or null to take it away. */
function logFields(aim: Aim | null, date: DateId, value: number | null): DocumentData {
  const oldest = aim && value !== null ? pushedOut(aim, date) : null
  return { [`log.${date}`]: value ?? deleteField(), ...(oldest ? { [`log.${oldest}`]: deleteField() } : {}) }
}

export function createAim(input: Pick<Aim, 'name' | 'unit' | 'from' | 'target'>): Created<Aim> {
  const uid = requireUser().uid
  const name = oneLine(input.name).slice(0, NAME_MAX)
  if (!name) throw new Error('Give the goal a name.')
  if (!(input.target > 0) || input.target === input.from) throw new Error('Pick a goal that’s different from now.')
  const ref = doc(userCol(uid, 'aims'))
  const { unit, from, target } = input
  const write = setDoc(ref, { name, unit, from, target, log: {}, createdAt: serverTimestamp() })
  return { item: { id: ref.id, name, unit, from, target, log: [], createdAt: now() }, saved: settled(write) }
}

export async function changeAim(id: string, target: number): Promise<void> {
  const uid = requireUser().uid
  try {
    await updateDoc(aimRef(uid, id), { target })
  } catch (e) {
    throw humanError(e, HEALTH_MSG.gone)
  }
}

/** A result by hand, for a day; null takes it away. */
export async function logAim(id: string, date: DateId, value: number | null): Promise<void> {
  const uid = requireUser().uid
  const ref = aimRef(uid, id)
  const snap = await getDocFromCache(ref).catch(() => null)
  try {
    await updateDoc(ref, logFields(snap?.exists() ? decodeAim(id, estimate(snap), ms) : null, date, value))
  } catch (e) {
    throw humanError(e, HEALTH_MSG.gone)
  }
}

export async function deleteAim(id: string): Promise<void> {
  const uid = requireUser().uid
  try {
    await deleteDoc(aimRef(uid, id))
  } catch (e) {
    throw failed(e)
  }
}

// ---------- Your own foods ----------

export type FoodInput = Pick<Food, 'name' | 'portion' | 'kcal' | 'sugar' | 'total'>

function checkFood(input: FoodInput): FoodInput {
  const name = oneLine(input.name).slice(0, NAME_MAX)
  if (!name) throw new Error('Give the food a name.')
  const amount = (v: number, max: number) => {
    if (!Number.isFinite(v) || v < 0) throw new Error('Enter a number.')
    if (v > max) throw new Error('That’s too much for one portion.')
    return Math.round(v * 10) / 10
  }
  const sugar = amount(input.sugar, 1000)
  return { name, portion: oneLine(input.portion).slice(0, PORTION_MAX) || '1 portion', kcal: Math.round(amount(input.kcal, 5000)), sugar, total: Math.max(sugar, amount(input.total, 1000)) }
}

/** `code`: the barcode it came with. It's found by it from then on, and there's one copy of a product. */
export function createFood(input: FoodInput, code?: string): Created<Food> {
  const uid = requireUser().uid
  const food = checkFood(input)
  if ((peek<Food[]>(healthKeys.foods(uid)).data?.length ?? 0) >= MAX_FOODS) throw new Error(HEALTH_MSG.foods)
  const ref = code ? doc(userCol(uid, 'foods'), ownProductId(code).slice(OWN_PREFIX.length)) : doc(userCol(uid, 'foods'))
  return { item: { id: OWN_PREFIX + ref.id, ...food, own: true }, saved: settled(setDoc(ref, { ...food, createdAt: serverTimestamp() })) }
}

const ownRef = (uid: UID, id: string) => doc(userCol(uid, 'foods'), id.slice(OWN_PREFIX.length))

/** Days it was logged on keep the numbers they had. */
export async function changeFood(id: string, input: FoodInput): Promise<void> {
  const uid = requireUser().uid
  const food = checkFood(input)
  try {
    await updateDoc(ownRef(uid, id), { ...food })
  } catch (e) {
    throw humanError(e, HEALTH_MSG.gone)
  }
}

export async function deleteFood(id: string): Promise<void> {
  const uid = requireUser().uid
  try {
    await deleteDoc(ownRef(uid, id))
  } catch (e) {
    throw failed(e)
  }
}

// ---------- Targets ----------

/** Saves your targets. Today follows them at once; past days keep the ones they had. `tz`: this device's zone. */
export async function saveHealthTargets(targets: HealthTargets, tz: string): Promise<void> {
  const uid = requireUser().uid
  const next = decodeTargets(targets)
  const today = dateIdFor(now(), tz)
  const day = dayRef(uid, today)
  const food = foodRef(uid, today)
  const stored = (ref: DocumentReference) => getDocFromCache(ref).then((s) => s.exists(), () => false)
  try {
    const [hasDay, hasFood] = await Promise.all([stored(day), stored(food)])
    const batch = writeBatch(getFirebase().db)
    batch.set(targetsRef(uid), { ...next, updatedAt: serverTimestamp() })
    if (hasDay) batch.set(day, { t: dayTargets(next), updatedAt: serverTimestamp() }, { merge: true })
    if (hasFood) batch.set(food, { t: foodTargets(next), updatedAt: serverTimestamp() }, { merge: true })
    await batch.commit()
  } catch (e) {
    throw failed(e)
  }
}

// ---------- Tasks that tick themselves (SPEC §13.8) ----------

const linkRef = (uid: UID, id: string) => doc(userCol(uid, 'healthLinks'), id)

/** Links the tasks with this title in this space to a target, on `days` days a week; `kind` null unlinks them. */
export async function saveHealthLink(spaceId: string, title: string, kind: LinkKind | null, days: number): Promise<void> {
  const uid = requireUser().uid
  const ref = linkRef(uid, linkId(spaceId, title))
  const clean = oneLine(title).slice(0, 120)
  try {
    if (kind === null) await deleteDoc(ref)
    else if (!clean) throw new Error('Give the task a title first.')
    // `week` starts over: a task linked anew is ticked once it's reached, this week too.
    else await setDoc(ref, { spaceId, title: clean, kind, days: Math.min(7, Math.max(1, Math.round(days))), week: null, updatedAt: serverTimestamp() })
  } catch (e) {
    throw failed(e)
  }
}

/** A linked task got a new title: its link goes along, with this week's mark. */
export async function moveHealthLink(link: HealthLink, title: string): Promise<void> {
  const uid = requireUser().uid
  const clean = oneLine(title).slice(0, 120)
  const id = linkId(link.spaceId, clean)
  if (!clean || id === link.id) return
  const batch = writeBatch(getFirebase().db)
  batch.delete(linkRef(uid, link.id))
  batch.set(linkRef(uid, id), { spaceId: link.spaceId, title: clean, kind: link.kind, days: link.days, week: link.week, updatedAt: serverTimestamp() })
  try {
    await batch.commit()
  } catch (e) {
    throw failed(e)
  }
}

/** This week's tick is done: from now on it's yours, also when you take it back. */
export async function markLinkTicked(id: string, week: WeekId): Promise<void> {
  const uid = requireUser().uid
  try {
    await updateDoc(linkRef(uid, id), { week, updatedAt: serverTimestamp() })
  } catch (e) {
    throw humanError(e, HEALTH_MSG.gone)
  }
}

// ---------- Sharing (SPEC §13.4) ----------

/**
 * Lets a friend see your health, changes how much, or (null) stops it. The approval belongs to this friendship: the
 * server's copy of it is read, and its time copied, in one transaction. Fails at once offline.
 */
export async function shareHealth(uid: UID, level: ShareLevel | null): Promise<void> {
  const me = requireUser().uid
  if (!isUid(uid) || uid === me) throw new Error(HEALTH_MSG.notFriends)
  await requireServer(me)
  const ref = shareRef(me, uid)
  try {
    if (level === null) {
      await deleteDoc(ref)
      return
    }
    await runTransaction(getFirebase().db, async (tx) => {
      const pair = await tx.get(doc(getFirebase().db, 'friends', pairId(me, uid)))
      if (!pair.exists() || pair.get('state') !== 'friends') throw new Error(HEALTH_MSG.notFriends)
      tx.set(ref, { owner: me, viewer: uid, level, pairAt: pair.get('at'), at: serverTimestamp() })
    })
  } catch (e) {
    throw humanError(e, HEALTH_MSG.notFriends)
  }
}

/** Ends a friend's showing you theirs, from your side. Fails at once offline. */
export async function stopSeeingHealth(uid: UID): Promise<void> {
  const me = requireUser().uid
  if (!isUid(uid) || uid === me) return
  await requireServer(me)
  try {
    await deleteDoc(shareRef(uid, me))
  } catch (e) {
    throw failed(e)
  }
}

// ---------- Account deletion ----------

/** Every approval you are in, first, so friends stop seeing it even if the rest fails; then all of your health. */
export async function deleteAllHealth(uid: UID): Promise<void> {
  const { db } = getFirebase()
  const remove = async (sources: Query[]) => {
    const refs = (await Promise.all(sources.map((q) => getDocs(q)))).flatMap((snap) => snap.docs.map((d) => d.ref))
    for (let i = 0; i < refs.length; i += BATCH_SIZE) {
      const batch = writeBatch(db)
      for (const ref of refs.slice(i, i + BATCH_SIZE)) batch.delete(ref)
      await batch.commit()
    }
  }
  await remove((['owner', 'viewer'] as const).map((side) => query(collection(db, 'healthShares'), where(side, '==', uid))))
  await remove(COLLECTIONS.map((name) => userCol(uid, name)))
}
