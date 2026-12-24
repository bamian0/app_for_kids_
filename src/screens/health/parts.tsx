// The drawn parts of Health: glasses that fill, sugar cubes, the week's rings, and a stepper you can type into.
import type { CSSProperties, PointerEvent, ReactNode } from 'react'
import { useEffect, useId, useRef, useState } from 'react'
import { CUBE_G } from '../../domain/health.ts'
import type { DateId } from '../../domain/health.ts'
import { Icon, ScoreRing, cx, haptic } from '../../ui/index.ts'
import type { IconName } from '../../ui/index.ts'
import { usePress } from '../../ui/press.ts'
import { cubesOf, num, parseNumber, weekTitle } from './copy.ts'

// ---------- Water ----------

/** A row of glasses: full, the one being filled, and what's left. `met` turns the water prism. */
export function Glasses({ count, filled, met }: { count: number; filled: number; met?: boolean }) {
  return (
    <div className={cx('h-glasses', met && 'is-met')} aria-hidden style={{ '--n': count } as CSSProperties}>
      {Array.from({ length: count }, (_, i) => (
        <Glass key={i} level={Math.min(1, Math.max(0, filled - i))} tint={i / Math.max(1, count - 1)} met={met} />
      ))}
    </div>
  )
}

const GLASS = 'M2.6 2.2h18.8l-2 24.1a3 3 0 0 1-3 2.75H7.6a3 3 0 0 1-3-2.75Z'
const IRIS = ['var(--iris-5)', 'var(--iris-4)', 'var(--iris-3)', 'var(--iris-6)', 'var(--iris-2)', 'var(--iris-1)']

function Glass({ level, tint, met }: { level: number; tint: number; met?: boolean }) {
  const id = useId().replace(/:/g, '')
  const at = tint * (IRIS.length - 1)
  const from = Math.floor(at)
  const water = met ? `color-mix(in oklab, ${IRIS[Math.min(from + 1, IRIS.length - 1)]} ${Math.round((at - from) * 100)}%, ${IRIS[from]})` : 'var(--water)'
  return (
    <svg viewBox="0 0 24 30" className="h-glass" data-full={level >= 1 || undefined}>
      <defs>
        <clipPath id={id}>
          <path d={GLASS} />
        </clipPath>
      </defs>
      <path d={GLASS} className="h-glass__back" />
      <g clipPath={`url(#${id})`}>
        <g className="h-glass__water" style={{ transform: `translateY(${(1 - level * 0.86) * 28}px)`, fill: water }} data-level={level > 0 || undefined}>
          <path className="h-glass__surface" d="M-8 2.6Q-2 0.4 4 2.2T16 2.2T28 2.2T40 2.2V34H-8Z" />
        </g>
      </g>
      <path d={GLASS} className="h-glass__rim" />
    </svg>
  )
}

// ---------- Sugar ----------

/** Sugar in cubes: eaten ones solid, what's left as outlines. Past the limit the rest is a count, not a wall. */
export function Cubes({ grams, limit, size = 22, max = 10 }: { grams: number; limit: number; size?: number; max?: number }) {
  const slots = Math.max(1, Math.min(max, Math.round(limit / CUBE_G)))
  const eaten = grams / CUBE_G
  const over = Math.round(eaten - slots)
  return (
    <span className="h-cubes" aria-hidden>
      {Array.from({ length: slots }, (_, i) => (
        <Cube key={i} size={size} fill={Math.min(1, Math.max(0, eaten - i))} delay={i * 45} />
      ))}
      {over > 0 && <span className="h-cubes__more t-tabular">+{over}</span>}
    </span>
  )
}

/** Cubes for one food, all of them, dropping in one by one. */
export function CubePile({ grams }: { grams: number }) {
  const cubes = Math.max(0.5, cubesOf(grams))
  const n = Math.ceil(cubes)
  const shown = Math.min(n, 24)
  return (
    <div className="h-pile" aria-hidden>
      {Array.from({ length: shown }, (_, i) => (
        <span key={i} className="h-pile__cube" style={{ animationDelay: `${Math.min(i, 12) * 50}ms` }}>
          <Cube size={34} fill={Math.min(1, cubes - i)} />
        </span>
      ))}
      {n > shown && <span className="h-cubes__more t-tabular">+{n - shown}</span>}
    </div>
  )
}

