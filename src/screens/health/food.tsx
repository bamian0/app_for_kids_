// One food on the screen (SPEC §13.6, §15): its row with a + in every list, its page (the sugar in cubes, what to have
// instead, how much of it you had), and the short form for one of your own. The lists are in FoodSheet, FoodBrowse and
// FoodOnline.
import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { changeFood, createFood, deleteFood, eat, newEaten, useMyFoods } from '../../data/api.ts'
import { FOODS, FOOD_BY_ID } from '../../data/foods.ts'
import { codeOf, eatenOf, foodsById, fullName, isProduct, ownProductId, swapsFor } from '../../domain/foods.ts'
import type { Food } from '../../domain/foods.ts'
import { MAX_FOODS, SWEET_G, foodTotals } from '../../domain/health.ts'
import type { DateId, HealthFood } from '../../domain/health.ts'
import { Button, GlassButton, Icon, Row, Screen, Section, SegmentedControl, TextFieldRow, cx, haptic, useAlert, useNav } from '../../ui/index.ts'
import { amountText, cubesText, num, portionSize, qtyText, weekdayName } from './copy.ts'
import { clockNow, useDay, useSaving, useToday } from './hooks.ts'
import { emptyForm, foodFrom, formOf } from './ownFood.ts'
import type { FoodForm } from './ownFood.ts'
import { CubePile, StepperRow, SugarMark } from './parts.tsx'

const NONE: Food[] = []

/** Every food there is to pick: yours and the built-in list. A product you corrected is there once, as you have it. */
export function useFoods(): { all: Food[]; byId: Map<string, Food> } {
  const mine = useMyFoods().data ?? NONE
  return useMemo(() => {
    const codes = new Set(mine.flatMap((f) => codeOf(f) ?? []))
    return { all: [...mine, ...(codes.size > 0 ? FOODS.filter((f) => !isProduct(f) || !codes.has(codeOf(f)!)) : FOODS)], byId: foodsById(FOODS, mine) }
  }, [mine])
}

/** Where foods from a list go, handed from each screen to the ones it opens. */
export interface AddTo {
  date: DateId
  /** Said by the screens below, which show what went in. */
  onAdded: (food: Food) => void
  /** How many screens are below the list a food was picked from: adding it from its own page goes back there. */
  home: number
  /** Closes the whole sheet. */
  close: () => void
}

/**
 * Logs an amount of a food on `date`. The list says so itself: a banner would cover its Done. A product from the network
 * goes to your own foods too, so from then on it's found without one. Returns the food as it's known from now on.
 */
function useLog(date: DateId): (day: HealthFood, food: Food, qty: number) => Food {
  const today = useToday()
  const mine = useMyFoods().data ?? NONE
  const { save, create } = useSaving()
  const keep = (food: Food): Food => {
    const code = codeOf(food)
    if (!code || food.own || FOOD_BY_ID.has(food.id)) return food
    const known = mine.find((f) => f.id === ownProductId(code))
    return known ?? (mine.length < MAX_FOODS ? create(() => createFood({ ...food, name: fullName(food) }, code)) : null) ?? food
  }
  return (day, food, qty) => {
    haptic()
    const kept = keep(food)
    save(eat(day, [newEaten(kept, qty, date === today ? clockNow() : '')]))
    return kept
  }
}

const ADDED_MS = 1800

/** What every list of foods needs: rows that log with one tap and open with another, and what just went in. */
export function useAdder({ date, onAdded, home, close }: AddTo) {
  const nav = useNav()
  const day = useDay(date)?.food
  const log = useLog(date)
  const [count, setCount] = useState(0)
  const [added, setAdded] = useState<Food | null>(null)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const logged = (food: Food) => {
    onAdded(food)
    setCount((n) => n + 1)
    // Its row has a ✓ in place of the + for a moment.
    setAdded(food)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setAdded(null), ADDED_MS)
  }
  const to: AddTo = { date, onAdded: logged, home, close }
  return {
    day,
    count,
    added,
    /** For the screens this one opens. */
    to,
    row: (food: Food, qty = 1, title = fullName(food)) => (
      <FindRow
        key={food.id}
        food={food}
        title={title}
        qty={qty}
        countKcal={day?.targets.kcal !== null}
        added={added?.id === food.id}
        onAdd={() => day && logged(log(day, food, qty))}
        onOpen={() => nav.push(<FoodDetail {...to} food={food} qty={qty} />, { title: 'Food' })}
      />
    ),
  }
}

