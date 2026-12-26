// Health (SPEC §13) against the emulators and the real rules, through the functions the screens call: a day written by
// taps and by two devices, a workout's numbers and goals, targets, links, your own foods, sharing with a friend and
// taking it back, and account deletion.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { deleteDoc, disableNetwork, doc, enableNetwork, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore'
import {
  acceptFriend,
  addWater,
  askFriend,
  changeAim,
  changeFood,
  changeWorkout,
  clearWorkout,
  createAim,
  createFood,
  createWorkout,
  deleteAim,
  deleteFood,
  deleteMyAccount,
  deleteWorkout,
  eat,
  logAim,
  markLinkTicked,
  moveHealthLink,
  newEaten,
  removeExercise,
  removeFriend,
  saveExercise,
  saveHealthLink,
  saveHealthTargets,
  setRestDay,
  shareHealth,
  startWorkout,
  stopSeeingHealth,
  tickExercise,
  uneat,
} from '../../src/data/api.ts'
import {
  HEALTH_MSG,
  isHealthOf,
  healthKeys,
  startAims,
  startHealthDays,
  startHealthFood,
  startHealthLinks,
  startHealthTargets,
  startMyFoods,
  startRecentFood,
  startShares,
  startWorkouts,
} from '../../src/data/health.ts'
import { startFriendships } from '../../src/data/friends.ts'
import { peek, watch, type Start } from '../../src/data/store.ts'
import { FOOD_BY_ID } from '../../src/data/foods.ts'
import { DEFAULT_TARGETS, addDays, dateIdFor, dayTargets, emptyDay, emptyFood, foodTargets, linkId, mondayOf, sharesView, usualFoods } from '../../src/domain/health.ts'
import type { Aim, Exercise, HealthDay, HealthFood, SharesView, Workout } from '../../src/domain/health.ts'
import { decodeDay } from '../../src/domain/healthDecode.ts'
import { getFirebase } from '../../src/firebase/app.ts'
import { adminGet, adminList, as, clientFor, createUser, eventually, observe, PASSWORD, rejectsWith, seed, setupEmulators, teardownEmulators, ts, type TestUser } from './helpers.ts'

const OFFLINE = 'You’re offline. Check your connection and try again.'
const TZ = 'UTC'
const TODAY = dateIdFor(Date.now(), TZ)
const MONDAY = mondayOf(TODAY)

let ana: TestUser
let ben: TestUser
let cleo: TestUser

beforeAll(async () => {
  await setupEmulators()
  ana = await createUser('Ana')
  ben = await createUser('Ben')
  cleo = await createUser('Cleo')
})
afterAll(teardownEmulators)

const stops: (() => void)[] = []
/** What a screen has open: the tests' client keeps in its cache only what is listened to. */
function open<T>(start: Parameters<typeof observe<T>>[0]) {
  const live = observe<T>(start)
  stops.push(live.stop)
  return live
}
afterEach(async () => {
  await enableNetwork(getFirebase().db)
  stops.splice(0).forEach((stop) => stop())
})

const path = (user: TestUser, rest: string) => `users/${user.uid}/${rest}`
const stored = (user: TestUser, rest: string) => adminGet(path(user, rest))

/** Ana's week as her Health tab has it open, and today as it shows it right now. */
function week(user = ana) {
  const days = open(startHealthDays(user.uid, MONDAY))
  const foods = open(startHealthFood(user.uid, MONDAY))
  return {
    days,
    foods,
    day: (): HealthDay => days.current().data?.find((d) => d.date === TODAY) ?? emptyDay(TODAY, dayTargets(DEFAULT_TARGETS)),
    food: (): HealthFood => foods.current().data?.find((f) => f.date === TODAY) ?? emptyFood(TODAY, foodTargets(DEFAULT_TARGETS)),
    ready: async () => {
      await days.until((l) => !l.loading)
      await foods.until((l) => !l.loading)
    },
  }
}

