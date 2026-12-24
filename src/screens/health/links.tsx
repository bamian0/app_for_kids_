// Tasks in your spaces that tick themselves from Health (SPEC §13.8): the ticking, their progress in your list, and the
// switch in the task sheet. A link belongs to a space and a task's title, so next week's task with that title has it too.
import { useEffect, useRef } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { markLinkTicked, moveHealthLink, setTaskDone, useAuth, useHealthLinks, useHealthTargets, useHealthWeek, useMySpaces, useWeek } from '../../data/api.ts'
import { DEFAULT_TARGETS, daysReached, linkDaysFor, linkDue, linkId, linkMaxDays, linkTasks, linkWindow, mondayOf, sameTask } from '../../domain/health.ts'
import type { DateId, HealthDay, HealthFood, HealthLink, HealthTargets, LinkKind } from '../../domain/health.ts'
import { isWeekPaused } from '../../domain/pause.ts'
import { boundsFor } from '../../domain/schedule.ts'
import { weekIdFor } from '../../domain/time.ts'
import type { Space, Task, WeekId } from '../../domain/types.ts'
import { Row, Section, SegmentedControl, transitionFor, useToast } from '../../ui/index.ts'
import { useNow } from '../components/clock.ts'
import { deviceZone } from '../components/zone.ts'
import { LINK_DAY, LINK_NAME, linkFooter, linkProgress } from './copy.ts'
import { StepperRow } from './parts.tsx'
import './health.css'

type Bounds = { startAt: number; deadlineAt: number }

/** Your days in a link's window: one calendar week, or two when the space's week starts or ends on another day here. */
function useWindowDays(on: boolean, window: { from: DateId; to: DateId }): { days: HealthDay[]; foods: HealthFood[] } | null {
  const me = useAuth().uid
  const who = on && me ? me : ''
  const [a, b] = [mondayOf(window.from), mondayOf(window.to)]
  const first = useHealthWeek(who, a).data
  const last = useHealthWeek(who, b).data
  if (!first || !last) return null
  const parts = a === b ? [first] : [first, last]
  return { days: parts.flatMap((p) => p.days), foods: parts.flatMap((p) => p.foods ?? []) }
}

// ---------- Ticking ----------

/** Ticks your linked tasks when their days are reached. Draws nothing; there is one, for the whole signed-in app. */
export function HealthLinkSync() {
  const links = useHealthLinks().data ?? []
  const spaces = useMySpaces().data ?? []
  const nowMs = useNow()
  return links.map((link) => {
    const space = spaces.find((s) => s.id === link.spaceId)
    if (!space) return null
    const weekId = weekIdFor(nowMs, space.timezone)
    // Ticked once this week already: from then on the tick is yours.
    return link.week === weekId || isWeekPaused(space, weekId) ? null : <Ticker key={`${link.id}|${weekId}`} link={link} space={space} weekId={weekId} />
  })
}

function Ticker({ link, space, weekId }: { link: HealthLink; space: Space; weekId: WeekId }) {
  const me = useAuth().uid ?? ''
  const nowMs = useNow()
  const toast = useToast()
  const live = useWeek(space, weekId).data
  const bounds = boundsFor(space, weekId, live?.week)
  const window = linkWindow(bounds, nowMs, deviceZone())
  const list = { tasks: live?.plans[me]?.tasks ?? [], done: live?.progress[me]?.done ?? {} }
  const open = nowMs >= bounds.startAt && nowMs < bounds.deadlineAt && linkTasks(list.tasks, link).length > 0
  const health = useWindowDays(open, window)
  const due = open && health ? linkDue(link, list, health, window) : null
  const fired = useRef(false)

  const act = () => {
    if (due === null) return
    if (due.length === 0) {
      // Shown once the tick is in the list, then the week is marked: taking it back by hand is never overruled.
      if (fired.current) toast({ title: `“${link.title}” is ticked`, message: `${linkProgress(link.days, link.days)} in Health. Friends in ${space.name} see the tick.`, icon: 'heart', tone: 'success' })
      markLinkTicked(link.id, weekId).catch(() => {})
      return
    }
    // Once: a tick the server refuses is undone on screen, and trying again wouldn't change its mind.
    if (fired.current) return
    fired.current = true
    for (const id of due) {
      setTaskDone(space, weekId, id, true).catch((e: unknown) =>
        toast({ title: `Couldn’t tick “${link.title}”`, message: e instanceof Error ? e.message : undefined, tone: 'error' }),
      )
    }
  }
  const latest = useRef(act)
  latest.current = act
  const key = due?.join()
  useEffect(() => latest.current(), [key])
  return null
}

