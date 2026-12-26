// Friends add tasks to your list (SPEC §14), through the functions the screens call, against the emulators and the
// real rules.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { doc, serverTimestamp, setDoc } from 'firebase/firestore'
import { acceptOffer, declineOffer, leaveSpace, offerTask, savePlan, takeBackOffer } from '../../src/data/api.ts'
import { countWaiting, OFFER_MSG, offersKey, startAllOffers, startOffers } from '../../src/data/offers.ts'
import { forget } from '../../src/data/store.ts'
import { NOT_IN_SPACE, TAKEN_BACK } from '../../src/data/weeks.ts'
import { newOfferTask, offeredBy, offeredTask, offersOn, waitingFor } from '../../src/domain/offers.ts'
import { addWeeks, weekIdFor } from '../../src/domain/time.ts'
import type { Offer, Space } from '../../src/domain/types.ts'
import {
  adminDelete, adminGet, adminList, adminSpace, as, clientFor, createUser, DAY, observe, rejectsWith, resetClock, seed, setupEmulators, spaceDoc, teardownEmulators, ts, weekDoc, type TestUser,
} from './helpers.ts'

let ana: TestUser
let ben: TestUser
let lena: TestUser
let space: Space
let n = 0

const W1 = weekIdFor(Date.now(), 'UTC')
const W2 = addWeeks(W1, 1)
const path = (id: string) => `spaces/${space.id}/offers/${id}`
const planPath = (user: TestUser, week = W1) => `spaces/${space.id}/weeks/${week}/plans/${user.uid}`

/** The space's offers as the app's listener has them, once there are `count`, one of them as `some` (its own copy can
 *  come first). */
async function offers(count: number, some: (o: Offer) => boolean = () => true): Promise<Offer[]> {
  const live = observe(startOffers(space.id))
  const state = await live.until((l) => l.data?.length === count && l.data.some(some))
  live.stop()
  return state.data!
}

beforeAll(async () => {
  await setupEmulators()
  resetClock()
  ana = await createUser('Ana')
  ben = await createUser('Ben')
  lena = await createUser('Lena')
})
afterAll(teardownEmulators)

beforeEach(async () => {
  resetClock()
  const id = `film${++n}`
  await seed({ [`spaces/${id}`]: spaceDoc({ ownerId: ana.uid, memberIds: [ana.uid, ben.uid, lena.uid] }) })
  space = await adminSpace(id)
})
afterEach(() => forget(offersKey(lena.uid, space.id)))

describe('putting a task on a friend’s list', () => {
  it('waits there for everyone to see, tidied, with its steps', async () => {
    await as(ben)
    await offerTask(space, lena.uid, { title: ' Run\n5 km ', steps: ['Shoes', '  ', 'Run '], week: W1 })
    expect(await adminGet(path(`${lena.uid}_${ben.uid}_1`))).toEqual({
      to: lena.uid, by: ben.uid, task: expect.stringMatching(new RegExp(`^f_${ben.uid}_[a-z0-9]{10}$`)), title: 'Run 5 km', steps: ['Shoes', 'Run'], week: W1, at: expect.anything(),
    })
    await as(ana)
    const [offer] = await offers(1)
    expect(offer).toMatchObject({ to: lena.uid, by: ben.uid, title: 'Run 5 km', steps: ['Shoes', 'Run'], no: null })
    expect(offeredBy(offer.task)).toBe(ben.uid)
  })

  it('checks the task with the planner’s words, before writing', async () => {
    await as(ben)
    await rejectsWith(offerTask(space, lena.uid, { title: '  ', week: W1 }), 'Give the task a title.')
    await rejectsWith(offerTask(space, lena.uid, { title: 'x'.repeat(121), week: W1 }), 'Keep each task under 120 characters.')
    await rejectsWith(offerTask(space, lena.uid, { title: 'Run', steps: Array(9).fill('Step'), week: W1 }), 'A task can have up to 8 steps.')
    expect(await adminList(`spaces/${space.id}/offers`)).toEqual([])
  })

  it('takes five at a time, a second try of the same one changes nothing, and a freed slot is used again', async () => {
    await as(ben)
    const first = newOfferTask(ben.uid)
    await offerTask(space, lena.uid, { task: first, title: 'One', week: W1 })
    await offerTask(space, lena.uid, { task: first, title: 'One', week: W1 })
    for (const title of ['Two', 'Three', 'Four', 'Five']) await offerTask(space, lena.uid, { title, week: W1 })
    await rejectsWith(offerTask(space, lena.uid, { title: 'Six', week: W1 }), OFFER_MSG.full)
    // Somebody else’s list, and somebody else, have slots of their own.
    await offerTask(space, ana.uid, { title: 'One for Ana', week: W1 })
    const all = await offers(6)
    const three = all.find((o) => o.title === 'Three')!
    await as(lena)
    await declineOffer(space, three)
    await as(ben)
    await offerTask(space, lena.uid, { title: 'Six', week: W1 })
    expect((await offers(6, (o) => o.title === 'Six')).map((o) => o.title).sort()).toEqual(['Five', 'Four', 'One', 'One for Ana', 'Six', 'Two'])
  })

  it('makes room by clearing one of yours nobody sees any more', async () => {
    const old = (i: number, days: number) => ({ to: lena.uid, by: ben.uid, task: `f_${ben.uid}_abcdefghi${i}`, title: `Old ${i}`, week: W1, at: ts(Date.now() - days * DAY) })
    await seed(Object.fromEntries([1, 2, 3, 4, 5].map((i) => [path(`${lena.uid}_${ben.uid}_${i}`), old(i, i === 4 ? 29 : 2)])))
    await as(ben)
    await offerTask(space, lena.uid, { title: 'New', week: W1 })
    expect(await adminGet(path(`${lena.uid}_${ben.uid}_4`))).toMatchObject({ title: 'New' })
    await rejectsWith(offerTask(space, lena.uid, { title: 'More', week: W1 }), OFFER_MSG.full)
  })

  it('says who isn’t there any more, on a stale copy of the space', async () => {
    const before = space
    await seed({ [`spaces/${space.id}`]: spaceDoc({ ownerId: ana.uid, memberIds: [ana.uid, ben.uid] }) })
    await as(ben)
    await rejectsWith(offerTask(before, lena.uid, { title: 'Run', week: W1 }), OFFER_MSG.gone)
    await seed({ [`spaces/${space.id}`]: spaceDoc({ ownerId: ana.uid, memberIds: [ana.uid, lena.uid] }) })
    await rejectsWith(offerTask(before, lena.uid, { title: 'Run', week: W1 }), NOT_IN_SPACE)
  })
})

