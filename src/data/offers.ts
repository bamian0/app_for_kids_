// Friends add tasks to your list (SPEC §14.5): spaces/{id}/offers/{to}_{by}_{n}, a task one member put on another's
// list, waiting. Accepting writes the list, so it lives with the lists (savePlan and acceptOffer in weeks.ts).
import { collection, doc, getDocs, onSnapshot, runTransaction, serverTimestamp, type DocumentReference, type Transaction } from 'firebase/firestore'
import { now } from '../domain/clock.ts'
import { newOfferTask, OFFER_SLOTS, offerSlots, standing, waitingFor } from '../domain/offers.ts'
import type { Offer, Space, Task, UID, WeekId } from '../domain/types.ts'
import { getFirebase } from '../firebase/app.ts'
import type { Live } from './api.ts'
import { toOffer, toSpace } from './convert.ts'
import { humanError, isDenied, MSG } from './errors.ts'
import { requireServer, requireUser } from './session.ts'
import { combine, type Start } from './store.ts'
import { oneLine } from './tasks.ts'
import { NOT_IN_SPACE, offerRef, taskToAdd } from './weeks.ts'

export const OFFER_MSG = {
  full: `Up to ${OFFER_SLOTS} of your tasks can wait on one list. Wait for an answer, or take one back.`,
  gone: 'No longer in this space, so there’s no list to add to.',
  addFailed: 'Couldn’t add the task. Try again.',
  takeBackFailed: 'Couldn’t take it back. Try again.',
  declineFailed: 'Couldn’t decline it. Try again.',
} as const

/** useOffers' store key. */
export function offersKey(uid: UID, spaceId: string): string {
  return `${uid}|offers|${spaceId}`
}

function offersRef(spaceId: string) {
  return collection(getFirebase().db, 'spaces', spaceId, 'offers')
}

/** Every offer stored in the space; which ones stand, and where, is the domain's call (offersOn). */
export function startOffers(spaceId: string): Start<Offer[]> {
  return (emit) =>
    onSnapshot(
      offersRef(spaceId),
      (snap) => emit({ data: snap.docs.flatMap((d) => toOffer(d) ?? []), loading: false, error: null }),
      (error) => emit({ data: undefined, loading: false, error: humanError(error, MSG.noAccess) }),
    )
}

/** All the spaces' offers by space id, sharing useOffers' listeners. A space still loading, or refused, counts as none. */
export function startAllOffers(uid: UID, spaceIds: string[]): Start<Record<string, Offer[]>> {
  return combine(
    spaceIds.map((id) => ({ key: offersKey(uid, id), start: startOffers(id) })),
    (states: Live<Offer[]>[]) => ({ data: Object.fromEntries(states.map((s, i) => [spaceIds[i], s.data ?? []])), loading: false, error: null }),
  )
}

/** How many offers wait for `uid` in all of the spaces (the Spaces tab's badge). */
export function countWaiting(spaces: Space[], offers: Record<string, Offer[]>, uid: UID, nowMs: number): number {
  return spaces.reduce((sum, space) => sum + waitingFor(offers[space.id] ?? [], space, uid, undefined, nowMs).length, 0)
}

export interface OfferInput {
  /** The task's id (newOfferTask), made once per sheet so trying again after an error can't add it twice. */
  task?: string
  title: string
  /** Step titles in order; blank ones are dropped. */
  steps?: string[]
  /** The week it's meant for: one of takingWeeks. */
  week: WeekId
}

/** What the slots allow: written, or a dead one of yours to clear first. */
type Placed = { clear: string | null }

