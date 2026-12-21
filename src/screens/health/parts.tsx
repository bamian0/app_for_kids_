// The drawn parts of Health: glasses that fill, sugar cubes, the week's rings, a round stepper.
import type { CSSProperties, ReactNode } from 'react'
import { useId } from 'react'
import { Icon, ScoreRing, cx, haptic } from '../../ui/index.ts'
import type { IconName } from '../../ui/index.ts'
import { usePress } from '../../ui/press.ts'

/** One sugar cube is 4 g, about a teaspoon. */
export const CUBE_G = 4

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
export function Cubes({ grams, limit, size = 22, max = 8 }: { grams: number; limit: number; size?: number; max?: number }) {
  const slots = Math.max(1, Math.min(max, Math.round(limit / CUBE_G)))
  const eaten = grams / CUBE_G
  const over = Math.round(eaten - slots)
  return (
    <div className="h-cubes" aria-hidden>
      {Array.from({ length: slots }, (_, i) => (
        <Cube key={i} size={size} fill={Math.min(1, Math.max(0, eaten - i))} delay={i * 45} />
      ))}
      {over > 0 && <span className="h-cubes__more t-tabular">+{over}</span>}
    </div>
  )
}

/** Cubes for one food, all of them, dropping in one by one. */
export function CubePile({ grams }: { grams: number }) {
  const n = Math.max(0, Math.round(grams / CUBE_G))
  return (
    <div className="h-pile" aria-hidden key={n}>
      {Array.from({ length: Math.min(n, 24) }, (_, i) => (
        <span key={i} className="h-pile__cube" style={{ animationDelay: `${i * 55}ms` }}>
          <Cube size={34} fill={1} />
        </span>
      ))}
    </div>
  )
}

function Cube({ size, fill, delay = 0 }: { size: number; fill: number; delay?: number }) {
  const id = useId().replace(/:/g, '')
  return (
    <svg viewBox="0 0 24 26" width={size} height={(size * 26) / 24} className="h-cube" data-on={fill > 0 || undefined}>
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

export interface StripDay {
  id: string
  letter: string
  label: string
  /** 0..100 of the day's targets met, or null when nothing was logged (or the day hasn't come). */
  value: number | null
  future?: boolean
}

export function WeekStrip({ days, selected, today, onSelect }: { days: StripDay[]; selected: string; today: string; onSelect: (id: string) => void }) {
  return (
    <div className="h-week" role="tablist" aria-label="Days">
      {days.map((day) => (
        <button
          key={day.id}
          type="button"
          role="tab"
          aria-selected={day.id === selected}
          aria-label={day.label}
          disabled={day.future}
          className={cx('h-week__day', day.id === selected && 'is-selected', day.id === today && 'is-today')}
          onClick={() => {
            haptic()
            onSelect(day.id)
          }}
        >
          <span className="h-week__letter">{day.letter}</span>
          <ScoreRing key={day.value === null ? 'empty' : 'score'} value={day.value} threshold={100} size={44} stroke={5} aria-label={day.label} />
        </button>
      ))}
    </div>
  )
}

/** "2 of 4 this week" as dots. */
export function WeekDots({ done, of }: { done: number; of: number }) {
  return (
    <span className="h-dots">
      <span className="h-dots__row" aria-hidden>
        {Array.from({ length: Math.max(of, done) }, (_, i) => (
          <i key={i} className={cx(i < done && 'is-on')} />
        ))}
      </span>
      <span className="h-dots__text t-tabular">{`${done} of ${of} this week`}</span>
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

/** A value with − and + on either side, as a list row. */
export function StepperRow({
  title,
  subtitle,
  value,
  onChange,
  step,
  min,
  max,
  format,
}: {
  title: ReactNode
  subtitle?: ReactNode
  value: number
  onChange: (v: number) => void
  step: number
  min: number
  max: number
  format: (v: number) => string
}) {
  const set = (v: number) => {
    haptic()
    onChange(Math.min(max, Math.max(min, Math.round(v * 100) / 100)))
  }
  const name = typeof title === 'string' ? title : 'value'
  return (
    <div className="ui-row h-stepper">
      <span className="ui-row__main">
        <span className="ui-row__text">
          <span className="ui-row__title">{title}</span>
          {subtitle && <span className="ui-row__subtitle">{subtitle}</span>}
        </span>
        <span className="h-stepper__value t-tabular">{format(value)}</span>
        <span className="h-stepper__buttons">
          <button type="button" aria-label={`Less: ${name}`} disabled={value <= min} onClick={() => set(value - step)}>
            <Icon name="minus" size={17} weight={2.3} />
          </button>
          <i aria-hidden />
          <button type="button" aria-label={`More: ${name}`} disabled={value >= max} onClick={() => set(value + step)}>
            <Icon name="plus" size={17} weight={2.3} />
          </button>
        </span>
      </span>
    </div>
  )
}
