// Friends' tasks (SPEC §14): spaces/{id}/offers/{to}_{by}_{n}. Any member puts a task on another member's list; it
// waits until they accept it (their own list write, and the offer deleted) or decline it (`no`).
import { describe, expect, test } from 'vitest'
import {
  collection, deleteDoc, deleteField, doc, getDoc, getDocs, runTransaction, serverTimestamp, setDoc, updateDoc, writeBatch,
  type DocumentData, type Firestore,
} from 'firebase/firestore'
import { decodeOffer } from '../../src/domain/decode.ts'
import { newOfferTask } from '../../src/domain/offers.ts'
import { addDays, allDenied, allowed, DAY, denied, fullTask, HOUR, mondayOf, spaceDoc, ts, useRulesEnv, weekDoc } from './helpers.ts'

const { db, seed, clear } = useRulesEnv()

const THIS = mondayOf('utc')
const NEXT = mondayOf('utc', 1)
const ago = (ms: number) => ts(Date.now() - ms)
const omit = (d: DocumentData, key: string): DocumentData => Object.fromEntries(Object.entries(d).filter(([k]) => k !== key))

/** What offerTask writes: `by`'s task for `to`. */
const offer = (to: string, by: string, extra: DocumentData = {}): DocumentData => ({ to, by, task: newOfferTask(by), title: 'Run 5 km', week: THIS, at: serverTimestamp(), ...extra })
const stored = (to: string, by: string, extra: DocumentData = {}) => offer(to, by, { at: ago(HOUR), ...extra })
const ref = (fs: Firestore, id: string, space = 's1') => doc(fs, `spaces/${space}/offers/${id}`)

/** s1: alice, bob and carol play, dan judges. */
async function setup(docs: Record<string, DocumentData> = {}) {
  await clear()
  await seed({
    'spaces/s1': spaceDoc(['alice', 'bob', 'carol', 'dan'], { judges: ['dan'] }),
    'spaces/s2': spaceDoc(['zoe', 'yan']),
    ...Object.fromEntries(Object.entries(docs).map(([p, d]) => [`spaces/s1/${p}`, d])),
  })
}

