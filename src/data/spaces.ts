// Spaces, invites and membership.
import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  deleteField,
  doc,
  FieldPath,
  getDoc,
  getDocFromServer,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentReference,
  type DocumentSnapshot,
  type WriteBatch,
} from 'firebase/firestore'
import { now } from '../domain/clock.ts'
import { newInviteCode, normalizeInviteCode } from '../domain/ids.ts'
import { monthEndsAtFor } from '../domain/scoring.ts'
import { houseFreezeAt, houseFreezeMonths, needsHouseFreeze } from '../domain/stakes.ts'
import { addWeeks, monthIdForWeek, utcOffsetMinutes, weekIdFor, weekIdsInMonth } from '../domain/time.ts'
import type { Invite, MonthId, Space, UID, WeekId } from '../domain/types.ts'
import { getFirebase } from '../firebase/app.ts'
import { toInvite, toMonthly, toMonthStakes, toSpace, toWeek } from './convert.ts'
import { dealHistoryKey, dealsKey, withdrawWaitingDeal } from './deals.ts'
import { humanError, isDenied, MSG } from './errors.ts'
import { offersKey, offersOf } from './offers.ts'
import { cleanText, myName, requireServer, requireUser } from './session.ts'
import { forgetWhere, type Start } from './store.ts'
import { periodRef, rawJudges, weekRef } from './weeks.ts'

export const MAX_MEMBERS = 8

const MSG_BAD_CODE = "That code doesn't look right. Invite codes have 8 letters and numbers."
const MSG_UNKNOWN_CODE = 'No space uses this code. Check it with your friend and try again.'
const MSG_FULL = `This space is full. A space can have up to ${MAX_MEMBERS} people.`

/** This device's IANA zone. Some environments report a zone they can't use (e.g. "Etc/Unknown"). */
export function deviceTimeZone(): string {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone })
    return zone
  } catch {
    return 'UTC'
  }
}

function spaceRef(spaceId: string) {
  return doc(getFirebase().db, 'spaces', spaceId)
}

export function startMySpaces(uid: string): Start<Space[]> {
  return (emit) =>
    onSnapshot(
      query(collection(getFirebase().db, 'spaces'), where('memberIds', 'array-contains', uid)),
      (snap) => {
        const spaces = snap.docs.map(toSpace)
        // The order you joined them in: stable, and new spaces land at the bottom.
        spaces.sort((a, b) => (a.joinedAt[uid] ?? a.createdAt) - (b.joinedAt[uid] ?? b.createdAt) || a.id.localeCompare(b.id))
        emit({ data: spaces, loading: false, error: null })
      },
      (error) => emit({ data: undefined, loading: false, error: humanError(error, MSG.noAccess) }),
    )
}

export function startSpace(spaceId: string): Start<Space | null> {
  return (emit) =>
    onSnapshot(
      spaceRef(spaceId),
      (snap) => emit({ data: snap.exists() ? toSpace(snap) : null, loading: false, error: null }),
      // Reads are denied once you are not a member (e.g. you just left): that space is simply gone for you.
      (error) => emit(isDenied(error) ? { data: null, loading: false, error: null } : { data: undefined, loading: false, error: humanError(error, MSG.noAccess) }),
    )
}

// requireServer lives in session.ts (deals.ts uses it without importing this module); re-exported for the others.
export { requireServer }

/** Creating the same space twice at once (tap, cancel, tap again) returns the first attempt. */
const creating = new Map<string, Promise<Space>>()

/**
 * Creates the space (timezone = this device's IANA zone) and its invite doc, in one batch. `judge`
 * (SPEC §9.4): the creator only rates; the space is written with `judges: [me]`, else without `judges`
 * (exactly as before batch 2, so it works on the old rules too).
 */
export function createSpace(input: { name: string; reward: string; penalty: string; judge?: boolean }): Promise<Space> {
  const judge = input.judge === true
  let name: string, reward: string, penalty: string, uid: UID
  try {
    name = cleanText(input.name, 40, 'Space name')
    reward = cleanText(input.reward, 120, 'Reward')
    penalty = cleanText(input.penalty, 120, 'Penalty')
    uid = requireUser().uid
  } catch (e) {
    return Promise.reject(e)
  }
  const key = JSON.stringify([uid, name, reward, penalty, judge])
  let pending = creating.get(key)
  if (!pending) {
    pending = writeSpace(uid, name, reward, penalty, judge).finally(() => creating.delete(key))
    creating.set(key, pending)
  }
  return pending
}

