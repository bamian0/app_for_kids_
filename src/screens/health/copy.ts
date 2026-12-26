// Health in words (SPEC §13.10): amounts, days, and the lines under the numbers. Pure, so it's tested without a DOM.
// Days are the device's own ('YYYY-MM-DD'), so they are read as calendar dates, never through a time zone.
import { CUBE_G, addDays, aimNow, aimShare, doneCount, mondayOf } from '../../domain/health.ts'
import type { Aim, DateId, HealthDay, LinkKind, Numbers, ShareLevel } from '../../domain/health.ts'
import type { HourCycle } from '../../domain/schedule.ts'
import { listNames } from '../components/people.ts'

// ---------- Numbers ----------

export const num = (n: number): string => n.toLocaleString('en-US', { maximumFractionDigits: 2 })
/** A number as typed, with a point or a comma; null when it isn't one. */
export function parseNumber(text: string): number | null {
  const clean = text.trim().replace(',', '.')
  return /^(\d+\.?\d*|\.\d+)$/.test(clean) ? Number(clean) : null
}
/** Millilitres in litres: "1.25", "2". */
export const litres = (ml: number): string => num(ml / 1000)
export const plural = (n: number, one: string, many = `${one}s`): string => `${num(n)} ${n === 1 ? one : many}`

/** How many portions: "½", "1½", "2". */
export function qtyText(qty: number): string {
  const whole = Math.floor(qty)
  const part = { 0.25: '¼', 0.5: '½', 0.75: '¾' }[qty - whole]
  return part ? `${whole > 0 ? num(whole) : ''}${part}` : num(qty)
}

/** What a portion weighs or holds, from its own words: "1 breast, 120 g" is 120 g; "2 eggs" is null. */
export function portionSize(portion: string): { amount: number; unit: 'g' | 'ml' } | null {
  const m = /(\d+) (g|ml)\b/.exec(portion)
  return m && Number(m[1]) > 0 ? { amount: Number(m[1]), unit: m[2] as 'g' | 'ml' } : null
}

/** What portions are counted in: the built-in list's words, which most own foods use too. */
const COUNTED = new Set(
  (
    'bag bagel ball bar bear biscuit boat bottle bowl brownie bun burger burrito cake can chop clove cone cookie cracker cream crepe cup date dog donut ' +
    'doughnut drumstick dumpling ear egg fig fillet glass handful large lollipop meatball medium muffin nugget nut olive pack pancake pastry patty pepper ' +
    'pie piece plate pop portion pouch prune quesadilla rib roll row sachet salad samosa sandwich sausage scone scoop shot side skewer slice small square ' +
    'steak stick sundae tablespoon taco teaspoon tomato topping triangle tub wafer waffle white wing wrap yolk'
  ).split(' '),
)
const SAME = new Set(['small', 'medium', 'large'])

function singular(word: string): string | null {
  return [word, word.replace(/s$/, ''), word.replace(/es$/, ''), word.replace(/ies$/, 'y')].find((w) => COUNTED.has(w)) ?? null
}
function several(word: string): string {
  if (SAME.has(word)) return word
  if (/[^aeiou]y$/.test(word)) return `${word.slice(0, -1)}ies`
  return /(s|x|ch|sh|to)$/.test(word) ? `${word}es` : `${word}s`
}

/** So many of a portion, as you'd say it: "1½ medium, 180 g", "4 slices, 430 g", "2 × 330 ml can", "155 g" when weighed. */
export function amountText(qty: number, portion: string): string {
  if (qty === 1) return portion
  const size = portionSize(portion)
  const total = size && `${num(Math.round(qty * size.amount))} ${size.unit}`
  const quarters = Number.isInteger(qty * 4)
  const m = /^(\d+) (?!g\b|ml\b)((?:[a-z]+ )*)([a-z]+)(?:, \d+ (?:g|ml))?$/.exec(portion)
  const word = m && singular(m[3])
  if (m && word && quarters) {
    const n = Number(m[1]) * qty
    return `${qtyText(n)} ${m[2]}${n > 1 ? several(word) : word}${total ? `, ${total}` : ''}`
  }
  const dry = portion.endsWith(' dry') ? ' dry' : ''
  if (total && (!quarters || dry || /^(\d+ (g|ml)|half, .*)$/.test(portion))) return total + dry
  // A chain's own size: "2 × Grande, 946 ml", "2 × 15 cm, 392 g".
  const served = /^([A-Z][a-z]+|\d+ cm), \d+ (?:g|ml)$/.exec(portion)
  return `${qtyText(qty)} × ${served && total ? `${served[1]}, ${total}` : portion}`
}

