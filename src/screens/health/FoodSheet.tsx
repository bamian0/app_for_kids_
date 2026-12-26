// Add Food (SPEC §13.6, §15): what you usually have (one tap logs it), ideas without added sugar, and lists to look
// through; then every food as you type, and past those the online search and the barcode scanner. One food's own page is
// in food.tsx.
import { useMemo, useState } from 'react'
import { eat, uneat, useUsuals } from '../../data/api.ts'
import { now } from '../../domain/clock.ts'
import { eatenOf, foodOf, fullName, ideasAt, searchFoods } from '../../domain/foods.ts'
import type { Food } from '../../domain/foods.ts'
import { foodTotals } from '../../domain/health.ts'
import type { DateId, Eaten, HealthFood } from '../../domain/health.ts'
import { GlassButton, Icon, Row, Screen, Section, TextField, haptic, useNav } from '../../ui/index.ts'
import { Loading } from '../components/Bits.tsx'
import { deviceZone } from '../components/zone.ts'
import { sugarLine, weekdayName } from './copy.ts'
import { BrowseRows } from './FoodBrowse.tsx'
import { OnlineFoods, Scanner } from './FoodOnline.tsx'
import { FoodFacts, OwnFood, useAdder, useFoods } from './food.tsx'
import { useDay, useSaving, useToday } from './hooks.ts'
import { emptyForm } from './ownFood.ts'
import { Cubes } from './parts.tsx'

/**
 * The food behind something logged: from the list if it still has these numbers (so other amounts are exact), else as it
 * was logged, since a food you changed later doesn't change what you had.
 */
function foodBehind(e: Eaten, byId: ReadonlyMap<string, Food>): Food {
  const known = byId.get(e.food)
  if (!known) return foodOf(e)
  const same = eatenOf(known, e.qty)
  return known.portion === e.portion && same.kcal === e.kcal && same.sugar === e.sugar && same.total === e.total ? known : { ...known, ...foodOf(e), brand: undefined }
}

const hourNow = () => Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: deviceZone() }).format(now()))
const IDEAS_SHOWN = 4
const capital = (text: string) => text.slice(0, 1).toUpperCase() + text.slice(1)
const quiet = () => {}

export function FoodSearch({ date, close }: { date: DateId; close: () => void }) {
  const nav = useNav()
  const today = useToday()
  const { all, byId } = useFoods()
  const recent = useUsuals(today).data
  const { day, count, added, to, row } = useAdder({ date, onAdded: quiet, home: 0, close })
  const [text, setText] = useState('')
  // As they were when this opened: a list that sorts itself after every + would move under your finger.
  const [usuals, setUsuals] = useState<Eaten[] | null>(null)
  if (usuals === null && recent) setUsuals(recent)

  const known = useMemo(() => new Set(usuals?.map((u) => u.food)), [usuals])
  const found = useMemo(() => searchFoods(all, text, known), [all, text, known])
  const [hour] = useState(hourNow)
  const ideas = date === today ? ideasAt(hour).flatMap((id) => (known.has(id) ? [] : (byId.get(id) ?? []))).slice(0, IDEAS_SHOWN) : []

  const title = date === today ? 'Add Food' : `Add to ${weekdayName(date)}`
  if (!day) {
    return (
      <Screen title={title} titleDisplay="inline" leading={<GlassButton icon="xmark" aria-label="Close" onClick={close} />}>
        <Loading />
      </Screen>
    )
  }

  const grams = foodTotals(day).sugar
  const typed = text.trim()
  const own = () => nav.push(<OwnFood {...to} start={emptyForm(capital(typed))} />, { title: 'New Food' })
  const scan = () => nav.push(<Scanner {...to} />, { title: 'Scan a Barcode' })
  const online = () => nav.push(<OnlineFoods {...to} text={typed} />, { title: 'Online' })

  return (
    <Screen
      title={title}
      titleDisplay="inline"
      leading={count === 0 ? <GlassButton icon="xmark" aria-label="Close" onClick={close} /> : undefined}
      trailing={<GlassButton prominent icon="checkmark" aria-label="Done" disabled={count === 0} onClick={close} />}
    >
      <div className="h-search">
        <Icon name="search" size={19} weight={2} />
        <TextField variant="filled" value={text} onChange={setText} placeholder="What did you eat?" aria-label="What did you eat?" autoCorrect="off" enterKeyHint="search" />
        <button type="button" className="h-search__scan" data-liquid aria-label="Scan a Barcode" onClick={scan}>
          <Icon name="barcode" size={24} weight={1.8} />
        </button>
      </div>
      <div className="h-left">
        <Cubes grams={grams} limit={day.targets.sugar} size={19} />
        <span className="h-line t-tabular" aria-live="polite">
          {added ? `${fullName(added)} added` : sugarLine(grams, day.targets.sugar, date === today)}
        </span>
      </div>
      {typed ? (
        found.length > 0 && <Section>{found.map((f) => row(f))}</Section>
      ) : (
        <>
          {!!usuals?.length && (
            <Section header="Your Usuals" headerStyle="prominent">
              {usuals.map((u) => row(foodBehind(u, byId), u.qty))}
            </Section>
          )}
          {ideas.length > 0 && (
            <Section header="No Added Sugar" headerStyle="prominent" footer={usuals?.length ? undefined : 'Tap + to log it, or the food to change how much.'}>
              {ideas.map((f) => row(f))}
            </Section>
          )}
          <Section header="Browse" headerStyle="prominent">
            <BrowseRows {...to} />
          </Section>
        </>
      )}
      <Section footer={typed ? undefined : 'Anything with a label: copy its calories and sugar once, and it’s one tap from then on.'}>
        {typed ? (
          <Row title={`Search Online for “${typed}”`} action leading={<Icon name="globe" size={20} weight={1.9} />} onPress={online} />
        ) : (
          <Row title="Scan a Barcode" action leading={<Icon name="barcode" size={20} weight={2} />} onPress={scan} />
        )}
        <Row title={typed ? `Add “${typed}” Yourself` : 'Add Your Own Food'} action leading={<Icon name="pencil" size={20} weight={2} />} onPress={own} />
      </Section>
    </Screen>
  )
}

/** Something you logged: change how much it was, or take it out. */
export function FoodEntry({ date, entry, close }: { date: DateId; entry: Eaten; close: () => void }) {
  const { byId } = useFoods()
  const live = useDay(date)
  const { save } = useSaving()
  // As it was when this opened: changing the amount must not change what one portion is.
  const [food] = useState(() => foodBehind(entry, byId))
  const [qty, setQty] = useState(entry.qty)
  const day = live?.food
  const done = (write: (day: HealthFood) => Promise<void>) => {
    if (!day) return
    haptic()
    save(write(day))
    close()
  }
  return (
    <Screen
      title={fullName(food)}
      titleDisplay="inline"
      leading={<GlassButton icon="xmark" aria-label="Cancel" onClick={close} />}
      trailing={<GlassButton prominent icon="checkmark" aria-label="Save" disabled={!day || qty === entry.qty} onClick={() => done((d) => eat(d, [{ ...entry, ...eatenOf(food, qty) }]))} />}
    >
      <FoodFacts food={food} qty={qty} onQty={setQty} />
      <Section>
        <Row title="Delete" destructive disabled={!day} onPress={() => done((d) => uneat(d, entry.key))} />
      </Section>
    </Screen>
  )
}
