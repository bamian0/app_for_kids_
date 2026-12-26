// A training goal: how far you are, the results that got you there, and where you're headed.
import { useState } from 'react'
import { changeAim, createAim, deleteAim, logAim, useAims, useAuth, useWorkouts } from '../../data/api.ts'
import { aimNow, aimShare, measured, sameName } from '../../domain/health.ts'
import type { Aim, Exercise } from '../../domain/health.ts'
import { EmptyState, GlassButton, Icon, Row, Screen, ScoreRing, Section, SegmentedControl, TextFieldRow, haptic, useAlert, useNav } from '../../ui/index.ts'
import { SwipeToDelete } from '../components/SwipeToDelete.tsx'
import { dayName, newAimLine, num, whenDay } from './copy.ts'
import { useSaving, useSeers, useToday } from './hooks.ts'
import { StepperRow } from './parts.tsx'

const stepOf = (unit: Aim['unit']) => (unit === 'kg' ? 2.5 : 0.5)
const RESULTS = 12

export function AimSheet({ aimId, close }: { aimId: string; close: () => void }) {
  const me = useAuth().uid ?? ''
  const nav = useNav()
  const today = useToday()
  const { save } = useSaving()
  const { confirm } = useAlert()
  const aims = useAims(me).data
  const aim = aims?.find((a) => a.id === aimId)
  const [goal, setGoal] = useState<number | null>(null)
  const [all, setAll] = useState(false)
  if (!aim) {
    return (
      <Screen title="Goal" titleDisplay="inline" leading={<GlassButton icon="xmark" aria-label="Close" onClick={close} />}>
        {aims && <EmptyState icon="target" title="This goal is gone" message="It was deleted on another device." />}
      </Screen>
    )
  }
  const target = goal ?? aim.target
  const now = aimNow(aim)
  const share = aimShare({ ...aim, target })
  const log = [...aim.log].reverse()
  const remove = async () => {
    if (!(await confirm({ title: `Delete “${aim.name}”?`, message: 'Your workouts stay as they are.', confirmLabel: 'Delete', destructive: true }))) return
    save(deleteAim(aim.id))
    close()
  }
  return (
    <Screen
      title={aim.name}
      titleDisplay="inline"
      leading={<GlassButton icon="xmark" aria-label="Cancel" onClick={close} />}
      trailing={
        <GlassButton
          prominent
          icon="checkmark"
          aria-label="Save"
          disabled={target === aim.target}
          onClick={() => {
            haptic()
            save(changeAim(aim.id, target))
            close()
          }}
        />
      }
    >
      <Section>
        <div className="h-aim">
          <ScoreRing value={share * 100} threshold={100} size={156} stroke={14} aria-label={`${aim.name}: ${num(now)} of ${num(target)} ${aim.unit}`}>
            <span className="h-aim__now" data-long={num(now).length > 4 || undefined}>
              {num(now)}
              <small>{aim.unit}</small>
            </span>
          </ScoreRing>
          <span className="h-detail__text">{share >= 1 ? 'You’re there.' : `${num(Math.abs(target - now))} ${aim.unit} to go, from ${num(aim.from)} at the start`}</span>
        </div>
      </Section>
      <Section>
        <StepperRow title="Goal" value={target} onChange={setGoal} step={stepOf(aim.unit)} min={stepOf(aim.unit)} max={1000} unit={aim.unit} />
        <Row title="Log a Result" action leading={<Icon name="plus" size={20} weight={2.2} />} onPress={() => nav.push(<LogResult aim={aim} />, { title: 'Result' })} />
      </Section>
      {log.length > 0 && (
        <Section header="How You Got Here" footer="Ticked exercises with this name land here by themselves. One result a day: the best one.">
          {(all ? log : log.slice(0, RESULTS)).map((l) => (
            <SwipeToDelete key={l.date} onDelete={() => save(logAim(aim.id, l.date, null))}>
              <Row
                title={dayTitleOf(l.date, today)}
                detail={
                  <span className="t-tabular h-aim__best">
                    {l.value === now && <Icon name="trophy" size={16} weight={2} title="Your best" />}
                    {`${num(l.value)} ${aim.unit}`}
                  </span>
                }
              />
            </SwipeToDelete>
          ))}
          {!all && log.length > RESULTS && <Row title={`Show All ${log.length}`} action onPress={() => setAll(true)} />}
        </Section>
      )}
      <Section>
        <Row title="Delete Goal" destructive onPress={() => void remove()} />
      </Section>
    </Screen>
  )
}

function dayTitleOf(date: string, today: string): string {
  const when = whenDay(date, today)
  return when === 'today' || when === 'yesterday' ? dayName(date, today) : when
}