describe('answering one', () => {
  it('is taken back while it waits, and never after somebody answered', async () => {
    await as(ben)
    await offerTask(space, lena.uid, { title: 'Run', week: W1 })
    const [offer] = await offers(1)
    await takeBackOffer(space, offer)
    await takeBackOffer(space, offer)
    expect(await adminList(`spaces/${space.id}/offers`)).toEqual([])
    // Its slot holds another task by now: the old copy leaves it alone.
    await offerTask(space, lena.uid, { title: 'Swim', week: W1 })
    await takeBackOffer(space, offer)
    expect(await adminGet(path(offer.id))).toMatchObject({ title: 'Swim' })
  })

  it('is declined once, and its author clears it', async () => {
    await as(ben)
    await offerTask(space, lena.uid, { title: 'Run', week: W1 })
    const [offer] = await offers(1)
    await as(lena)
    await declineOffer(space, offer)
    const [declined] = await offers(1, (o) => o.no !== null)
    expect(declined.no).toBeGreaterThan(0)
    await declineOffer(space, offer)
    expect((await adminGet(path(offer.id)))?.no.toMillis()).toBe(declined.no)
    await as(ben)
    await takeBackOffer(space, declined)
    expect(await adminList(`spaces/${space.id}/offers`)).toEqual([])
  })

  it('goes on the list with the save that takes it in, before the lock', async () => {
    await seed({ [`spaces/${space.id}/weeks/${W1}`]: weekDoc('planning', space.memberIds) })
    await as(ben)
    await offerTask(space, lena.uid, { title: 'Run', steps: ['Shoes'], week: W1 })
    await offerTask(space, lena.uid, { title: 'Swim', week: W1 })
    const run = (await offers(2)).find((o) => o.title === 'Run')!
    await as(lena)
    await savePlan(space, W1, [{ id: 'mine', title: 'Edit' }, offeredTask(run)], [run])
    expect((await adminGet(planPath(lena)))?.tasks).toEqual([{ id: 'mine', title: 'Edit' }, { id: run.task, title: 'Run', subs: [expect.stringMatching(/\|Shoes$/)] }])
    expect((await offers(1))[0].title).toBe('Swim')
  })

  it('is added like any task after the lock, with its offer gone, once', async () => {
    await seed({
      [`spaces/${space.id}/weeks/${W1}`]: weekDoc('active', space.memberIds),
      [planPath(lena)]: { tasks: [{ id: 'mine', title: 'Edit' }], updatedAt: ts(Date.now() - DAY) },
    })
    await as(ben)
    await offerTask(space, lena.uid, { title: 'Run', week: W1 })
    const [offer] = await offers(1)
    await as(lena)
    await acceptOffer(space, W1, offer)
    const plan = await adminGet(planPath(lena))
    expect(plan?.tasks).toEqual([{ id: 'mine', title: 'Edit' }, { id: offer.task, title: 'Run' }])
    expect(Object.keys(plan?.added)).toEqual([offer.task])
    expect(await adminList(`spaces/${space.id}/offers`)).toEqual([])
    // A second try, after an answer that got lost, says it's there.
    await acceptOffer(space, W1, offer)
    expect((await adminGet(planPath(lena)))?.tasks).toHaveLength(2)
  })

  it('isn’t added when it was taken back meanwhile, or when the list is full', async () => {
    const tasks = Array.from({ length: 25 }, (_, i) => ({ id: `t${i}`, title: `Task ${i}` }))
    await seed({ [`spaces/${space.id}/weeks/${W1}`]: weekDoc('active', space.memberIds), [planPath(lena)]: { tasks, updatedAt: ts(Date.now() - DAY) } })
    await as(ben)
    await offerTask(space, lena.uid, { title: 'Run', week: W1 })
    const [offer] = await offers(1)
    await as(lena)
    await rejectsWith(acceptOffer(space, W1, offer), 'You can plan up to 25 tasks a week.')
    expect(await adminGet(path(offer.id))).toBeDefined()
    await adminDelete(path(offer.id))
    await rejectsWith(acceptOffer(space, W1, offer), TAKEN_BACK)
    expect((await adminGet(planPath(lena)))?.tasks).toHaveLength(25)
  })
})