/** Grams of counted sugar beside a small cube, as the food rows show them. */
export function SugarMark({ grams }: { grams: number }) {
  return (
    <span className={cx('h-mark t-tabular', grams <= 0 && 'is-none')}>
      <Cube size={15} fill={grams > 0 ? 1 : 0} still />
      {`${num(grams)} g`}
      <span className="ui-visually-hidden"> of sugar</span>
    </span>
  )
}

export function Cube({ size, fill, delay = 0, still }: { size: number; fill: number; delay?: number; still?: boolean }) {
  const id = useId().replace(/:/g, '')
  return (
    <svg viewBox="0 0 24 26" width={size} height={(size * 26) / 24} className={cx('h-cube', still && 'is-still')} aria-hidden>
      <path className="h-cube__ghost" d="M12 1.5 22 7v12L12 24.5 2 19V7Z M2 7l10 5.5L22 7M12 12.5v12" />
      {fill > 0 && (
        <>
          <clipPath id={id}>
            <rect x="0" y={26 - 26 * (fill >= 1 ? 1 : 0.16 + fill * 0.72)} width="24" height="26" />
          </clipPath>
          <g clipPath={`url(#${id})`} className="h-cube__solid" style={{ animationDelay: `${delay}ms` }}>
            <path className="h-cube__top" d="M12 1.5 22 7l-10 5.5L2 7Z" />
            <path className="h-cube__left" d="M2 7l10 5.5v12L2 19Z" />
            <path className="h-cube__right" d="M22 7l-10 5.5v12L22 19Z" />
            <path className="h-cube__edge" d="M12 1.5 22 7v12L12 24.5 2 19V7Z" />
          </g>
        </>
      )}
    </svg>
  )
}

// ---------- The week ----------

export function WeekSwitch({ monday, today, onMove }: { monday: DateId; today: DateId; onMove: (weeks: 1 | -1) => void }) {
  const title = weekTitle(monday, today)
  return (
    <div className="h-switch">
      <button type="button" aria-label="The week before" onClick={() => onMove(-1)}>
        <Icon name="chevronLeft" size={17} weight={2.4} />
      </button>
      <span className="h-switch__title t-tabular" aria-live="polite">
        {title}
      </span>
      <button type="button" aria-label="The week after" disabled={title === 'This Week'} onClick={() => onMove(1)}>
        <Icon name="chevronRight" size={17} weight={2.4} />
      </button>
    </div>
  )
}

export interface StripDay {
  id: DateId
  letter: string
  label: string
  /** 0..100 of the day's targets met, or null when nothing was logged (or the day hasn't come). */
  value: number | null
}

export function WeekStrip({ days, selected, today, onSelect }: { days: StripDay[]; selected: DateId; today: DateId; onSelect: (id: DateId) => void }) {
  return (
    <div className="h-week" role="tablist" aria-label="Days">
      {days.map((day) => (
        <button
          key={day.id}
          type="button"
          role="tab"
          aria-selected={day.id === selected}
          aria-label={`${day.label}, ${day.value === null ? 'nothing logged' : `${Math.floor(day.value)}% of the day’s targets`}`}
          disabled={day.id > today}
          className={cx('h-week__day', day.id === selected && 'is-selected', day.id === today && 'is-today')}
          onClick={() => {
            haptic()
            onSelect(day.id)
          }}
        >
          <span className="h-week__letter">{day.letter}</span>
          <ScoreRing key={day.value === null ? 'empty' : 'score'} value={day.value} threshold={100} size={44} stroke={5} aria-label="" />
        </button>
      ))}
    </div>
  )
}

/** "2 of 4 this week" as dots. */
export function WeekDots({ done, of, thisWeek }: { done: number; of: number; thisWeek: boolean }) {
  return (
    <span className="h-dots">
      <span className="h-dots__row" aria-hidden>
        {Array.from({ length: Math.max(of, done) }, (_, i) => (
          <i key={i} className={cx(i < done && 'is-on')} />
        ))}
      </span>
      <span className="h-dots__text t-tabular">{thisWeek ? `${done} of ${of} this week` : `${done} of ${of} days`}</span>
    </span>
  )
}

// ---------- Controls ----------

export function RoundButton({ icon, label, onPress, tone = 'gray', disabled }: { icon: IconName; label: string; onPress: () => void; tone?: 'gray' | 'filled'; disabled?: boolean }) {
  const { pressed, handlers } = usePress(!disabled, 0)
  return (
    <button
      type="button"
      className={cx('h-round', `h-round--${tone}`)}
      aria-label={label}
      disabled={disabled}
      data-pressed={pressed || undefined}
      onClick={() => {
        haptic()
        onPress()
      }}
      {...handlers}
    >
      <Icon name={icon} size={tone === 'filled' ? 24 : 20} weight={2.3} />
    </button>
  )
}