// ---------- Days ----------

const utc = (date: DateId): number => {
  const [y, m, d] = date.split('-').map(Number)
  return Date.UTC(y, m - 1, d)
}
const part = (options: Intl.DateTimeFormatOptions) => {
  const format = new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' })
  return (date: DateId) => format.format(utc(date))
}
/** "Monday". */
export const weekdayName = part({ weekday: 'long' })
export const weekdayLetter = part({ weekday: 'narrow' })
/** "December 24". */
export const longDate = part({ month: 'long', day: 'numeric' })
const short = part({ month: 'short', day: 'numeric' })
const shortYear = part({ month: 'short', day: 'numeric', year: 'numeric' })

/** "Dec 10", with its year when it isn't this one. */
export function shortDate(date: DateId, today: DateId): string {
  return date.slice(0, 4) === today.slice(0, 4) ? short(date) : shortYear(date)
}

/** "Today", "Yesterday", "Monday". */
export function dayName(date: DateId, today: DateId): string {
  return date === today ? 'Today' : date === addDays(today, -1) ? 'Yesterday' : weekdayName(date)
}

/** In a sentence: "today", "yesterday", "Dec 10". */
export function whenDay(date: DateId, today: DateId): string {
  return date === today ? 'today' : date === addDays(today, -1) ? 'yesterday' : shortDate(date, today)
}

/** "Today, December 24". */
export const dayTitle = (date: DateId, today: DateId): string => `${dayName(date, today)}, ${longDate(date)}`

/** "This Week", "Last Week", "Dec 7 – 13", "Nov 30 – Dec 6". */
export function weekTitle(monday: DateId, today: DateId): string {
  const current = mondayOf(today)
  if (monday === current) return 'This Week'
  if (monday === addDays(current, -7)) return 'Last Week'
  const sunday = addDays(monday, 6)
  const end = monday.slice(5, 7) === sunday.slice(5, 7) ? String(Number(sunday.slice(8))) : short(sunday)
  return `${short(monday)} – ${end}`
}

/** "14:05" as this device writes the time of day. */
export function clockText(at: string, cycle: HourCycle): string {
  const [h, m] = at.split(':').map(Number)
  if (at === '' || Number.isNaN(h) || Number.isNaN(m)) return ''
  if (cycle === 'h23') return `${h}:${String(m).padStart(2, '0')}`
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}

// ---------- Sugar and food ----------

/** Cubes to the nearest half, as they are drawn. */
export const cubesOf = (grams: number): number => Math.round((grams / CUBE_G) * 2) / 2

const cubes = (n: number, noun: string): string => `${qtyText(n)} ${noun}${n > 1 ? 's' : ''}`

/** "under 1 sugar cube", "1 sugar cube", "2½ sugar cubes". */
export const cubesText = (grams: number): string => (grams < CUBE_G / 2 ? 'under 1 sugar cube' : cubes(cubesOf(grams), 'sugar cube'))

/** Under the cubes of a day: what's left of the limit. Over it is said once, in gray, without a warning. */
export function sugarLine(grams: number, limit: number, isToday: boolean): string {
  const left = limit - grams
  if (left < 0) return isToday ? `${num(-left)} g over. Tomorrow starts at zero.` : `${num(-left)} g over ${num(limit)}`
  if (left === 0) return isToday ? `That’s your ${num(limit)} g for today` : `Exactly ${num(limit)} g`
  if (!isToday) return `${num(left)} g under ${num(limit)}`
  return `${num(left)} g left, ${cubes(cubesOf(left), 'cube')}`
}

/** "3 of 4 days this week stayed under your limit." Null before the first day is over, and when none was kept. */
export function lowDaysLine(low: { kept: number; of: number }, thisWeek: boolean, whose: 'your' | 'their' = 'your'): string | null {
  if (low.of === 0 || low.kept === 0) return null
  const week = thisWeek ? 'this week' : 'that week'
  if (low.of === 1) return `One low-sugar day ${week}${thisWeek ? ' already' : ''}.`
  return `${low.kept === low.of ? `All ${num(low.of)}` : `${num(low.kept)} of ${num(low.of)}`} days ${week} stayed under ${whose} limit.`
}

