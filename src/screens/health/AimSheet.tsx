// A training goal: how far you are, the sets that got you there, and where you're headed.
import { useState } from 'react'
import { GlassButton, Icon, Row, Screen, ScoreRing, Section, haptic, useAlert } from '../../ui/index.ts'
import { StepperRow } from './parts.tsx'
import { num, useHealth } from './store.tsx'
import type { Aim, Exercise } from './store.tsx'

const share = (a: Aim) => Math.round((100 * Math.max(0, a.now - a.from)) / Math.max(0.1, a.target - a.from))

export function AimSheet({ aim, close }: { aim: Aim; close: () => void }) {
  const { saveAim, removeAim } = useHealth()
  const { confirm } = useAlert()
  const [target, setTarget] = useState(aim.target)
  const step = aim.unit === 'kg' ? 2.5 : 0.5
  const a = { ...aim, target }
  const save = () => {
    haptic()
    saveAim(a)
    close()
  }
  const remove = async () => {
    if (!(await confirm({ title: `Delete “${aim.name}”?`, message: 'Your workouts stay as they are.', confirmLabel: 'Delete', destructive: true }))) return
    removeAim(aim.id)
    close()
  }
  return (
    <Screen
      title={aim.name}
      titleDisplay="inline"
      leading={<GlassButton icon="xmark" aria-label="Cancel" onClick={close} />}
      trailing={<GlassButton prominent icon="checkmark" aria-label="Save" onClick={save} />}
    >
      <Section>
        <div className="h-aim">
          <ScoreRing value={share(a)} threshold={100} size={156} stroke={14} aria-label={`${aim.name}: ${num(aim.now)} of ${num(target)} ${aim.unit}`}>
            <span className="h-aim__now t-tabular">
              {num(aim.now)}
              <small>{aim.unit}</small>
            </span>
          </ScoreRing>
          <span className="h-detail__text">{aim.now >= target ? 'You’re there.' : `${num(target - aim.now)} ${aim.unit} to go`}</span>
        </div>
      </Section>
      <Section>
        <StepperRow title="Goal" value={target} onChange={setTarget} step={step} min={step} max={1000} format={(v) => `${num(v)} ${aim.unit}`} />
      </Section>
      {aim.log.length > 0 && (
        <Section header="How You Got Here">
          {aim.log.map((l, i) => (
            <Row
              key={l.date}
              title={l.date}
              subtitle={l.note}
              detail={
                <span className="t-tabular h-aim__best">
                  {i === 0 && <Icon name="sparkles" size={16} weight={2} />}
                  {`${num(l.value)} ${aim.unit}`}
                </span>
              }
            />
          ))}
        </Section>
      )}
      <Section>
        <Row title="Delete Goal" destructive onPress={() => void remove()} />
      </Section>
    </Screen>
  )
}

/** What a goal on this exercise would count: the weight, or the distance. */
const measure = (e: Exercise): { unit: string; now: number } | null => (e.weight ? { unit: 'kg', now: e.weight } : e.km ? { unit: 'km', now: e.km } : null)

export function NewAim({ close }: { close: () => void }) {
  const { routines, aims, saveAim } = useHealth()
  const [picked, setPicked] = useState<Exercise | null>(null)
  const m = picked && measure(picked)
  const [target, setTarget] = useState(0)
  const choices = routines
    .flatMap((r) => r.exercises)
    .filter((e, i, all) => measure(e) && all.findIndex((x) => x.name === e.name) === i && !aims.some((a) => a.name === e.name))
  const pick = (e: Exercise) => {
    haptic()
    const now = measure(e)!
    setPicked(e)
    setTarget(now.unit === 'kg' ? Math.round((now.now * 1.2) / 2.5) * 2.5 : Math.round(now.now * 1.5 * 2) / 2)
  }
  const save = () => {
    if (!picked || !m) return
    haptic()
    saveAim({ id: `a${picked.id}`, name: picked.name, unit: m.unit, from: 0, now: m.now, target, note: 'Started today', log: [] })
    close()
  }
  const step = m?.unit === 'kg' ? 2.5 : 0.5
  return (
    <Screen
      title="New Goal"
      titleDisplay="inline"
      leading={<GlassButton icon="xmark" aria-label="Cancel" onClick={close} />}
      trailing={<GlassButton prominent icon="checkmark" aria-label="Add" disabled={!m || target <= (m?.now ?? 0)} onClick={save} />}
    >
      <Section header="Exercise" footer={picked ? undefined : 'From your workouts, so it moves on its own.'}>
        {choices.map((e) => (
          <Row key={e.id} title={e.name} detail={`${num(measure(e)!.now)} ${measure(e)!.unit} now`} checked={picked?.id === e.id} onPress={() => pick(e)} />
        ))}
      </Section>
      {m && (
        <Section>
          <StepperRow title="Goal" subtitle={target > m.now ? `${num(target - m.now)} ${m.unit} more than now` : 'Aim higher than now'} value={target} onChange={setTarget} step={step} min={step} max={1000} format={(v) => `${num(v)} ${m.unit}`} />
        </Section>
      )}
    </Screen>
  )
}