describe('water', () => {
  it('counts every tap, however fast, and never goes below none', async () => {
    await as(ana)
    const w = week()
    await w.ready()
    const shown = w.day()
    // Seven taps on the same screen, before it could redraw.
    await Promise.all(Array.from({ length: 7 }, () => addWater(shown, 250)))
    expect((await stored(ana, `healthDays/${TODAY}`))?.water).toBe(1750)
    await Promise.all([addWater(shown, -250), addWater(shown, -5000), addWater(shown, 500)])
    expect(await stored(ana, `healthDays/${TODAY}`)).toMatchObject({ water: 500, t: { water: 2000, train: 4 } })
  })

  it('works without a connection and catches up', async () => {
    await as(ana)
    const w = week()
    await w.days.until((l) => l.data?.some((d) => d.water === 500) === true)
    await disableNetwork(getFirebase().db)
    const taps = [addWater(w.day(), 250), addWater(w.day(), 250)]
    await w.days.until((l) => l.data?.some((d) => d.water === 1000) === true)
    expect((await stored(ana, `healthDays/${TODAY}`))?.water).toBe(500)
    await enableNetwork(getFirebase().db)
    await Promise.all(taps)
    expect((await stored(ana, `healthDays/${TODAY}`))?.water).toBe(1000)
  })
})

describe('food', () => {
  it('adds, changes and takes back, by entry', async () => {
    await as(ana)
    const w = week()
    await w.ready()
    const cola = newEaten(FOOD_BY_ID.get('cola')!, 1, '14:05')
    const eggs = newEaten(FOOD_BY_ID.get('eggs')!, 1, '08:00')
    await eat(w.food(), [cola, eggs])
    expect((await stored(ana, `healthFood/${TODAY}`))?.eaten[cola.key]).toEqual({ f: 'cola', n: 'Cola', p: '330 ml can', k: 145, s: 34, g: 34, q: 1, at: '14:05' })
    await w.foods.until((l) => l.data?.[0]?.eaten.length === 2)
    // Half of it after all: the same entry.
    const half = { ...newEaten(FOOD_BY_ID.get('cola')!, 0.5, '14:05'), key: cola.key }
    await eat(w.food(), [half])
    await uneat(w.food(), eggs.key)
    const doc = await stored(ana, `healthFood/${TODAY}`)
    expect(Object.keys(doc?.eaten)).toEqual([cola.key])
    expect(doc?.eaten[cola.key]).toMatchObject({ q: 0.5, s: 17 })
    expect(doc?.t).toEqual({ sugar: 20, kcal: 2000 })
  })

  it('keeps what another device logged meanwhile', async () => {
    await as(ana)
    const w = week()
    await w.foods.until((l) => (l.data?.length ?? 0) > 0)
    await disableNetwork(getFirebase().db)
    const apple = newEaten(FOOD_BY_ID.get('apple')!, 1, '16:00')
    const write = eat(w.food(), [apple])
    const other = clientFor(ana.uid)
    await setDoc(doc(other, path(ana, `healthFood/${TODAY}`)), { eaten: { zz9: { f: 'tea', n: 'Tea', p: '1 cup', k: 2, s: 0, g: 0, q: 1, at: '16:01' } }, t: { sugar: 20, kcal: 2000 }, updatedAt: serverTimestamp() }, { merge: true })
    await enableNetwork(getFirebase().db)
    await write
    const names = Object.values((await stored(ana, `healthFood/${TODAY}`))?.eaten as Record<string, { n: string }>).map((e) => e.n).sort()
    expect(names).toEqual(['Apple', 'Cola', 'Tea'])
  })

  it('stops at sixty, but still lets you change one', async () => {
    await as(ana)
    const full: HealthFood = { ...emptyFood(TODAY, foodTargets(DEFAULT_TARGETS)), eaten: Array.from({ length: 60 }, (_, i) => ({ ...newEaten(FOOD_BY_ID.get('tea')!, 1, ''), key: `a${i}` })) }
    await rejectsWith(eat(full, [newEaten(FOOD_BY_ID.get('tea')!, 1, '')]), HEALTH_MSG.full)
    await eat({ ...full, date: addDays(TODAY, -40) }, [{ ...full.eaten[3], qty: 2 }])
    expect((await stored(ana, `healthFood/${addDays(TODAY, -40)}`))?.eaten.a3.q).toBe(2)
  })

  it('knows your usuals from the last two weeks', async () => {
    await as(ben)
    const cup = (id: string, key: string) => ({ ...newEaten(FOOD_BY_ID.get(id)!, 1, ''), key })
    const at = (n: number) => emptyFood(addDays(TODAY, n), foodTargets(DEFAULT_TARGETS))
    await eat(at(0), [cup('eggs', 'a1')])
    await eat(at(-3), [cup('cola', 'a1'), cup('cola', 'a2')])
    await eat(at(-20), [cup('pizza', 'a1')])
    const recent = open(startRecentFood(ben.uid, TODAY))
    const { data } = await recent.until((l) => l.data?.length === 2)
    expect(usualFoods(data!).map((e) => e.food)).toEqual(['cola', 'eggs'])
  })
})

