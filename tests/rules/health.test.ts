// Health (SPEC §13.5): seven private collections under users/{uid}, and healthShares/{owner}_{viewer}, the approval
// that lets one friend read days and training goals, and food at the level 'all'.
import { describe, test } from 'vitest'
import {
  collection, deleteDoc, deleteField, doc, documentId, getDoc, getDocs, orderBy, query, runTransaction, serverTimestamp, setDoc,
  Timestamp, updateDoc, where, writeBatch, type DocumentData, type Firestore,
} from 'firebase/firestore'
import { allDenied, allowed, DAY, denied, pairEntry, profileDoc, ts, useRulesEnv } from './helpers.ts'

const { db, seed } = useRulesEnv()

const PAST = ts(Date.now() - 100 * DAY)
const now = () => serverTimestamp()
const DATE = '2026-12-24'

const at = (fs: Firestore, path: string, uid = 'alice') => doc(fs, `users/${uid}/${path}`)

const targets = (extra: DocumentData = {}): DocumentData => ({ water: 2000, glass: 250, sugar: 20, kcal: 2000, countKcal: true, train: 4, updatedAt: now(), ...extra })
const T = { water: 2000, train: 4 }
const day = (extra: DocumentData = {}): DocumentData => ({ water: 750, t: T, updatedAt: now(), ...extra })
const exercise = (id: string, extra: DocumentData = {}): DocumentData => ({ id, name: 'Bench Press', sets: 3, reps: 8, kg: 80, ...extra })
const workout = (extra: DocumentData = {}): DocumentData => ({ from: 'w1', name: 'Push Day', exercises: [exercise('e1'), exercise('e2')], done: { e1: true }, ...extra })
const entry = (extra: DocumentData = {}): DocumentData => ({ f: 'cola', n: 'Cola', p: '330 ml can', k: 145, s: 34, g: 34, q: 1, at: '14:05', ...extra })
const food = (extra: DocumentData = {}): DocumentData => ({ eaten: { k1: entry() }, t: { sugar: 20, kcal: 2000 }, updatedAt: now(), ...extra })
const own = (extra: DocumentData = {}): DocumentData => ({ name: 'Mom’s Borscht', portion: '1 bowl', kcal: 220, sugar: 2, total: 9.5, createdAt: now(), ...extra })
const saved = (extra: DocumentData = {}): DocumentData => ({ name: 'Push Day', exercises: [exercise('e1', { on: DATE })], createdAt: now(), updatedAt: now(), ...extra })
const aim = (extra: DocumentData = {}): DocumentData => ({ name: 'Bench Press', unit: 'kg', from: 60, target: 100, log: { [DATE]: 80 }, createdAt: now(), ...extra })
const link = (extra: DocumentData = {}): DocumentData => ({ spaceId: 'space1', title: 'Gym 4 times', kind: 'train', days: 4, week: null, updatedAt: now(), ...extra })

/** Every health doc a person can have: [path under users/{uid}, data]. */
const ALL: [string, () => DocumentData][] = [
  ['health/targets', targets],
  [`healthDays/${DATE}`, () => day({ workout: workout(), rest: false })],
  [`healthFood/${DATE}`, food],
  ['foods/f1', own],
  ['workouts/w1', saved],
  ['aims/a1', aim],
  ['healthLinks/space1_x1', link],
]
const stored = (data: DocumentData): DocumentData => ({ ...data, ...('updatedAt' in data ? { updatedAt: PAST } : {}), ...('createdAt' in data ? { createdAt: PAST } : {}) })

/** Alice, Bob and Cleo with profiles; Alice and Bob friends since `days` ago; Alice's health, one of each. */
async function seedAlice(extra: Record<string, DocumentData> = {}) {
  const [pairPath, pair] = pairEntry('alice', 'bob')
  await seed({
    'users/alice': profileDoc('Alice'),
    'users/bob': profileDoc('Bob'),
    'users/cleo': profileDoc('Cleo'),
    [pairPath]: pair,
    ...Object.fromEntries(ALL.map(([path, data]) => [`users/alice/${path}`, stored(data())])),
    ...extra,
  })
  return pair.at as Timestamp
}
const share = (pairAt: Timestamp, extra: DocumentData = {}): DocumentData => ({ owner: 'alice', viewer: 'bob', level: 'training', pairAt, at: now(), ...extra })
const shareRef = (fs: Firestore, id = 'alice_bob') => doc(fs, `healthShares/${id}`)

