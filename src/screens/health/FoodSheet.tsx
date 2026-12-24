// Add Food: what you usually have (one tap logs it), ideas without added sugar, and everyday foods as you type. Then one
// food: its sugar in cubes, what to have instead, and how much of it you had. Your own foods are a short form.
import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { changeFood, createFood, deleteFood, eat, newEaten, uneat, useMyFoods, useUsuals } from '../../data/api.ts'
import { FOODS } from '../../data/foods.ts'
import { now } from '../../domain/clock.ts'
import { eatenOf, foodOf, foodsById, ideasAt, searchFoods, swapsFor } from '../../domain/foods.ts'
import type { Food } from '../../domain/foods.ts'
import { SWEET_G, foodTotals } from '../../domain/health.ts'
import type { DateId, Eaten, HealthFood } from '../../domain/health.ts'
import { Button, GlassButton, Icon, Row, Screen, Section, SegmentedControl, TextField, TextFieldRow, cx, haptic, useAlert, useNav, useToast } from '../../ui/index.ts'
import { Loading } from '../components/Bits.tsx'
import { deviceZone } from '../components/zone.ts'
import { amountText, cubesText, eatenLine, num, portionSize, qtyText, sugarLine, weekdayName } from './copy.ts'
import { clockNow, useDay, useSaving, useToday } from './hooks.ts'
import { emptyForm, foodFrom, formOf } from './ownFood.ts'
import type { FoodForm } from './ownFood.ts'
import { CubePile, Cubes, StepperRow, SugarMark } from './parts.tsx'

const NONE: Food[] = []

/** Every food there is to pick: yours and the built-in list. */
function useFoods(): { all: Food[]; byId: Map<string, Food> } {
  const mine = useMyFoods().data ?? NONE
  return useMemo(() => ({ all: [...mine, ...FOODS], byId: foodsById(FOODS, mine) }), [mine])
}

/**
 * The food behind something logged: from the list if it still has these numbers (so other amounts are exact), else as it
 * was logged, since a food you changed later doesn't change what you had.
 */
function foodBehind(e: Eaten, byId: ReadonlyMap<string, Food>): Food {
  const known = byId.get(e.food)
  if (!known) return foodOf(e)
  const same = eatenOf(known, e.qty)
  return known.portion === e.portion && same.kcal === e.kcal && same.sugar === e.sugar && same.total === e.total ? known : { ...known, ...foodOf(e) }
}

/** Logs an amount of a food on `date` and says what it came to. */
function useLog(date: DateId): (day: HealthFood, food: Food, qty: number) => void {
  const toast = useToast()
  const today = useToday()
  const { save } = useSaving()
  return (day, food, qty) => {
    haptic()
    toast({ title: `${food.name} added`, message: eatenLine(food, qty, day.targets.kcal !== null), icon: 'checkmark', tone: 'success' })
    save(eat(day, [newEaten(food, qty, date === today ? clockNow() : '')]))
  }
}

const hourNow = () => Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: deviceZone() }).format(now()))
const IDEAS_SHOWN = 4
const ADDED_MS = 1400

// ---------- Finding ----------

export function FoodSearch({ date, close }: { date: DateId; close: () => void }) {
  const nav = useNav()
  const today = useToday()
  const live = useDay(date)
  const { all, byId } = useFoods()
  const recent = useUsuals(today).data
  const log = useLog(date)
  const [text, setText] = useState('')
  const [count, setCount] = useState(0)
  // As they were when this opened: a list that sorts itself after every + would move under your finger.
  const [usuals, setUsuals] = useState<Eaten[] | null>(null)
  if (usuals === null && recent) setUsuals(recent)
  // The row that turned its + into a ✓ a moment ago.
  const [added, setAdded] = useState<string | null>(null)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])

  const known = useMemo(() => new Set(usuals?.map((u) => u.food)), [usuals])
  const found = useMemo(() => searchFoods(all, text, known), [all, text, known])
  const [hour] = useState(hourNow)
  const ideas = date === today ? ideasAt(hour).flatMap((id) => (known.has(id) ? [] : (byId.get(id) ?? []))).slice(0, IDEAS_SHOWN) : []

  const title = date === today ? 'Add Food' : `Add to ${weekdayName(date)}`
  const day = live?.food
  if (!day) {
    return (
      <Screen title={title} titleDisplay="inline" leading={<GlassButton icon="xmark" aria-label="Close" onClick={close} />}>
        <Loading />
      </Screen>
    )
  }

  const countKcal = day.targets.kcal !== null
  const grams = foodTotals(day).sugar
  const logged = (id: string) => {
    setCount((n) => n + 1)
    setAdded(id)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setAdded(null), ADDED_MS)
  }
  const add = (food: Food, qty: number) => {
    log(day, food, qty)
    logged(food.id)
  }
  const open = (food: Food, qty: number) => nav.push(<FoodDetail date={date} food={food} qty={qty} onAdded={logged} />, { title: 'Food' })
  const own = () => nav.push(<OwnFood name={text.trim()} date={date} onAdded={logged} />, { title: 'New Food' })
  const row = (food: Food, qty = 1) => (
    <FindRow key={food.id} food={food} qty={qty} countKcal={countKcal} added={added === food.id} onAdd={() => add(food, qty)} onOpen={() => open(food, qty)} />
  )
  const typed = text.trim()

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
      </div>
      <div className="h-left">
        <Cubes grams={grams} limit={day.targets.sugar} size={19} />
        <span className="h-line t-tabular" aria-live="polite">
          {sugarLine(grams, day.targets.sugar, date === today)}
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
        </>
      )}
      <Section footer={typed ? undefined : 'Anything with a label: copy its calories and sugar once, and it’s one tap from then on.'}>
        <Row title={typed ? `Add “${typed}” Yourself` : 'Add Your Own Food'} action leading={<Icon name="pencil" size={20} weight={2} />} onPress={own} />
      </Section>
    </Screen>
  )
}

