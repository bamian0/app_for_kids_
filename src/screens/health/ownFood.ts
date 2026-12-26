// "Add Your Own Food": from what stands on a label to one portion of it. Pure. Labels in Europe count per 100 g (and give
// the energy in kJ first), others per portion, so the form takes both.
import type { FoodInput } from '../../data/api.ts'
import { fullName } from '../../domain/foods.ts'
import type { Food } from '../../domain/foods.ts'
import type { Product } from '../../domain/products.ts'
import { num, parseNumber } from './copy.ts'

export interface FoodForm {
  name: string
  per: 'portion' | '100'
  /** Per portion: what one is called ("1 bar"), if anything. Per 100: how much one is ("40 g"). */
  portion: string
  kcal: string
  sugar: string
  /** All of its sugar is its own (fruit, vegetables, plain milk), so none of it counts. */
  natural: boolean
  /** Grams of `sugar` that are its own where only the rest was added, like the milk's in a fruit yogurt. */
  own: number
}

export const emptyForm = (name: string): FoodForm => ({ name, per: 'portion', portion: '', kcal: '', sugar: '', natural: false, own: 0 })

const its = (total: number, sugar: number) => ({ natural: total > 0 && sugar === 0, own: sugar === 0 ? 0 : Math.round((total - sugar) * 10) / 10 })

export function formOf(food: Food): FoodForm {
  return { name: fullName(food), per: 'portion', portion: food.portion, kcal: String(food.kcal), sugar: String(food.total), ...its(food.total, food.sugar) }
}

/** A product without all its numbers: what's known of it, to fill in the rest from the label. */
export function formFor(product: Product): FoodForm {
  const { kcal, total, sugar, size } = product
  return { name: fullName(product), per: '100', portion: `${size.amount} ${size.unit}`, kcal: kcal === null ? '' : String(Math.round(kcal)), sugar: total === null ? '' : String(total), ...its(total ?? 0, sugar ?? 0) }
}

/** The most energy 100 g of anything has, pure fat, with a little room: above it the number is in kJ. */
const MAX_KCAL_100 = 950

const amount = (text: string): number | null => (text.trim() === '' ? 0 : parseNumber(text))
const size = (text: string): { amount: number; unit: string } | null => {
  const m = /^(\d+(?:[.,]\d+)?)\s*(g|ml)?$/i.exec(text.trim())
  const n = m && parseNumber(m[1])
  return n ? { amount: n, unit: (m[2] ?? 'g').toLowerCase() } : null
}

/** The food as it would be saved, or what's still wrong with the form (null: just not filled in yet). */
export function foodFrom(form: FoodForm): { food: FoodInput; problem: null } | { food: null; problem: string | null } {
  const wrong = (problem: string | null) => ({ food: null, problem })
  const kcal = amount(form.kcal)
  const total = amount(form.sugar)
  if (kcal === null || total === null) return wrong('Numbers only, like 120 or 7.5.')
  let portion = form.portion
  let times = 1
  if (form.per === '100') {
    if (kcal > MAX_KCAL_100) return wrong('That’s the kJ number. The one in kcal is about four times smaller.')
    if (total > 100) return wrong('100 g can’t hold more than 100 g of sugar.')
    const one = size(form.portion)
    if (!one) return wrong(form.portion.trim() === '' ? null : 'Write one portion as a weight, like 40 g or 330 ml.')
    portion = `${num(one.amount)} ${one.unit}`
    times = one.amount / 100
  }
  if (kcal * times > 5000 || total * times > 1000) return wrong('That’s too much for one portion.')
  if (form.name.trim() === '') return wrong(null)
  const grams = (v: number) => Math.round(v * times * 10) / 10
  return { food: { name: form.name, portion, kcal: Math.round(kcal * times), sugar: form.natural ? 0 : grams(Math.max(0, total - form.own)), total: grams(total) }, problem: null }
}