async function place(tx: Transaction, space: Space, to: UID, me: UID, task: Task, week: WeekId): Promise<Placed> {
  const spaceSnap = await tx.get(doc(getFirebase().db, 'spaces', space.id)).catch((e: unknown) => {
    // Only members can read a space.
    throw isDenied(e) ? new Error(NOT_IN_SPACE, { cause: e }) : e
  })
  const fresh = spaceSnap.exists() ? toSpace(spaceSnap) : null
  if (!fresh?.memberIds.includes(me)) throw new Error(NOT_IN_SPACE)
  if (!fresh.memberIds.includes(to)) throw new Error(OFFER_MSG.gone)
  const slots = await Promise.all(offerSlots(to, me).map((id) => tx.get(offerRef(space.id, id))))
  // An earlier attempt went through though its answer was lost.
  if (slots.some((s) => s.get('task') === task.id)) return { clear: null }
  const declined = slots.filter((s) => s.exists() && s.get('no') !== undefined)
  const free = slots.find((s) => !s.exists()) ?? declined[0]
  if (!free) {
    // One that nobody sees any more (four weeks old, or from before one of you came back) makes room.
    const alive = new Set(standing(slots.flatMap((s) => toOffer(s) ?? []), fresh, now()).map((o) => o.id))
    const dead = slots.find((s) => !alive.has(s.id))
    if (!dead) throw new Error(OFFER_MSG.full)
    tx.delete(dead.ref)
    return { clear: dead.id }
  }
  tx.set(free.ref, {
    to,
    by: me,
    task: task.id,
    title: task.title,
    ...(task.subtasks ? { steps: task.subtasks.map((step) => step.title) } : {}),
    week,
    at: serverTimestamp(),
  })
  return { clear: null }
}

/**
 * Puts a task on `to`'s list, waiting for their Accept (SPEC §14), checked with the planner's messages. At once or not
 * at all: it fails offline.
 */
export async function offerTask(space: Space, to: UID, input: OfferInput): Promise<void> {
  const me = requireUser().uid
  const task = taskToAdd({ id: input.task ?? newOfferTask(me), title: oneLine(input.title), subtasks: input.steps })
  await requireServer(me)
  await twice(async () => {
    const run = () => runTransaction(getFirebase().db, (tx) => place(tx, space, to, me, task, input.week))
    if ((await run()).clear !== null) await run()
  }, OFFER_MSG.addFailed)
}

/**
 * Firestore sends a write once more when its answer got lost, and the rules refuse the second one (a slot already
 * taken, a task already declined). So a refused write looks at the server's copy again, once.
 */
async function twice(write: () => Promise<void>, failed: string): Promise<void> {
  try {
    await write().catch((e: unknown) => {
      if (!isDenied(e)) throw e
      return write()
    })
  } catch (e) {
    throw isDenied(e) ? new Error(failed, { cause: e }) : humanError(e, failed)
  }
}

/** Runs `change` on the offer as stored, unless its slot is empty or holds another task by now. */
async function changeOffer(space: Space, offer: Offer, failed: string, change: (tx: Transaction, ref: DocumentReference, declined: boolean) => void): Promise<void> {
  await requireServer(requireUser().uid)
  const ref = offerRef(space.id, offer.id)
  await twice(
    () =>
      runTransaction(getFirebase().db, async (tx) => {
        const snap = await tx.get(ref)
        if (snap.get('task') === offer.task) change(tx, ref, snap.get('no') !== undefined)
      }),
    failed,
  )
}

/** Takes your task back while it waits, or clears the one your friend declined. Nothing to do once it was answered. */
export function takeBackOffer(space: Space, offer: Offer): Promise<void> {
  return changeOffer(space, offer, OFFER_MSG.takeBackFailed, (tx, ref) => tx.delete(ref))
}

/** Declines a friend's task: it leaves your list, and its author sees that you passed. */
export function declineOffer(space: Space, offer: Offer): Promise<void> {
  return changeOffer(space, offer, OFFER_MSG.declineFailed, (tx, ref, declined) => {
    if (!declined) tx.update(ref, { no: serverTimestamp() })
  })
}

/** The offers to and by `uid`, for leaving a space (they go with the leave). None when they can't be read. */
export async function offersOf(spaceId: string, uid: UID): Promise<DocumentReference[]> {
  try {
    const snap = await getDocs(offersRef(spaceId))
    return snap.docs.filter((d) => d.get('to') === uid || d.get('by') === uid).map((d) => d.ref)
  } catch {
    // The job clears what stays behind.
    return []
  }
}