async function writeSpace(uid: UID, name: string, reward: string, penalty: string, judge: boolean): Promise<Space> {
  const user = requireUser()
  const { db } = getFirebase()
  const ref = doc(collection(db, 'spaces'))
  const inviteCode = newInviteCode()
  const timezone = deviceTimeZone()
  // The zone's offset today. The rules anchor every week to it; ±1h covers DST.
  const utcOffsetMin = Math.round(utcOffsetMinutes(timezone, Date.now()))
  try {
    await requireServer(uid)
    const inviterName = await myName(user)
    const batch = writeBatch(db)
    const data: Record<string, unknown> = {
      name,
      reward,
      penalty,
      ownerId: uid,
      memberIds: [uid],
      joinedAt: { [uid]: serverTimestamp() },
      timezone,
      utcOffsetMin,
      inviteCode,
      threshold: 90,
      latePenalty: 5,
      createdAt: serverTimestamp(),
    }
    // Only when judging: without it the doc is exactly what the app wrote before batch 2 (SPEC §9.4).
    if (judge) data.judges = [uid]
    batch.set(ref, data)
    batch.set(doc(db, 'invites', inviteCode), { spaceId: ref.id, spaceName: name, reward, penalty, inviterName, createdBy: uid, createdAt: serverTimestamp() })
    await batch.commit()
  } catch (e) {
    throw humanError(e, MSG.generic)
  }
  const at = Date.now()
  const space: Space = {
    id: ref.id,
    name,
    reward,
    penalty,
    ownerId: uid,
    memberIds: [uid],
    joinedAt: { [uid]: at },
    timezone,
    utcOffsetMin,
    inviteCode,
    threshold: 90,
    latePenalty: 5,
    createdAt: at,
  }
  if (judge) space.judges = [uid]
  return space
}

/** Accepts a code or invite link; null if unknown. Works signed out (the welcome screen's preview). */
export async function lookupInvite(codeOrLink: string): Promise<Invite | null> {
  const code = normalizeInviteCode(codeOrLink)
  if (!code) return null
  try {
    const snap = await getDoc(doc(getFirebase().db, 'invites', code))
    return snap.exists() ? toInvite(snap) : null
  } catch (e) {
    throw humanError(e, MSG.noAccess)
  }
}

/**
 * Joins via code or link and returns the spaceId. No-op if already a member. `opts.judge` (SPEC §9.4):
 * the join batch also adds you to the space's judges; without it the batch is as before batch 2, and a
 * stale judge entry of yours from an earlier stay is removed in a follow-up write.
 */
export async function joinSpace(codeOrLink: string, opts: { judge?: boolean } = {}): Promise<string> {
  const judge = opts.judge === true
  const code = normalizeInviteCode(codeOrLink)
  if (!code) throw new Error(MSG_BAD_CODE)
  const invite = await lookupInvite(code)
  if (!invite) throw new Error(MSG_UNKNOWN_CODE)
  const uid = requireUser().uid
  const { db } = getFirebase()
  const ref = spaceRef(invite.spaceId)
  try {
    // Members can read the space; everyone else is denied, which just means "not joined yet".
    const snap = await getDoc(ref)
    if (snap.exists() && toSpace(snap).memberIds.includes(uid)) return invite.spaceId
  } catch (e) {
    if (!isDenied(e)) throw humanError(e)
  }
  const batch = writeBatch(db)
  batch.set(doc(db, 'spaces', invite.spaceId, 'joins', uid), { code, createdAt: serverTimestamp() })
  // Judging adds you to the space's judges in the same write; without it the join is exactly as before batch 2.
  const judging: unknown[] = judge ? ['judges', arrayUnion(uid)] : []
  batch.update(ref, 'memberIds', arrayUnion(uid), new FieldPath('joinedAt', uid), serverTimestamp(), ...judging)
  try {
    await batch.commit()
  } catch (e) {
    // The invite exists, so a denied join means the member cap was hit (or the code was just reset).
    throw humanError(e, MSG_FULL)
  }
  // A refusal from before the join (left a moment ago) must not linger on screen.
  forgetSpace(uid, invite.spaceId)
  if (!judge) await dropStaleJudge(ref, uid)
  return invite.spaceId
}

