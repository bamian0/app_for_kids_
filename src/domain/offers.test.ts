import { describe, expect, it } from 'vitest'
import { decodeOffer } from './decode.ts'
import { DECLINED_DAYS, newOfferTask, OFFER_DAYS, offeredBy, offeredTask, offerSlots, offersOn, offerWeek, standing, takingWeeks, waitingFor } from './offers.ts'
import { weekBounds } from './time.ts'
import type { Offer, Space, Week } from './types.ts'

const ZONE = 'Europe/Berlin'
const DAY = 86_400_000
const W1 = '2026-12-28'
const W2 = '2027-01-04'
const at = (iso: string) => Date.parse(`${iso}+01:00`)
const SUN = at('2026-12-27T12:00:00')
const MON = at('2026-12-28T12:00:00')
const WED = at('2026-12-30T12:00:00')
const FRI = at('2027-01-01T12:00:00')
const SAT = at('2027-01-02T12:00:00')

const space = (extra: Partial<Space> = {}): Space => ({
  id: 's1', name: 'Film Club', reward: 'Dinner', penalty: 'Coffee', ownerId: 'ana', memberIds: ['ana', 'ben', 'lena'],
  joinedAt: { ana: 0, ben: 0, lena: 0 }, timezone: ZONE, inviteCode: 'ABCD2345', threshold: 90, latePenalty: 5, createdAt: 0, ...extra,
})
const week = (extra: Partial<Week> = {}): Week => ({ id: W1, spaceId: 's1', ...weekBounds(W1, ZONE), members: ['ana', 'ben', 'lena'], submittedBy: [], ...extra })
const offer = (extra: Partial<Offer> = {}): Offer => ({
  id: 'lena_ben_1', to: 'lena', by: 'ben', task: 'f_ben_abcdefghij', title: 'Run 5 km', steps: [], week: W1, at: MON, no: null, ...extra,
})

describe('an offered task’s id', () => {
  it('says who it came from, and fits a task id, a map key and a field path', () => {
    const uid = 'aZ9'.repeat(9) + 'x' // 28 characters, like Firebase's
    const id = newOfferTask(uid)
    expect(offeredBy(id)).toBe(uid)
    expect(id).toMatch(/^[A-Za-z][A-Za-z0-9_]{0,63}$/)
    expect(newOfferTask(uid)).not.toBe(id)
  })
  it('is never read from a task of your own', () => {
    for (const id of ['abcdefghij', 'f_ben', 'f_ben_short', 'f__abcdefghij', 'f_ben_ABCDEFGHIJ', 'x_ben_abcdefghij', 'f_b-n_abcdefghij', '']) expect(offeredBy(id)).toBeNull()
  })
})

describe('takingWeeks', () => {
  it('is this week until its reviews open, and always next week', () => {
    expect(takingWeeks(space(), 'lena', week(), MON)).toEqual([W1, W2])
    expect(takingWeeks(space(), 'lena', week(), WED)).toEqual([W1, W2])
    expect(takingWeeks(space(), 'lena', week(), FRI)).toEqual([W2])
    expect(takingWeeks(space(), 'lena', week(), SAT)).toEqual([W2])
    // Before anyone opened the app this week.
    expect(takingWeeks(space(), 'lena', null, WED)).toEqual([W1, W2])
  })
  it('goes by the week’s own times', () => {
    const early = week({ reviewOpenAt: WED - 1 })
    expect(takingWeeks(space(), 'lena', early, WED)).toEqual([W2])
    // Another week's doc says nothing about this one.
    expect(takingWeeks(space(), 'lena', week({ id: W2, reviewOpenAt: 0 }), WED)).toEqual([W1, W2])
  })
  it('starts next week for someone who isn’t in this one', () => {
    expect(takingWeeks(space(), 'lena', week({ members: ['ana', 'ben'] }), WED)).toEqual([W2])
    expect(takingWeeks(space({ joinedAt: { ana: 0, ben: 0, lena: WED - 1 } }), 'lena', null, WED)).toEqual([W2])
    // Before the lock everyone in the space still gets in.
    expect(takingWeeks(space(), 'lena', week({ members: ['ana', 'ben'] }), MON)).toEqual([W1, W2])
  })
  it('has none for a judge, or someone who left', () => {
    expect(takingWeeks(space({ judges: ['lena'] }), 'lena', week({ judges: ['lena'] }), MON)).toEqual([])
    expect(takingWeeks(space({ judges: ['lena'] }), 'lena', week({ judges: ['lena'] }), WED)).toEqual([])
    // Judges from next week on, but plays this one; and the other way round.
    expect(takingWeeks(space({ judges: ['lena'] }), 'lena', week({ judges: [] }), WED)).toEqual([W1])
    expect(takingWeeks(space(), 'lena', week({ judges: ['lena'] }), WED)).toEqual([W2])
    expect(takingWeeks(space({ memberIds: ['ana', 'ben'] }), 'lena', week(), MON)).toEqual([])
  })
})

