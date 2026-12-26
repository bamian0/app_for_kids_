// Shared domain types. This file is the contract between modules (see docs/SPEC.md).
// Times are epoch milliseconds; the data layer converts Firestore Timestamps.

export type UID = string
/** Date of the week's Monday in the space timezone, 'YYYY-MM-DD'. */
export type WeekId = string
/** 'YYYY-MM' — the month a week belongs to is the month of its Friday. */
export type MonthId = string
export type Mark = 0 | 0.5 | 1
/** Batch 2.5 (SPEC §10.4): a reviewer's vote on a crossed-out task, "Fair, Skip It", stored in a review's `marks`
 *  like a mark. On a crossed-out task any other value (or none) is Not Done; on any other task it counts as 0. */
export type FairMark = 'fair'
/** What a review stores for one task: Done / Half / Not done, or the fair vote on a crossed-out task (§10.4). */
export type ReviewMark = Mark | FairMark

export interface UserProfile {
  uid: UID
  name: string
  /** CSS color used for the avatar. */
  color: string
  /** Profile photo: a small square JPEG as a data URL ("data:image/jpeg;base64,…", 256×256,
   *  ≤ 60,000 characters). Missing when the user has none; avatars fall back to initials. */
  photo?: string
  createdAt: number
}

export interface Space {
  id: string
  name: string
  /** What the others owe a member who reaches the threshold. */
  reward: string
  /** What a member who misses the threshold owes the others. */
  penalty: string
  ownerId: UID
  memberIds: UID[]
  joinedAt: Record<UID, number>
  /** When each former member left or was removed (the latest time, if they left more than once).
   *  Weeks that had locked by then still count them. Missing on spaces nobody has left since it existed. */
  leftAt?: Record<UID, number>
  /** A former member's join time, kept by their leave or removal (the latest stay; batch-2 apps only), so who was in
   *  the space when stakes were agreed stays known (SPEC §9.7). Absent for anyone who left before, or with an older app. */
  formerJoinedAt?: Record<UID, number>
  /** IANA timezone, fixed at creation. All deadlines use it. */
  timezone: string
  /** The zone's UTC offset in minutes when the space was created. Immutable; the rules anchor every
   *  week's timeline to it (±1h covers DST). Missing on spaces created before it existed. */
  utcOffsetMin?: number
  inviteCode: string
  /** Percent, always 90. */
  threshold: number
  /** Points subtracted from the monthly score per missed review, always 5. */
  latePenalty: number
  createdAt: number
  // ----- Batch 2 (SPEC §9); every field is optional, so spaces from before read as they always did. -----
  /** The space's own times (§9.2). Absent = the usual ones (DEFAULT_SCHEDULE in time.ts). Only the owner changes them. */
  schedule?: WeekSchedule
  /** The last change of the times, for the notice everyone else sees (§9.2). */
  scheduleNote?: ScheduleNote
  /** The one pause request in play, if any (§9.3). Its state is derived (pauseView in domain/pause.ts). */
  pause?: PauseRequest
  /** Completed pauses: the month of the week's Friday → the paused week. One per month, and final (§9.3). */
  paused?: Record<MonthId, WeekId>
  /** Members who only rate, as each chose for themselves (§9.4). Order = order of choosing. Entries of
   *  people who left are ignored (spaceJudges in scoring.ts). Absent = nobody judges. */
  judges?: UID[]
  /** The last change of the house stakes (`reward`, `penalty`), for the notice everyone else sees (§9.7).
   *  Absent until the owner changes them with a batch-2 app. */
  stakesNote?: StakesNote
  /** Deals (SPEC §12): true once anyone proposed a deal in this space (set in the same transaction as the space's
   *  first deal, never cleared). Absent: the space has no deals, so the app and the reminders job read none. */
  hasDeals?: boolean
}

export interface Invite {
  code: string
  spaceId: string
  spaceName: string
  /** The space's (house) stakes, mirrored so the join preview can show them before joining. Empty on old invites. */
  reward: string
  penalty: string
  inviterName: string
  createdBy: UID
  createdAt: number
}