/**
 * Joining to play while the space still lists you as a judge (an entry left from an earlier stay by an older
 * app's leave): one write takes it out, so you play from the start. Best effort.
 */
async function dropStaleJudge(ref: DocumentReference, uid: UID): Promise<void> {
  try {
    const snap = await getDoc(ref)
    if (rawJudges(snap)?.includes(uid)) await updateDoc(ref, { judges: arrayRemove(uid) })
  } catch {
    // Left for setJudge in Settings.
  }
}

/** Drops everything cached about a space for this user (after joining or leaving it). */
export function forgetSpace(uid: UID, spaceId: string): void {
  const exact = [`${uid}|space|${spaceId}`, `${uid}|stakes|${spaceId}`, dealsKey(uid, spaceId), dealHistoryKey(uid, spaceId), offersKey(uid, spaceId)]
  const prefixes = [
    `${dealsKey(uid, spaceId)}|`,
    `${uid}|week|${spaceId}|`,
    `${uid}|month|${spaceId}|`,
    `${uid}|months|${spaceId}|`,
    `${uid}|monthly|${spaceId}|`,
    `${uid}|results|${spaceId}|`,
    `${uid}|settlements|${spaceId}|`,
  ]
  forgetWhere((key) => exact.includes(key) || prefixes.some((p) => key.startsWith(p)))
}

/**
 * Adds to `batch` the removal of `uid` from the weeks that haven't locked yet: this week while it is
 * still planning, and next week. A week that has locked is a commitment and is never touched: the
 * leaver stays in it, is still reviewed, and their score counts toward the month (see SPEC §1).
 */
async function leaveUnlockedWeeks(batch: WriteBatch, space: Space, uid: UID): Promise<void> {
  let thisWeek: string
  try {
    thisWeek = weekIdFor(now(), space.timezone)
  } catch {
    return
  }
  const nextWeek = addWeeks(thisWeek, 1)
  const refs = [weekRef(space.id, thisWeek), weekRef(space.id, nextWeek)]
  // This month's and next week's month's lists follow the same lock rule (SPEC §9.4, §9.5).
  for (const monthId of new Set([monthIdForWeek(thisWeek), monthIdForWeek(nextWeek)])) refs.push(periodRef(space.id, 'monthly', monthId))
  for (const ref of refs) {
    const snap = await getDoc(ref).catch(() => null)
    if (!snap?.exists()) continue
    const period = toWeek(snap, space.id)
    // The stored lockAt decides, as in the rules.
    if (!period.members.includes(uid) || now() >= period.lockAt) continue
    batch.update(snap.ref, { members: arrayRemove(uid) })
  }
}

/** The member who joined first (ownership passes to them when the owner leaves). */
function earliestJoined(space: Space, among: UID[]): UID {
  return among.reduce((best, uid) => ((space.joinedAt[uid] ?? Infinity) < (space.joinedAt[best] ?? Infinity) ? uid : best))
}

/**
 * Takes `uid` out of the space (and the weeks that haven't locked) in one batch. `patch` adds to the
 * space update (the new owner), `also` are docs that go with it (a leaver's own offers, SPEC §14.5). If the weeks part
 * is refused (a lock just passed), the space part still goes and the leaver stays in that week, as they should once it
 * has locked.
 */
