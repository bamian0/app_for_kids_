// Your targets: what you aim for in a day and a week, all of it yours to set or to leave out; who sees your health; and
// the tasks in your spaces that tick themselves.
import { useState } from 'react'
import { saveHealthLink, saveHealthTargets, useHealthLinks, useHealthShares, useHealthTargets, useMySpaces } from '../../data/api.ts'
import { DEFAULT_TARGETS, MIN_KCAL } from '../../domain/health.ts'
import type { HealthLink, HealthTargets } from '../../domain/health.ts'
import { GlassButton, Row, Screen, Section, haptic, useAlert, useNav } from '../../ui/index.ts'
import { deviceZone } from '../components/zone.ts'
import { cubesText, linkLine, litres, num, plural } from './copy.ts'
import { useSaving } from './hooks.ts'
import { StepperRow } from './parts.tsx'
import { ShareSheet } from './ShareSheet.tsx'
import { WorkoutsSheet } from './TrainingSheets.tsx'

const KEYS = ['water', 'glass', 'sugar', 'kcal', 'countKcal', 'train'] as const

export function TargetsSheet({ countKcal, close, onFriends }: { countKcal?: boolean; close: () => void; onFriends: () => void }) {
  const nav = useNav()
  const { save } = useSaving()
  const stored = useHealthTargets().data
  const shares = useHealthShares().data
  const links = useHealthLinks().data ?? []
  const spaces = useMySpaces().data ?? []
  const { confirm } = useAlert()
  const base = stored ?? DEFAULT_TARGETS
  const [draft, setDraft] = useState<Partial<HealthTargets>>(countKcal === undefined ? {} : { countKcal })
  const t = { ...base, ...draft }
  const set = (patch: Partial<HealthTargets>) => setDraft((d) => ({ ...d, ...patch }))
  // The first time there is always something to save: that these are yours now.
  const changed = !stored || KEYS.some((key) => t[key] !== base[key])
  const seen = Object.keys(shares?.mine ?? {}).length

  const unlink = async (link: HealthLink) => {
    if (await confirm({ title: `Tick “${link.title}” yourself again?`, message: 'It stops ticking itself from Health. This week’s tick stays as it is.', confirmLabel: 'Turn Off' })) save(saveHealthLink(link.spaceId, link.title, null, link.days))
  }
  return (
    <Screen
      title="Your Targets"
      titleDisplay="inline"
      leading={<GlassButton icon="xmark" aria-label="Cancel" onClick={close} />}
      trailing={
        <GlassButton
          prominent
          icon="checkmark"
          aria-label="Save"
          disabled={!changed}
          onClick={() => {
            haptic()
            save(saveHealthTargets(t, deviceZone()))
            close()
          }}
        />
      }
    >
      <Section header="Sugar" footer="The WHO says under 50 g a day, and better under 25. Whole fruit, vegetables and plain milk don’t count. Juice, honey and syrup do.">
        <StepperRow title="Daily Limit" subtitle={`About ${cubesText(t.sugar)}`} value={t.sugar} onChange={(sugar) => set({ sugar: Math.round(sugar) })} step={5} min={5} max={100} unit="g" />
      </Section>
      <Section header="Water">
        <StepperRow title="Every Day" subtitle={plural(Math.max(1, Math.round(t.water / t.glass)), 'glass', 'glasses')} value={t.water} onChange={(water) => set({ water })} step={t.glass} min={Math.max(500, t.glass)} max={Math.min(8000, t.glass * 16)} format={(v) => `${litres(v)} L`} />
        <StepperRow title="One Glass" value={t.glass} onChange={(glass) => set({ glass: Math.round(glass), water: Math.min(8000, Math.max(500, Math.round(t.water / glass) * Math.round(glass))) })} step={50} min={100} max={1000} unit="ml" />
      </Section>
      <Section header="Calories" footer={`Your number depends on your body and your goal, so the app doesn’t guess it. Below ${num(MIN_KCAL)} is one for a doctor.`}>
        <Row title="Count Calories" toggle={t.countKcal} onToggle={(on) => set({ countKcal: on })} />
        {t.countKcal && <StepperRow title="Every Day" value={t.kcal} onChange={(kcal) => set({ kcal: Math.round(kcal) })} step={50} min={MIN_KCAL} max={6000} unit="kcal" />}
      </Section>
      <Section header="Training">
        <StepperRow title="Days a Week" value={t.train} onChange={(train) => set({ train })} step={1} min={1} max={7} />
        <Row title="Your Workouts" chevron onPress={() => nav.push(<WorkoutsSheet />, { title: 'Workouts' })} />
      </Section>
      <Section header="Privacy">
        <Row title="Share With Friends" detail={seen === 0 ? 'Off' : plural(seen, 'friend')} chevron onPress={() => nav.push(<ShareSheet onFriends={onFriends} />, { title: 'Share' })} />
      </Section>
      <Section
        header="Tasks That Tick Themselves"
        footer="In a space, open one of your weekly tasks and turn on “Ticks Itself From Health”. It’s ticked once you’ve reached the days you picked. Friends see the tick, never your numbers."
      >
        {links.length === 0 && <Row className="h-nothing" title="None yet" />}
        {links.map((l) => {
          const space = spaces.find((s) => s.id === l.spaceId)
          return <Row key={l.id} title={l.title} subtitle={`${space?.name ?? 'A space you left'} · ${linkLine(l.kind, l.days)}`} detail="Turn Off" onPress={() => void unlink(l)} />
        })}
      </Section>
    </Screen>
  )
}