function FindRow({ food, title, qty, countKcal, added, onAdd, onOpen }: { food: Food; title: string; qty: number; countKcal: boolean; added: boolean; onAdd: () => void; onOpen: () => void }) {
  const e = eatenOf(food, qty)
  const amount = amountText(qty, food.portion)
  return (
    <div className="ui-row ui-row--subtitle h-find">
      <button type="button" className="ui-row__main h-ex__press" onClick={onOpen}>
        <span className="ui-row__text">
          <span className="ui-row__title">{title}</span>
          <span className="ui-row__subtitle">{countKcal ? `${amount} · ${num(e.kcal)} kcal` : amount}</span>
        </span>
        <SugarMark grams={e.sugar} />
      </button>
      <button type="button" className={cx('h-find__add', added && 'is-added')} data-liquid aria-label={added ? `${title} added` : `Add ${title}`} onClick={onAdd}>
        <Icon name={added ? 'checkmark' : 'plus'} size={18} weight={added ? 2.8 : 2.4} />
      </button>
    </div>
  )
}

/** Ends a pushed list once something went in: the ✓ of the first screen, without going back to it. */
export function Done({ count, close }: { count: number; close: () => void }) {
  return count > 0 ? <GlassButton prominent icon="checkmark" aria-label="Done" onClick={close} /> : null
}

/** Whose numbers these are. Open Food Facts asks to be named (ODbL). */
export function FromOff({ children }: { children?: ReactNode }) {
  return (
    <>
      {children}
      {children ? ' ' : ''}From{' '}
      <a href="https://world.openfoodfacts.org" target="_blank" rel="noreferrer">
        Open Food Facts
      </a>{' '}
      (ODbL).
    </>
  )
}

// ---------- Its page ----------

export function FoodDetail({ food: opened, qty: initial = 1, ...to }: { food: Food; qty?: number } & AddTo) {
  const nav = useNav()
  const today = useToday()
  const { date, onAdded, home } = to
  const day = useDay(date)?.food
  const { byId } = useFoods()
  const log = useLog(date)
  const [qty, setQty] = useState(initial)
  // As it is now: Edit Food and Fix the Numbers are one tap away from here.
  const code = codeOf(opened)
  const food = (code ? byId.get(ownProductId(code)) : undefined) ?? (opened.own ? byId.get(opened.id) : undefined) ?? opened
  const add = () => {
    if (!day) return
    onAdded(log(day, food, qty))
    nav.popTo(home)
  }
  const left = day ? day.targets.sugar - foodTotals(day).sugar - eatenOf(food, qty).sugar : null
  return (
    <Screen
      title={fullName(food)}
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
        onSwap={(swap) => nav.push(<FoodDetail {...to} food={swap} />, { title: 'Food' })}
      />
      {food.own ? (
        <Section>
          <Row title="Edit Food" action leading={<Icon name="pencil" size={20} weight={2} />} onPress={() => nav.push(<OwnFood {...to} food={food} />, { title: 'Edit Food' })} />
        </Section>
      ) : (
        isProduct(food) && (
          <Section footer={<FromOff>Anyone can add a label there, so check it against yours.</FromOff>}>
            <Row title="Fix the Numbers" action leading={<Icon name="pencil" size={20} weight={2} />} onPress={() => nav.push(<OwnFood {...to} start={formOf(food)} code={code} fix />, { title: 'Fix the Numbers' })} />
          </Section>
        )
      )}
    </Screen>
  )
}