async function removeFromSpace(snap: DocumentSnapshot, space: Space, uid: UID, patch: Record<string, unknown> = {}, also: DocumentReference[] = []): Promise<void> {
  // Their join time moves to formerJoinedAt, exactly as stored (the rules compare it; a server time has
  // microseconds), so who was in the space when stakes were agreed stays known (SPEC §9.7).
  const joined: unknown = snap.get(new FieldPath('joinedAt', uid))
  const write = async (withWeeks: boolean, keepJoined: boolean) => {
    const batch = writeBatch(getFirebase().db)
    if (withWeeks) await leaveUnlockedWeeks(batch, space, uid)
    for (const ref of also) batch.delete(ref)
    const extra = Object.entries(patch).flat()
    // A judge leaving drops their own entry (SPEC §9.4); nobody else's changes.
    if (space.judges?.includes(uid)) extra.push('judges', arrayRemove(uid))
    if (keepJoined && joined instanceof Timestamp) extra.push(new FieldPath('formerJoinedAt', uid), joined)
    batch.update(snap.ref, 'memberIds', arrayRemove(uid), new FieldPath('joinedAt', uid), deleteField(), new FieldPath('leftAt', uid), serverTimestamp(), ...extra)
    await batch.commit()
  }
  try {
    await write(true, true)
  } catch (e) {
    if (!isDenied(e)) throw e
    try {
      await write(false, true)
    } catch (again) {
      // Leaving never fails over the kept join time (a stale copy of it is refused): go without it.
      if (!isDenied(again) || !(joined instanceof Timestamp)) throw again
      await write(false, false)
    }
  }
}

async function leave(snap: DocumentSnapshot, uid: string): Promise<void> {
  if (!snap.exists()) return
  const space = toSpace(snap)
  if (!space.memberIds.includes(uid)) return
  const others = space.memberIds.filter((m) => m !== uid)
  if (others.length === 0 && space.inviteCode) {
    // Last one out retires the invite, so the code can't revive an empty space.
    await deleteDoc(doc(getFirebase().db, 'invites', space.inviteCode)).catch(() => {})
  }
  // An owner who leaves others behind hands the space to whoever joined first.
  const patch = space.ownerId === uid && others.length > 0 ? { ownerId: earliestJoined(space, others) } : {}
  await removeFromSpace(snap, space, uid, patch, await offersOf(space.id, uid))
  forgetSpace(uid, space.id)
}

/**
 * Leaves with `copy`, the space as last read, and looks again when the leave is refused, up to twice: Firestore sends a
 * write once more when its answer got lost (a phone changing networks, a sign-in renewing itself), and that second leave
 * is refused because we're already out; or the space changed since the copy (its owner left, say).
 * The second look is a transaction's read, which asks the server. getDocFromServer doesn't when a listener is open on the
 * space, as in the app: it answers with the listener's copy, and right after a lost answer that one still has us in.
 */
async function leaveForGood(copy: DocumentSnapshot, uid: string): Promise<void> {
  for (let tries = 1; ; tries++) {
    try {
      return await leave(copy, uid)
    } catch (e) {
      if (!isDenied(e) || tries === 3) throw e
    }
    const { ref } = copy
    try {
      copy = await runTransaction(getFirebase().db, (tx) => tx.get(ref))
    } catch (e) {
      if (!isDenied(e)) throw e
      // Only members can read a space, so a refused read means we're out.
      return forgetSpace(uid, ref.id)
    }
  }
}

/**
 * Leaves the space. With deals (SPEC §12.13), first, best effort, your deal there still waiting for agreement is
 * withdrawn (a failure is ignored: leaving never fails over it, and the job withdraws it otherwise). An agreed deal is
 * lost by the leave itself (a miss at the next lock it needs); the screens warn before, the data layer doesn't refuse.
 */
export async function leaveSpace(spaceId: string): Promise<void> {
  const uid = requireUser().uid
  let snap: DocumentSnapshot
  try {
    snap = await getDoc(spaceRef(spaceId))
  } catch (e) {
    // Denied reading the space: already not a member.
    if (isDenied(e)) return
    throw humanError(e)
  }
  try {
    if (snap.exists() && toSpace(snap).hasDeals && toSpace(snap).memberIds.includes(uid)) await withdrawWaitingDeal(spaceId, uid).catch(() => {})
    await leaveForGood(snap, uid)
  } catch (e) {
    throw humanError(e)
  }
}

/** Leaves every space the user is in (account deletion). */
export async function leaveAllSpaces(uid: string): Promise<void> {
  const snap = await getDocs(query(collection(getFirebase().db, 'spaces'), where('memberIds', 'array-contains', uid)))
  for (const space of snap.docs) await leaveForGood(space, uid)
}

/**
 * A space whose owner left before ownership moved with them (older versions) goes to its
 * earliest-joined member, so someone can remove members and reset the code again.
 */
