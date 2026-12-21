// Add Food: your usuals first (one tap logs them), then everyday foods as you type, then your own.
import { useState } from 'react'
import { Button, GlassButton, Icon, ProgressBar, Row, Screen, Section, TextField, TextFieldRow, cx, haptic, useNav, useToast } from '../../ui/index.ts'
import { FOODS } from './foods.ts'
import type { Food } from './foods.ts'
import { CubePile, CUBE_G, StepperRow } from './parts.tsx'
import { kcalOf, num, sugarOf, useHealth } from './store.tsx'

const cubesText = (g: number) => {
  const n = Math.round(g / CUBE_G)
  return n <= 0 ? 'under 1 sugar cube' : n === 1 ? '1 sugar cube' : `${n} sugar cubes`
}

function foodLine(food: Food, showKcal: boolean): string {
  const sugar = food.sugar === 0 ? 'no sugar' : food.natural ? 'natural sugar' : `${food.sugar} g sugar`
  return [food.portion, showKcal ? `${num(food.kcal)} kcal` : null, sugar].filter(Boolean).join(' · ')
}

export function FoodSearch({ close }: { close: () => void }) {
  const { usuals, targets, eat } = useHealth()
  const nav = useNav()
  const toast = useToast()
  const [text, setText] = useState('')
  const q = text.trim().toLowerCase()
  const known = [...usuals, ...FOODS.filter((f) => !usuals.some((u) => u.id === f.id))]
  const found = q === '' ? [] : known.filter((f) => f.name.toLowerCase().includes(q)).sort((a, b) => Number(b.name.toLowerCase().startsWith(q)) - Number(a.name.toLowerCase().startsWith(q))).slice(0, 8)

  const quick = (food: Food) => {
    haptic()
    eat(food)
    close()
    toast({ title: `${food.name} added`, message: foodLine(food, targets.showKcal), icon: 'checkmark', tone: 'success' })
  }
  const open = (food: Food) => nav.push(<FoodDetail food={food} close={close} />, { title: 'Food' })
  const own = () => nav.push(<OwnFood name={text.trim()} close={close} />, { title: 'New Food' })

  const row = (food: Food) => (
    <div key={food.id} className="ui-row ui-row--subtitle h-find">
      <button type="button" className="ui-row__main h-ex__press" onClick={() => open(food)}>
        <span className="ui-row__text">
          <span className="ui-row__title">{food.name}</span>
          <span className="ui-row__subtitle">{foodLine(food, targets.showKcal)}</span>
        </span>
      </button>
      <button type="button" className="h-find__add" aria-label={`Add ${food.name}`} onClick={() => quick(food)}>
        <Icon name="plus" size={18} weight={2.4} />
      </button>
    </div>
  )

  return (
    <Screen title="Add Food" titleDisplay="inline" leading={<GlassButton icon="xmark" aria-label="Cancel" onClick={close} />}>
      <div className="h-search">
        <Icon name="search" size={19} weight={2} />
        <TextField variant="filled" value={text} onChange={setText} placeholder="What did you eat?" aria-label="What did you eat?" autoCorrect="off" enterKeyHint="search" />
      </div>
      {q === '' ? (
        <Section header="Your Usuals" headerStyle="prominent" footer="Tap + to log it right away, or the food to change how much.">
          {usuals.slice(0, 6).map(row)}
        </Section>
      ) : (
        found.length > 0 && <Section>{found.map(row)}</Section>
      )}
      <Section footer={q === '' ? 'Anything with a label: copy its calories and sugar once, and it’s in your usuals from then on.' : undefined}>
        <Row title={text.trim() ? `Add “${text.trim()}” Yourself` : 'Add Your Own Food'} action leading={<Icon name="pencil" size={20} weight={2} />} onPress={own} />
      </Section>
    </Screen>
  )
}

