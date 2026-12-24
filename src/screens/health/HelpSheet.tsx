// How Health works, in its own words. The app's main Help has its own word budget, so this stays here.
import { GlassButton, Row, Screen, Section } from '../../ui/index.ts'

export function HealthHelp({ close }: { close: () => void }) {
  return (
    <Screen title="How Health Works" titleDisplay="inline" leading={<GlassButton icon="xmark" aria-label="Close" onClick={close} />}>
      <Section header="A Day" headerStyle="prominent">
        <Row title="Sugar" subtitle="One cube is 4 g, about a teaspoon. Your limit starts at 20 g, five cubes." />
        <Row title="Food" subtitle="Search it, tap +. What you have often comes first, so most days it’s one tap." />
        <Row title="Water" subtitle="One tap, one glass. The size of your glass is in your targets." />
        <Row title="Training" subtitle="Pick a workout and tick off each exercise. Next time it has your last numbers." />
        <Row title="The Ring" subtitle="Water, training, sugar and calories each fill their share. A full ring is a day with all of them." />
      </Section>
      <Section header="What Counts as Sugar" headerStyle="prominent" footer="On a label, sugar is also called glucose, dextrose, maltose, syrup, molasses, agave or juice concentrate. Ingredients are listed by weight, so sugar near the top means a lot.">
        <Row title="Counts" subtitle="Anything added, and the sugar in juice, honey and syrup." />
        <Row title="Doesn’t Count" subtitle="Sugar inside whole fruit, vegetables, plain milk and yogurt." />
        <Row title="How Much Is a Lot" subtitle="The WHO says under 50 g a day for an adult, and better under 25 g." />
      </Section>
      <Section header="Who Sees It" headerStyle="prominent">
        <Row title="Only You" subtitle="Until you choose a friend in Share With Friends, and then only that friend. You can stop it any time." />
        <Row title="Tasks" subtitle="A task in a space can tick itself once you’ve trained, drunk or kept your sugar low often enough. Friends see the tick, never the numbers. Calories can’t do it: nobody should owe a friend for eating." />
      </Section>
      <Section footer="Food numbers: U.S. Department of Agriculture, Agricultural Research Service. FoodData Central. They’re typical values; a label on what you eat is more exact. This isn’t medical advice.">
        <Row title="Your Own Food" subtitle="Not in the list? Copy its label once, for a portion or for 100 g." />
      </Section>
    </Screen>
  )
}
