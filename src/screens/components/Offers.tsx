// Tasks friends put on each other's lists (SPEC §14.6): one waiting on yours (Accept, Decline), one waiting on a
// friend's (yours can be taken back), and the sheet that adds one.
import { useState } from 'react'
import type { ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { acceptOffer, declineOffer, offerTask, takeBackOffer, useAuth, useWeek } from '../../data/api.ts'
import { newOfferTask, offeredBy, takingWeeks } from '../../domain/offers.ts'
import { boundsFor } from '../../domain/schedule.ts'
import { formatWeekRange, weekIdFor } from '../../domain/time.ts'
import type { Offer, Space, UID, WeekId } from '../../domain/types.ts'
import { Avatar, Button, EmptyState, GlassButton, Icon, Row, Screen, Section, SegmentedControl, cx, haptic, transitionFor, useAlert, useSheet, useToast } from '../../ui/index.ts'
import type { IconName } from '../../ui/index.ts'
import { usePress } from '../../ui/press.ts'
import { ErrorText, StepList, TaskBadge } from './Bits.tsx'
import { useNow } from './clock.ts'
import { quoted } from './cancel.ts'
import { firstName, nameOf, personOf } from './people.ts'
import type { Profiles } from './people.ts'
import { StepsSection, useSteps } from './StepsEditor.tsx'
import { TaskTitleInput } from './TaskTitleInput.tsx'
import { deadlineText } from './zone.ts'
import '../tasks.css'

const messageOf = (e: unknown) => (e instanceof Error ? e.message : undefined)

/** "New task from Ben", "3 new tasks from Ben", "3 new tasks from friends". */
export function newTasksLine(offers: Offer[], name: (uid: UID) => string): string {
  const by = [...new Set(offers.map((o) => o.by))]
  return `${offers.length === 1 ? 'New task' : `${offers.length} new tasks`} from ${by.length === 1 ? name(by[0]) : 'friends'}`
}

/** Who put a task on the list: a badge on it, for as long as it's there. */
export function FromBadge({ taskId, profiles, me }: { taskId: string; profiles: Profiles; me: UID }) {
  const by = offeredBy(taskId)
  if (!by || (by !== me && !profiles[by])) return null
  return <TaskBadge>{by === me ? 'From you' : `From ${firstName(nameOf(profiles, by))}`}</TaskBadge>
}

/** Rows that spring open as they come and closed as they go. */
export function OfferRows({ children }: { children: ReactNode }) {
  return <AnimatePresence initial={false}>{children}</AnimatePresence>
}

function OfferBlock({ children, label, steps }: { children: ReactNode; label: string; steps: boolean }) {
  return (
    <motion.div
      className={cx('tk-block tk-offer', steps && 'tk-block--steps')}
      role="group"
      aria-label={label}
      initial={{ height: 0, opacity: 0 }}
      animate={{ height: 'auto', opacity: 1 }}
      exit={{ height: 0, opacity: 0 }}
      transition={transitionFor('snappy')}
    >
      {children}
    </motion.div>
  )
}

function RoundButton({ icon, label, strong, disabled, onPress }: { icon: IconName; label: string; strong?: boolean; disabled?: boolean; onPress: () => void }) {
  const { pressed, handlers } = usePress(!disabled, 0)
  return (
    <button type="button" className="tk-round" data-strong={strong || undefined} data-pressed={pressed || undefined} aria-label={label} disabled={disabled} onClick={onPress} {...handlers}>
      <Icon name={icon} size={16} weight={2.7} />
    </button>
  )
}

const bullets = (offer: Offer) => offer.steps.map((title, i) => ({ id: String(i), title, done: false }))

/** A friend's task waiting on your list. */
export function WaitingTask({ space, offer, profiles, onAccept }: { space: Space; offer: Offer; profiles: Profiles; onAccept: (offer: Offer) => void | Promise<void> }) {
  const toast = useToast()
  const { actionSheet } = useAlert()
  const [busy, setBusy] = useState(false)
  const person = personOf(profiles, offer.by)
  const from = firstName(person.name)

  const accept = async () => {
    setBusy(true)
    await onAccept(offer)
    setBusy(false)
  }
  const decline = async () => {
    const choice = await actionSheet({ title: `Decline ${quoted(offer.title)}?`, message: `${from} will see that you passed.`, actions: [{ label: 'Decline', style: 'destructive' }] })
    if (choice !== 'Decline') return
    setBusy(true)
    try {
      await declineOffer(space, offer)
    } catch (e) {
      toast({ title: 'Couldn’t decline it', message: messageOf(e), tone: 'error' })
      setBusy(false)
    }
  }

  return (
    <OfferBlock label={`${offer.title}, from ${from}`} steps={offer.steps.length > 0}>
      <div className="ui-row ui-row--subtitle tk-row tk-offer__from">
        <span className="ui-row__leading">
          <Avatar name={person.name} color={person.color} photo={person.photo} size={30} />
        </span>
        <span className="ui-row__main">
          <span className="ui-row__text">
            <span className="ui-row__title">{offer.title}</span>
            <span className="ui-row__subtitle">From {from}</span>
          </span>
          <span className="tk-offer__actions">
            <RoundButton icon="xmark" label={`Decline ${offer.title}`} disabled={busy} onPress={() => void decline()} />
            <RoundButton icon="checkmark" label={`Accept ${offer.title}`} strong disabled={busy} onPress={() => void accept()} />
          </span>
        </span>
      </div>
      {offer.steps.length > 0 && <StepList steps={bullets(offer)} mode="bullet" />}
    </OfferBlock>
  )
}

/** A task waiting on a friend's list, or one of yours they declined. Yours can be taken back or cleared. */
export function OfferedTask({ space, offer, profiles, me }: { space: Space; offer: Offer; profiles: Profiles; me: UID }) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const mine = offer.by === me
  const to = firstName(nameOf(profiles, offer.to))
  const from = mine ? 'you' : firstName(nameOf(profiles, offer.by))
  const line = offer.no === null ? `From ${from}, waiting for ${to}` : `${to} passed`

  const remove = async () => {
    setBusy(true)
    try {
      await takeBackOffer(space, offer)
    } catch (e) {
      toast({ title: 'Couldn’t take it back', message: messageOf(e), tone: 'error' })
      setBusy(false)
    }
  }

  return (
    <OfferBlock label={`${offer.title}, ${line}`} steps={offer.steps.length > 0}>
      <div className="ui-row ui-row--subtitle tk-row">
        <span className="ui-row__leading">
          <span className="tk-offer__open" aria-hidden />
        </span>
        <span className="ui-row__main">
          <span className="ui-row__text">
            <span className="ui-row__title tk-offer__title">{offer.title}</span>
            <span className="ui-row__subtitle">{line}</span>
          </span>
          {mine && (
            <span className="tk-offer__actions">
              <RoundButton icon="xmark" label={`${offer.no === null ? 'Take back' : 'Clear'} ${offer.title}`} disabled={busy} onPress={() => void remove()} />
            </span>
          )}
        </span>
      </div>
      {offer.steps.length > 0 && <StepList steps={bullets(offer)} mode="bullet" />}
    </OfferBlock>
  )
}