export async function claimOwnership(space: Space): Promise<void> {
  const me = getFirebase().auth.currentUser?.uid
  if (!me || space.memberIds.length === 0 || space.memberIds.includes(space.ownerId)) return
  if (earliestJoined(space, space.memberIds) !== me) return
  await updateDoc(spaceRef(space.id), { ownerId: me })
}

/**
 * The owner takes someone out of the space (a leaked invite, a second account). Like leaving, it only
 * takes them out of weeks that haven't locked: a locked week still reviews and scores them.
 */
export async function removeMember(spaceId: string, uid: UID): Promise<void> {
  const me = requireUser().uid
  try {
    const snap = await getDoc(spaceRef(spaceId))
    if (!snap.exists()) throw new Error(MSG.noAccess)
    const space = toSpace(snap)
    if (space.ownerId !== me) throw new Error('Only the owner can remove people.')
    if (uid === me) throw new Error(MSG.generic)
    if (!space.memberIds.includes(uid)) return
    await removeFromSpace(snap, space, uid)
  } catch (e) {
    throw humanError(e, MSG.noAccess)
  }
}

/**
 * The owner replaces the invite code: the space gets a new one, its invite moves to it, and the old
 * code stops working (the rules only accept joins with the space's current code). Returns the new code.
 */
export async function resetInviteCode(spaceId: string): Promise<string> {
  const user = requireUser()
  const { db } = getFirebase()
  try {
    const snap = await getDocFromServer(spaceRef(spaceId))
    if (!snap.exists()) throw new Error(MSG.noAccess)
    const space = toSpace(snap)
    if (space.ownerId !== user.uid) throw new Error('Only the owner can reset the invite code.')
    const code = newInviteCode()
    const inviterName = await myName(user)
    const batch = writeBatch(db)
    batch.update(snap.ref, { inviteCode: code })
    batch.set(doc(db, 'invites', code), {
      spaceId, spaceName: space.name, reward: space.reward, penalty: space.penalty, inviterName, createdBy: user.uid, createdAt: serverTimestamp(),
    })
    if (space.inviteCode) {
      const old = doc(db, 'invites', space.inviteCode)
      // Deleting a missing doc is refused by the rules, so only delete what is there.
      if ((await getDoc(old).catch(() => null))?.exists()) batch.delete(old)
    }
    await batch.commit()
    return code
  } catch (e) {
    throw humanError(e, MSG.noAccess)
  }
}

const ONLY_OWNER_STAKES = 'Only the owner can change the house stakes.'
const STAKES_FAILED = 'Couldn’t save the stakes. Try again.'
/** A month whose freeze time is this close to the device's clock may be seen the other way by the server. */
const FREEZE_EDGE_MS = 10 * 60_000

/**
 * Renames the space (anyone) or changes its house stakes (the owner only, SPEC §9.7), keeping the invite's
 * copy in step. A non-owner's stakes change throws "Only the owner can change the house stakes." before
 * writing (unchanged values aren't changes, so an old-style `{name, reward, penalty}` rename still works).
 * The owner's stakes change is one transaction that fails at once offline: it first freezes, with the old
 * stakes, each recently completed month that has no binding freeze (houseFreezeMonths: the months the rules
 * check), then writes the new stakes with `stakesNote` and the invite's copy. So the new stakes count at once
 * for the month in progress, and a finished month keeps its own. Renames queue offline as before.
 */