describe('leaving', () => {
  it('takes your offers along, in both directions, and leaves the others’', async () => {
    const at = ts(Date.now() - DAY)
    const seedOffer = (to: TestUser, by: TestUser) => ({ [path(`${to.uid}_${by.uid}_1`)]: { to: to.uid, by: by.uid, task: `f_${by.uid}_abcdefghij`, title: 'Run', week: W1, at } })
    await seed({ ...seedOffer(lena, ben), ...seedOffer(ben, lena), ...seedOffer(ana, lena), ...seedOffer(ana, ben) })
    await as(lena)
    await leaveSpace(space.id)
    expect(await adminList(`spaces/${space.id}/offers`)).toEqual([`${ana.uid}_${ben.uid}_1`])
    expect((await adminGet(`spaces/${space.id}`))?.memberIds).toEqual([ana.uid, ben.uid])
  })
})

describe('how many wait for you', () => {
  it('counts every space, and only what still stands', async () => {
    const other = `other${n}`
    await seed({ [`spaces/${other}`]: spaceDoc({ ownerId: ben.uid, memberIds: [ben.uid, lena.uid], extra: { judges: [lena.uid] } }) })
    await as(ben)
    await offerTask(space, lena.uid, { title: 'Run', week: W1 })
    await offerTask(space, lena.uid, { title: 'Swim', week: W2 })
    await offerTask(space, ana.uid, { title: 'Not yours', week: W1 })
    // She only judges there: no list to wait on.
    await offerTask(await adminSpace(other), lena.uid, { title: 'Judge', week: W1 })
    await as(lena)
    const live = observe(startAllOffers(lena.uid, [other, space.id].sort()))
    const { data } = await live.until((l) => (l.data?.[space.id]?.length ?? 0) === 3 && l.data?.[other]?.length === 1)
    live.stop()
    const spaces = [space, await adminSpace(other)]
    expect(countWaiting(spaces, data!, lena.uid, Date.now())).toBe(2)
    expect(waitingFor(data![space.id], space, lena.uid, null, Date.now()).map((o) => o.title)).toEqual(['Run', 'Swim'])
    expect(Object.keys(offersOn(data![space.id], space, W2, null, ana.uid, Date.now()))).toContain(lena.uid)
  })
})

it('someone outside the space reads none of it', async () => {
  await seed({ [path(`${lena.uid}_${ben.uid}_1`)]: { to: lena.uid, by: ben.uid, task: `f_${ben.uid}_abcdefghij`, title: 'Run', week: W1, at: ts(Date.now()) } })
  const zoe = await createUser('Zoe')
  const live = observe(startOffers(space.id))
  expect((await live.until((l) => l.error !== null)).data).toBeUndefined()
  live.stop()
  await expect(setDoc(doc(clientFor(zoe.uid), path(`${lena.uid}_${zoe.uid}_1`)), { to: lena.uid, by: zoe.uid, task: newOfferTask(zoe.uid), title: 'Spam', week: W1, at: serverTimestamp() })).rejects.toMatchObject({ code: 'permission-denied' })
  await rejectsWith(offerTask(space, lena.uid, { title: 'Spam', week: W1 }), NOT_IN_SPACE)
})