export interface Week {
  id: WeekId
  spaceId: string
  /** Monday 00:00 local. */
  startAt: number
  /** Task lists lock. Usual times: Tuesday 00:00 local ("Monday at midnight"); else the week's `schedule`. */
  lockAt: number
  /** The review window opens. Usual times: Friday 00:00 local. */
  reviewOpenAt: number
  /** Reviews are due. Usual times: Saturday 00:00 local ("Friday at midnight"). */
  deadlineAt: number
  /** Participants: everyone who was a space member before lockAt (added whenever any member opens the
   *  app before then), minus anyone who left the space before lockAt. Leaving or being removed after
   *  lockAt keeps them in: the week still reviews and scores them. */
  members: UID[]
  /** Participants who submitted their Friday reviews. */
  submittedBy: UID[]
  /** Batch 2 (§9.2): the schedule these bounds follow. Absent = the usual one (every week from before batch 2). */
  schedule?: WeekSchedule
  /** Batch 2 (§9.4): the space's judges, kept equal to `space.judges` until lockAt, then fixed. Absent (docs
   *  from before batch 2) = nobody judges. Who judges is `judgesOf(week)` = judges ∩ members. */
  judges?: UID[]
}

/** One step of a task. Its check-off lives in Progress.done under the subtask's own id. */
export interface Subtask {
  id: string
  /** 1–120 characters, one line. */
  title: string
}

export interface Task {
  id: string
  title: string
  /** Steps that make up the task (max 8). When present, the task counts as done (self check-off) once
   *  every step is ticked; the task's own `done` key is ignored. Reviewers still mark the task itself. */
  subtasks?: Subtask[]
  /** Set only on a task added after the lock (lockAt ≤ addedAt < reviewOpenAt): server time of the
   *  append. Such a task can't be edited or removed; everyone sees when it was added. Since batch 2.5 a
   *  monthly list's tasks can be added too (SPEC §10.2). */
  addedAt?: number
  /** Batch 2.5 (SPEC §10.3): set once its owner has crossed it out at least once (decoded from the plan's
   *  `cancels` log); absent on every task that never was. `cancel.cancelled` says whether it is crossed out now. */
  cancel?: TaskCancel
}

/**
 * Batch 2.5 (SPEC §10.3): a task its owner crossed out ("Cross Out Task") because something outside their control
 * got in the way, and any undos. Decoded from the plan's `cancels` log (decodeCancels in domain/decode.ts): one
 * entry per change, `${n}:${taskId}` → { at, why? }, n = 1…CANCEL_MAX_CHANGES (5). Odd n crosses it out (with a
 * reason), even n restores it, so it can be undone at most twice; after the second undo a new cross-out is final.
 * Changes are only possible from the lock until reviews open, so at review time the state is final.
 */
export interface TaskCancel {
  /** Crossed out now (an odd number of changes). false after an undo: the task counts and ticks as usual. */
  cancelled: boolean
  /** How many changes so far, 1–5: 1 crossed out, 2 restored, 3 crossed out, 4 restored, 5 crossed out for good. */
  changes: number
  /** Server time of the latest change (a pending write reads as the SDK's estimate). */
  at: number
  /** The reason given with the latest cross-out: 1–120 characters, one line. Kept after an undo. */
  why: string
}

export interface Plan {
  uid: UID
  tasks: Task[]
  updatedAt: number
}

export interface Progress {
  uid: UID
  done: Record<string, boolean>
  updatedAt: number
}

export interface Review {
  /** `${reviewerId}_${revieweeId}` */
  id: string
  reviewerId: UID
  revieweeId: UID
  /** Task id → mark. Since batch 2.5 a crossed-out task's value is 'fair' ("Fair, Skip It") or 0 (§10.4). */
  marks: Record<string, ReviewMark>
  submittedAt: number
}

/**
 * An honor-system "Settled" mark (§9.7). Three shapes, told apart by `other` and `tier`:
 * - `${monthId}_${uid}` (before batch 2, and old clients): every non-streak debt of `uid`'s month is settled;
 * - `${monthId}_${uid}_${other}`: the debt between `uid` (whose verdict made it) and `other`;
 * - `${monthId}_${uid}_${other}_s${tier}`: `other` owes `uid` the streak reward for `tier` months in a row.
 */
export interface Settlement {
  id: string
  monthId: MonthId
  /** Whose month (or streak) the debt comes from. */
  uid: UID
  /** The friend on the other side. Missing on per-member settlements from before batch 2. */
  other?: UID
  /** A streak reward: its length in months (2–36). */
  tier?: number
  settled: boolean
  settledBy: UID
  settledAt: number
}

/** One pair a "Settled" tap marks (§9.7). Doc id: settlementDocId(monthId, uid, other, tier). */
export interface SettlementKey {
  uid: UID
  other: UID
  tier?: number
}

/** Everything the current user can see about one week of one space. */
export interface WeekData {
  spaceId: string
  weekId: WeekId
  /** null until a member opens the app before the week locks (the doc is created lazily). */
  week: Week | null
  plans: Record<UID, Plan>
  progress: Record<UID, Progress>
  /** Only the reviews the current user is allowed to read (own reviews before reveal, all after). */
  reviews: Review[]
  /** The stored timeline differs from the space timezone's by more than an hour: someone created
   *  the week with skewed bounds. Screens should warn; the stored times still rule. */
  boundsMismatch?: boolean
}

