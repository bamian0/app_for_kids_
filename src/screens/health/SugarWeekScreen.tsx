// A week of sugar: a tower of cubes a day against the limit, the low-sugar days, and where it came from with something to
// have instead. Yours, or a friend's who shows you everything.
import { useMemo, useState } from 'react'
import { useAuth, useHealthWeek, useMyFoods } from '../../data/api.ts'
import { FOODS } from '../../data/foods.ts'
import { foodsById, swapsFor } from '../../domain/foods.ts'
import { CUBE_G, addDays, foodTotals, lowSugarDays, sugarSources } from '../../domain/health.ts'
import type { DateId, HealthFood } from '../../domain/health.ts'
import type { UID } from '../../domain/types.ts'
import { EmptyState, Icon, Row, Screen, Section, cx, haptic } from '../../ui/index.ts'
import { Loading } from '../components/Bits.tsx'
import { dayName, num, weekTitle, weekdayLetter, weekdayName } from './copy.ts'
import { useToday } from './hooks.ts'
import { WeekSwitch } from './parts.tsx'

const SOURCES = 5

export function SugarWeekScreen({ who, monday: first, title = 'Sugar' }: { who?: UID; monday: DateId; title?: string }) {
  const me = useAuth().uid ?? ''
  const today = useToday()
  const [monday, setMonday] = useState(first)
  const [picked, setPicked] = useState<DateId | null>(null)
  const uid = who ?? me
  const mine = uid === me
  const live = useHealthWeek(uid, monday)
  const own = useMyFoods().data
  const byId = useMemo(() => foodsById(FOODS, own ?? []), [own])
  const foods = live.data?.foods ?? null
  const move = (weeks: 1 | -1) => {
    haptic()
    setPicked(null)
    setMonday((m) => addDays(m, 7 * weeks))
  }

  const switcher = <WeekSwitch monday={monday} today={today} onMove={move} />
  if (!foods) {
    return (
      <Screen title={title} titleDisplay="inline">
        {switcher}
        {live.error ? <EmptyState icon="info" title="Can’t load this week" message={live.error.message} /> : <Loading />}
      </Screen>
    )
  }

  const low = lowSugarDays(foods, today)
  const over = foods.filter((f) => f.date < today && f.eaten.length > 0)
  const average = over.length > 0 ? Math.round(over.reduce((sum, f) => sum + foodTotals(f).sugar, 0) / over.length) : null
  const shown = picked ? foods.filter((f) => f.date === picked) : foods
  const sources = sugarSources(shown).slice(0, SOURCES)
  const week = weekTitle(monday, today)
  const scope = picked ? (picked === today ? 'Today' : weekdayName(picked)) : null
  return (
    <Screen title={title} titleDisplay="inline">
      {switcher}
      <Section footer={`One cube is ${CUBE_G} g, about a teaspoon. The line is the limit.`}>
        <div className="h-week-card">
          <span className="h-label">
            <Icon name="leaf" size={17} weight={1.9} />
            Low-Sugar Days
          </span>
          <span className="h-value">
            {num(low.kept)}
            <small>{low.of > 0 ? ` of ${num(low.of)}` : ''}</small>
          </span>
          <span className="h-line">{average === null ? 'A day counts once it’s over.' : `${num(average)} g a day on average`}</span>
          <Towers foods={foods} today={today} picked={picked} onPick={(date) => setPicked((p) => (p === date ? null : date))} />
        </div>
      </Section>
      <Section header={scope ? `Where ${picked === today ? 'Today’s' : `${scope}’s`} Came From` : 'Where It Came From'} headerStyle="prominent">
        {sources.length === 0 ? (
          <Row className="h-nothing" title={shown.some((f) => f.eaten.length > 0) ? 'No counted sugar at all' : scope ? 'Nothing logged' : `Nothing logged ${week === 'This Week' ? 'this week' : 'that week'}`} />
        ) : (
          sources.map((s) => {
            const food = byId.get(s.food)
            const swap = mine && food ? swapsFor(food, byId)[0] : undefined
            const times = s.times === 1 ? 'Once' : s.times === 2 ? 'Twice' : `${s.times} times`
            return <Row key={s.food} title={s.name} subtitle={swap ? `${times}. Try ${swap.food.name}: ${num(swap.saves)}\u00a0g less${s.times > 1 ? ' each time' : ''}.` : times} detail={<span className="t-tabular">{`${num(s.grams)} g`}</span>} />
          })
        )}
      </Section>
    </Screen>
  )
}