describe('training', () => {
  let push: Workout
  const bench = (): Exercise => ({ id: 'bench1', name: 'Bench Press', sets: 4, reps: 8, kg: 77.5 })
  const workouts = () => open(startWorkouts(ana.uid))
  const aims = () => open(startAims(ana.uid))
  const savedBench = async () => ((await stored(ana, `workouts/${push.id}`))?.exercises as Exercise[])[0]
  const log = async (id: string) => (await stored(ana, `aims/${id}`))?.log

  beforeEach(() => as(ana))

  it('starts a workout with a copy of it, and a tick passes the numbers on', async () => {
    const [w, list, goals] = [week(), workouts(), aims()]
    await w.ready()
    const made = createWorkout({ name: ' Push  Day ', exercises: [bench(), { id: 'dips1', name: 'Dips', sets: 3, reps: 12 }] })
    push = made.item
    expect(push.name).toBe('Push  Day')
    await made.saved
    const aim = createAim({ name: 'bench press', unit: 'kg', from: 77.5, target: 100 })
    await aim.saved
    await list.until((l) => l.data?.length === 1)
    await goals.until((l) => l.data?.length === 1)

    await startWorkout(w.day(), push)
    await w.days.until((l) => l.data?.some((d) => d.workout) === true)
    await saveExercise(w.day(), { ...bench(), kg: 80 })
    await w.days.until(() => w.day().workout?.exercises[0].kg === 80)
    // Not done yet: nothing moved.
    expect(await savedBench()).toEqual(bench())
    await tickExercise(w.day(), 'bench1', true)
    await w.days.until(() => w.day().workout?.done.bench1 === true)
    await eventually(async () => (await savedBench()).kg === 80)
    expect(await savedBench()).toEqual({ ...bench(), kg: 80, on: TODAY })
    await eventually(async () => (await log(aim.item.id))[TODAY] === 80)

    // A typo, corrected while it's ticked.
    await saveExercise(w.day(), { ...w.day().workout!.exercises[0], kg: 82.5 })
    await eventually(async () => (await log(aim.item.id))[TODAY] === 82.5)
    await eventually(async () => (await savedBench()).kg === 82.5)

    // Not done after all.
    await w.days.until(() => w.day().workout?.exercises[0].kg === 82.5)
    await tickExercise(w.day(), 'bench1', false)
    await eventually(async () => (await log(aim.item.id))[TODAY] === undefined)
    await eventually(async () => (await savedBench()).on === undefined)
    await deleteAim(aim.item.id)
  })

  it('shows last time’s numbers, and gives them back with a tick taken back', async () => {
    await updateDoc(doc(getFirebase().db, path(ana, `workouts/${push.id}`)), { exercises: [{ ...bench(), on: addDays(TODAY, -7) }, { id: 'dips1', name: 'Dips', sets: 3, reps: 12 }], updatedAt: serverTimestamp() })
    const [w, list] = [week(), workouts()]
    await w.ready()
    const saved = (await list.until((l) => l.data?.[0]?.exercises[0].on === addDays(TODAY, -7))).data![0]
    await startWorkout(w.day(), saved)
    await w.days.until(() => w.day().workout?.exercises[0].last?.kg === 77.5)
    expect(w.day().workout).toMatchObject({ from: push.id, done: {}, exercises: [{ last: { sets: 4, reps: 8, kg: 77.5, on: addDays(TODAY, -7) } }, { name: 'Dips' }] })
    await saveExercise(w.day(), { ...w.day().workout!.exercises[0], kg: 85 })
    await w.days.until(() => w.day().workout?.exercises[0].kg === 85)
    await tickExercise(w.day(), 'bench1', true)
    await eventually(async () => (await savedBench()).on === TODAY)
    await w.days.until(() => w.day().workout?.done.bench1 === true)
    // Another workout after all: what the tick passed on comes back.
    await clearWorkout(w.day())
    await eventually(async () => (await savedBench()).on === addDays(TODAY, -7))
    expect(await savedBench()).toEqual({ ...bench(), on: addDays(TODAY, -7) })
    expect((await stored(ana, `healthDays/${TODAY}`))?.workout).toBeNull()
  })

  it('keeps a tick when the workout or the goal was deleted elsewhere', async () => {
    const [w, list, goals] = [week(), workouts(), aims()]
    await w.ready()
    const aim = createAim({ name: 'Bench Press', unit: 'kg', from: 60, target: 100 })
    await aim.saved
    await list.until((l) => l.data?.length === 1)
    await goals.until((l) => l.data?.length === 1)
    await startWorkout(w.day(), push)
    await w.days.until(() => w.day().workout !== null)
    await disableNetwork(getFirebase().db)
    const tick = tickExercise(w.day(), 'bench1', true)
    const other = clientFor(ana.uid)
    await deleteDoc(doc(other, path(ana, `workouts/${push.id}`)))
    await deleteDoc(doc(other, path(ana, `aims/${aim.item.id}`)))
    await enableNetwork(getFirebase().db)
    await tick
    expect((await stored(ana, `healthDays/${TODAY}`))?.workout.done).toEqual({ bench1: true })
    expect(await stored(ana, `workouts/${push.id}`)).toBeUndefined()
    expect(await stored(ana, `aims/${aim.item.id}`)).toBeUndefined()
  })

  it('takes extra exercises, takes them out, and ends with the last one', async () => {
    const w = week()
    await w.days.until(() => w.day().workout !== null)
    await saveExercise(w.day(), { id: 'plank1', name: ' Plank\nhold ', min: 2 })
    await w.days.until(() => w.day().workout?.exercises.length === 3)
    expect(w.day().workout?.exercises[2]).toEqual({ id: 'plank1', name: 'Plank hold', min: 2 })
    await rejectsWith(saveExercise(w.day(), { id: 'x', name: ' ' }), 'Give the exercise a name.')
    for (const id of ['bench1', 'dips1']) {
      await removeExercise(w.day(), id)
      await w.days.until(() => !w.day().workout?.exercises.some((e) => e.id === id))
    }
    expect((await stored(ana, `healthDays/${TODAY}`))?.workout.done).toEqual({})
    await removeExercise(w.day(), 'plank1')
    expect((await stored(ana, `healthDays/${TODAY}`))?.workout).toBeNull()
  })

  it('knows a rest day from no plan at all', async () => {
    const w = week()
    await w.ready()
    await setRestDay(w.day())
    expect(await stored(ana, `healthDays/${TODAY}`)).toMatchObject({ rest: true, workout: null, water: 1000 })
    await clearWorkout(w.day())
    expect(await stored(ana, `healthDays/${TODAY}`)).toMatchObject({ rest: false, workout: null })
  })

  it('a tick from a device that missed the change of workout is not a workout', async () => {
    const w = week()
    await w.ready()
    await setDoc(doc(clientFor(ana.uid), path(ana, `healthDays/${TODAY}`)), { workout: { done: { bench1: true } }, t: { water: 2000, train: 4 }, updatedAt: serverTimestamp() }, { merge: true })
    const d = await stored(ana, `healthDays/${TODAY}`)
    expect(d?.workout).toEqual({ done: { bench1: true } })
    expect(decodeDay(TODAY, d, dayTargets(DEFAULT_TARGETS)).workout).toBeNull()
  })

  it('edits and deletes saved workouts, and says what’s missing', async () => {
    const { item, saved } = createWorkout({ name: 'Legs', exercises: [{ id: 'squat1', name: 'Squat', sets: 4, reps: 6, kg: 100 }] })
    await saved
    await changeWorkout(item.id, { name: 'Leg Day', exercises: [...item.exercises, { id: 'lunge1', name: 'Lunges' }] })
    expect(await stored(ana, `workouts/${item.id}`)).toMatchObject({ name: 'Leg Day', exercises: [{ name: 'Squat' }, { name: 'Lunges' }] })
    await deleteWorkout(item.id)
    await rejectsWith(changeWorkout(item.id, { name: 'Leg Day', exercises: item.exercises }), HEALTH_MSG.gone)
    expect(() => createWorkout({ name: 'Legs', exercises: [] })).toThrow('Add at least one exercise.')
    expect(() => createWorkout({ name: ' ', exercises: item.exercises })).toThrow('Give the workout a name.')
  })

  it('a goal moves by hand too', async () => {
    const { item, saved } = createAim({ name: 'Run Without Stopping', unit: 'km', from: 2, target: 10 })
    await saved
    await logAim(item.id, addDays(TODAY, -1), 4.5)
    await logAim(item.id, TODAY, 5)
    await logAim(item.id, addDays(TODAY, -1), null)
    await changeAim(item.id, 12)
    const live = open<Aim[]>(startAims(ana.uid))
    const { data } = await live.until((l) => l.data?.[0]?.target === 12)
    expect(data![0]).toMatchObject({ name: 'Run Without Stopping', log: [{ date: TODAY, value: 5 }] })
    expect(() => createAim({ name: 'Run', unit: 'km', from: 5, target: 5 })).toThrow('Pick a goal that’s different from now.')
  })

  it('a goal with 400 results takes the next one, and lets the oldest go', async () => {
    const log = Object.fromEntries(Array.from({ length: 400 }, (_, i) => [addDays(TODAY, i - 400), 70]))
    await seed({ [`users/${ana.uid}/aims/full`]: { name: 'Bench Press', unit: 'kg', from: 60, target: 100, log, createdAt: ts(Date.now()) } })
    const live = open<Aim[]>(startAims(ana.uid))
    const full = () => live.current().data?.find((a) => a.id === 'full')
    await live.until(() => full()?.log.length === 400)
    await logAim('full', TODAY, 72.5)
    await live.until(() => full()?.log.at(-1)?.value === 72.5)
    expect([full()!.log.length, full()!.log[0].date]).toEqual([400, addDays(TODAY, -399)])
  })
})