/** Accepts after the lock, where it's final: asks first, and says what went wrong. */
export function useAcceptLocked(space: Space, weekId: WeekId): (offer: Offer) => Promise<void> {
  const toast = useToast()
  const { confirm } = useAlert()
  return async (offer) => {
    const ok = await confirm({ title: `Accept ${quoted(offer.title)}?`, message: 'Your list is locked, so once it’s added it can’t be edited or removed.', confirmLabel: 'Accept' })
    if (!ok) return
    try {
      await acceptOffer(space, weekId, offer)
      haptic()
    } catch (e) {
      toast({ title: 'Couldn’t accept it', message: messageOf(e), tone: 'error' })
    }
  }
}

/** "Add a Task for Lena", at the end of a friend's card. */
export function AddForFriend({ space, to, name, weekId }: { space: Space; to: UID; name: string; weekId: WeekId }) {
  const sheet = useSheet()
  return (
    <Row
      leading={
        <span className="tk-action-icon" aria-hidden>
          <Icon name="plus" size={20} weight={2.2} />
        </span>
      }
      title={`Add a Task for ${name}`}
      action
      onPress={() => sheet.present((close) => <OfferSheet space={space} to={to} name={name} weekId={weekId} close={close} />, { 'aria-label': `Add a task for ${name}` })}
    />
  )
}