function FoodDetail({ food, close }: { food: Food; close: () => void }) {
  const { day, targets, eat } = useHealth()
  const toast = useToast()
  const [qty, setQty] = useState(1)
  const sugar = Math.round(food.sugar * qty)
  const counts = food.natural ? 0 : sugar
  const after = Math.round(sugarOf(day)) + counts
  const kcal = Math.round(food.kcal * qty)
  const add = () => {
    haptic()
    eat(food, qty)
    close()
    toast({ title: `${food.name} added`, message: food.natural || sugar === 0 ? `${num(kcal)} kcal` : `${num(kcal)} kcal · ${sugar} g sugar`, icon: 'checkmark', tone: 'success' })
  }
  return (
    <Screen title={food.name} titleDisplay="inline" toolbar={<Button size="large" fullWidth onClick={add}>Add to Today</Button>} toolbarFullWidth>
      <Section>
        <div className="h-detail">
          {counts > 0 ? <CubePile grams={sugar} /> : <span className="m-note__icon h-detail__icon" aria-hidden><Icon name={food.natural ? 'leaf' : 'checkmark'} size={28} weight={1.8} /></span>}
          <span className="h-detail__big t-tabular">{sugar === 0 ? 'No sugar' : `${sugar} g of sugar`}</span>
          <span className="h-detail__text">
            {sugar === 0
              ? 'Nothing to count here.'
              : food.natural
                ? 'It’s inside whole fruit, vegetables or milk, so it doesn’t count toward your limit.'
                : `That’s ${cubesText(sugar)}. ${after <= targets.sugar ? `You’d have ${targets.sugar - after} g left today.` : `Your day is ${targets.sugar} g.`}`}
          </span>
        </div>
      </Section>
      <Section>
        <StepperRow title="How Much" subtitle={food.portion} value={qty} onChange={setQty} step={0.5} min={0.5} max={10} format={(v) => `${num(v)} ×`} />
        <Row title="Calories" detail={<span className="t-tabular">{`${num(kcal)} kcal`}</span>} />
      </Section>
      {targets.showKcal && (
        <Section header="Today, With This">
          <div className="h-with">
            <span className="h-with__line t-tabular">
              <span>{`${num(Math.round(kcalOf(day)) + kcal)} kcal`}</span>
              <small>{`of ${num(targets.kcal)}`}</small>
            </span>
            <ProgressBar value={(kcalOf(day) + kcal) / targets.kcal} label="Calories today with this" />
          </div>
        </Section>
      )}
    </Screen>
  )
}

function OwnFood({ name: initial, close }: { name: string; close: () => void }) {
  const { eat } = useHealth()
  const toast = useToast()
  const [name, setName] = useState(initial)
  const [kcal, setKcal] = useState('')
  const [sugar, setSugar] = useState('')
  const [natural, setNatural] = useState(false)
  const ok = name.trim() !== '' && (kcal === '' || /^\d+$/.test(kcal)) && (sugar === '' || /^\d+([.,]\d)?$/.test(sugar))
  const save = () => {
    const food: Food = { id: `own-${name.trim().toLowerCase()}`, name: name.trim(), portion: '1 portion', kcal: Number(kcal) || 0, sugar: Math.round(Number(sugar.replace(',', '.')) || 0), natural }
    haptic()
    eat(food)
    close()
    toast({ title: `${food.name} added`, message: 'It’s in your usuals now.', icon: 'checkmark', tone: 'success' })
  }
  return (
    <Screen title="New Food" titleDisplay="inline" trailing={<GlassButton prominent icon="checkmark" aria-label="Add" disabled={!ok} onClick={save} />}>
      <Section footer="For one portion, as on the label. Leave empty what you don’t know.">
        <TextFieldRow className="m-field-end" label="Name" labelWidth={84} value={name} onChange={setName} placeholder="Protein bar" autoCapitalize="words" autoFocus={!initial} />
        <TextFieldRow className="m-field-end" label="Calories" labelWidth={84} value={kcal} onChange={setKcal} placeholder="kcal" inputMode="numeric" />
        <TextFieldRow className="m-field-end" label="Sugar" labelWidth={84} value={sugar} onChange={setSugar} placeholder="grams" inputMode="decimal" />
      </Section>
      <Section footer="Fruit, vegetables, plain milk or yogurt. Juice and honey do count.">
        <Row title="Natural Sugar" toggle={natural} onToggle={setNatural} />
      </Section>
    </Screen>
  )
}

export { cx }