describe('targets', () => {
  it('start with the defaults; a change counts for today, not for the past', async () => {
    await as(ben)
    const live = open(startHealthTargets(ben.uid))
    expect((await live.until((l) => !l.loading)).data).toBeNull()
    const w = week(ben)
    await w.ready()
    const past = addDays(TODAY, -3)
    await addWater(emptyDay(past, dayTargets(DEFAULT_TARGETS)), 250)
    await addWater(w.day(), 250)
    await w.days.until(() => w.day().water === 250)
    await saveHealthTargets({ water: 2500, glass: 300, sugar: 15, kcal: 1800, countKcal: false, train: 5 }, TZ)
    expect((await live.until((l) => l.data?.sugar === 15)).data).toEqual({ water: 2500, glass: 300, sugar: 15, kcal: 1800, countKcal: false, train: 5 })
    expect(await stored(ben, `healthDays/${TODAY}`)).toMatchObject({ water: 250, t: { water: 2500, train: 5 } })
    expect((await stored(ben, `healthFood/${TODAY}`))?.t).toEqual({ sugar: 15, kcal: null })
    expect((await stored(ben, `healthDays/${past}`))?.t).toEqual({ water: 2000, train: 4 })
  })

  it('are saved before anything was ever logged, and creates no empty day', async () => {
    await as(cleo)
    await saveHealthTargets({ ...DEFAULT_TARGETS, sugar: 25 }, TZ)
    expect((await stored(cleo, 'health/targets'))?.sugar).toBe(25)
    expect(await adminList(path(cleo, 'healthDays'))).toEqual([])
    expect(await adminList(path(cleo, 'healthFood'))).toEqual([])
  })
})