/** The house stakes of one month: frozen in spaces/{id}/months/{monthId} (frozen = true), else the space's
 *  current text (frozen = false). Since batch 2 a month is frozen once it is complete, so an owner's edit
 *  counts at once for the month in progress. Months before FIRST_RESULTS_MONTH that the previous app froze
 *  at their first lock keep what they froze; from FIRST_RESULTS_MONTH on such an early freeze doesn't bind
 *  and is replaced at completion (monthHouse / freezeBinds in domain/stakes.ts decide, from `createdAt`).
 *  They count between two people who haven't agreed on their own (§9.7). */
export interface MonthStakes {
  reward: string
  penalty: string
  frozen: boolean
  /** Server time of the freeze (frozen only; a pending write reads as the SDK's estimate). */
  createdAt?: number
}

// ---------- Batch 2: times, pause, periods (SPEC §9) ----------

/**
 * When a week's lists lock, its review window opens and reviews are due, in wall-clock minutes after
 * Monday 00:00 in the space's zone. 1440 is "Monday at midnight" (the end of Monday). Ints with
 * 0 ≤ lock < reviewOpen, reviewOpen + 180 ≤ deadline ≤ 10080. The usual times are DEFAULT_SCHEDULE
 * (time.ts): { lock: 1440, reviewOpen: 5760, deadline: 7200 }.
 */
export interface WeekSchedule {
  lock: number
  reviewOpen: number
  deadline: number
}

/** The last change of a space's times (§9.2): drives the notice and the `schedule` push. */
export interface ScheduleNote {
  /** The owner who changed them. */
  by: UID
  /** Server time of the change. */
  at: number
  /** The first week on the new times when they were saved: this week, next week or the week after (the first
   *  whose lists lock at least a day away on both the old and new times, §9.2). The rules only check it's a
   *  Monday near the change. */
  fromWeek: WeekId
  /** The effective times before the change. */
  before: WeekSchedule
}

/** A request to pause one week (§9.3). Pending, declined, withdrawn, recorded or lapsed: see pauseView
 *  (domain/pause.ts). It needs an OK from everyone in the week who is still in the space. */
export interface PauseRequest {
  /** This week (until its reviews open) or next week. */
  weekId: WeekId
  /** Who asked. */
  by: UID
  /** Server time of the ask. */
  at: number
  /** Who said OK, in order; starts as [by]. */
  oks: UID[]
  /** Someone said Not Now, or the asker cancelled (declinedBy === by, "withdrawn"): the request is over.
   *  A cancelled request is kept, so the asker's 12-hour wait still holds. */
  declinedBy?: UID
}

/** A planning period: a week, or a month's list (§9.5). */
export type Period = { kind: 'week'; id: WeekId } | { kind: 'month'; id: MonthId }

/**
 * spaces/{id}/monthly/{monthId}: a month's list (§9.5). The same shape as a week, with `id` the MonthId
 * and the month's timeline: its first week's startAt, its second week's lockAt, its last week's review
 * window. `judges` is always written on these docs; `schedule` never is.
 */
export type MonthlyList = Week

/** Everything the current user can see about one month's lists (like WeekData). */
export interface MonthlyData {
  spaceId: string
  monthId: MonthId
  /** null until a member opens the app in its creation window (see ensureMonthly). */
  monthly: MonthlyList | null
  plans: Record<UID, Plan>
  progress: Record<UID, Progress>
  /** Own reviews before the reveal, everyone's after (the blind rule, as for weeks). */
  reviews: Review[]
  /** The stored timeline is more than an hour off the expected one (as WeekData.boundsMismatch). */
  boundsMismatch?: boolean
}

/** What month scores need: the month's weeks, and its monthly list once it can count. */
export interface MonthData {
  monthId: MonthId
  /** Every week of the month (weekIdsInMonth), with or without a doc. */
  weeks: WeekData[]
  /** undefined: not loaded (before the month's last week starts it can't count yet); else loaded. */
  monthly?: MonthlyData
}

// ---------- Batch 2: per-person stakes and streaks (SPEC §9.7, §9.8) ----------

/** How one line (the reward, or the penalty) works: one thing for the whole group ('group', "Same for
 *  everyone"), or a separate thing per friend ('each', "Different per friend"). Each line has its own. */
export type StakesMode = 'group' | 'each'

/** A streak reward: hit the bar `months` months in a row (2–36) and the friends owe `reward`, together. */
export interface StreakTier {
  months: number
  /** 1–120 characters. */
  reward: string
}