/** Its sugar in cubes, what to have instead, and how much of it: the same for a food to add and one you had. */
export function FoodFacts({ food, qty, onQty, after, onSwap }: { food: Food; qty: number; onQty: (qty: number) => void; after?: string; onSwap?: (food: Food) => void }) {
  const { byId } = useFoods()
  const { kcal, sugar, total } = eatenOf(food, qty)
  const swaps = sugar >= SWEET_G ? swapsFor(food, byId, qty) : []
  const size = portionSize(food.portion)
  let icon: ReactNode = <CubePile key={Math.round(sugar / 4)} grams={sugar} />
  let big = `${num(sugar)} g of sugar`
  // The label says more: the rest is milk's or fruit's own.
  const rest = total - sugar >= 2 ? ` Its label says ${num(total)} g; the rest is its own and doesn’t count.` : ''
  let text = `That’s ${cubesText(sugar)}.${rest}${after ? ` ${after}` : ''}`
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
            <Row key={s.food.id} title={fullName(s.food)} subtitle={s.food.portion} detail={<span className="t-tabular">{`${num(s.saves)} g less`}</span>} chevron={!!onSwap} onPress={onSwap && (() => onSwap(s.food))} />
          ))}
        </Section>
      )}
      <Section header="How Much">
        <StepperRow title="Portions" subtitle={amountText(qty, food.portion)} value={qty} onChange={onQty} step={0.5} min={0.5} max={20} format={qtyText} />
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

interface OwnFoodProps extends AddTo {
  /** The one to edit; without it, a new one. */
  food?: Food
  /** What a new one starts with. */
  start?: FoodForm
  /** The barcode a new one is found by from then on. */
  code?: string
  /** A product's numbers corrected: back to its page instead of logging it. */
  fix?: boolean
  /** Why the form is open, when it isn't plain. */
  note?: string
}

export function OwnFood({ food, start, code, fix, note, date, onAdded, home }: OwnFoodProps) {
  const nav = useNav()
  const day = useDay(date)?.food
  const log = useLog(date)
  const { save, create } = useSaving()
  const { confirm } = useAlert()
  const [form, setForm] = useState<FoodForm>(() => (food ? formOf(food) : (start ?? emptyForm(''))))
  const set = (patch: Partial<FoodForm>) => setForm((f) => ({ ...f, ...patch }))
  const read = foodFrom(form)

  const submit = () => {
    if (!read.food) return
    const input = read.food
    if (food) {
      haptic()
      save(changeFood(food.id, input))
      nav.pop()
      return
    }
    if (!fix && !day) return
    const made = create(() => createFood(input, code))
    if (!made) return
    if (fix || !day) {
      haptic()
      nav.pop()
      return
    }
    onAdded(log(day, made, 1))
    nav.popTo(home)
  }
  const remove = async () => {
    if (!food || !(await confirm({ title: `Delete “${food.name}”?`, message: 'Days you had it on keep it.', confirmLabel: 'Delete', destructive: true }))) return
    save(deleteFood(food.id))
    nav.popTo(home)
  }
  const hundred = form.per === '100'
  const own = form.own > 0 && !form.natural ? ` ${num(form.own)} g of the sugar is its own, so the rest counts.` : ''
  const line = read.problem ?? (read.food && hundred ? `One portion: ${num(read.food.kcal)} kcal, ${num(read.food.total)} g of sugar.${own}` : hundred ? 'One portion is what you usually have of it.' : `Leave empty what you don’t know.${own}`)
  return (
    <Screen
      title={food ? 'Edit Food' : fix ? 'Fix the Numbers' : 'New Food'}
      titleDisplay="inline"
      trailing={<GlassButton prominent icon="checkmark" aria-label={food || fix ? 'Save' : 'Add'} disabled={!read.food || (!food && !fix && !day)} onClick={submit} />}
    >
      <Section footer={note}>
        <TextFieldRow className="m-field-end" label="Name" labelWidth={92} value={form.name} onChange={(v) => set({ name: v })} placeholder="Protein Bar" autoCapitalize="words" autoFocus={!food && !start?.name} />
      </Section>
      <div className="h-per">
        <SegmentedControl
          aria-label="The label counts for"
          options={[
            { value: 'portion', label: 'One Portion' },
            { value: '100', label: '100 g or ml' },
          ]}
          value={form.per}
          // Its own sugar was for the other amount.
          onChange={(per) => set({ per, portion: '', own: 0 })}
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