describe('your own foods', () => {
  it('are made, corrected and deleted', async () => {
    await as(ana)
    const { item, saved } = createFood({ name: 'Mom’s Borscht', portion: '', kcal: 220.4, sugar: 2.04, total: 1 })
    expect(item).toMatchObject({ name: 'Mom’s Borscht', portion: '1 portion', kcal: 220, sugar: 2, total: 2, own: true })
    expect(item.id).toMatch(/^own-/)
    await saved
    await changeFood(item.id, { ...item, portion: '1 bowl', total: 9.5 })
    const live = open(startMyFoods(ana.uid))
    expect((await live.until((l) => l.data?.[0]?.total === 9.5)).data).toEqual([{ ...item, portion: '1 bowl', total: 9.5 }])
    await deleteFood(item.id)
    await live.until((l) => l.data?.length === 0)
    expect(() => createFood({ name: '', portion: '', kcal: 1, sugar: 0, total: 0 })).toThrow('Give the food a name.')
    expect(() => createFood({ name: 'Cake', portion: '', kcal: 9000, sugar: 0, total: 0 })).toThrow('That’s too much for one portion.')
    expect(() => createFood({ name: 'Cake', portion: '', kcal: NaN, sugar: 0, total: 0 })).toThrow('Enter a number.')
  })

  it('from a barcode there is one of each, wherever you scan it', async () => {
    await as(ana)
    const label = { name: 'Latti Iaurt cu Căpșuni', portion: '1 cup, 150 g', kcal: 116, sugar: 10.5, total: 18 }
    const { item, saved } = createFood(label, '4841259001280')
    expect(item.id).toBe('own-b4841259001280')
    await saved
    expect(await stored(ana, 'foods/b4841259001280')).toMatchObject(label)
    await changeFood(item.id, { ...label, kcal: 120 })
    expect(await stored(ana, 'foods/b4841259001280')).toMatchObject({ ...label, kcal: 120 })
    // Another phone that hasn't heard of it can't undo what you corrected.
    await expect(createFood(label, '4841259001280').saved).rejects.toThrow()
    expect((await stored(ana, 'foods/b4841259001280'))?.kcal).toBe(120)
    await deleteFood(item.id)
    expect(await stored(ana, 'foods/b4841259001280')).toBeUndefined()
    await createFood(label, '4841259001280').saved
    expect((await stored(ana, 'foods/b4841259001280'))?.kcal).toBe(116)
    await deleteFood(item.id)
  })
})