function FindRow({ food, qty, countKcal, added, onAdd, onOpen }: { food: Food; qty: number; countKcal: boolean; added: boolean; onAdd: () => void; onOpen: () => void }) {
  const e = eatenOf(food, qty)
  const amount = amountText(qty, food.portion)
  return (
    <div className="ui-row ui-row--subtitle h-find">
      <button type="button" className="ui-row__main h-ex__press" onClick={onOpen}>
        <span className="ui-row__text">
          <span className="ui-row__title">{food.name}</span>
          <span className="ui-row__subtitle">{countKcal ? `${amount} · ${num(e.kcal)} kcal` : amount}</span>
        </span>
        <SugarMark grams={e.sugar} />
      </button>
      <button type="button" className={cx('h-find__add', added && 'is-added')} aria-label={added ? `${food.name} added` : `Add ${food.name}`} onClick={onAdd}>
        <Icon name={added ? 'checkmark' : 'plus'} size={18} weight={added ? 2.8 : 2.4} />
      </button>
    </div>
  )
}

// ---------- One food ----------

function FoodDetail({ date, food: opened, qty: initial, onAdded }: { date: DateId; food: Food; qty: number; onAdded: (id: string) => void }) {
  const nav = useNav()
  const today = useToday()
  const live = useDay(date)
  const { byId } = useFoods()
  const log = useLog(date)
  const [qty, setQty] = useState(initial)
  // Your own food as it is now: Edit Food is one tap away from here.
  const food = opened.own ? (byId.get(opened.id) ?? opened) : opened
  const day = live?.food
  const add = () => {
    if (!day) return
    log(day, food, qty)
    onAdded(food.id)
    nav.popToRoot()
  }
  const left = day ? day.targets.sugar - foodTotals(day).sugar - eatenOf(food, qty).sugar : null
  return (
    <Screen
      title={food.name}
      titleDisplay="inline"
      toolbar={
        <Button size="large" fullWidth disabled={!day} onClick={add}>
          {date === today ? 'Add to Today' : `Add to ${weekdayName(date)}`}
        </Button>
      }
      toolbarFullWidth
    >
      <FoodFacts
        food={food}
        qty={qty}
        onQty={setQty}
        after={left === null || date !== today ? undefined : left >= 0 ? `You’d have ${num(left)} g left today.` : `You’d be ${num(-left)} g over today.`}
        onSwap={(swap) => nav.push(<FoodDetail date={date} food={swap} qty={1} onAdded={onAdded} />, { title: 'Food' })}
      />
      {food.own && (
        <Section>
          <Row title="Edit Food" action leading={<Icon name="pencil" size={20} weight={2} />} onPress={() => nav.push(<OwnFood food={food} date={date} onAdded={onAdded} />, { title: 'Edit Food' })} />
        </Section>
      )}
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
      title={food.name}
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

/** Its sugar in cubes, what to have instead, and how much of it: the same for a food to add and one you had. */
function FoodFacts({ food, qty, onQty, after, onSwap }: { food: Food; qty: number; onQty: (qty: number) => void; after?: string; onSwap?: (food: Food) => void }) {
  const { byId } = useFoods()
  const { kcal, sugar, total } = eatenOf(food, qty)
  const swaps = sugar >= SWEET_G ? swapsFor(food, byId, qty) : []
  const size = portionSize(food.portion)
  let icon: ReactNode = <CubePile key={Math.round(sugar / 4)} grams={sugar} />
  let big = `${num(sugar)} g of sugar`
  let text = `That’s ${cubesText(sugar)}.${after ? ` ${after}` : ''}`
  if (sugar === 0) {
    icon = (
      <span className="m-note__icon h-detail__icon" aria-hidden>
        <Icon name={total > 0 ? 'leaf' : 'checkmark'} size={28} weight={1.8} />
      </span>
    )
    big = total > 0 ? 'Natural sugar only' : 'No sugar'
    text = total > 0 ? `${num(total)} g, inside whole food and not added to it. It doesn’t count toward your limit.` : 'Nothing to count here.'
  }
  return (
    <>
      <Section>
        <div className="h-detail">
          {icon}
          <span className="h-detail__big">{big}</span>
          <span className="h-detail__text">{text}</span>
        </div>
      </Section>
      {swaps.length > 0 && (
        <Section header="Try Instead">
          {swaps.map((s) => (
            <Row key={s.food.id} title={s.food.name} subtitle={s.food.portion} detail={<span className="t-tabular">{`${num(s.saves)} g less`}</span>} chevron={!!onSwap} onPress={onSwap && (() => onSwap(s.food))} />
          ))}
        </Section>
      )}
      <Section header="How Much">
        <StepperRow title="Portions" subtitle={food.portion} value={qty} onChange={onQty} step={0.5} min={0.5} max={20} format={qtyText} />
        {size && (
          <StepperRow
            title={size.unit === 'g' ? 'Weight' : 'Amount'}
            value={Math.round(qty * size.amount)}
            onChange={(v) => onQty(v / size.amount)}
            step={size.amount >= 50 ? 10 : 5}
            min={Math.max(1, Math.ceil(size.amount * 0.02))}
            max={size.amount * 20}
            unit={size.unit}
          />
        )}
        <Row title="Calories" detail={<span className="t-tabular">{`${num(kcal)} kcal`}</span>} />
      </Section>
    </>
  )
}

// ---------- Your own ----------

function OwnFood({ food, name = '', date, onAdded }: { food?: Food; name?: string; date: DateId; onAdded: (id: string) => void }) {
  const nav = useNav()
  const live = useDay(date)
  const log = useLog(date)
  const { save, create } = useSaving()
  const { confirm } = useAlert()
  const [form, setForm] = useState<FoodForm>(() => (food ? formOf(food) : emptyForm(name)))
  const set = (patch: Partial<FoodForm>) => setForm((f) => ({ ...f, ...patch }))
  const read = foodFrom(form)
  const day = live?.food

  const submit = () => {
    if (!read.food) return
    const input = read.food
    if (food) {
      haptic()
      save(changeFood(food.id, input))
      nav.pop()
      return
    }
    const made = day && create(() => createFood(input))
    if (!day || !made) return
    log(day, made, 1)
    onAdded(made.id)
    nav.popToRoot()
  }
  const remove = async () => {
    if (!food || !(await confirm({ title: `Delete “${food.name}”?`, message: 'Days you had it on keep it.', confirmLabel: 'Delete', destructive: true }))) return
    save(deleteFood(food.id))
    nav.popToRoot()
  }
  const hundred = form.per === '100'
  const line = read.problem ?? (read.food && hundred ? `One portion: ${num(read.food.kcal)} kcal, ${num(read.food.total)} g of sugar.` : hundred ? 'One portion is what you usually have of it.' : 'Leave empty what you don’t know.')
  return (
    <Screen
      title={food ? 'Edit Food' : 'New Food'}
      titleDisplay="inline"
      trailing={<GlassButton prominent icon="checkmark" aria-label={food ? 'Save' : 'Add'} disabled={!read.food || (!food && !day)} onClick={submit} />}
    >
      <Section>
        <TextFieldRow className="m-field-end" label="Name" labelWidth={92} value={form.name} onChange={(v) => set({ name: v })} placeholder="Protein Bar" autoCapitalize="words" autoFocus={!food && !name} />
      </Section>
      <div className="h-per">
        <SegmentedControl
          aria-label="The label counts for"
          options={[
            { value: 'portion', label: 'One Portion' },
            { value: '100', label: '100 g or ml' },
          ]}
          value={form.per}
          onChange={(per) => set({ per, portion: '' })}
        />
      </div>
      <Section footer={line}>
        <TextFieldRow className="m-field-end" label="Calories" labelWidth={118} value={form.kcal} onChange={(v) => set({ kcal: v })} placeholder="kcal" inputMode="decimal" />
        <TextFieldRow className="m-field-end" label="Sugar" labelWidth={118} value={form.sugar} onChange={(v) => set({ sugar: v })} placeholder="grams" inputMode="decimal" />
        <TextFieldRow className="m-field-end" label="One Portion" labelWidth={118} value={form.portion} onChange={(v) => set({ portion: v })} placeholder={hundred ? '40 g' : '1 bar'} autoCapitalize="none" />
      </Section>
      <Section footer="For fruit, vegetables, plain milk or yogurt. Juice, honey and syrup do count.">
        <Row title="Natural Sugar Only" toggle={form.natural} onToggle={(natural) => set({ natural })} />
      </Section>
      {food && (
        <Section>
          <Row title="Delete Food" destructive onPress={() => void remove()} />
        </Section>
      )}
    </Screen>
  )
}