// ---------- The chart ----------

const PLOT = 176
const CUBE_W = 24
/** Units of the cube's drawing a cube is tall, and what its top and bottom corners add. */
const CUBE_H = 12
const TIP = 5.5

/** A column of cubes per day, exactly as tall as its grams, on one scale with the limit. */
function Towers({ foods, today, picked, onPick }: { foods: HealthFood[]; today: DateId; picked: DateId | null; onPick: (date: DateId) => void }) {
  const grams = foods.map((f) => foodTotals(f).sugar)
  const top = Math.max(...grams, ...foods.map((f) => f.targets.sugar), CUBE_G * 5)
  const height = (g: number) => (g / CUBE_G) * CUBE_H
  // Never wider than 26 px a cube, never taller than the plot.
  const scale = Math.min(26 / CUBE_W, PLOT / (height(top) + 2 * TIP))
  const line = foods.map((f) => PLOT - (height(f.targets.sugar) + TIP) * scale)
  const path = line.map((y, i) => (i === 0 ? `M0 ${y}H100` : `${y === line[i - 1] ? '' : `V${y}`}H${(i + 1) * 100}`)).join('')
  const limit = foods[foods.length - 1].targets.sugar
  return (
    <div className="h-towers" role="group" aria-label="Sugar by day">
      {foods.map((f, i) => {
        const logged = f.eaten.length > 0
        const future = f.date > today
        return (
          <button
            key={f.date}
            type="button"
            disabled={future}
            aria-pressed={picked === f.date}
            aria-label={`${dayName(f.date, today)}: ${logged ? `${num(grams[i])} g of sugar, ${grams[i] > f.targets.sugar ? 'over' : 'within'} the limit of ${num(f.targets.sugar)} g` : 'nothing logged'}`}
            className={cx('h-tower', picked === f.date && 'is-picked', f.date === today && 'is-today')}
            onClick={() => {
              haptic()
              onPick(f.date)
            }}
          >
            <span className="h-tower__plot" style={{ height: PLOT }}>
              {logged && (
                <span className="h-tower__value t-tabular" style={{ bottom: (height(grams[i]) + 2 * TIP) * scale + 3 }}>
                  {num(grams[i])}
                </span>
              )}
              {grams[i] > 0 && <Tower grams={grams[i]} scale={scale} />}
            </span>
            <span className="h-tower__day">{weekdayLetter(f.date)}</span>
          </button>
        )
      })}
      <svg className="h-towers__limit" viewBox={`0 0 700 ${PLOT}`} style={{ height: PLOT }} preserveAspectRatio="none" aria-hidden>
        <path d={path} vectorEffect="non-scaling-stroke" />
      </svg>
      <span className="h-towers__label t-tabular" style={{ bottom: `calc(${(height(limit) + TIP) * scale}px + var(--day-h))` }} aria-hidden>{`${num(limit)} g`}</span>
    </div>
  )
}

/** Whole cubes, and the last one as thin as what's left. */
function Tower({ grams, scale }: { grams: number; scale: number }) {
  const cubes = grams / CUBE_G
  const n = Math.ceil(cubes - 0.02)
  const total = cubes * CUBE_H + 2 * TIP
  return (
    <svg className="h-tower__cubes" viewBox={`0 0 ${CUBE_W} ${total}`} width={CUBE_W * scale} height={total * scale} aria-hidden>
      {Array.from({ length: n }, (_, i) => {
        const h = Math.min(1, cubes - i) * CUBE_H
        // The front corner of this cube's floor, from the drawing's top.
        const floor = total - i * CUBE_H
        const y = floor - h - 2 * TIP
        return (
          <g key={i}>
            <path className="h-cube__left" d={`M2 ${y + TIP}L12 ${y + 2 * TIP}V${floor}L2 ${floor - TIP}Z`} />
            <path className="h-cube__right" d={`M22 ${y + TIP}L12 ${y + 2 * TIP}V${floor}L22 ${floor - TIP}Z`} />
            <path className="h-cube__top" d={`M12 ${y}L22 ${y + TIP}L12 ${y + 2 * TIP}L2 ${y + TIP}Z`} />
            <path className="h-cube__edge" d={`M12 ${y}L22 ${y + TIP}V${floor - TIP}L12 ${floor}L2 ${floor - TIP}V${y + TIP}Z`} />
          </g>
        )
      })}
    </svg>
  )
}