describe('links to tasks', () => {
  it('belong to a title in a space, and start over when linked again', async () => {
    await as(ana)
    await saveHealthLink('space1', ' Gym 4 times ', 'train', 4)
    const id = linkId('space1', 'gym 4 times')
    const live = open(startHealthLinks(ana.uid))
    expect((await live.until((l) => l.data?.length === 1)).data).toEqual([{ id, spaceId: 'space1', title: 'Gym 4 times', kind: 'train', days: 4, week: null }])
    await markLinkTicked(id, MONDAY)
    await live.until((l) => l.data?.[0].week === MONDAY)
    await saveHealthLink('space1', 'Gym 4 Times', 'water', 9)
    expect((await live.until((l) => l.data?.[0].kind === 'water')).data![0]).toMatchObject({ id, days: 7, week: null })
    // A new title takes the link along, with this week's mark; the old one has none left.
    await markLinkTicked(id, MONDAY)
    await moveHealthLink((await live.until((l) => l.data?.[0].week === MONDAY)).data![0], 'Gym 5 times')
    const moved = (await live.until((l) => l.data?.[0].title === 'Gym 5 times')).data!
    expect(moved).toEqual([{ id: linkId('space1', 'gym 5 times'), spaceId: 'space1', title: 'Gym 5 times', kind: 'water', days: 7, week: MONDAY }])
    await moveHealthLink(moved[0], 'gym 5 TIMES')
    expect(live.current().data).toEqual(moved)
    await saveHealthLink('space1', 'GYM 5 TIMES', null, 1)
    await live.until((l) => l.data?.length === 0)
  })
})