describe('friends’ tasks: adding one', () => {
  test('any member, a judge too, puts one on another member’s list', async () => {
    await setup()
    await allowed(setDoc(ref(db('bob'), 'alice_bob_1'), offer('alice', 'bob')))
    await allowed(setDoc(ref(db('bob'), 'alice_bob_5'), offer('alice', 'bob', { week: NEXT, steps: ['Shoes'] })))
    await allowed(setDoc(ref(db('dan'), 'alice_dan_1'), offer('alice', 'dan', { title: 'Ж'.repeat(120), steps: Array(8).fill('Ж'.repeat(120)) })))
    expect((await getDocs(collection(db('carol'), 'spaces/s1/offers'))).size).toBe(3)
  })

  test('not for yourself, for or by someone outside, or in someone else’s name', async () => {
    await setup()
    const bob = db('bob')
    await allDenied({
      'for yourself': () => setDoc(ref(bob, 'bob_bob_1'), offer('bob', 'bob')),
      'for someone outside': () => setDoc(ref(bob, 'zoe_bob_1'), offer('zoe', 'bob')),
      'by someone outside': () => setDoc(ref(db('zoe'), 'alice_zoe_1'), offer('alice', 'zoe')),
      'in carol’s name': () => setDoc(ref(bob, 'alice_carol_1'), offer('alice', 'carol')),
      'in carol’s name, own id': () => setDoc(ref(bob, 'alice_bob_1'), offer('alice', 'carol')),
      'with carol’s task id': () => setDoc(ref(bob, 'alice_bob_1'), offer('alice', 'bob', { task: newOfferTask('carol') })),
      'signed out': () => setDoc(ref(db(), 'alice_bob_1'), offer('alice', 'bob')),
      'in a space you’re not in': () => setDoc(ref(bob, 'zoe_bob_1', 's2'), offer('zoe', 'bob')),
    })
  })

  test('the five slots, and nothing else, as ids', async () => {
    await setup()
    const at = (id: string, d = offer('alice', 'bob')) => () => setDoc(ref(db('bob'), id), d)
    await allDenied({
      'slot 0': at('alice_bob_0'),
      'slot 6': at('alice_bob_6'),
      'slot 11': at('alice_bob_11'),
      'no slot': at('alice_bob'),
      'the pair turned round': at('bob_alice_1'),
      'another pair': at('carol_bob_1'),
      'a pattern for a name': at('alice_bob_1', offer('.*', 'bob')),
      'a name that isn’t text': at('alice_bob_1', offer('alice', 'bob', { to: 7 })),
    })
  })

  test('exactly the fields, each in its shape', async () => {
    await setup()
    const put = (extra: DocumentData) => () => setDoc(ref(db('bob'), 'alice_bob_1'), offer('alice', 'bob', extra))
    const without = (key: string) => () => setDoc(ref(db('bob'), 'alice_bob_1'), omit(offer('alice', 'bob'), key))
    await allDenied({
      ...Object.fromEntries(['to', 'by', 'task', 'title', 'week', 'at'].map((key) => [`without ${key}`, without(key)])),
      'an extra field': put({ done: true }),
      'declined from the start': put({ no: serverTimestamp() }),
      'an empty title': put({ title: '' }),
      'a blank title': put({ title: ' \n ' }),
      'a title of 121': put({ title: 'x'.repeat(121) }),
      'a title that isn’t text': put({ title: 5 }),
      'no steps, as a list': put({ steps: [] }),
      'nine steps': put({ steps: Array(9).fill('x') }),
      'an empty step': put({ steps: ['a', ''] }),
      'a step of 121': put({ steps: ['x'.repeat(121)] }),
      'steps in a map': put({ steps: { 0: 'a' } }),
      'a step that is a map': put({ steps: [{ a: 1 }] }),
      'a step on two lines': put({ steps: ['a\nb', 'c', 'd', 'e', 'f', 'g', 'h', 'i'] }),
      'a task id without its author': put({ task: 'abcdefghij' }),
      'a task id too long': put({ task: `${newOfferTask('bob')}x` }),
      'its own time': put({ at: ago(1000) }),
      'a week that isn’t a Monday': put({ week: addDays(THIS, 1) }),
      'a week long over': put({ week: mondayOf('utc', -3) }),
      'a week far ahead': put({ week: mondayOf('utc', 4) }),
      'a date that doesn’t exist': put({ week: '2027-02-31' }),
      'a week that isn’t text': put({ week: 5 }),
    })
  })

  test('a number for a step gets through, and is no step', async () => {
    // The rules read the joined list, where 5 is "5"; decodeOffer keeps text only.
    await setup()
    await allowed(setDoc(ref(db('bob'), 'alice_bob_1'), offer('alice', 'bob', { steps: ['Shoes', 5] })))
    const snap = await getDoc(ref(db('alice'), 'alice_bob_1'))
    expect(decodeOffer(snap.id, snap.data(), (v) => (v as { toMillis(): number } | undefined)?.toMillis() ?? null)?.steps).toEqual(['Shoes'])
  })

  test('a waiting one isn’t overwritten, a declined one is', async () => {
    await setup({ 'offers/alice_bob_1': stored('alice', 'bob'), 'offers/alice_bob_2': stored('alice', 'bob', { no: ago(60_000) }) })
    await denied(setDoc(ref(db('bob'), 'alice_bob_1'), offer('alice', 'bob', { title: 'Something else' })))
    await denied(setDoc(ref(db('carol'), 'alice_bob_2'), offer('alice', 'bob')))
    await denied(setDoc(ref(db('alice'), 'alice_bob_2'), offer('alice', 'bob')))
    await allowed(setDoc(ref(db('bob'), 'alice_bob_2'), offer('alice', 'bob', { title: 'Something else' })))
    expect((await getDoc(ref(db('alice'), 'alice_bob_2'))).data()).not.toHaveProperty('no')
  })
})

