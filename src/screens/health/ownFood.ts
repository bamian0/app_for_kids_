// "Add Your Own Food": from what stands on a label to one portion of it. Pure. Labels in Europe count per 100 g (and give
// the energy in kJ first), others per portion, so the form takes both.
import type { FoodInput } from '../../data/api.ts'
import type { Food } from '../../domain/foods.ts'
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
}

export const emptyForm = (name: string): FoodForm => ({ name, per: 'portion', portion: '', kcal: '', sugar: '', natural: false })

export function formOf(food: Food): FoodForm {
  return { name: food.name, per: 'portion', portion: food.portion, kcal: String(food.kcal), sugar: String(food.total), natural: food.total > 0 && food.sugar === 0 }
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
  const sugar = Math.round(total * times * 10) / 10
  return { food: { name: form.name, portion, kcal: Math.round(kcal * times), sugar: form.natural ? 0 : sugar, total: sugar }, problem: null }
}