/** The week a friend's page listens to, as the app asks for it. */
const week = (fs: Firestore, name: string, uid = 'alice') =>
  getDocs(query(collection(fs, `users/${uid}/${name}`), orderBy(documentId()), where(documentId(), '>=', '2026-12-21'), where(documentId(), '<=', '2026-12-27')))

describe('your own health', () => {
  test('you write, read, list and delete every kind', async () => {
    const alice = db('alice')
    for (const [path, data] of ALL) {
      await allowed(setDoc(at(alice, path), data()))
      await allowed(getDoc(at(alice, path)))
      await allowed(getDocs(collection(alice, `users/alice/${path.split('/')[0]}`)))
    }
    await allowed(week(alice, 'healthDays'))
    await allowed(week(alice, 'healthFood'))
    // Edited: what was created stays created then.
    await allowed(updateDoc(at(alice, 'foods/f1'), { name: 'Borscht', kcal: 200 }))
    await allowed(updateDoc(at(alice, 'workouts/w1'), { exercises: [exercise('e1', { kg: 82.5 })], updatedAt: now() }))
    await allowed(updateDoc(at(alice, 'aims/a1'), { [`log.${'2026-12-26'}`]: 82.5 }))
    await allowed(updateDoc(at(alice, 'healthLinks/space1_x1'), { week: '2026-12-21', updatedAt: now() }))
    for (const [path] of ALL) await allowed(deleteDoc(at(alice, path)))
  })

  test('a day is written field by field, from any device, in any order', async () => {
    const ref = at(db('alice'), `healthDays/${DATE}`)
    const merge = (data: DocumentData) => setDoc(ref, { ...data, t: T, updatedAt: now() }, { merge: true })
    await allowed(merge({ water: 250 }))
    await allowed(merge({ workout: workout({ done: {} }) }))
    await allowed(merge({ workout: { done: { e2: true } } }))
    await allowed(merge({ workout: { done: { e2: deleteField() } } }))
    await allowed(merge({ workout: null }))
    // Another device was offline and ticks an exercise of the workout that is gone.
    await allowed(merge({ workout: { done: { e1: true } } }))
    await allowed(merge({ workout: null, rest: true }))
    const eaten = at(db('alice'), `healthFood/${DATE}`)
    const t = { sugar: 20, kcal: null }
    await allowed(setDoc(eaten, { eaten: { k1: entry() }, t, updatedAt: now() }, { merge: true }))
    await allowed(setDoc(eaten, { eaten: { k2: entry({ n: 'Tea' }) }, t, updatedAt: now() }, { merge: true }))
    await allowed(setDoc(eaten, { eaten: { k1: deleteField(), k2: deleteField() }, t, updatedAt: now() }, { merge: true }))
  })

  test('works offline-first: the same write arriving twice is fine', async () => {
    const ref = at(db('alice'), `healthDays/${DATE}`)
    for (let i = 0; i < 2; i++) await allowed(setDoc(ref, day({ water: 500 }), { merge: true }))
  })

  test('targets out of range or misshapen are rejected', async () => {
    const ref = at(db('alice'), 'health/targets')
    await allDenied({
      'calories under 1,200': () => setDoc(ref, targets({ kcal: 1199 })),
      'calories over 6,000': () => setDoc(ref, targets({ kcal: 6001 })),
      'negative sugar': () => setDoc(ref, targets({ sugar: -1 })),
      'sugar over 200': () => setDoc(ref, targets({ sugar: 201 })),
      'sugar NaN': () => setDoc(ref, targets({ sugar: NaN })),
      'water 0': () => setDoc(ref, targets({ water: 0 })),
      'water 21 liters': () => setDoc(ref, targets({ water: 21_000 })),
      'glass 10 ml': () => setDoc(ref, targets({ glass: 10 })),
      'no training days': () => setDoc(ref, targets({ train: 0 })),
      '8 training days': () => setDoc(ref, targets({ train: 8 })),
      'countKcal a string': () => setDoc(ref, targets({ countKcal: 'yes' })),
      'a key missing': () => setDoc(ref, { water: 2000, glass: 250, updatedAt: now() }),
      'a key too many': () => setDoc(ref, targets({ weight: 80 })),
      'a client time': () => setDoc(ref, targets({ updatedAt: Timestamp.now() })),
      'another doc id': () => setDoc(at(db('alice'), 'health/other'), targets()),
    })
  })

  test('malformed days are rejected', async () => {
    const alice = db('alice')
    const ref = at(alice, `healthDays/${DATE}`)
    const many = (n: number) => Array.from({ length: n }, (_, i) => exercise(`e${i}`))
    await allowed(setDoc(ref, day({ workout: workout({ exercises: many(25), from: null }) })))
    await allDenied({
      'an id that is no date': () => setDoc(at(alice, 'healthDays/today'), day()),
      'month 13': () => setDoc(at(alice, 'healthDays/2026-13-01'), day()),
      'water below 0': () => setDoc(ref, day({ water: -250 })),
      'water over 20 liters': () => setDoc(ref, day({ water: 20_001 })),
      'water a string': () => setDoc(ref, day({ water: '2' })),
      'rest a number': () => setDoc(ref, day({ rest: 1 })),
      'no targets': () => setDoc(ref, { water: 1, updatedAt: now() }),
      'targets of food': () => setDoc(ref, day({ t: { sugar: 20, kcal: null } })),
      'targets with more': () => setDoc(ref, day({ t: { ...T, sugar: 20 } })),
      'a water target of 0': () => setDoc(ref, day({ t: { water: 0, train: 4 } })),
      'a training target of 0': () => setDoc(ref, day({ t: { water: 2000, train: 0 } })),
      'workout from a number': () => setDoc(ref, day({ workout: workout({ from: 7 }) })),
      'ticks as a list': () => setDoc(ref, day({ workout: workout({ done: ['e1'] }) })),
      'workout a string': () => setDoc(ref, day({ workout: 'Push' })),
      'workout with more': () => setDoc(ref, day({ workout: workout({ photo: 'x' }) })),
      'workout name of 41': () => setDoc(ref, day({ workout: workout({ name: 'x'.repeat(41) }) })),
      '26 exercises': () => setDoc(ref, day({ workout: workout({ exercises: many(26) }) })),
      'exercises a map': () => setDoc(ref, day({ workout: workout({ exercises: { a: 1 } }) })),
      '101 ticks': () => setDoc(ref, day({ workout: workout({ done: Object.fromEntries(Array.from({ length: 101 }, (_, i) => [`e${i}`, true])) }) })),
      'food in it': () => setDoc(ref, day({ eaten: { k1: entry() } })),
      'a client time': () => setDoc(ref, day({ updatedAt: Timestamp.now() })),
      'no time': () => setDoc(ref, { water: 1, t: T }),
      'an update without its time': () => updateDoc(ref, { water: 1 }),
    })
  })

  test('malformed food days are rejected', async () => {
    const alice = db('alice')
    const ref = at(alice, `healthFood/${DATE}`)
    const many = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`k${i}`, entry()]))
    await allowed(setDoc(ref, food({ eaten: many(60) })))
    await allDenied({
      '61 things': () => setDoc(ref, food({ eaten: many(61) })),
      'the 61st thing': () => setDoc(ref, { eaten: { k60: entry() }, t: { sugar: 20, kcal: null }, updatedAt: now() }, { merge: true }),
      'a list of things': () => setDoc(ref, food({ eaten: [entry()] })),
      'an id that is no date': () => setDoc(at(alice, 'healthFood/2026-12-32'), food()),
      'calories target under 1,200': () => setDoc(ref, food({ t: { sugar: 20, kcal: 800 } })),
      'no sugar limit': () => setDoc(ref, food({ t: { kcal: 2000 } })),
      'a sugar limit of 201': () => setDoc(ref, food({ t: { sugar: 201, kcal: null } })),
      'targets with more': () => setDoc(ref, food({ t: { sugar: 20, kcal: null, water: 2000 } })),
      'water in it': () => setDoc(ref, food({ water: 250 })),
      'a client time': () => setDoc(ref, food({ updatedAt: PAST })),
    })
  })

  test('malformed foods, workouts, goals and links are rejected', async () => {
    const alice = db('alice')
    await allDenied({
      'food without a name': () => setDoc(at(alice, 'foods/f1'), own({ name: '  ' })),
      'food name of 61': () => setDoc(at(alice, 'foods/f1'), own({ name: 'x'.repeat(61) })),
      'food portion of 41': () => setDoc(at(alice, 'foods/f1'), own({ portion: 'x'.repeat(41) })),
      'food with negative sugar': () => setDoc(at(alice, 'foods/f1'), own({ sugar: -1 })),
      'food with less sugar in all than counts': () => setDoc(at(alice, 'foods/f1'), own({ sugar: 9, total: 3 })),
      'food of 5,001 kcal': () => setDoc(at(alice, 'foods/f1'), own({ kcal: 5001 })),
      'food with more': () => setDoc(at(alice, 'foods/f1'), own({ fat: 3 })),
      'food id with a dot': () => setDoc(at(alice, 'foods/f.1'), own()),
      'food from the past': () => setDoc(at(alice, 'foods/f1'), own({ createdAt: PAST })),
      'workout without exercises': () => setDoc(at(alice, 'workouts/w1'), saved({ exercises: [] })),
      'workout of 26': () => setDoc(at(alice, 'workouts/w1'), saved({ exercises: Array.from({ length: 26 }, (_, i) => exercise(`e${i}`)) })),
      'workout without a name': () => setDoc(at(alice, 'workouts/w1'), saved({ name: '' })),
      'workout with a client time': () => setDoc(at(alice, 'workouts/w1'), saved({ updatedAt: PAST })),
      'workout with exercises as a map': () => setDoc(at(alice, 'workouts/w1'), saved({ exercises: { a: exercise('a') } })),
      'workout with more': () => setDoc(at(alice, 'workouts/w1'), saved({ note: 'x' })),
      'workout id with a dot': () => setDoc(at(alice, 'workouts/w.1'), saved()),
      'goal without a name': () => setDoc(at(alice, 'aims/a1'), aim({ name: ' ' })),
      'goal from below 0': () => setDoc(at(alice, 'aims/a1'), aim({ from: -1 })),
      'goal with a list as its log': () => setDoc(at(alice, 'aims/a1'), aim({ log: [80] })),
      'goal with more': () => setDoc(at(alice, 'aims/a1'), aim({ note: 'x' })),
      'goal id with a dot': () => setDoc(at(alice, 'aims/a.1'), aim()),
      'link without a space': () => setDoc(at(alice, 'healthLinks/l1'), link({ spaceId: '' })),
      'link with more': () => setDoc(at(alice, 'healthLinks/l1'), link({ note: 'x' })),
      'goal in miles': () => setDoc(at(alice, 'aims/a1'), aim({ unit: 'mi' })),
      'goal with a negative target': () => setDoc(at(alice, 'aims/a1'), aim({ target: -1 })),
      'goal with 401 days': () => setDoc(at(alice, 'aims/a1'), aim({ log: Object.fromEntries(Array.from({ length: 401 }, (_, i) => [`d${i}`, i])) })),
      'goal without its log': () => setDoc(at(alice, 'aims/a1'), { name: 'Run', unit: 'km', from: 0, target: 10, createdAt: now() }),
      'link for calories': () => setDoc(at(alice, 'healthLinks/l1'), link({ kind: 'kcal' })),
      'link on 8 days': () => setDoc(at(alice, 'healthLinks/l1'), link({ days: 8 })),
      'link with a week that is none': () => setDoc(at(alice, 'healthLinks/l1'), link({ week: 'soon' })),
      'link without a title': () => setDoc(at(alice, 'healthLinks/l1'), link({ title: '' })),
      'link with a client time': () => setDoc(at(alice, 'healthLinks/l1'), link({ updatedAt: PAST })),
    })
  })

  test('what was created keeps its date', async () => {
    await seedAlice()
    const alice = db('alice')
    await allDenied({
      'food made newer': () => updateDoc(at(alice, 'foods/f1'), { createdAt: now() }),
      'goal made newer': () => updateDoc(at(alice, 'aims/a1'), { createdAt: now() }),
      'workout made newer': () => updateDoc(at(alice, 'workouts/w1'), { createdAt: now(), updatedAt: now() }),
    })
  })
})