function LogResult({ aim }: { aim: Aim }) {
  const nav = useNav()
  const today = useToday()
  const { save } = useSaving()
  const had = aim.log.find((l) => l.date === today)?.value
  const [value, setValue] = useState(had ?? aimNow(aim))
  return (
    <Screen
      title="Today’s Result"
      titleDisplay="inline"
      trailing={
        <GlassButton
          prominent
          icon="checkmark"
          aria-label="Save"
          disabled={value === had || value <= 0}
          onClick={() => {
            haptic()
            save(logAim(aim.id, today, value))
            nav.pop()
          }}
        />
      }
    >
      <Section footer={had === undefined ? undefined : `Replaces the ${num(had)} ${aim.unit} from earlier today.`}>
        <StepperRow title={aim.name} value={value} onChange={setValue} step={stepOf(aim.unit)} min={0} max={1000} unit={aim.unit} />
      </Section>
    </Screen>
  )
}

/** Where a goal could go from here: a fifth more weight, half as far again. */
const reach = (unit: Aim['unit'], now: number) => (unit === 'kg' ? Math.max(2.5, Math.round((now * 1.2) / 2.5) * 2.5) : Math.max(1, Math.round(now * 1.5 * 2) / 2))

/** What a goal on this exercise would start from: its weight, else its distance. */
function startOfAim(e: Exercise): { name: string; unit: Aim['unit']; now: number } | null {
  for (const unit of ['kg', 'km'] as const) {
    const now = measured(e, unit)
    if (now !== null) return { name: e.name, unit, now }
  }
  return null
}

export function NewAim({ close }: { close: () => void }) {
  const me = useAuth().uid ?? ''
  const { create } = useSaving()
  const workouts = useWorkouts().data ?? []
  const aims = useAims(me).data ?? []
  const seers = useSeers() ?? []
  const [name, setName] = useState('')
  const [unit, setUnit] = useState<Aim['unit']>('kg')
  const [from, setFrom] = useState(20)
  const [target, setTarget] = useState(25)

  // Your exercises that already have a weight or a distance: one tap fills in the rest.
  const known = workouts
    .flatMap((w) => w.exercises)
    .map(startOfAim)
    .filter((x) => x !== null)
    .filter((x, i, all) => all.findIndex((y) => sameName(y.name, x.name)) === i && !aims.some((a) => sameName(a.name, x.name)))
    .slice(0, 8)
  const start = (next: Aim['unit'], now: number) => {
    setUnit(next)
    setFrom(now)
    setTarget(reach(next, now))
  }
  const taken = aims.some((a) => sameName(a.name, name))
  const submit = () => {
    haptic()
    if (create(() => createAim({ name, unit, from, target }))) close()
  }
  return (
    <Screen
      title="New Goal"
      titleDisplay="inline"
      leading={<GlassButton icon="xmark" aria-label="Cancel" onClick={close} />}
      trailing={<GlassButton prominent icon="checkmark" aria-label="Add" disabled={!name.trim() || taken || target === from || target <= 0} onClick={submit} />}
    >
      <Section footer={taken ? 'You already have a goal with this name.' : 'Give it an exercise’s name and it moves when you tick that exercise. Anything else you log here.'}>
        <TextFieldRow label="Name" labelWidth={72} className="m-field-end" value={name} onChange={setName} placeholder="Bench Press" autoCapitalize="words" autoFocus={known.length === 0} />
      </Section>
      {known.length > 0 && !name.trim() && (
        <div className="h-chips h-chips--ideas">
          {known.map((k) => (
            <button
              key={k.name}
              type="button"
              data-liquid
              onClick={() => {
                haptic()
                setName(k.name)
                start(k.unit, k.now)
              }}
            >
              <Icon name="plus" size={14} weight={2.4} />
              {k.name}
            </button>
          ))}
        </div>
      )}
      <div className="h-per">
        <SegmentedControl
          aria-label="What it measures"
          options={[
            { value: 'kg', label: 'Weight' },
            { value: 'km', label: 'Distance' },
          ]}
          value={unit}
          onChange={(next) => start(next, next === 'kg' ? 20 : 2)}
        />
      </div>
      <Section footer={newAimLine(target < from, seers) ?? undefined}>
        <StepperRow title="Now" value={from} onChange={setFrom} step={stepOf(unit)} min={0} max={1000} unit={unit} />
        <StepperRow title="Goal" value={target} onChange={setTarget} step={stepOf(unit)} min={0} max={1000} unit={unit} />
      </Section>
    </Screen>
  )
}