/** One member's stakes as they apply between them and one friend: exactly what the friend agrees to. */
export interface PairTerms {
  rewardMode: StakesMode
  penaltyMode: StakesMode
  /** What the friend owes when the member hits the bar ('group': what the friends owe together). */
  reward: string
  /** What the member owes the friend when they miss ('group': what they give the group). */
  penalty: string
  /** The member's streak rewards, ascending by months; one list for the whole group. */
  tiers: StreakTier[]
}

/** One of a friend's agreements to a member's stakes, with the server time it was made. */
export interface AgreedTerms extends PairTerms {
  at: number
}

/**
 * A friend's agreements to one member's stakes (§9.7). The current one is `terms`, made at `at` (server
 * time; arrays can't hold server timestamps, so it lives outside `past`). Each new Agree moves the current
 * one into `past` with its `at`. What counts for a month is decided by the agreements made before the month
 * was complete (memberTerms in domain/stakes.ts), so a finished month never changes.
 */
export interface Agreement {
  at: number
  terms: PairTerms
  /** Earlier agreements, oldest first, `at` strictly ascending and before `at`; at most 5 (6 in all). */
  past: AgreedTerms[]
}

/** spaces/{id}/stakes/{uid}: a member's own stakes, and their friends' agreements to them. */
export interface MemberStakes {
  uid: UID
  rewardMode: StakesMode
  penaltyMode: StakesMode
  /** Reward for everyone ('group'). May be '' while the reward is per friend (kept for switching back). */
  reward: string
  /** Penalty for everyone ('group'). May be '' while the penalty is per friend. */
  penalty: string
  /** Per friend (current members other than uid). Each entry has both texts, 0–120 characters; the text of a
   *  line that is per friend is 1–120 and not blank. A friend without an entry has no terms ('missing') while
   *  either line is per friend. */
  per: Record<UID, { reward: string; penalty: string }>
  /** At most 5, months strictly ascending. */
  tiers: StreakTier[]
  /** Written only by each friend, for their own key. */
  agreed: Record<UID, Agreement>
  updatedAt: number
}

/** One line between a member and a friend in one month (§9.7). */
export interface LineInForce {
  text: string
  /** Owed together with everyone else on the same line: a Same-for-everyone line, or the house stakes. */
  together: boolean
  /** 'agreed': from the friend's agreement made at `at`; 'house': the month's house stakes. */
  source: 'agreed' | 'house'
  at?: number
}

/**
 * What counts between a member and a friend in one month (§9.7, memberTerms): each line on its own, from
 * the agreements made before the month was complete, else the month's house stakes. `tiers`: the member's
 * streak rewards in force for this friend (everyone agreed to them; [] otherwise and on house stakes).
 */
export interface TermsInForce {
  reward: LineInForce
  penalty: LineInForce
  tiers: StreakTier[]
}

/** The last change of a space's house stakes (§9.7): drives the notice and the `house` push. */
export interface StakesNote {
  /** The owner who changed them. */
  by: UID
  /** Server time of the change. */
  at: number
}

/** One member's line in a month's results doc. */
export interface MonthResultsEntry {
  /** The month's finalScore; null when they had none (sat out, judged, every week paused). */
  score: number | null
  passed: boolean | null
  /** Months in a row at or above the bar after this month (skipped months carry it). */
  streak: number
  /** Each streak reward's own run after this month, keyed by its length in months ("3" → 2): counted only
   *  while everyone has agreed to it (§9.8). A tier is owed in the month its run first equals its length.
   *  Absent = no streak reward in force (and every month before batch 2). */
  tierRuns?: Record<string, number>
}

/** spaces/{id}/results/{monthId}: written once by the reminders job when the month is complete. Read only. */
export interface MonthResults {
  monthId: MonthId
  /** When the month became final (its last stored deadline). */
  completeAt: number
  /** Everyone who was in the month's roster, plus everyone carried over from the previous month's doc. */
  members: Record<UID, MonthResultsEntry>
  /** The month's terms for good, subject → friend (monthTerms from the agreements made before `completeAt`,
   *  §9.7). Screens and the job use these instead of the stakes docs once present. Absent on docs without any
   *  player pair. */
  terms?: Record<UID, Record<UID, TermsInForce>>
  createdAt: number
}

// ---------- Deals: stakes with a length (SPEC §12) ----------
// spaces/{spaceId}/deals/{uid}_{seq}. A deal is what friends owe a member who keeps every week (or month) of it at
// 90% or more, what the member owes them on the first one under, and how many weeks or months it runs. One deal in
// play per member per space; it ends on the first miss, or with the last period's result. Nothing is at stake
// between deals. October 2026's open-ended stakes (§9.7) settle as agreed; from `dealsFrom` (DEALS_FROM_MONTH unless
// the reminders job recorded a later month in public/config, SPEC §12.3) on, months have none. Never deleted.

