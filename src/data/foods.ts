// The built-in food list (SPEC §13.6), written by tools/foods/build.py. It is a chunk of its own (vite.config.ts), so a
// deploy that leaves it alone doesn't download it again.
import type { Food } from '../domain/foods.ts'
import { foodsById } from '../domain/foods.ts'
import list from './foods.json'

export const FOODS = list as Food[]
export const FOOD_BY_ID = foodsById(FOODS)