export async function updateSpace(spaceId: string, patch: Partial<Pick<Space, 'name' | 'reward' | 'penalty'>>): Promise<void> {
  const clean: Partial<Record<'name' | 'reward' | 'penalty', string>> = {}
  if (patch.name !== undefined) clean.name = cleanText(patch.name, 40, 'Space name')
  if (patch.reward !== undefined) clean.reward = cleanText(patch.reward, 120, 'Reward')
  if (patch.penalty !== undefined) clean.penalty = cleanText(patch.penalty, 120, 'Penalty')
  if (Object.keys(clean).length === 0) return
  const me = requireUser().uid
  if (clean.reward !== undefined || clean.penalty !== undefined) {
    let current: Space
    try {
      const snap = await getDoc(spaceRef(spaceId))
      if (!snap.exists()) throw new Error(MSG.noAccess)
      current = toSpace(snap)
    } catch (e) {
      throw humanError(e, MSG.noAccess)
    }
    const stakes = (clean.reward !== undefined && clean.reward !== current.reward) || (clean.penalty !== undefined && clean.penalty !== current.penalty)
    if (stakes) {
      if (current.ownerId !== me) throw new Error(ONLY_OWNER_STAKES)
      return changeHouseStakes(spaceId, me, clean)
    }
    delete clean.reward
    delete clean.penalty
    if (clean.name === undefined || clean.name === current.name) return
  }
  try {
    await updateDoc(spaceRef(spaceId), clean)
  } catch (e) {
    throw humanError(e, MSG.noAccess)
  }
  // The join preview shows the invite's copy of the name and stakes. Best effort: the space is
  // already updated, and the invite must match it exactly.
  const snap = await getDoc(spaceRef(spaceId)).catch(() => null)
  if (!snap?.exists()) return
  const space = toSpace(snap)
  if (space.inviteCode) {
    await updateDoc(doc(getFirebase().db, 'invites', space.inviteCode), { spaceName: space.name, reward: space.reward, penalty: space.penalty }).catch(() => {})
  }
}

/** The month's house-stakes freeze as decided for one attempt, and when it becomes due. */
interface FreezeDecision {
  monthId: MonthId
  freeze: boolean
  freezeAt: number
}

/**
 * The owner's house-stakes change (SPEC §9.7): one transaction that re-reads the space and, for each month the
 * rules check, its freeze, its last week and its list; freezes each complete month without a binding freeze with
 * the space's current (old) stakes; then writes the new stakes, `stakesNote` and the invite's copy. If refused, it
 * first tries again as it is, with fresh reads: a month can be frozen by someone's upkeep (ensureMonthStakes, this
 * phone's own included) between this transaction's reads and its write, and the emulator refuses that stale freeze
 * instead of retrying the transaction. The server's clock decides when a month is complete: if refused again, it
 * tries once more with the opposite decision for each month whose freeze time is within 10 minutes of this device's
 * clock.
 */
async function changeHouseStakes(spaceId: string, me: UID, clean: Partial<Record<'name' | 'reward' | 'penalty', string>>): Promise<void> {
  await requireServer(me)
  const { db } = getFirebase()
  /** What the latest run of the transaction decided (a transaction may run more than once). */
  let decided: FreezeDecision[] = []
  const attempt = (flip: Set<MonthId>) =>
    runTransaction(db, async (tx) => {
      const snap = await tx.get(spaceRef(spaceId))
      if (!snap.exists()) throw new Error(MSG.noAccess)
      const fresh = toSpace(snap)
      if (fresh.ownerId !== me || !fresh.memberIds.includes(me)) throw new Error(ONLY_OWNER_STAKES)
      const at = now()
      const decisions: FreezeDecision[] = []
      for (const monthId of houseFreezeMonths(fresh, at)) {
        const weeks = weekIdsInMonth(monthId)
        const [frozenSnap, lastSnap, listSnap] = await Promise.all([
          tx.get(doc(db, 'spaces', spaceId, 'months', monthId)),
          tx.get(weekRef(spaceId, weeks[weeks.length - 1] as WeekId)),
          tx.get(periodRef(spaceId, 'monthly', monthId)),
        ])
        const lastWeek = lastSnap.exists() ? toWeek(lastSnap, spaceId) : null
        const list = listSnap.exists() ? toMonthly(listSnap, spaceId) : null
        const frozen = frozenSnap.exists() ? toMonthStakes(frozenSnap) : null
        const freezeAt = houseFreezeAt(fresh, monthId, lastWeek, list)
        const completeAt = monthEndsAtFor(fresh, monthId, lastWeek, list)
        // A binding freeze stays; otherwise the month is frozen once complete. On the retry, a month whose
        // completion is within minutes of this device's clock goes the other way (the server's clock decides).
        const binding = !needsHouseFreeze(monthId, frozen, -Infinity, completeAt, at)
        const complete = at >= freezeAt
        const freeze = !binding && (flip.has(monthId) ? !complete : complete)
        decisions.push({ monthId, freeze, freezeAt })
      }
      decided = decisions
      const invite = fresh.inviteCode ? await tx.get(doc(db, 'invites', fresh.inviteCode)) : null
      // The freeze copies the stakes as they are before this change (the rules compare with the stored space).
      for (const { monthId, freeze } of decisions) {
        if (freeze) tx.set(doc(db, 'spaces', spaceId, 'months', monthId), { reward: fresh.reward, penalty: fresh.penalty, createdAt: serverTimestamp() })
      }
      const next = { name: clean.name ?? fresh.name, reward: clean.reward ?? fresh.reward, penalty: clean.penalty ?? fresh.penalty }
      tx.update(spaceRef(spaceId), { ...next, stakesNote: { by: me, at: serverTimestamp() } })
      if (invite?.exists()) tx.update(invite.ref, { spaceName: next.name, reward: next.reward, penalty: next.penalty })
    })
  for (let tries = 0; tries < 2; tries++) {
    try {
      await attempt(new Set())
      return
    } catch (e) {
      if (!isDenied(e)) throw humanError(e, STAKES_FAILED)
    }
  }
  const edge = new Set(decided.filter((d) => Math.abs(d.freezeAt - now()) <= FREEZE_EDGE_MS).map((d) => d.monthId))
  if (edge.size === 0) throw new Error(STAKES_FAILED)
  try {
    await attempt(edge)
  } catch (e) {
    throw humanError(e, STAKES_FAILED)
  }
}