/** What a deal counts: weekly scores (minus missed reviews that week) or monthly scores. */
export type DealUnit = 'week' | 'month'

/** How a deal ended. 'withdrawn': taken back before everyone agreed, by its person (or, for them, by the reminders job
 *  once they left), so it never ran. 'won': every period it needed was at 90% or more. 'lost': a period was a miss:
 *  under 90%, judged, or one its person wasn't in (they left). 'off': called off by everyone in it, or everyone else in
 *  it left (nothing owed). Only the reminders job writes 'won', 'lost' and 'off'. */
export type DealOutcome = 'withdrawn' | 'won' | 'lost' | 'off'

/** Why a deal is off: everyone tapped Call Off, or every friend in it left. (Its person leaving is a miss: lost.) */
export type DealOffReason = 'called-off' | 'alone'

/** The stored `ended` of a deal (§12.4). */
export interface DealEnd {
  outcome: DealOutcome
  /** When it ended: the missed or last period's final time (lost, won), the lock of the week its person wasn't in
   *  (lost, 'left'), the lock it ended at (off: alone), the last Call Off tap or a party's later leave (off:
   *  called-off), or the withdrawal's time (the server's, or the person's leftAt when the job withdrew it). */
  at: number
  /** Withdrawn: who withdrew (always the deal's person, also when the job withdrew it for them). */
  by?: UID
  /** Won: the last period; lost: the missed one (a WeekId or MonthId). */
  period?: string
  /** Lost: the missed period's deal score (null when it was missed by judging it or by not being in it). */
  score?: number | null
  /** Off only. */
  reason?: DealOffReason
}

/** One period's verdict in a deal: counted at 90%+ ('pass'), under ('miss'), or not counted, so the deal runs one
 *  period longer ('skip'). */
export type DealResult = 'pass' | 'miss' | 'skip'

/** Why a period is a skip, or a miss without a score. Skips: paused (§9.3), friends excused every task (§10.4), the
 *  week had no doc ('missing': nobody opened it before its lock), a month without a score. Misses: judged it (§9.4),
 *  wasn't in it because they left ('left', SPEC §12.2), zero tasks ('empty', 0%). */
export type DealNote = 'paused' | 'excused' | 'missing' | 'judge' | 'left' | 'no-score' | 'empty'

/** One finished period of a running deal, as the reminders job records it in `track` (in order from `start`). */
export interface DealPeriod {
  /** WeekId (a weeks deal) or MonthId (a months deal). */
  id: string
  result: DealResult
  /** The deal score: a week's score minus latePenalty per review missed that week (floor 0); a month's finalScore.
   *  null for a skip, a judged period or one its person wasn't in. */
  score: number | null
  /** Reviews missed in the period (already taken off `score`). */
  missed?: number
  why?: DealNote
}

/** A Settled mark between a deal's person and one friend (honor system, §12.2). */
export interface DealMark {
  settled: boolean
  /** Who marked it. */
  by: UID
  /** Server time. */
  at: number
}

/** A deal's terms: each line Same for everyone ('group') or Different per friend ('each'), as stakes (§9.7). */
export interface DealTerms {
  rewardMode: StakesMode
  penaltyMode: StakesMode
  /** What the friends owe together when the person makes it ('group'); may be '' while the reward is per friend. */
  reward: string
  /** What the person gives the group when they miss ('group'); may be '' while the penalty is per friend. */
  penalty: string
  /** Exactly the deal's friends while either line is per friend (both texts in each entry, '' for a line that
   *  isn't); {} while neither is. */
  per: Record<UID, { reward: string; penalty: string }>
}

/** What the deal editor proposes (proposeDeal): the terms and the length. */
export interface DealInput extends DealTerms {
  unit: DealUnit
  /** 1–12, any whole number (DEAL_COUNTS in domain/deals.ts lists what the picker offers: all of them). */
  count: number
}