describe('offerWeek', () => {
  it('is the week it was meant for, else the next one that takes tasks', () => {
    expect(offerWeek({ week: W1 }, [W1, W2])).toBe(W1)
    expect(offerWeek({ week: W2 }, [W1, W2])).toBe(W2)
    expect(offerWeek({ week: W1 }, [W2])).toBe(W2)
    expect(offerWeek({ week: '2026-12-21' }, [W1, W2])).toBe(W1)
    expect(offerWeek({ week: W2 }, [W1])).toBeNull()
    expect(offerWeek({ week: W1 }, [])).toBeNull()
  })
})

describe('what still stands', () => {
  const ids = (list: Offer[]) => list.map((o) => o.task)
  it('needs both people in the space since it was made', () => {
    const o = offer()
    expect(standing([o], space(), MON)).toEqual([o])
    expect(standing([o], space({ memberIds: ['ana', 'lena'] }), MON)).toEqual([])
    expect(standing([o], space({ memberIds: ['ana', 'ben'] }), MON)).toEqual([])
    expect(standing([o], space({ joinedAt: { ana: 0, ben: MON + 1, lena: 0 } }), MON + 2)).toEqual([])
    expect(standing([o], space({ joinedAt: { ana: 0, ben: 0, lena: MON + 1 } }), MON + 2)).toEqual([])
  })
  it('goes away after four weeks, a declined one after two', () => {
    expect(standing([offer()], space(), MON + OFFER_DAYS * DAY - 1)).toHaveLength(1)
    expect(standing([offer()], space(), MON + OFFER_DAYS * DAY)).toHaveLength(0)
    const no = offer({ no: MON + DAY })
    expect(standing([no], space(), MON + (1 + DECLINED_DAYS) * DAY - 1)).toHaveLength(1)
    expect(standing([no], space(), MON + (1 + DECLINED_DAYS) * DAY)).toHaveLength(0)
  })
  it('shows everyone what waits, and only its author what was declined', () => {
    const list = [
      offer({ id: 'lena_ben_2', task: 'later', at: MON + 5 }),
      offer({ task: 'first' }),
      offer({ id: 'lena_ana_1', by: 'ana', task: 'declined', at: MON + 1, no: MON + 9 }),
      offer({ id: 'ben_ana_1', to: 'ben', by: 'ana', task: 'bens' }),
      offer({ id: 'lena_ana_2', by: 'ana', task: 'nextweek', at: MON + 2, week: W2 }),
    ]
    const now = MON + 10
    const seen = (me: string, weekId: string) => Object.fromEntries(Object.entries(offersOn(list, space(), weekId, week(), me, now)).map(([k, v]) => [k, ids(v)]))
    expect(seen('ben', W1)).toEqual({ lena: ['first', 'later'], ben: ['bens'] })
    expect(seen('ana', W1)).toEqual({ lena: ['first', 'declined', 'later'], ben: ['bens'] })
    expect(seen('lena', W2)).toEqual({ lena: ['nextweek'] })
    expect(ids(waitingFor(list, space(), 'lena', week(), now))).toEqual(['first', 'nextweek', 'later'])
    // On Friday this week is closed: everything waits on next week's list.
    expect(Object.fromEntries(Object.entries(offersOn(list, space(), W2, week(), 'ben', FRI)).map(([k, v]) => [k, ids(v)]))).toEqual({ lena: ['first', 'nextweek', 'later'], ben: ['bens'] })
    expect(offersOn(list, space(), W1, week(), 'ben', FRI)).toEqual({})
    // A judge has no list to wait on.
    expect(waitingFor(list, space({ judges: ['lena'] }), 'lena', week({ judges: ['lena'] }), now)).toEqual([])
  })
  it('shows a weekend’s offer on the coming week', () => {
    const sunday = offer({ at: SUN, week: W1 })
    expect(offersOn([sunday], space(), W1, null, 'ben', SUN)).toEqual({ lena: [sunday] })
    expect(offersOn([sunday], space(), W1, week(), 'ben', MON)).toEqual({ lena: [sunday] })
  })
})