// ---------- In your list ----------

export interface LinkMark {
  text: string
  reached: boolean
}

const NO_MARKS: Record<string, LinkMark> = {}

/** How far your linked tasks of this week are, by task id. Until the deadline, and only ever for your own list. */
export function useLinkMarks(space: Space, weekId: WeekId, week: Bounds, tasks: Task[]): Record<string, LinkMark> {
  const nowMs = useNow()
  const links = useHealthLinks().data?.filter((l) => l.spaceId === space.id && linkTasks(tasks, l).length > 0) ?? []
  const on = links.length > 0 && nowMs < week.deadlineAt && !isWeekPaused(space, weekId)
  const window = linkWindow(week, nowMs, deviceZone())
  const health = useWindowDays(on, window)
  if (!on) return NO_MARKS
  const marks: Record<string, LinkMark> = {}
  for (const link of links) {
    const reached = health && nowMs >= week.startAt ? daysReached(link.kind, health.days, health.foods, window) : null
    for (const task of linkTasks(tasks, link)) marks[task.id] = { text: linkProgress(reached, link.days), reached: reached !== null && reached >= link.days }
  }
  return marks
}

/** For a title edited in the list: a corrected title keeps its link, another task's title doesn't take it over. */
export function useLinkMove(space: Space): (before: string, after: string, tasks: Task[]) => void {
  const links = useHealthLinks().data
  return (before, after, tasks) => {
    const link = links?.find((l) => l.id === linkId(space.id, before))
    if (!link || !sameTask(before, after) || linkTasks(tasks, link).length > 0) return
    moveHealthLink(link, after).catch(() => {})
  }
}

// ---------- In the task sheet ----------

export interface LinkDraft {
  kind: LinkKind | null
  days: number
}

const KINDS: LinkKind[] = ['train', 'water', 'sugar']

/** What a link of this kind starts with: the days in the title, else your training target, or as many as can count. */
export function draftFor(kind: LinkKind, title: string, targets: HealthTargets | null | undefined, week: Bounds): LinkDraft {
  const max = linkMaxDays(kind, week, deviceZone())
  return { kind, days: linkDaysFor(title, kind === 'train' ? (targets ?? DEFAULT_TARGETS).train : max, max) }
}

export function LinkSection({ value, onChange, title, week, steps }: { value: LinkDraft; onChange: (value: LinkDraft) => void; title: string; week: Bounds; steps: boolean }) {
  const targets = useHealthTargets().data
  const { kind, days } = value
  const pick = (next: LinkKind | null) => onChange(next ? draftFor(next, title, targets, week) : { kind: null, days })
  if (steps) {
    return (
      <Section footer="A task with steps is done once every step is ticked, so Health can’t tick it.">
        <Row icon="heart" title="Ticks Itself From Health" toggle={false} disabled />
      </Section>
    )
  }
  return (
    <Section footer={kind ? linkFooter(kind, days) : 'For a task like “Gym 4 times”: Health counts the days and ticks it for you.'}>
      <Row icon="heart" title="Ticks Itself From Health" toggle={kind !== null} onToggle={(on) => pick(on ? 'train' : null)} />
      <AnimatePresence initial={false}>
        {kind && (
          <motion.div key="link" className="tk-amount-row" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={transitionFor('snappy')}>
            <div className="h-link-kind">
              <SegmentedControl aria-label="What ticks it" options={KINDS.map((k) => ({ value: k, label: LINK_NAME[k] }))} value={kind} onChange={pick} />
            </div>
            <StepperRow title="Days a Week" subtitle={LINK_DAY[kind]} value={days} onChange={(n) => onChange({ kind, days: n })} step={1} min={1} max={Math.max(1, linkMaxDays(kind, week, deviceZone()))} />
          </motion.div>
        )}
      </AnimatePresence>
    </Section>
  )
}