/** spaces/{spaceId}/deals/{uid}_{seq} (SPEC §12.4), decoded (decodeDeal in domain/decode.ts). */
export interface Deal extends DealInput {
  /** `${uid}_${seq}` */
  id: string
  spaceId: string
  /** Whose bar it is: the person who proposed it. */
  uid: UID
  /** 1, 2, 3… per person per space: a new deal is `seq + 1` of the person's previous one, and only once that one ended. */
  seq: number
  /** Who the deal is with: every member but `uid` who didn't judge when it was proposed. Each still in the space must
   *  agree before it starts. */
  friends: UID[]
  /** Each friend's Agree, server time (written by that friend only). */
  agreed: Record<UID, number>
  /** Call Off taps (the person and friends in the deal), server time. It's off once the person and every party still
   *  in the space tapped, with at least one party still in it (SPEC §12.2). */
  off: Record<UID, number>
  /** Settled marks per friend, after it's won or lost. */
  settled: Record<UID, DealMark>
  createdAt: number
  /** null while in play (waiting, scheduled, running). */
  ended: DealEnd | null
  // Written only by the reminders job (admin); absent until it first sees the deal fully agreed.
  /** When everyone needed had agreed. */
  agreedAt?: number
  /** The first period (WeekId or MonthId): the first one whose lists lock at least DEAL_NOTICE_MS (a day) after
   *  `agreedAt`. */
  start?: string
  /** Who is in it: the friends who agreed and were in the space when its first period locked, stamped by the job's first
   *  run after that lock. The space doc keeps only each person's last leave, so once someone leaves again it can't tell
   *  who was there; absent, it is read off the space doc. */
  parties?: UID[]
  /** Finished periods from `start`, in order. */
  track?: DealPeriod[]
  /** The job's last change to it (written only together with another change, never on its own). */
  checkedAt?: number
}

/** What the Space screen and the Stakes screen need (useDeals): each member's deal in play, and recent ends. */
export interface DealsView {
  /** Each person's deal in play (no `ended`), by its person's uid: at most one each. */
  open: Record<UID, Deal>
  /** Deals that ended won, lost or off in the last DEAL_RECENT_DAYS (60), newest end first (withdrawn ones left out):
   *  what's left to settle, and the end news. */
  ended: Deal[]
}

// ---------- Money (private to each user: users/{uid}/...) ----------

// ---------- Friends add tasks to your list (SPEC §14) ----------

/** spaces/{id}/offers/{to}_{by}_{n}: a task `by` put on `to`'s list, which counts once `to` accepts it. */
export interface Offer {
  /** `${to}_${by}_${n}`, n = 1–5. */
  id: string
  /** Whose list it is for. */
  to: UID
  by: UID
  /** The id the task gets on the list, `f_${by}_…`: the list itself then says who it came from (offeredBy). */
  task: string
  title: string
  /** Its steps in order, at most 8. */
  steps: string[]
  /** The week it was meant for. Where it shows is offerWeek's call: it moves on when that week takes no more tasks. */
  week: WeekId
  at: number
  /** When `to` declined it; null while it waits. */
  no: number | null
}

/** ISO 4217 code, e.g. 'USD'. */
export type CurrencyCode = string

/** users/{uid}/money/state. Missing until the user sets a currency or a balance. */
export interface MoneyState {
  currency: CurrencyCode
  /** "I have this much now": the starting point of the balance. null until set. */
  baseline: number | null
  /** When the baseline was set. Earnings and moves at or before it are already in it. */
  baselineAt: number | null
  updatedAt: number
}

/** users/{uid}/earnings/{spaceId}_{weekId}_{taskId}: a task the user marked as generating revenue.
 *  The doc existing is the "generates revenue" switch. Private: friends never see amounts. */
export interface Earning {
  /** `${spaceId}_${weekId}_${taskId}` */
  id: string
  spaceId: string
  weekId: WeekId
  taskId: string
  /** Copy of the task title, kept in step by the data layer (so history survives leaving a space). */
  title: string
  /** ≥ 0, at most 2 decimals. 0 = revenue task without an amount yet. */
  amount: number
  /** When the task was completed (self check-off, or its last step ticked); null while not done. */
  earnedAt: number | null
  updatedAt: number
}

/** users/{uid}/moves/{id}: money added or spent by hand. */
export interface MoneyMove {
  id: string
  kind: 'add' | 'spend'
  /** > 0, at most 2 decimals. */
  amount: number
  /** 0–80 characters, e.g. "Rent". */
  note: string
  at: number
  /** A goal marked as bought (a spend of its cost): left out of the pace. Absent on other moves. */
  goal?: boolean
}

/** users/{uid}/goals/{id}: something to save for. The balance fills goals in `order` (lowest first). */
export interface Goal {
  id: string
  /** 1–60 characters, e.g. "Sony FX3". */
  name: string
  /** > 0, at most 2 decimals. */
  cost: number
  order: number
  createdAt: number
}

// ---------- Batch 3: friends, profile showcase, shared goals (SPEC §11) ----------
// Everything lives in new top-level collections (§11.3); nothing above changes.