/** Writes a task for a friend: it lands on their list and waits there (SPEC §14.1). `weekId`: the week it was opened on. */
export function OfferSheet({ space, to, name, weekId, close }: { space: Space; to: UID; name: string; weekId: WeekId; close: () => void }) {
  const toast = useToast()
  const { actionSheet } = useAlert()
  const { uid } = useAuth()
  const nowMs = useNow()
  const thisWeek = weekIdFor(nowMs, space.timezone)
  const doc = useWeek(space, thisWeek).data?.week
  const taking = takingWeeks(space, to, doc, nowMs)
  const [picked, setPicked] = useState<WeekId>(weekId)
  // The week picked can close while the sheet is open: the task then goes to the next one.
  const week = taking.includes(picked) ? picked : taking[0]
  const [title, setTitle] = useState('')
  const draft = useSteps([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Made once, so trying again after an error can't add the task twice.
  const [task] = useState(() => newOfferTask(uid ?? ''))
  const valid = title.trim() !== ''

  const cancel = async () => {
    if (busy) return
    if (valid || draft.clean().length > 0) {
      const choice = await actionSheet({ actions: [{ label: 'Discard Task', style: 'destructive' }], cancelLabel: 'Keep Editing' })
      if (choice !== 'Discard Task') return
    }
    close()
  }

  if (!week) {
    return (
      <Screen title={`Task for ${name}`} titleDisplay="inline" leading={<GlassButton icon="xmark" aria-label="Close" onClick={close} />}>
        <EmptyState icon="listBullet" title="No list to add to" message={`${name} isn’t playing in ${space.name} right now.`} />
      </Screen>
    )
  }

  const submit = async () => {
    if (!valid || busy) return
    setBusy(true)
    setError(null)
    try {
      await offerTask(space, to, { task, title, steps: draft.clean().map((s) => s.title), week })
      haptic()
      close()
      toast({ title: `Added to ${name}’s list`, message: `It counts once ${name} accepts it.`, tone: 'success', icon: 'checkmark' })
    } catch (e) {
      setError(messageOf(e) ?? 'Couldn’t add the task. Try again.')
      setBusy(false)
    }
  }

  const weekName = (id: WeekId) => (id === thisWeek ? 'This Week' : 'Next Week')
  const bounds = boundsFor(space, week, week === doc?.id ? doc : null)
  const locks = deadlineText(bounds.lockAt, space.timezone, nowMs)
  const locked = nowMs >= bounds.lockAt
  return (
    <Screen
      title={`Task for ${name}`}
      titleDisplay="inline"
      leading={<GlassButton icon="xmark" aria-label="Cancel" onClick={() => void cancel()} />}
      toolbar={
        <Button size="large" fullWidth loading={busy} disabled={!valid} onClick={() => void submit()}>
          {`Add to ${name}’s List`}
        </Button>
      }
      toolbarFullWidth
    >
      <Section footer={error ? <ErrorText>{error}</ErrorText> : `${name} sees it right away. It counts once ${name} accepts it.`}>
        <div className="tk-sheet-title">
          <TaskTitleInput
            value={title}
            onChange={(v) => {
              setTitle(v)
              setError(null)
            }}
            placeholder="Title"
            aria-label="Title"
            autoFocus
            enterKeyHint={draft.steps.length > 0 ? 'next' : 'done'}
            onEnter={() => {
              if (!draft.enter(false) && document.activeElement instanceof HTMLElement) document.activeElement.blur()
            }}
          />
        </div>
      </Section>
      <Section
        bare={taking.length > 1}
        header="Week"
        footer={
          week !== thisWeek
            ? `${taking.length > 1 ? '' : 'This week takes no more tasks. '}The list locks ${locks}.`
            : locked
              ? `${name}’s list is locked, so once accepted the task can’t be changed.`
              : `The list locks ${locks}.`
        }
      >
        {taking.length > 1 ? (
          <SegmentedControl<WeekId> aria-label="Week" options={taking.map((id) => ({ value: id, label: weekName(id) }))} value={week} onChange={setPicked} />
        ) : (
          <Row title={weekName(week)} detail={formatWeekRange(week)} />
        )}
      </Section>
      <StepsSection draft={draft} />
    </Screen>
  )
}
