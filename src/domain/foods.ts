// The foods Add Food knows (SPEC §13.6, §15): finding one, and what to have instead (§13.7). Pure; the list itself is
// src/data/foods.json, built by tools/foods/build.py.
import { SWEET_G } from './health.ts'
import type { Eaten } from './health.ts'

export type FoodGroup =
  | 'drink' | 'fruit' | 'vegetable' | 'dairy' | 'bread' | 'breakfast' | 'grain' | 'meat' | 'fish' | 'bean' | 'nut' | 'meal' | 'soup' | 'snack' | 'sweet' | 'sauce'

export interface Food {
  id: string
  name: string
  /** The chain that serves it or the maker of a supermarket product: a Big Mac is McDonald’s. */
  brand?: string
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
  /** A dish of Moldova and around it. */
  local?: boolean
}

/** Your own foods' ids can't meet the list's: those are letters and digits only. */
export const OWN_PREFIX = 'own-'
/** A supermarket product of the list: its barcode follows. */
export const PRODUCT_PREFIX = 'off'

export const isProduct = (food: Food): boolean => /^off\d+$/.test(food.id)
/** Your own copy of a product: scanned or found online, or one whose numbers you corrected. */
export const ownProductId = (code: string): string => `${OWN_PREFIX}b${code}`
/** The barcode a food goes by, if any. */
export const codeOf = (food: Food): string | undefined => /^(?:off|own-b)(\d{8,14})$/.exec(food.id)?.[1]

/** What a food is called on its own, away from its brand's list: "McDonald’s Big Mac". */
export function fullName(food: Pick<Food, 'name' | 'brand'>): string {
  return food.brand && !plain(food.name).startsWith(plain(food.brand)) ? `${food.brand} ${food.name}` : food.name
}

export function foodsById(...lists: Food[][]): Map<string, Food> {
  return new Map(lists.flat().map((f) => [f.id, f]))
}

/** Lower case without accents or punctuation: how names are compared. */
export function plain(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^\p{L}\p{N}%&]+/gu, ' ')
    .trim()
}

const NONE = 9
/** Somewhere inside the name. */
const INSIDE = 5

interface Read {
  name: string
  full: string
  own: string[]
  all: string[]
}
/** A list is searched on every letter you type, so its names are read once. */
const reads = new WeakMap<Food, Read>()
function read(food: Food): Read {
  let r = reads.get(food)
  if (!r) {
    const name = plain(food.name)
    const brand = food.brand ? plain(food.brand) : ''
    const own = [...name.split(' '), ...(brand ? brand.split(' ') : [])]
    r = { name, full: brand ? `${brand} ${name}` : name, own, all: food.words ? [...own, ...plain(food.words).split(' ')] : own }
    reads.set(food, r)
  }
  return r
}

/**
 * 0 the exact name, 1 whole words of the name (or brand), 2 whole words people use for it, 3 and 4 the same with words
 * only begun, so "mar" is an apple (măr) before a Bloody Mary; INSIDE; NONE for no match.
 */
function rank(food: Food, query: string, tokens: string[]): number {
  const { name, full, own, all } = read(food)
  if (name === query || full === query) return 0
  if (tokens.every((t) => own.includes(t))) return 1
  if (tokens.every((t) => all.includes(t))) return 2
  if (tokens.every((t) => own.some((w) => w.startsWith(t)))) return 3
  if (tokens.every((t) => all.some((w) => w.startsWith(t)))) return 4
  return query.length >= 4 && name.includes(query) ? INSIDE : NONE
}

/** As many foods as one search shows. */
export const FOUND_MAX = 40

/**
 * The foods `text` may mean. The exact name first. Then everyday foods and your usuals, what restaurants serve, and
 * supermarket products, so "burger" isn't a page of Burger King. In each, better matches first; among equals your usuals,
 * then the one with less counted sugar, so plain yogurt is above fruit yogurt.
 */
export function searchFoods(foods: Food[], text: string, usual: ReadonlySet<string> = new Set(), max = FOUND_MAX): Food[] {
  const query = plain(text)
  if (!query) return []
  const tokens = query.split(' ')
  const found: { food: Food; rank: number; tier: number; usual: number }[] = []
  for (const food of foods) {
    const r = rank(food, query, tokens)
    if (r === NONE) continue
    const mine = usual.has(food.id)
    const kind = mine ? 1 : isProduct(food) ? 3 : food.brand ? 2 : 1
    found.push({ food, rank: r, tier: r === 0 ? 0 : r === INSIDE ? 4 : kind, usual: mine ? 0 : 1 })
  }
  return found
    .sort((a, b) => a.tier - b.tier || a.rank - b.rank || a.usual - b.usual || a.food.sugar - b.food.sugar || a.food.name.localeCompare(b.food.name))
    .slice(0, max)
    .map((x) => x.food)
}

/** Foods by their brand, brands in the order they come. */
export function byBrand(foods: Food[]): { brand: string; foods: Food[] }[] {
  const brands = new Map<string, Food[]>()
  for (const food of foods) {
    if (!food.brand) continue
    const list = brands.get(food.brand)
    if (list) list.push(food)
    else brands.set(food.brand, [food])
  }
  return [...brands].map(([brand, list]) => ({ brand, foods: list }))
}

export interface Swap {
  food: Food
  /** Grams of counted sugar less, in whole grams. */
  saves: number
}

/** For a sweet food that names no swaps of its own, like a scanned product: what to have instead of its kind. */
const SWAPS: Record<FoodGroup, readonly string[]> = {
  drink: ['sparkling', 'herbaltea'],
  fruit: ['berries', 'apple'],
  vegetable: ['greensalad', 'roastvegetables'],
  dairy: ['yogurtberries', 'greekyogurt'],
  bread: ['ryebread', 'wheatbread'],
  breakfast: ['oatmealmilk', 'shreddedwheat'],
  grain: ['buckwheat', 'quinoa'],
  meat: ['chicken', 'turkey'],
  fish: ['salmon', 'shrimp'],
  bean: ['chickpeas', 'lentils'],
  nut: ['almonds', 'walnuts'],
  meal: ['stirfry', 'greeksalad'],
  soup: ['vegetablesoup', 'lentilsoup'],
  snack: ['almonds', 'popcorn'],
  sweet: ['berries', 'darkestchocolate'],
  sauce: ['mustard', 'hotsauce'],
}
/** A swap has at least 40% less counted sugar. */
const SWAP_SHARE = 0.6

/** What to have instead, for as many portions. */
export function swapsFor(food: Food, byId: ReadonlyMap<string, Food>, qty = 1): Swap[] {
  // One you wrote down has no kind, but what comes in ml is a drink.
  const kind = food.group ?? (/\d ?ml$/.test(food.portion) ? 'drink' : 'sweet')
  const ids = food.swaps ?? (food.sugar >= SWEET_G ? SWAPS[kind] : [])
  return ids.flatMap((id) => {
    const other = byId.get(id)
    if (!other || other.sugar > food.sugar * SWAP_SHARE) return []
    const saves = Math.round(food.sugar * qty) - Math.round(other.sugar * qty)
    return saves > 0 ? [{ food: other, saves }] : []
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
    name: fullName(food),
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