// ---------- Water and training ----------

export function waterLine(day: HealthDay, glass: number, isToday: boolean): string {
  const left = Math.ceil((day.targets.water - day.water) / glass)
  if (left <= 0) return isToday ? 'That’s your water for today' : 'All of it'
  if (!isToday) return `${litres(day.targets.water - day.water)} L short`
  return left === 1 ? 'One glass to go' : `${num(left)} glasses to go`
}

/** "4 × 8 · 80 kg", "5 km · 28 min", "3 × 1 min"; empty without numbers. */
export function numbersLine(n: Numbers): string {
  const held = n.sets !== undefined && n.reps === undefined && n.min !== undefined
  const parts: string[] = []
  if (n.sets !== undefined && n.reps !== undefined) parts.push(`${num(n.sets)} × ${num(n.reps)}`)
  else if (held) parts.push(`${num(n.sets!)} × ${num(n.min!)} min`)
  else if (n.sets !== undefined) parts.push(plural(n.sets, 'set'))
  else if (n.reps !== undefined) parts.push(plural(n.reps, 'rep'))
  if (n.kg) parts.push(`${num(n.kg)} kg`)
  if (n.km) parts.push(`${num(n.km)} km`)
  if (n.min !== undefined && !held) parts.push(`${num(n.min)} min`)
  return parts.join(' · ')
}

/** What a friend's day comes to, for their row: "Push Day, 3 of 5", "Rest day", "1.5 L of water". */
export function dayLine(day: HealthDay, ateSomething: boolean): string {
  const w = day.workout
  if (w && doneCount(w) > 0) return doneCount(w) === w.exercises.length ? `${w.name}, all done` : `${w.name}, ${doneCount(w)} of ${w.exercises.length}`
  if (day.rest) return 'Rest day'
  if (w) return `${w.name} planned`
  if (day.water > 0) return `${litres(day.water)} L of water`
  return ateSomething ? 'Food logged' : 'Nothing logged yet'
}

/** Under a goal's bar: "15 kg to go · last Dec 22". */
export function aimLine(aim: Aim, today: DateId): string {
  const last = aim.log[aim.log.length - 1]
  const way = aimShare(aim) >= 1 ? 'You’re there' : `${num(Math.abs(aim.target - aimNow(aim)))} ${aim.unit} to go`
  return last ? `${way} · last ${whenDay(last.date, today)}` : way
}

// ---------- Sharing and tasks ----------

export const LEVEL_NAME: Record<ShareLevel, string> = { training: 'Training and Water', all: 'Everything' }

/** "Ben", "Ben and Cleo", "Ben and 2 more". */
const few = (names: string[]): string => (names.length <= 2 ? listNames(names) : `${names[0]} and ${names.length - 1} more`)

/** The foot of the tab: who can see this. */
export const seenBy = (names: string[]): string => (names.length === 0 ? 'Only you see this.' : `Shared with ${few(names)}`)

/** Under a new goal's numbers. Everyone you show your health to sees your goals, your own weight too if it's one. */
export function newAimLine(down: boolean, names: string[]): string | null {
  const lines = [down && 'Lower than now, so it counts down. That works for your own weight.', names.length > 0 && `${few(names)} will see this goal.`]
  return lines.filter(Boolean).join(' ') || null
}

export const LINK_NAME: Record<LinkKind, string> = { train: 'Training', water: 'Water', sugar: 'Low Sugar' }

/** "Training, 4 days a week". */
export const linkLine = (kind: LinkKind, days: number): string => `${LINK_NAME[kind]}, ${plural(days, 'day')} a week`

/** "2 of 4 days"; before the week starts, or while it loads, "4 days". */
export const linkProgress = (reached: number | null, days: number): string => (reached === null ? plural(days, 'day') : `${num(Math.min(reached, days))} of ${plural(days, 'day')}`)

/** Under the switch in the task sheet: when it's ticked, and who sees what. */
export function linkFooter(kind: LinkKind, days: number): string {
  const on = `on ${days === 1 ? 'one day' : `${num(days)} days`} this week`
  const when = {
    train: `you’ve trained ${on}`,
    water: `you’ve had all your water ${on}`,
    sugar: `you’ve stayed under your sugar limit ${on}. A day counts when it’s over and something is logged`,
  }[kind]
  return `Ticked once ${when}. Friends see the tick, never your numbers.`
}
