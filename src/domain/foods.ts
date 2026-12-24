// The foods Add Food knows (SPEC §13.6): finding one, and what to have instead (§13.7). Pure; the list itself is
// src/data/foods.json, built by tools/foods/build.py.
import type { Eaten } from './health.ts'

export type FoodGroup =
  | 'drink' | 'fruit' | 'vegetable' | 'dairy' | 'bread' | 'breakfast' | 'grain' | 'meat' | 'fish' | 'bean' | 'nut' | 'meal' | 'soup' | 'snack' | 'sweet' | 'sauce'

export interface Food {
  id: string
  name: string
  portion: string
  /** For one portion. `sugar` counts toward the limit (added, or in juice); `total` is all of it. */
  kcal: number
  sugar: number
  total: number
  group?: FoodGroup
  /** What else people type. */
  words?: string
  /** Ids of foods with much less counted sugar, the best first. */
  swaps?: string[]
  own?: boolean
}

/** Your own foods' ids can't meet the list's: those are letters and digits only. */
export const OWN_PREFIX = 'own-'

export function foodsById(...lists: Food[][]): Map<string, Food> {
  return new Map(lists.flat().map((f) => [f.id, f]))
}

function plain(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^\p{L}\p{N}%&]+/gu, ' ')
    .trim()
}

const NONE = 9

/** 0 the exact name, 1 words of the name, 2 other words, 3 somewhere inside the name; NONE for no match. */
function rank(food: Food, query: string, tokens: string[]): number {
  const name = plain(food.name)
  if (name === query) return 0
  const own = name.split(' ')
  if (tokens.every((t) => own.some((w) => w.startsWith(t)))) return 1
  const all = food.words ? [...own, ...plain(food.words).split(' ')] : own
  if (tokens.every((t) => all.some((w) => w.startsWith(t)))) return 2
  return query.length >= 4 && name.includes(query) ? 3 : NONE
}

/**
 * The foods `text` may mean. Better matches first; among equals your usuals, then the one with less counted sugar, so
 * plain yogurt is above fruit yogurt.
 */
export function searchFoods(foods: Food[], text: string, usual: ReadonlySet<string> = new Set(), max = 20): Food[] {
  const query = plain(text)
  if (!query) return []
  const tokens = query.split(' ')
  return foods
    .map((food) => ({ food, rank: rank(food, query, tokens), usual: usual.has(food.id) ? 0 : 1 }))
    .filter((x) => x.rank < NONE)
    .sort((a, b) => a.rank - b.rank || a.usual - b.usual || a.food.sugar - b.food.sugar || a.food.name.localeCompare(b.food.name))
    .slice(0, max)
    .map((x) => x.food)
}

export interface Swap {
  food: Food
  /** Grams of counted sugar less, in whole grams. */
  saves: number
}

/** What to have instead, for as many portions. */
export function swapsFor(food: Food, byId: ReadonlyMap<string, Food>, qty = 1): Swap[] {
  return (food.swaps ?? []).flatMap((id) => {
    const other = byId.get(id)
    const saves = other ? Math.round(food.sugar * qty) - Math.round(other.sugar * qty) : 0
    return other && saves > 0 ? [{ food: other, saves }] : []
  })
}

/** Ideas without added sugar, before you type: by the hour on your clock. */
export const IDEAS = {
  morning: ['eggs', 'oatmealmilk', 'yogurtberries', 'avocadotoast', 'cottagecheese', 'banana'],
  midday: ['lentilsoup', 'chicken', 'greeksalad', 'salmon', 'chickpeas', 'quinoa'],
  afternoon: ['apple', 'almonds', 'hummus', 'greekyogurt', 'carrots', 'berries'],
  evening: ['salmon', 'stirfry', 'roastvegetables', 'omelet', 'lentils', 'steak'],
  late: ['herbaltea', 'berries', 'walnuts', 'cottagecheese', 'kiwi', 'greekyogurt'],
} as const

export function ideasAt(hour: number): readonly string[] {
  return hour < 4 ? IDEAS.late : hour < 11 ? IDEAS.morning : hour < 15 ? IDEAS.midday : hour < 18 ? IDEAS.afternoon : hour < 22 ? IDEAS.evening : IDEAS.late
}

/** An amount of a food as it is logged: whole numbers for what was eaten, so the day adds up to its rows. */
export function eatenOf(food: Food, qty: number): Omit<Eaten, 'key' | 'at'> {
  return {
    food: food.id,
    name: food.name,
    portion: food.portion,
    kcal: Math.round(food.kcal * qty),
    sugar: Math.round(food.sugar * qty),
    total: Math.max(Math.round(food.sugar * qty), Math.round(food.total * qty)),
    qty,
  }
}

/** A logged food as one portion again, for a usual whose food is gone from your list. */
export function foodOf(e: Eaten): Food {
  const per = (v: number) => Math.round((v / e.qty) * 10) / 10
  return { id: e.food, name: e.name, portion: e.portion, kcal: Math.round(e.kcal / e.qty), sugar: per(e.sugar), total: per(e.total) }
}