/**
 * friends/{pairId}: 'asked' (pending), 'declined' (silent: the asker still sees "Requested"), 'withdrawn' (the asker
 * canceled: a tombstone, so asking again waits ASK_AGAIN_DAYS), 'friends'.
 */
export type FriendState = 'asked' | 'declined' | 'withdrawn' | 'friends'

/** One friends/{pairId} doc as seen by the signed-in user (SPEC §11.3). */
export interface Friendship {
  /** `${a}_${b}` with a < b (string order): one doc per pair, found from either side. */
  id: string
  /** The other person. */
  uid: UID
  /** Who asked. */
  by: UID
  state: FriendState
  /** When asked ('asked', 'declined'), when the asker canceled ('withdrawn'), or since when friends ('friends'). Server time. */
  at: number
}

/** The signed-in user's pairs, split for the Friends screen (friendsView in domain/friends.ts). */
export interface FriendsView {
  friends: Friendship[]
  /** Asked by the other person and still pending (a request you declined is not here). */
  incoming: Friendship[]
  /** Asked by you, pending or (silently) declined: both read as "Requested". */
  sent: Friendship[]
  /** Your canceled requests (tombstones): listed nowhere, kept to say when you can ask again (askAgainAt). */
  withdrawn: Friendship[]
}

/** How someone relates to the signed-in user (relationOf in domain/friends.ts). Your withdrawn pair reads 'none'. */
export type FriendRelation = 'me' | 'friend' | 'incoming' | 'sent' | 'none'

/** A friend code looked up (lookupFriendCode): whose it is, with their profile (a code without one is a miss). */
export interface FriendLookup {
  code: string
  uid: UID
  profile: UserProfile
}

/**
 * askFriend's outcome: a new request (or a re-ask, or taking over their canceled one), an accepted one (they had asked
 * you, or you had declined them), nothing to do, or 'too-soon' (your canceled request is still within its 30 days;
 * nothing was written).
 */
export type AskResult = 'asked' | 'friends' | 'already-asked' | 'already-friends' | 'too-soon'

/** The showcase switches (§11.7): DEFAULT_SHOW = stats on, the three money items off. */
export interface ShowSwitches {
  stats: boolean
  /** Goals marked Bought (moves with goal: true). */
  achieved: boolean
  /** Current goals: names and percentages, never amounts. */
  goals: boolean
  /** Last month's earnings: the one item with an amount. */
  earnings: boolean
}

/** One switch of the showcase editor (setShowcaseSwitch). */
export type ShowKey = keyof ShowSwitches

export interface AchievedGoal {
  /** 1–60 characters. */
  name: string
  /** When it was marked Bought (the move's `at`). */
  at: number
}

export interface ShownGoal {
  /** 1–60 characters. */
  name: string
  /** Whole percent funded, 0–100 (100 = funded). */
  pct: number
}

export interface ShownEarnings {
  /** The month before the owner's money month when it was copied. */
  monthId: MonthId
  /** 0…1e9, in `currency`. */
  amount: number
  currency: CurrencyCode
}

/** Every item a showcase can hold, computed from the owner's money (showcaseItems); only switched-on ones are stored. */
export interface ShowcaseItems {
  /** Newest first, at most 12. */
  achieved: AchievedGoal[]
  /** Saving order, at most 8. */
  goals: ShownGoal[]
  earnings: ShownEarnings
}

/** What the app writes to showcases/{uid}, before `updatedAt` (switchShowcase, showcasePatch). */
export interface ShowcaseDoc {
  show: ShowSwitches
  /** Present exactly when show.achieved. */
  achieved?: AchievedGoal[]
  /** Present exactly when show.goals. */
  goals?: ShownGoal[]
  /** Present exactly when show.earnings. */
  earnings?: ShownEarnings
}

/** showcases/{uid}: readable by anyone signed in; holds only copies of what is switched on (§11.3). */
export interface Showcase extends ShowcaseDoc {
  uid: UID
  updatedAt: number
}

/** One space's month for one user in scores/{uid} (written by the reminders job; nobody can read it). */
export interface ScoreEntry {
  /** computeMonth's finalScore: null when they have none (only judged, sat out, nothing closed yet). */
  score: number | null
  /** The weeks they played that month in that space (closed, scored, not paused, skipped or judged). */
  weeks: WeekId[]
  /** The month was complete when written. */
  final: boolean
}

/** scores/{uid}.months: monthId → spaceId → entry. The job's private per-space detail; ringOf and statsOf read it. */
export type ScoreMonths = Record<MonthId, Record<string, ScoreEntry>>