/** Everything of Alice's that `me` could try to read: the docs, their collections, and the week. */
const reads = (fs: Firestore): Record<string, () => Promise<unknown>> => ({
  ...Object.fromEntries(ALL.map(([path]) => [`get ${path}`, () => getDoc(at(fs, path))])),
  ...Object.fromEntries(ALL.map(([path]) => [`list ${path.split('/')[0]}`, () => getDocs(collection(fs, `users/alice/${path.split('/')[0]}`))])),
  'the week of days': () => week(fs, 'healthDays'),
  'the week of food': () => week(fs, 'healthFood'),
  'a day that is not there': () => getDoc(at(fs, 'healthDays/2026-12-01')),
})
const only = (cases: Record<string, () => Promise<unknown>>, match: RegExp, not = false) =>
  Object.fromEntries(Object.entries(cases).filter(([name]) => match.test(name) !== not))
const TRAINING = /healthDays|aims|days|a day/
const FOOD = /healthDays|aims|days|a day|healthFood|week of food/

async function allAllowed(cases: Record<string, () => Promise<unknown>>) {
  for (const [name, run] of Object.entries(cases)) {
    try {
      await run()
    } catch (e) {
      throw new Error(`${name}: ${String(e)}`)
    }
  }
}

describe('who sees it', () => {
  test('nobody by default: not a friend, not a stranger, not the signed out', async () => {
    await seedAlice()
    for (const who of ['bob', 'cleo', undefined]) await allDenied(reads(db(who)))
  })

  test('a friend approved for training sees days and training goals, and nothing else', async () => {
    const pairAt = await seedAlice()
    await allowed(setDoc(shareRef(db('alice')), share(pairAt)))
    const bob = reads(db('bob'))
    await allAllowed(only(bob, TRAINING))
    await allDenied(only(bob, TRAINING, true))
    await allDenied(reads(db('cleo')))
    await allDenied(reads(db()))
  })

  test('a friend approved for everything also sees food, never targets, own foods, workouts or links', async () => {
    const pairAt = await seedAlice()
    await allowed(setDoc(shareRef(db('alice')), share(pairAt, { level: 'all' })))
    const bob = reads(db('bob'))
    await allAllowed(only(bob, FOOD))
    await allDenied(only(bob, FOOD, true))
    await allDenied(reads(db('cleo')))
  })

  test('approving someone doesn’t show you theirs', async () => {
    const pairAt = await seedAlice({ [`users/bob/healthDays/${DATE}`]: stored(day()) })
    await allowed(setDoc(shareRef(db('alice')), share(pairAt, { level: 'all' })))
    await denied(getDoc(at(db('alice'), `healthDays/${DATE}`, 'bob')))
    await denied(week(db('alice'), 'healthDays', 'bob'))
  })

  test('turning it down or off works at once', async () => {
    const pairAt = await seedAlice()
    const alice = db('alice')
    await allowed(setDoc(shareRef(alice), share(pairAt, { level: 'all' })))
    await allowed(getDoc(at(db('bob'), `healthFood/${DATE}`)))
    await allowed(setDoc(shareRef(alice), share(pairAt, { level: 'training' })))
    await denied(getDoc(at(db('bob'), `healthFood/${DATE}`)))
    await allowed(getDoc(at(db('bob'), `healthDays/${DATE}`)))
    await allowed(deleteDoc(shareRef(alice)))
    await allDenied(reads(db('bob')))
  })

  test('a removed friend sees nothing, even if the approval was left behind', async () => {
    const pairAt = await seedAlice()
    await allowed(setDoc(shareRef(db('alice')), share(pairAt, { level: 'all' })))
    // An older version of the app removes the friend and knows nothing of approvals.
    await allowed(deleteDoc(doc(db('alice'), 'friends/alice_bob')))
    await allDenied(reads(db('bob')))
  })

  test('friends again is not approved again', async () => {
    await seed({ 'users/alice': profileDoc('Alice'), 'users/bob': profileDoc('Bob') })
    const [alice, bob] = [db('alice'), db('bob')]
    const pair = (fs: Firestore) => doc(fs, 'friends/alice_bob')
    const befriend = async () => {
      await allowed(setDoc(pair(alice), { users: ['alice', 'bob'], by: 'alice', state: 'asked', at: now() }))
      await allowed(updateDoc(pair(bob), { state: 'friends', at: now() }))
      return (await getDoc(pair(alice))).get('at') as Timestamp
    }
    await allowed(setDoc(at(alice, `healthDays/${DATE}`), day()))
    // The server's own time, read back and written again, is the same time.
    const first = await befriend()
    await allowed(setDoc(shareRef(alice), share(first)))
    await allowed(getDoc(at(bob, `healthDays/${DATE}`)))
    await allowed(deleteDoc(pair(bob)))
    await denied(getDoc(at(bob, `healthDays/${DATE}`)))
    const second = await befriend()
    await denied(getDoc(at(bob, `healthDays/${DATE}`)))
    await denied(setDoc(shareRef(alice), share(first)))
    await allowed(setDoc(shareRef(alice), share(second)))
    await allowed(getDoc(at(bob, `healthDays/${DATE}`)))
  })

  test('only while they are friends: asked, declined and withdrawn see nothing', async () => {
    for (const state of ['asked', 'declined', 'withdrawn']) {
      const [path, pair] = pairEntry('alice', 'bob', state)
      await seedAlice({ [path]: pair, 'healthShares/alice_bob': { owner: 'alice', viewer: 'bob', level: 'all', pairAt: pair.at, at: PAST } })
      await allDenied(reads(db('bob')))
    }
  })

  test('nobody else writes it, whatever they were shown', async () => {
    const pairAt = await seedAlice()
    await allowed(setDoc(shareRef(db('alice')), share(pairAt, { level: 'all' })))
    for (const who of ['bob', 'cleo', undefined]) {
      await allDenied({
        ...Object.fromEntries(ALL.map(([path, data]) => [`${who} sets ${path}`, () => setDoc(at(db(who), path), data())])),
        ...Object.fromEntries(ALL.map(([path]) => [`${who} deletes ${path}`, () => deleteDoc(at(db(who), path))])),
        // Changes that would be fine if they were Alice's: only who asks is wrong.
        [`${who} adds water`]: () => updateDoc(at(db(who), `healthDays/${DATE}`), { water: 1, updatedAt: now() }),
        [`${who} renames a food`]: () => updateDoc(at(db(who), 'foods/f1'), { name: 'Soup' }),
        [`${who} renames a workout`]: () => updateDoc(at(db(who), 'workouts/w1'), { name: 'Legs', updatedAt: now() }),
        [`${who} moves a goal`]: () => updateDoc(at(db(who), 'aims/a1'), { target: 200 }),
      })
    }
  })

  test('nobody else starts anything in it either', async () => {
    const [pairPath, pair] = pairEntry('alice', 'bob')
    await seed({ 'users/alice': profileDoc('Alice'), [pairPath]: pair })
    for (const who of ['bob', 'cleo', undefined]) {
      await allDenied(Object.fromEntries(ALL.map(([path, data]) => [`${who} creates ${path}`, () => setDoc(at(db(who), path), data())])))
    }
  })
})

