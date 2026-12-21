// Health in one page, in the app's own words.
import { GlassButton, Row, Screen, Section } from '../../ui/index.ts'

export function HealthHelp({ close }: { close: () => void }) {
  return (
    <Screen title="How Health Works" titleDisplay="inline" leading={<GlassButton icon="xmark" aria-label="Close" onClick={close} />}>
      <Section>
        <Row title="Water" subtitle="One tap, one glass. Set your glass size in the targets." />
        <Row title="Sugar" subtitle="One cube is 4 g. Only sugar that’s added, or in juice and honey, counts. Whole fruit and plain milk don’t." />
        <Row title="Calories" subtitle="Optional. Turn them off in the targets and they’re gone." />
        <Row title="Training" subtitle="Pick a workout, tick off each exercise. Your numbers are there next time." />
        <Row title="The Rings" subtitle="One a day. A full ring means every target was met." />
      </Section>
    </Screen>
  )
}
