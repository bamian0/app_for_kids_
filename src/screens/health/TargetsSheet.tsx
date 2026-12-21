// Your targets: what you aim for in a day and a week. Every one of them is yours to set, or to hide.
import { GlassButton, Row, Screen, Section } from '../../ui/index.ts'
import { CUBE_G, StepperRow } from './parts.tsx'
import { litres, num, useHealth } from './store.tsx'

export function TargetsSheet({ close }: { close: () => void }) {
  const { targets, setTargets, linked, link } = useHealth()
  return (
    <Screen title="Your Targets" titleDisplay="inline" leading={<GlassButton icon="xmark" aria-label="Close" onClick={close} />}>
      <Section header="Water">
        <StepperRow title="Every Day" value={targets.water} onChange={(water) => setTargets({ water })} step={targets.glass} min={targets.glass * 2} max={targets.glass * 16} format={(v) => `${litres(v)} L`} />
        <StepperRow title="One Glass" value={targets.glass} onChange={(glass) => setTargets({ glass, water: Math.round(targets.water / glass) * glass })} step={50} min={100} max={1000} format={(v) => `${num(v)} ml`} />
      </Section>
      <Section
        header="Sugar"
        footer="The WHO suggests keeping sugar under 10% of your calories, ideally under 5%: about 25 g a day. Sugar inside whole fruit, vegetables and milk doesn’t count. Juice and honey do."
      >
        <StepperRow title="Daily Limit" subtitle={`About ${Math.round(targets.sugar / CUBE_G)} sugar cubes`} value={targets.sugar} onChange={(sugar) => setTargets({ sugar })} step={5} min={5} max={50} format={(v) => `${num(v)} g`} />
      </Section>
      <Section header="Calories" footer="Your number depends on your body and your goal, so the app doesn’t guess it. Below 1,200 is one for a doctor.">
        <Row title="Count Calories" toggle={targets.showKcal} onToggle={(showKcal) => setTargets({ showKcal })} />
        {targets.showKcal && <StepperRow title="Every Day" value={targets.kcal} onChange={(kcal) => setTargets({ kcal })} step={50} min={1200} max={6000} format={num} />}
      </Section>
      <Section header="Training">
        <StepperRow title="Days a Week" value={targets.train} onChange={(train) => setTargets({ train })} step={1} min={1} max={7} format={num} />
      </Section>
      <Section
        header="Tick Tasks in Your Spaces"
        footer="Reach the target here and the task ticks itself there, so it counts toward your 90%. Friends see the tick, never your numbers. Calories can’t be linked: nobody should owe a friend for eating."
      >
        {linked.map((l) => (
          <Row key={l.id} title={l.title} subtitle={l.where} toggle={l.on} onToggle={(on) => link(l.id, on)} />
        ))}
      </Section>
    </Screen>
  )
}