describe('offeredTask', () => {
  it('keeps the id and gives each step its own', () => {
    expect(offeredTask(offer())).toEqual({ id: 'f_ben_abcdefghij', title: 'Run 5 km' })
    const task = offeredTask(offer({ steps: ['Shoes', 'Run'] }))
    expect(task.subtasks?.map((s) => s.title)).toEqual(['Shoes', 'Run'])
    expect(new Set(task.subtasks?.map((s) => s.id)).size).toBe(2)
  })
})

describe('decodeOffer', () => {
  const toMs = (v: unknown) => (typeof v === 'number' ? v : null)
  const stored = { to: 'lena', by: 'ben', task: 'f_ben_abcdefghij', title: ' Run\n5 km ', steps: ['Shoes', ' ', 7, 'Run\r\nhome'], week: W1, at: MON }
  it('tidies the texts', () => {
    expect(decodeOffer('lena_ben_3', stored, toMs)).toEqual({ id: 'lena_ben_3', to: 'lena', by: 'ben', task: 'f_ben_abcdefghij', title: 'Run 5 km', steps: ['Shoes', 'Run home'], week: W1, at: MON, no: null })
    expect(decodeOffer('lena_ben_1', { ...stored, no: MON + 1, steps: undefined }, toMs)).toMatchObject({ no: MON + 1, steps: [] })
    expect(decodeOffer('lena_ben_1', { ...stored, title: 'x'.repeat(200), steps: Array(12).fill('y') }, toMs)).toMatchObject({ title: 'x'.repeat(120), steps: Array(8).fill('y') })
  })
  it('drops what isn’t one', () => {
    for (const [id, extra] of [
      ['lena_ben_6', {}], ['lena_ben_0', {}], ['ben_lena_1', {}], ['lena_ben', {}], ['lena_ana_1', {}],
      ['lena_ben_1', { task: 'f_ana_abcdefghij' }], ['lena_ben_1', { task: 'abcdefghij' }], ['lena_ben_1', { title: ' \n ' }],
      ['lena_ben_1', { at: 'now' }], ['lena_ben_1', { week: 'soon' }], ['ben_ben_1', { to: 'ben' }],
    ] as const) expect(decodeOffer(id, { ...stored, ...extra }, toMs), `${id} ${JSON.stringify(extra)}`).toBeNull()
    expect(decodeOffer('lena_ben_1', null, toMs)).toBeNull()
    expect(offerSlots('lena', 'ben')).toEqual(['lena_ben_1', 'lena_ben_2', 'lena_ben_3', 'lena_ben_4', 'lena_ben_5'])
  })
})