describe('approvals', () => {
  test('only the owner approves, only a friend, only as things are now', async () => {
    const pairAt = await seedAlice({ [pairEntry('alice', 'dana', 'asked')[0]]: pairEntry('alice', 'dana', 'asked')[1] })
    const alice = db('alice')
    await allDenied({
      'a stranger': () => setDoc(shareRef(alice, 'alice_cleo'), share(pairAt, { viewer: 'cleo' })),
      'someone asked, not yet a friend': async () => {
        const at = (await getDoc(doc(alice, 'friends/alice_dana'))).get('at') as Timestamp
        return setDoc(shareRef(alice, 'alice_dana'), share(at, { viewer: 'dana' }))
      },
      yourself: () => setDoc(shareRef(alice, 'alice_alice'), share(pairAt, { viewer: 'alice' })),
      'the friend approves themselves': () => setDoc(shareRef(db('bob')), share(pairAt)),
      'the friend raises their level': async () => {
        await seed({ 'healthShares/alice_bob': { ...share(pairAt), at: PAST } })
        return updateDoc(shareRef(db('bob')), { level: 'all', at: now() })
      },
      'a third person': () => setDoc(shareRef(db('cleo')), share(pairAt)),
      'signed out': () => setDoc(shareRef(db()), share(pairAt)),
      'another friendship’s time': () => setDoc(shareRef(alice), share(ts(pairAt.toMillis() - 1))),
      'the time of now': () => setDoc(shareRef(alice), { ...share(pairAt), pairAt: now() }),
      'another id': () => setDoc(shareRef(alice, 'bob_alice'), share(pairAt)),
      'in someone else’s name': () => setDoc(shareRef(alice), share(pairAt, { owner: 'cleo' })),
      'an id of something else': () => setDoc(shareRef(alice, 'x'), share(pairAt)),
      'a level that is none': () => setDoc(shareRef(alice), share(pairAt, { level: 'everything' })),
      'a client time': () => setDoc(shareRef(alice), share(pairAt, { at: PAST })),
      'a key too many': () => setDoc(shareRef(alice), share(pairAt, { note: 'hi' })),
      'a key missing': () => setDoc(shareRef(alice), { owner: 'alice', viewer: 'bob', level: 'all', at: now() }),
    })
  })

  test('works in the other order of names too', async () => {
    const pairAt = await seedAlice({ [`users/bob/healthDays/${DATE}`]: stored(day()) })
    await allowed(setDoc(shareRef(db('bob'), 'bob_alice'), share(pairAt, { owner: 'bob', viewer: 'alice' })))
    await allowed(getDoc(at(db('alice'), `healthDays/${DATE}`, 'bob')))
    await denied(getDoc(at(db('alice'), `healthFood/${DATE}`, 'bob')))
  })

  test('the two of it read it, before it exists too; nobody else', async () => {
    const pairAt = await seedAlice()
    for (const who of ['alice', 'bob']) await allowed(getDoc(shareRef(db(who))))
    await denied(getDoc(shareRef(db('cleo'))))
    await denied(getDoc(shareRef(db())))
    await allowed(setDoc(shareRef(db('alice')), share(pairAt)))
    for (const who of ['alice', 'bob']) await allowed(getDoc(shareRef(db(who))))
    await denied(getDoc(shareRef(db('cleo'))))
  })

  test('each lists what they gave and what they were given', async () => {
    const pairAt = await seedAlice()
    await allowed(setDoc(shareRef(db('alice')), share(pairAt)))
    const shares = (fs: Firestore) => collection(fs, 'healthShares')
    await allowed(getDocs(query(shares(db('alice')), where('owner', '==', 'alice'))))
    await allowed(getDocs(query(shares(db('bob')), where('viewer', '==', 'bob'))))
    await allDenied({
      'all of them': () => getDocs(shares(db('alice'))),
      'what someone else gave': () => getDocs(query(shares(db('cleo')), where('owner', '==', 'alice'))),
      'what someone else was given': () => getDocs(query(shares(db('cleo')), where('viewer', '==', 'bob'))),
      'signed out': () => getDocs(query(shares(db()), where('owner', '==', 'alice'))),
    })
  })

  test('either side ends it, nobody else, and ending one that isn’t there is fine', async () => {
    const pairAt = await seedAlice()
    const stand = () => allowed(setDoc(shareRef(db('alice')), share(pairAt)))
    await stand()
    await denied(deleteDoc(shareRef(db('cleo'))))
    await denied(deleteDoc(shareRef(db())))
    await allowed(deleteDoc(shareRef(db('bob'))))
    await allDenied(reads(db('bob')))
    await stand()
    await allowed(deleteDoc(shareRef(db('alice'))))
    await allowed(deleteDoc(shareRef(db('alice'))))
    await allowed(deleteDoc(shareRef(db('alice'), 'bob_alice')))
  })

  test('removing a friend ends both directions with the friendship, by either of them', async () => {
    for (const who of ['alice', 'bob']) {
      const pairAt = await seedAlice()
      await allowed(setDoc(shareRef(db('alice')), share(pairAt, { level: 'all' })))
      await allowed(runTransaction(db(who), async (tx) => {
        await tx.get(doc(db(who), 'friends/alice_bob'))
        tx.delete(doc(db(who), 'friends/alice_bob')).delete(shareRef(db(who))).delete(shareRef(db(who), 'bob_alice'))
      }))
      await allDenied(reads(db('bob')))
    }
  })

  test('an account that is being deleted can still clear all of it', async () => {
    const pairAt = await seedAlice()
    const alice = db('alice')
    await allowed(setDoc(shareRef(alice), share(pairAt)))
    await allowed(deleteDoc(doc(alice, 'users/alice')))
    const batch = writeBatch(alice)
    batch.delete(shareRef(alice))
    for (const [path] of ALL) batch.delete(at(alice, path))
    await allowed(batch.commit())
  })
})