describe('friends’ tasks: answering one', () => {
  test('only the one it’s for declines it, once, with the server’s time', async () => {
    await setup({ 'offers/alice_bob_1': stored('alice', 'bob') })
    const no = (uid: string, extra: DocumentData = {}) => () => updateDoc(ref(db(uid), 'alice_bob_1'), { no: serverTimestamp(), ...extra })
    await allDenied({
      'its author': no('bob'),
      'another member': no('carol'),
      'someone outside': no('zoe'),
      'with another title': no('alice', { title: 'Walk' }),
      'with its own time': no('alice', { no: ago(1) }),
      'moved to another week': () => updateDoc(ref(db('alice'), 'alice_bob_1'), { week: NEXT }),
      'reworded by its author': () => updateDoc(ref(db('bob'), 'alice_bob_1'), { title: 'Walk' }),
    })
    await allowed(no('alice')())
    await allDenied({
      'declined again': no('alice'),
      'taken back': () => updateDoc(ref(db('alice'), 'alice_bob_1'), { no: deleteField() }),
    })
  })

  test('either of the two deletes it, also when it’s gone', async () => {
    await setup({ 'offers/alice_bob_1': stored('alice', 'bob'), 'offers/alice_bob_2': stored('alice', 'bob') })
    await allDenied({
      'another member': () => deleteDoc(ref(db('carol'), 'alice_bob_1')),
      'someone outside': () => deleteDoc(ref(db('zoe'), 'alice_bob_1')),
      'signed out': () => deleteDoc(ref(db(), 'alice_bob_1')),
    })
    await allowed(deleteDoc(ref(db('bob'), 'alice_bob_1')))
    await allowed(deleteDoc(ref(db('bob'), 'alice_bob_1')))
    await allowed(deleteDoc(ref(db('alice'), 'alice_bob_2')))
  })

  test('someone who left can still clean up, and nothing more', async () => {
    await setup({ 'offers/alice_bob_1': stored('alice', 'bob') })
    await seed({ 'spaces/s1': spaceDoc(['alice', 'carol', 'dan']) })
    const bob = db('bob')
    await denied(getDocs(collection(bob, 'spaces/s1/offers')))
    await denied(getDoc(ref(bob, 'alice_bob_1')))
    await denied(setDoc(ref(bob, 'alice_bob_2'), offer('alice', 'bob')))
    await allowed(deleteDoc(ref(bob, 'alice_bob_1')))
  })

  test('accepting before the lock: the whole list and the offer in one batch, even a full one', async () => {
    const mine = stored('alice', 'bob', { steps: Array(8).fill('Ж'.repeat(120)) })
    await setup({ [`weeks/${THIS}`]: weekDoc('planning', ['alice', 'bob', 'carol', 'dan']), 'offers/alice_bob_1': mine, 'offers/alice_carol_2': stored('alice', 'carol') })
    const alice = db('alice')
    const batch = writeBatch(alice)
    const task = { id: mine.task, title: mine.title, subs: Array.from({ length: 8 }, (_, j) => `s${j}|${'Ж'.repeat(120)}`) }
    batch.set(doc(alice, `spaces/s1/weeks/${THIS}/plans/alice`), { tasks: [...Array.from({ length: 24 }, (_, i) => fullTask(i)), task], updatedAt: serverTimestamp() })
    batch.delete(ref(alice, 'alice_bob_1'))
    batch.delete(ref(alice, 'alice_carol_2'))
    await allowed(batch.commit())
    expect((await getDocs(collection(alice, 'spaces/s1/offers'))).size).toBe(0)
  })

  test('accepting after the lock: the add and the offer in one transaction', async () => {
    const mine = stored('alice', 'bob')
    await setup({ [`weeks/${THIS}`]: { ...weekDoc('active', ['alice', 'bob', 'carol', 'dan']), judges: ['dan'] }, [`weeks/${THIS}/plans/alice`]: { tasks: [{ id: 'k1', title: 'Edit' }], updatedAt: ago(DAY) }, 'offers/alice_bob_1': mine })
    const alice = db('alice')
    const plan = doc(alice, `spaces/s1/weeks/${THIS}/plans/alice`)
    await allowed(runTransaction(alice, async (tx) => {
      const [p, o] = [await tx.get(plan), await tx.get(ref(alice, 'alice_bob_1'))]
      tx.update(plan, { tasks: [...p.get('tasks'), { id: o.get('task'), title: o.get('title') }], added: { [o.get('task')]: serverTimestamp() }, updatedAt: serverTimestamp() })
      tx.delete(o.ref)
    }))
    expect((await getDoc(plan)).get('tasks')).toHaveLength(2)
  })

  test('nobody puts it on the list for them', async () => {
    const mine = stored('alice', 'bob')
    await setup({ [`weeks/${THIS}`]: weekDoc('planning', ['alice', 'bob', 'carol', 'dan']), 'offers/alice_bob_1': mine })
    const bob = db('bob')
    await denied(setDoc(doc(bob, `spaces/s1/weeks/${THIS}/plans/alice`), { tasks: [{ id: mine.task, title: mine.title }], updatedAt: serverTimestamp() }))
  })
})

describe('friends’ tasks: who sees them', () => {
  test('members only', async () => {
    await setup({ 'offers/alice_bob_1': stored('alice', 'bob') })
    await allowed(getDoc(ref(db('carol'), 'alice_bob_1')))
    // A free slot reads as missing, which offerTask's transaction needs.
    await allowed(getDoc(ref(db('bob'), 'alice_bob_2')))
    await denied(getDocs(collection(db('zoe'), 'spaces/s1/offers')))
    await denied(getDocs(collection(db(), 'spaces/s1/offers')))
  })
})