/**
 * You become a judge (only rate) or play again (SPEC §9.4), from the next period that hasn't locked.
 * One transaction: the space's `judges` (only your own entry changes) and the `judges` (plus any missing
 * members) of every week and monthly list that exists and hasn't locked: this week, next week, this month's
 * and next week's month's lists. If refused (a lock just passed), it retries with the space alone (that
 * period keeps your old role). Fails at once offline.
 */
export async function setJudge(spaceId: string, judge: boolean): Promise<void> {
  const me = requireUser().uid
  await requireServer(me)
  const { db } = getFirebase()
  const attempt = (withPeriods: boolean) =>
    runTransaction(db, async (tx) => {
      const snap = await tx.get(spaceRef(spaceId))
      if (!snap.exists()) throw new Error(MSG.noAccess)
      const fresh = toSpace(snap)
      if (!fresh.memberIds.includes(me)) throw new Error(MSG.noAccess)
      const before = rawJudges(snap) ?? []
      const next = before.filter((uid) => uid !== me)
      if (judge) next.push(me)
      const periods: DocumentSnapshot[] = []
      if (withPeriods) {
        const thisWeek = weekIdFor(now(), fresh.timezone)
        const nextWeek = addWeeks(thisWeek, 1)
        const refs = [weekRef(spaceId, thisWeek), weekRef(spaceId, nextWeek)]
        for (const monthId of new Set([monthIdForWeek(thisWeek), monthIdForWeek(nextWeek)])) refs.push(periodRef(spaceId, 'monthly', monthId))
        for (const ref of refs) periods.push(await tx.get(ref))
      }
      const changed = before.length !== next.length || before.some((uid, i) => uid !== next[i])
      if (changed) tx.update(spaceRef(spaceId), { judges: next })
      for (const period of periods) {
        if (!period.exists()) continue
        const stored = toWeek(period, spaceId)
        if (now() >= stored.lockAt) continue
        const current = rawJudges(period)
        const missing = fresh.memberIds.filter((uid) => !stored.members.includes(uid))
        const same = current !== undefined && current.length === next.length && current.every((uid, i) => uid === next[i])
        if (same && missing.length === 0) continue
        if (current === undefined && next.length === 0 && missing.length === 0) continue
        tx.update(period.ref, missing.length > 0 ? { judges: next, members: arrayUnion(...missing) } : { judges: next })
      }
    })
  try {
    await attempt(true)
  } catch (e) {
    if (!isDenied(e)) throw humanError(e, MSG.noAccess)
    try {
      // A lock passed between reading and writing: that period keeps your old role.
      await attempt(false)
    } catch (e2) {
      throw humanError(e2, MSG.noAccess)
    }
  }
}

/** `<app url>?join=CODE` for sharing. */
export function inviteLink(space: Space): string {
  return `${location.origin}${location.pathname}?join=${space.inviteCode}`
}