describe('sharing with a friend', () => {
  const befriend = async (a: TestUser, b: TestUser) => {
    await as(a)
    await askFriend(b.uid)
    await as(b)
    await acceptFriend(a.uid)
  }
  /** What `user`'s app makes of the approvals it can see. */
  const view = async (user: TestUser, ok: (v: SharesView) => boolean) => {
    const [given, got, friends] = [open(startShares(user.uid, 'owner')), open(startShares(user.uid, 'viewer')), open(startFriendships(user.uid))]
    const now = () => given.current().data && got.current().data && friends.current().data && sharesView([...given.current().data!, ...got.current().data!], friends.current().data!.friends, user.uid)
    await eventually(() => {
      const v = now()
      return v !== undefined && ok(v)
    })
    return now()
  }
  const sees = async (what: 'days' | 'food' | 'aims') => {
    const start: Start<unknown> = what === 'aims' ? startAims(ana.uid) : what === 'days' ? startHealthDays(ana.uid, MONDAY) : startHealthFood(ana.uid, MONDAY)
    const live = open(start)
    // The device's cache may answer first (the tests switch accounts on one client); the server's word is the last.
    await new Promise((resolve) => setTimeout(resolve, 400))
    return live.current().error === null
  }

  it('is refused for anyone who isn’t a friend, and without a connection', async () => {
    await as(ana)
    await rejectsWith(shareHealth(ben.uid, 'training'), HEALTH_MSG.notFriends)
    await rejectsWith(shareHealth(ana.uid, 'all'), HEALTH_MSG.notFriends)
    await as(ben)
    expect(await sees('days')).toBe(false)
  })

  it('shows a friend exactly what was approved, until it is taken back', async () => {
    await befriend(ana, ben)
    await as(ana)
    await shareHealth(ben.uid, 'training')
    expect(await view(ana, (v) => v.mine[ben.uid] !== undefined)).toEqual({ mine: { [ben.uid]: 'training' }, theirs: {} })
    await as(ben)
    expect(await view(ben, (v) => v.theirs[ana.uid] !== undefined)).toEqual({ mine: {}, theirs: { [ana.uid]: 'training' } })
    expect([await sees('days'), await sees('aims'), await sees('food')]).toEqual([true, true, false])
    await as(ana)
    await shareHealth(ben.uid, 'all')
    await as(ben)
    expect(await sees('food')).toBe(true)
    // Ana's day, as Ben reads it.
    const days = open(startHealthDays(ana.uid, MONDAY))
    expect((await days.until((l) => (l.data?.length ?? 0) > 0)).data?.find((d) => d.date === TODAY)?.water).toBe(1000)
    await as(ana)
    await shareHealth(ben.uid, null)
    expect(await view(ana, (v) => v.mine[ben.uid] === undefined)).toEqual({ mine: {}, theirs: {} })
    await as(ben)
    expect([await sees('days'), await sees('aims'), await sees('food')]).toEqual([false, false, false])
  })

  it('can be ended by the friend, and changes nothing without a connection', async () => {
    await as(ana)
    await shareHealth(ben.uid, 'all')
    await disableNetwork(getFirebase().db)
    await rejectsWith(shareHealth(ben.uid, null), OFFLINE)
    await enableNetwork(getFirebase().db)
    expect((await adminGet(`healthShares/${ana.uid}_${ben.uid}`))?.level).toBe('all')
    await as(ben)
    await stopSeeingHealth(ana.uid)
    expect(await adminList('healthShares')).toEqual([])
    // Again, with nothing there: fine.
    await stopSeeingHealth(ana.uid)
  })

  it('ends with the friendship, both ways, and doesn’t come back with it', async () => {
    await as(ana)
    await shareHealth(ben.uid, 'all')
    await as(ben)
    await shareHealth(ana.uid, 'training')
    expect(await adminList('healthShares')).toHaveLength(2)
    const old = await adminGet(`healthShares/${ana.uid}_${ben.uid}`)
    await removeFriend(ana.uid)
    expect(await adminList('healthShares')).toEqual([])
    // An older app would have left the approval behind.
    await seed({ [`healthShares/${ana.uid}_${ben.uid}`]: old! })
    expect(await sees('days')).toBe(false)
    await befriend(ana, ben)
    expect(await sees('days')).toBe(false)
    expect(await view(ben, (v) => Object.keys(v.theirs).length === 0)).toEqual({ mine: {}, theirs: {} })
  })

  it('drops what is loaded of a friend the moment they stop, and starts over when they share again', async () => {
    await as(ana)
    await shareHealth(ben.uid, 'all')
    const id = `healthShares/${ana.uid}_${ben.uid}`
    const share = (await adminGet(id))!
    await as(ben)
    const [shares, days] = [healthKeys.shares(ben.uid, 'viewer'), healthKeys.days(ben.uid, ana.uid, MONDAY)]
    const releases = [watch(shares, startShares(ben.uid, 'viewer'), () => {}), watch(days, startHealthDays(ana.uid, MONDAY), () => {})]
    const water = () => peek<HealthDay[]>(days).data?.find((d) => d.date === TODAY)?.water
    try {
      await eventually(() => water() === 1000)
      // Ana stops it on her phone while Ben has it open.
      const hers = clientFor(ana.uid)
      await deleteDoc(doc(hers, id))
      await eventually(() => peek(days).data === undefined)
      await new Promise((resolve) => setTimeout(resolve, 400))
      expect(water()).toBeUndefined()
      await setDoc(doc(hers, id), { ...share, at: serverTimestamp() })
      await eventually(() => water() === 1000)
    } finally {
      releases.forEach((release) => release())
    }
  })

  it('knows which of its copies hold a friend’s health', () => {
    for (const key of [healthKeys.days('me', 'ana', MONDAY), healthKeys.food('me', 'ana', MONDAY), healthKeys.aims('me', 'ana')]) {
      expect(isHealthOf(key, 'me', 'ana')).toBe(true)
      expect(isHealthOf(key, 'me', 'an')).toBe(false)
      expect(isHealthOf(key, 'ana', 'ana')).toBe(false)
    }
    expect(isHealthOf(healthKeys.targets('me'), 'me', 'me')).toBe(false)
  })
})

describe('deleting your account', () => {
  it('leaves nothing of your health, nor any approval you were in', async () => {
    await as(cleo)
    const dan = await createUser('Dan')
    await askFriend(cleo.uid)
    await as(cleo)
    await acceptFriend(dan.uid)
    await shareHealth(dan.uid, 'all')
    await as(dan)
    await shareHealth(cleo.uid, 'training')
    await as(cleo)
    const names = ['health', 'healthDays', 'healthFood', 'foods', 'workouts', 'aims', 'healthLinks']
    const PAST = ts(Date.now() - 1000)
    await seed(Object.fromEntries(names.map((name) => [path(cleo, `${name}/${name === 'health' ? 'targets' : 'x1'}`), { at: PAST }])))
    await deleteMyAccount(PASSWORD)
    for (const name of names) expect(await adminList(path(cleo, name)), name).toEqual([])
    expect((await adminList('healthShares')).filter((id) => id.includes(cleo.uid))).toEqual([])
  })
})
