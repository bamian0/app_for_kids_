// The `offer` push (SPEC §14.7): a friend's task waits on your list. And which offers the job deletes.
import { DateTime } from 'luxon'
import { describe, expect, it } from 'vitest'
import type { Offer, Space } from '../src/domain/types.ts'
import { deadOffers, offerCandidates, planSpace, type PlanResult } from './reminders-plan.ts'

const TZ = 'Europe/Berlin'
const DAY = 24 * 3_600_000
const PROFILES = { a: { name: 'Lena' }, b: { name: 'Sam' }, c: { name: 'Kim' } }
const local = (iso: string) => DateTime.fromISO(iso, { zone: TZ }).toMillis()
/** A Wednesday. */
const NOW = local('2027-01-13T12:17')

function space(over: Partial<Space> = {}): Space {
  return {
    id: 's1', name: 'Film Club', reward: '', penalty: '', ownerId: 'a', memberIds: ['a', 'b', 'c'], joinedAt: {}, timezone: TZ, utcOffsetMin: 60,
    inviteCode: 'ABCD2345', threshold: 90, latePenalty: 5, createdAt: local('2026-08-01T12:00'), ...over,
  }
}

let n = 0
function offer(by: string, to: string, title: string, over: Partial<Offer> = {}): Offer {
  n++
  return { id: `${to}_${by}_${(n % 5) + 1}`, to, by, task: `f_${by}_${String(n).padStart(10, '0')}`, title, steps: [], week: '2027-01-11', at: NOW - 60_000 * (100 - n), no: null, ...over }
}

const plan = (offers: Offer[], opts: { space?: Space; now?: number; sent?: string[] } = {}) =>
  planSpace({ space: opts.space ?? space(), weeks: {}, offers }, PROFILES, new Set(opts.sent ?? []), opts.now ?? NOW)
const lines = (r: PlanResult) => r.send.map((s) => `${s.uid} | ${s.title} | ${s.body}`)

describe('the offer push', () => {
  it('tells the one whose list it waits on, once, and opens the space', () => {
    const run = offer('b', 'a', 'Run 5 km')
    const { send, skipped } = plan([run])
    expect(lines({ send, skipped })).toEqual(['a | New task from Sam | “Run 5 km” is waiting on your list in Film Club. It counts once you accept it.'])
    expect(skipped).toEqual([])
    expect(send[0]).toMatchObject({ key: `s1_b@${run.at}_offer_a`, kind: 'offer', url: './?space=s1', tag: `offer-s1-${run.at}`, expiresAt: run.at + 3 * DAY })
    expect(send[0].parts).toBeUndefined()
    expect(plan([run], { sent: [send[0].key] }).send).toEqual([])
  })

  it('several at once are one push that logs each of them; one told before isn’t told again', () => {
    const first = offer('b', 'a', 'Run 5 km')
    const [second, third] = [offer('b', 'a', 'Clean the lenses'), offer('b', 'a', 'Back up the footage')]
    const one = plan([first, second, third]).send
    expect(one.map((s) => `${s.title} | ${s.body}`)).toEqual(['3 new tasks from Sam | They’re waiting on your list in Film Club. Each counts once you accept it.'])
    expect(one[0].parts).toEqual([first, second, third].map((o) => `s1_b@${o.at}_offer_a`))
    expect(one[0].tag).toBe(`offer-s1-${third.at}`)
    const later = plan([first, second, third], { sent: [`s1_b@${first.at}_offer_a`, `s1_b@${second.at}_offer_a`] }).send
    expect(later.map((s) => s.body)).toEqual(['“Back up the footage” is waiting on your list in Film Club. It counts once you accept it.'])
    const both = plan([first, offer('c', 'a', 'Book the studio')]).send
    expect(both.map((s) => `${s.title} | ${s.body}`)).toEqual(['2 new tasks from friends | From Sam and Kim, waiting on your list in Film Club. Each counts once you accept it.'])
  })

  it('each person hears only of their own', () => {
    const { send } = plan([offer('b', 'a', 'Run 5 km'), offer('a', 'b', 'Swim')])
    expect(send.map((s) => `${s.uid} | ${s.title}`)).toEqual(['a | New task from Sam', 'b | New task from Lena'])
  })

  it('nothing for one declined, older than 3 days, or that nobody can see any more', () => {
    expect(plan([offer('b', 'a', 'Declined', { no: NOW - 1000 })]).send).toEqual([])
    expect(plan([offer('b', 'a', 'Old', { at: NOW - 3 * DAY })]).send).toEqual([])
    expect(plan([offer('b', 'a', 'Still told', { at: NOW - 3 * DAY + 1000 })]).send).toHaveLength(1)
    // Its author left, its list's owner only judges, or joined again since.
    expect(plan([offer('x', 'a', 'From someone gone')]).send).toEqual([])
    expect(plan([offer('b', 'a', 'For a judge')], { space: space({ judges: ['a'] }) }).send).toEqual([])
    expect(plan([offer('b', 'a', 'From before', { at: NOW - DAY })], { space: space({ joinedAt: { a: NOW - 1000 } }) }).send).toEqual([])
  })

  it('only between 9:00 and 21:00 local; it waits for the morning', () => {
    const night = offer('b', 'a', 'Run 5 km', { at: local('2027-01-13T22:30') })
    for (const iso of ['2027-01-13T22:47', '2027-01-14T07:47', '2027-01-14T08:47']) expect(plan([night], { now: local(iso) }).send, iso).toEqual([])
    expect(plan([night], { now: local('2027-01-14T09:02') }).send).toHaveLength(1)
    expect(plan([night], { now: local('2027-01-14T20:59') }).send).toHaveLength(1)
    expect(plan([night], { now: local('2027-01-14T21:00') }).send).toEqual([])
  })

  it('without a loaded offers list there is no such push', () => {
    expect(planSpace({ space: space(), weeks: {} }, PROFILES, new Set(), NOW).send).toEqual([])
  })
})

describe('what the job deletes', () => {
  it('those nobody can see: gone people, four weeks old, declined two weeks ago', () => {
    const keep = [offer('b', 'a', 'Waiting'), offer('b', 'a', 'Declined lately', { no: NOW - 13 * DAY }), offer('c', 'a', 'Old', { at: NOW - 27 * DAY })]
    const dead = [
      offer('x', 'a', 'Author gone'),
      offer('b', 'x', 'List gone'),
      offer('b', 'a', 'Four weeks', { at: NOW - 28 * DAY }),
      offer('b', 'a', 'Declined long ago', { at: NOW - 20 * DAY, no: NOW - 14 * DAY }),
    ].map((o, i) => ({ ...o, id: `dead${i}` }))
    expect(deadOffers(space(), [...keep, ...dead], NOW).map((o) => o.title)).toEqual(dead.map((o) => o.title))
    // A judge may play again: theirs stay until they're old.
    expect(deadOffers(space({ judges: ['a'] }), keep, NOW)).toEqual([])
    expect(offerCandidates(space(), dead, NOW)).toEqual([])
  })
})
