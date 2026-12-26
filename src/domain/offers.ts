// Friends add tasks to your list (SPEC §14): a task one member puts on another's list, which counts once they accept
// it. Pure; Node runs it in the reminders job.
import { newTaskId } from './ids.ts'
import { boundsFor } from './schedule.ts'
import { joinedAfterLock, judgesOf, spaceJudges } from './scoring.ts'
import { addWeeks, weekIdFor } from './time.ts'
import type { Offer, Space, Task, UID, Week, WeekId } from './types.ts'

/** At most this many wait from one friend to another: a doc per slot. */
export const OFFER_SLOTS = 5
/** One nobody answered goes away after this. */
export const OFFER_DAYS = 28
/** Its author sees a declined one for this long. */
export const DECLINED_DAYS = 14

const DAY = 86_400_000
// The whole id stays within a task id's 64 characters.
const OFFER_TASK = /^f_([A-Za-z0-9]{1,51})_[a-z0-9]{10}$/

/** A new id for a task `by` puts on someone's list. */
export function newOfferTask(by: UID): string {
  return `f_${by}_${newTaskId()}`
}

/** Who put a task on the list, from its id; null for one of your own. */
export function offeredBy(taskId: string): UID | null {
  return OFFER_TASK.exec(taskId)?.[1] ?? null
}

/** The doc ids `by` can use for `to`'s list. */
export function offerSlots(to: UID, by: UID): string[] {
  return Array.from({ length: OFFER_SLOTS }, (_, i) => `${to}_${by}_${i + 1}`)
}

/**
 * The weeks whose lists take a friend's task for `uid` now, soonest first: this week until its reviews open, for
 * someone who plays in it, and next week. None for someone who only judges. `week`: this week's doc, once known.
 */
export function takingWeeks(space: Space, uid: UID, week: Week | null | undefined, nowMs: number): WeekId[] {
  if (!space.memberIds.includes(uid)) return []
  const id = weekIdFor(nowMs, space.timezone)
  const doc = week?.id === id ? week : null
  const { lockAt, reviewOpenAt } = boundsFor(space, id, doc)
  const plays = !spaceJudges(space).includes(uid)
  const out: WeekId[] = []
  // Once it has locked, the week's own doc says who is in it and who judges.
  const inIt = nowMs < lockAt ? plays : doc ? doc.members.includes(uid) && !judgesOf(doc).includes(uid) : plays && !joinedAfterLock(space, uid, lockAt)
  if (inIt && nowMs < reviewOpenAt) out.push(id)
  if (plays) out.push(addWeeks(id, 1))
  return out
}

/** The week an offer shows in: the first that takes tasks from the one it was meant for on. null: nowhere. */
export function offerWeek(offer: Pick<Offer, 'week'>, taking: WeekId[]): WeekId | null {
  return taking.find((id) => id >= offer.week) ?? null
}

/** The offers that still stand: both people are in the space and were when it was made, and it isn't too old. */
export function standing(offers: Offer[], space: Pick<Space, 'memberIds' | 'joinedAt'>, nowMs: number): Offer[] {
  const since = (uid: UID) => (space.memberIds.includes(uid) ? (space.joinedAt[uid] ?? 0) : Infinity)
  return offers.filter(
    (o) => o.at >= since(o.to) && o.at >= since(o.by) && nowMs < o.at + OFFER_DAYS * DAY && (o.no === null || nowMs < o.no + DECLINED_DAYS * DAY),
  )
}

/** The offers waiting for `uid` in this space, oldest first: those a list of theirs can take. */
export function waitingFor(offers: Offer[], space: Space, uid: UID, week: Week | null | undefined, nowMs: number): Offer[] {
  const taking = takingWeeks(space, uid, week, nowMs)
  return standing(offers, space, nowMs)
    .filter((o) => o.to === uid && o.no === null && offerWeek(o, taking) !== null)
    .sort(oldestFirst)
}

/**
 * One week's offers as `me` sees them, by whose list they're on, oldest first: every one that waits, and of the
 * declined ones only your own ("Lena passed"). `week`: this week's doc, whichever week is asked about.
 */
export function offersOn(offers: Offer[], space: Space, weekId: WeekId, week: Week | null | undefined, me: UID, nowMs: number): Record<UID, Offer[]> {
  const out: Record<UID, Offer[]> = {}
  for (const o of standing(offers, space, nowMs).sort(oldestFirst)) {
    if (o.no !== null && o.by !== me) continue
    if (offerWeek(o, takingWeeks(space, o.to, week, nowMs)) !== weekId) continue
    ;(out[o.to] ??= []).push(o)
  }
  return out
}

/** The task an accepted offer becomes: its own id, and new ones for its steps. */
export function offeredTask(offer: Pick<Offer, 'task' | 'title' | 'steps'>): Task {
  const task: Task = { id: offer.task, title: offer.title }
  if (offer.steps.length > 0) task.subtasks = offer.steps.map((title) => ({ id: newTaskId(), title }))
  return task
}

function oldestFirst(a: Offer, b: Offer): number {
  return a.at - b.at || (a.id < b.id ? -1 : 1)
}
