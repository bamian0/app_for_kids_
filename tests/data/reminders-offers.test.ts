// The reminders job and friends' tasks (SPEC §14.7) against the emulator: one push, logged so it goes out once; what
// it deletes; a dry run; and that offers never hold up a space's other reminders.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { runReminders } from '../../scripts/reminders.ts'
import { at, clear, connect, DAY, device, fakePush, HOUR, profile, quiet, seedSpace, sentLog, ts } from './reminders-fixtures.ts'

const { db, close } = connect('reminders-offers-test')
afterAll(close)
beforeEach(clear)

/** A Wednesday at noon, UTC like the spaces. */
const NOW = at('2027-01-13T12:17:00Z')

/** An offer as the app writes it. */
function seedOffer(to: string, by: string, slot: number, title: string, madeAt: number, extra: Record<string, unknown> = {}) {
  return db.doc(`spaces/s1/offers/${to}_${by}_${slot}`).set({ to, by, task: `f_${by}_${`task${slot}`.padEnd(10, '0')}`, title, week: '2027-01-11', at: ts(madeAt), ...extra })
}
const offers = async () => (await db.collection('spaces/s1/offers').get()).docs.map((d) => d.id).sort()

async function people() {
  for (const [uid, name] of [['a', 'Lena'], ['b', 'Sam'], ['c', 'Kim']]) {
    await device(db, uid)
    await profile(db, uid, name)
  }
}

describe('the offer push', () => {
  it('goes out once, to the one whose list it waits on; a later one is told on its own', async () => {
    await seedSpace(db, 's1', ['a', 'b', 'c'])
    await people()
    await seedOffer('a', 'b', 1, 'Run 5 km', NOW - HOUR, { steps: ['Warm up'] })
    await seedOffer('a', 'b', 2, 'Clean the lenses', NOW - HOUR + 1000)
    const push = fakePush()
    const run = (nowMs: number) => runReminders({ db, send: push.send, nowMs, log: quiet })
    expect(await run(NOW)).toMatchObject({ errors: 0, offersCleared: 0 })
    const told = () => push.lines().filter((l) => l.includes('new task') || l.includes('New task'))
    expect(told()).toEqual(['a | 2 new tasks from Sam | They’re waiting on your list in s1. Each counts once you accept it.'])
    const log = await sentLog(db)
    expect(Object.keys(log).filter((k) => k.includes('_offer_')).sort()).toEqual([`s1_b@${NOW - HOUR}_offer_a`, `s1_b@${NOW - HOUR + 1000}_offer_a`])
    await run(NOW + HOUR)
    expect(told()).toHaveLength(1)
    await seedOffer('a', 'c', 1, 'Book the studio', NOW + HOUR)
    await run(NOW + 2 * HOUR)
    expect(told().slice(1)).toEqual(['a | New task from Kim | “Book the studio” is waiting on your list in s1. It counts once you accept it.'])
    expect(await offers()).toEqual(['a_b_1', 'a_b_2', 'a_c_1'])
  })

  it('someone without reminders on gets nothing, and nothing is logged, so turning them on still works', async () => {
    await seedSpace(db, 's1', ['a', 'b'])
    await profile(db, 'b', 'Sam')
    await seedOffer('a', 'b', 1, 'Run 5 km', NOW - HOUR)
    const push = fakePush()
    expect(await runReminders({ db, send: push.send, nowMs: NOW, log: quiet })).toMatchObject({ errors: 0, sent: 0 })
    expect(Object.keys(await sentLog(db)).filter((k) => k.includes('_offer_'))).toEqual([])
    await device(db, 'a')
    await runReminders({ db, send: push.send, nowMs: NOW + HOUR, log: quiet })
    expect(push.lines().filter((l) => l.startsWith('a | New task'))).toHaveLength(1)
  })
})

describe('what it deletes', () => {
  const seedDead = async () => {
    await seedSpace(db, 's1', ['a', 'b'])
    await seedOffer('a', 'b', 1, 'Waiting', NOW - DAY)
    await seedOffer('a', 'b', 2, 'Declined lately', NOW - 3 * DAY, { no: ts(NOW - 2 * DAY) })
    await seedOffer('a', 'b', 3, 'Declined long ago', NOW - 20 * DAY, { no: ts(NOW - 15 * DAY) })
    await seedOffer('a', 'b', 4, 'Four weeks', NOW - 28 * DAY)
    await seedOffer('a', 'gone', 1, 'Author gone', NOW - DAY)
    await seedOffer('b', 'a', 1, 'Malformed', NOW - DAY, { title: 7 })
  }

  it('those nobody can see any more, and only those', async () => {
    await seedDead()
    expect(await runReminders({ db, send: fakePush().send, nowMs: NOW, log: quiet })).toMatchObject({ errors: 0, offersCleared: 3 })
    expect(await offers()).toEqual(['a_b_1', 'a_b_2', 'b_a_1'])
    expect(await runReminders({ db, send: fakePush().send, nowMs: NOW + HOUR, log: quiet })).toMatchObject({ errors: 0, offersCleared: 0 })
  })

  it('at night, and in a dry run, nothing is deleted', async () => {
    await seedDead()
    expect(await runReminders({ db, send: fakePush().send, nowMs: at('2027-01-13T23:17:00Z'), log: quiet })).toMatchObject({ offersCleared: 0 })
    const said: string[] = []
    expect(await runReminders({ db, send: fakePush().send, nowMs: NOW, dryRun: true, log: (m) => said.push(m) })).toMatchObject({ offersCleared: 3 })
    expect(said.filter((m) => m.includes('would delete')).sort()).toEqual(['a_b_3', 'a_b_4', 'a_gone_1'].map((id) => `[dry run] would delete spaces/s1/offers/${id}`))
    expect(await offers()).toHaveLength(6)
  })

  it('a slot written anew after the job read it is left alone', async () => {
    await seedDead()
    // As if the author reused the declined slot between the read and the delete.
    const real = db.collection.bind(db)
    const patched = Object.assign(Object.create(Object.getPrototypeOf(db)), db, {
      doc: db.doc.bind(db),
      getAll: db.getAll.bind(db),
      runTransaction: db.runTransaction.bind(db),
      batch: db.batch.bind(db),
      collection: (path: string) => {
        const ref = real(path)
        if (path !== 'spaces/s1/offers') return ref
        const get = ref.get.bind(ref)
        ref.get = async () => {
          const snap = await get()
          await seedOffer('a', 'b', 3, 'Written anew', NOW - 1000)
          return snap
        }
        return ref
      },
    })
    expect(await runReminders({ db: patched, send: fakePush().send, nowMs: NOW, log: quiet })).toMatchObject({ errors: 0, offersCleared: 2 })
    expect((await db.doc('spaces/s1/offers/a_b_3').get()).get('title')).toBe('Written anew')
  })
})