const HOLD_MS = 450
const REPEAT_MS = 90

/** A tap steps once; holding keeps stepping, like a UIStepper. `step` says whether there was anywhere left to go. */
function useHold(step: () => boolean) {
  const latest = useRef(step)
  const timer = useRef<number | undefined>(undefined)
  const held = useRef(false)
  useEffect(() => {
    latest.current = step
  })
  const stop = () => window.clearTimeout(timer.current)
  useEffect(() => stop, [])
  return {
    onPointerDown: (e: PointerEvent) => {
      if (e.button !== 0) return
      held.current = false
      const again = () => {
        held.current = true
        if (latest.current()) timer.current = window.setTimeout(again, REPEAT_MS)
      }
      stop()
      timer.current = window.setTimeout(again, HOLD_MS)
    },
    onPointerUp: stop,
    onPointerCancel: stop,
    onPointerLeave: stop,
    onContextMenu: (e: { preventDefault: () => void }) => e.preventDefault(),
    onClick: () => {
      stop()
      if (!held.current) latest.current()
      held.current = false
    },
  }
}

export interface StepperRowProps {
  title: string
  subtitle?: ReactNode
  value: number
  onChange: (v: number) => void
  step: number
  min: number
  max: number
  /** How the value reads: "1.75 L". */
  format?: (v: number) => string
  /** The number can also be typed; this is what follows it: "kg". */
  unit?: string
  /** What stands for 0 when typing: "None". */
  zero?: string
}

/** A value with − and + on either side, as a list row. */
export function StepperRow({ title, subtitle, value, onChange, step, min, max, format = num, unit, zero }: StepperRowProps) {
  const fit = (v: number) => Math.min(max, Math.max(min, Math.round(v * 100) / 100))
  const move = (by: number) => () => {
    const next = fit(value + by)
    if (next === value) return false
    haptic()
    onChange(next)
    return next > min && next < max
  }
  const less = useHold(move(-step))
  const more = useHold(move(step))
  return (
    <div className="ui-row h-stepper">
      <span className="ui-row__main">
        <span className="ui-row__text">
          <span className="ui-row__title">{title}</span>
          {subtitle && <span className="ui-row__subtitle">{subtitle}</span>}
        </span>
        {unit === undefined ? <span className="h-stepper__value t-tabular">{format(value)}</span> : <NumberField label={title} value={value} onChange={(v) => onChange(fit(v))} unit={unit} zero={zero} />}
        <span className="h-stepper__buttons">
          <button type="button" aria-label={`Less: ${title}`} disabled={value <= min} {...less}>
            <Icon name="minus" size={17} weight={2.3} />
          </button>
          <i aria-hidden />
          <button type="button" aria-label={`More: ${title}`} disabled={value >= max} {...more}>
            <Icon name="plus" size={17} weight={2.3} />
          </button>
        </span>
      </span>
    </div>
  )
}

/** The number itself, typed over when tapped. Every keystroke counts, since a tap on Save doesn't blur a field on iOS. */
function NumberField({ label, value, onChange, unit, zero }: { label: string; value: number; onChange: (v: number) => void; unit: string; zero?: string }) {
  const [draft, setDraft] = useState<string | null>(null)
  const bare = draft === null && value === 0 && zero !== undefined
  const shown = draft ?? (bare ? zero : num(value))
  return (
    <label className="h-number t-tabular">
      <input
        inputMode="decimal"
        aria-label={unit ? `${label}, ${unit}` : label}
        value={shown}
        style={{ width: `${Math.max(1, shown.length) + 0.6}ch` }}
        onFocus={(e) => {
          const field = e.currentTarget
          setDraft(value === 0 ? '' : String(value))
          requestAnimationFrame(() => field.select())
        }}
        onChange={(e) => {
          const text = e.currentTarget.value.slice(0, 8)
          setDraft(text)
          const v = text.trim() === '' ? 0 : parseNumber(text)
          if (v !== null) onChange(v)
        }}
        onBlur={() => setDraft(null)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
        }}
      />
      {!bare && unit && <span>{unit}</span>}
    </label>
  )
}