/** What a ring holds (ringOf): one number across spaces, no space ids. */
export interface RingFacts {
  /** The newest month with any score entry; null with none. */
  monthId: MonthId | null
  /** The mean of that month's non-null space scores, 0–100; null when none. */
  score: number | null
  /** Every space entry of that month was final. */
  final: boolean
  /** How many space scores were averaged. */
  spaces: number
}

/** rings/{uid}: written only by the reminders job; readable by the owner and their friends (§11.4). */
export interface Ring extends RingFacts {
  uid: UID
  updatedAt: number
}

/** What a ring shows (ringView): their score this month so far across their spaces, or last month's final. */
export interface RingView {
  /** 0–100, or null (no score, or the ring is too old: the ring shows its track only). */
  value: number | null
  monthId: MonthId | null
  /** The month is complete in every space averaged ("September", not "October so far"). */
  final: boolean
  /** How many spaces' scores were averaged. */
  spaces: number
}

/** What stats hold (statsOf): exactly the showcase's facts, no per-space or per-month detail. */
export interface StatsFacts {
  /** Finished months in which every space's score was at least 90. */
  monthsCleared: number
  /** Cleared months in a row up to the latest finished month (months without a score carry). */
  currentStreak: number
  bestStreak: number
  /** Distinct weeks played across every space, this month's included. */
  weeksPlayed: number
  /** Finished months with a score. */
  finishedMonths: number
  /** The first month counted, null with no data. */
  since: MonthId | null
}

/** stats/{uid}: written only by the reminders job, from FIRST_RESULTS_MONTH on; readable per the showcase switch. */
export interface UserStats extends StatsFacts {
  uid: UID
  updatedAt: number
}

/** The showcase's stats (statsView in domain/showcase.ts): zeros and since null without a stats doc. */
export type StatsView = StatsFacts

/**
 * sharedGoals/{goalId} (SPEC §11.3) in real units: the data layer divides the stored hundredths (target100, total100,
 * totals100) by 100. One team target filled together by up to 8 people (members + invited); no stakes.
 */
export interface SharedGoal {
  /** 1–40 letters and digits (isGoalId); Firestore's auto ids. */
  id: string
  /** 1–60 characters. */
  name: string
  /** 1–16 characters, e.g. "km", "books", or a currency code from CURRENCIES ("USD") for money. */
  unit: string
  /** > 0, at most 2 decimals, ≤ 1e9. */
  target: number
  /** The last day (YYYY-MM-DD, the goal's zone): check-ins stop when it ends. null = no end date. */
  endsOn: string | null
  /** The creator's IANA zone: weeks run Monday to Sunday on it. */
  timezone: string
  utcOffsetMin: number
  /** Each member's device zone when they created or joined (the check-in push keeps to their waking hours). */
  zones: Record<UID, string>
  /** Invites, edits and finishes. Passes to the earliest-joined member when the owner leaves. */
  ownerId: UID
  createdBy: UID
  memberIds: UID[]
  /** Pending invitations (friends of the owner). */
  invited: UID[]
  joinedAt: Record<UID, number>
  leftAt: Record<UID, number>
  /** Each person's part so far, members and former members alike (a leaver's part stays). */
  totals: Record<UID, number>
  /** The sum of `totals`. */
  total: number
  /** The latest check-in (the rules find its doc through it). */
  last: { by: UID; weekId: WeekId; at: number } | null
  /** Set by the check-in (or edit) that reached the target; cleared if the total falls below it again. */
  reachedAt: number | null
  /** Finished (Finish Goal): read-only from then on. (The last member out deletes the goal; only past 499 check-ins
   *  does their leave finish it instead.) */
  archivedAt: number | null
  createdAt: number
}

/** The signed-in user's shared goals (finished ones included) and invitations. */
export interface SharedGoalsView {
  goals: SharedGoal[]
  invites: SharedGoal[]
}

/** sharedGoals/{goalId}/checkins/{weekId}_{uid}: one member's part in one week, editable that week. */
export interface Checkin {
  /** `${weekId}_${uid}` */
  id: string
  uid: UID
  /** The week (its Monday) in the goal's zone. */
  weekId: WeekId
  /** ≥ 0, at most 2 decimals, in the goal's unit. */
  amount: number
  /** 0–80 characters, one line. */
  note: string
  /** When it was last saved. */
  at: number
}

/** checkIn's outcome: the team's new total, and whether this check-in reached the target. */
export interface CheckinResult {
  total: number
  reached: boolean
}

export interface NewSharedGoalInput {
  name: string
  unit: string
  target: number
  endsOn: string | null
  /** Friends to invite (at most 7). */
  invite: UID[]
}

/** What the owner can edit. */
export type SharedGoalPatch = Partial<Pick<SharedGoal, 'name' | 'unit' | 'target' | 'endsOn'>>
