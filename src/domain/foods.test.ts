import { describe, expect, it } from 'vitest'
import { FOODS, FOOD_BY_ID } from '../data/foods.ts'
import { FOUND_MAX, IDEAS, OWN_PREFIX, byBrand, eatenOf, foodOf, foodsById, fullName, ideasAt, isProduct, searchFoods, swapsFor } from './foods.ts'
import type { Food } from './foods.ts'
import { CUBE_G, SWEET_G } from './health.ts'
import { SUGAR_FACTS, factFor } from './sugarFacts.ts'

const by = (id: string): Food => {
  const food = FOOD_BY_ID.get(id)
  if (!food) throw new Error(`no food ${id}`)
  return food
}
/** The portion's weight, from its own text. */
const grams = (food: Food) => Number(/(\d+) (?:g|ml)\b/.exec(food.portion)![1])
const names = (text: string, n = 3) => searchFoods(FOODS, text).slice(0, n).map(fullName)

describe('the food list', () => {
  it('has every id and name once, in the shape rules and rows expect', () => {
    expect(FOODS.length).toBeGreaterThan(1600)
    expect(FOOD_BY_ID.size).toBe(FOODS.length)
    const seen = new Map<string, string>()
    for (const f of FOODS) {
      expect(seen.get(fullName(f)), `${f.id} is called ${fullName(f)} too`).toBeUndefined()
      seen.set(fullName(f), f.id)
      expect(f.id, f.name).toMatch(/^[a-z0-9]{2,24}$/)
      expect(f.id.startsWith(OWN_PREFIX)).toBe(false)
      expect(f.name.length, f.name).toBeLessThanOrEqual(isProduct(f) ? 40 : 32)
      expect(fullName(f).length, fullName(f)).toBeLessThanOrEqual(56)
      expect(f.portion.length, `${f.name}: ${f.portion}`).toBeLessThanOrEqual(20)
      expect(f.name, 'Title Case').toMatch(/^[\p{Lu}0-9]/u)
      expect(f.group, f.name).toBeTruthy()
    }
  })

  it('has restaurants, Moldovan dishes and supermarket products', () => {
    const served = byBrand(FOODS.filter((f) => !isProduct(f)))
    expect(served.length).toBeGreaterThanOrEqual(17)
    expect(served.map((b) => b.brand)).toEqual(expect.arrayContaining(['McDonald’s', 'KFC', 'Starbucks', 'Five Guys', 'Subway']))
    expect(FOODS.filter((f) => f.local).length).toBeGreaterThan(80)
    for (const id of ['placintabranza', 'zeama', 'sarmale', 'mamaliga']) expect(by(id).local, id).toBe(true)
    expect(FOODS.filter(isProduct).length).toBeGreaterThan(600)
    // Barcodes from 484 are given out in Moldova.
    expect(FOODS.filter((f) => f.id.startsWith('off484')).length).toBeGreaterThan(200)
  })

  it('holds believable numbers', () => {
    for (const f of FOODS) {
      expect(Number.isInteger(f.kcal) && f.kcal >= 0 && f.kcal <= 1500, `${f.name}: ${f.kcal} kcal`).toBe(true)
      expect(f.sugar, f.name).toBeGreaterThanOrEqual(0)
      expect(f.total, f.name).toBeGreaterThanOrEqual(f.sugar)
      // Sugar alone is 4 kcal a gram, so all of it can't be more than the food has (a few kcal of rounding aside).
      expect(f.total * 3.6, `${f.name}: ${f.total} g of sugar in ${f.kcal} kcal`).toBeLessThanOrEqual(f.kcal + 8)
    }
  })

  it('counts added sugar and juice, never fruit, vegetables or plain milk', () => {
    for (const id of ['apple', 'banana', 'dates', 'raisins', 'carrots', 'beets', 'milk', 'kefir', 'yogurt', 'greekyogurt', 'tomatojuice', 'eggs', 'chicken', 'whiterice', 'oatmeal']) expect(by(id).sugar, id).toBe(0)
    const dressed = ['caesarsalad', 'potatosalad', 'coleslaw', 'friedeggplant']
    const everyday = FOODS.filter((f) => !f.brand && !isProduct(f))
    for (const f of everyday.filter((x) => x.group === 'vegetable' && !dressed.includes(x.id))) expect(f.sugar, f.name).toBe(0)
    for (const f of everyday.filter((x) => x.group === 'fruit' && !['driedcranberries', 'cannedpeaches', 'bananachips'].includes(x.id))) expect(f.sugar, f.name).toBe(0)
    for (const id of ['orangejuice', 'applejuice', 'grapejuice', 'honey', 'maplesyrup', 'sugar']) expect(by(id).sugar, id).toBe(by(id).total)
  })

  it('agrees with labels people know', () => {
    const near = (id: string, kcal: number, total: number) => {
      expect(Math.abs(by(id).kcal - kcal), `${id} kcal`).toBeLessThanOrEqual(Math.max(8, kcal * 0.12))
      expect(Math.abs(by(id).total - total), `${id} sugar`).toBeLessThanOrEqual(Math.max(1, total * 0.15))
    }
    near('cola', 139, 35) // 330 ml can
    near('energy', 113, 27) // 250 ml can
    near('chocolatespread', 108, 11.3) // 20 g
    near('chocolatebar', 241, 26) // 50 g
    near('sandwichcookie', 160, 14) // 3 cookies, 34 g
    near('milkchocolate', 134, 14) // 25 g
    near('greekyogurt0', 97, 5.6) // 170 g
    near('icecreambar', 246, 21.3) // 79 g
    near('orangejuice', 112, 22) // 250 ml
    near('eggs', 143, 0.4) // 2 eggs
  })
})

describe('swaps', () => {
  it('exist for every sweet food, and each has at least 40% less', () => {
    for (const f of FOODS) {
      if (f.sugar >= SWEET_G) expect(swapsFor(f, FOOD_BY_ID).length, `${f.name} has ${f.sugar} g and no swap`).toBeGreaterThan(0)
      for (const id of f.swaps ?? []) {
        expect(id).not.toBe(f.id)
        expect(by(id).sugar, `${f.name} → ${by(id).name}`).toBeLessThanOrEqual(f.sugar * 0.6)
      }
      expect(f.swaps?.length ?? 0).toBeLessThanOrEqual(2)
    }
  })

  it('offer water before a diet soda', () => {
    expect(by('cola').swaps).toEqual(['sparkling', 'colazero'])
  })

  it('go by the kind of food when it names none', () => {
    const { swaps: _, ...cola } = by('cola')
    expect(swapsFor(cola, FOOD_BY_ID).map((s) => s.food.id)).toEqual(['sparkling', 'herbaltea'])
    // One you wrote down: what comes in ml is a drink.
    const own: Food = { id: 'own-1', name: 'Lemonade', portion: '1 bottle, 330 ml', kcal: 120, sugar: 28, total: 28, own: true }
    expect(swapsFor(own, FOOD_BY_ID)[0].food.id).toBe('sparkling')
    expect(swapsFor({ ...own, name: 'Fudge', portion: '30 g' }, FOOD_BY_ID)[0].food.id).toBe('berries')
    expect(swapsFor({ ...own, sugar: 1 }, FOOD_BY_ID)).toEqual([])
  })

  it('say how much less, for as many portions', () => {
    expect(swapsFor(by('cola'), FOOD_BY_ID)).toEqual([{ food: by('sparkling'), saves: 34 }, { food: by('colazero'), saves: 34 }])
    expect(swapsFor(by('cola'), FOOD_BY_ID, 2)[0].saves).toBe(69)
    expect(swapsFor(by('apple'), FOOD_BY_ID)).toEqual([])
    expect(swapsFor({ ...by('cola'), swaps: ['gone'] }, FOOD_BY_ID)).toEqual([])
  })
})

describe('search', () => {
  it('finds what people type, in their words', () => {
    expect(names('cola')[0]).toBe('Cola')
    expect(names('coke')[0]).toBe('Cola Zero')
    expect(names('oj')[0]).toBe('Orange Juice')
    expect(names('courgette')[0]).toBe('Zucchini')
    expect(names('nutella')[0]).toBe('Nutella')
    expect(names('crepe')).toContain('Crepe')
    expect(names('Crêpe')).toContain('Crepe')
    expect(names('shepherds')[0]).toBe('Shepherd’s Pie')
    expect(names('chicken cur')[0]).toBe('Chicken Curry')
    expect(names('apple', 1)).toEqual(['Apple'])
    expect(names('neapple')).toContain('Pineapple')
    expect(searchFoods(FOODS, 'zzz')).toEqual([])
    expect(searchFoods(FOODS, '  ')).toEqual([])
    expect(searchFoods(FOODS, '...')).toEqual([])
  })

  it('puts the one with less counted sugar first among equals', () => {
    const yogurts = searchFoods(FOODS, 'yogurt').map((f) => f.name)
    expect(yogurts.indexOf('Plain Yogurt')).toBeLessThan(yogurts.indexOf('Fruit Yogurt'))
    expect(yogurts.indexOf('Greek Yogurt')).toBeLessThan(yogurts.indexOf('Frozen Yogurt'))
  })

  it('puts your usuals above those', () => {
    expect(searchFoods(FOODS, 'yogurt', new Set(['fruityogurt']))[0].name).toBe('Fruit Yogurt')
  })

  it('finds a chain by its name or nickname, and what it serves', () => {
    expect(names('big mac')[0]).toBe('McDonald’s Big Mac')
    expect(names('mcdonalds big mac')[0]).toBe('McDonald’s Big Mac')
    expect(names('five guys', 20).every((n) => n.startsWith('Five Guys'))).toBe(true)
    expect(names('kfc', FOUND_MAX).length).toBe(FOUND_MAX)
  })

  it('knows the words people use here', () => {
    expect(names('placinta', 10).some((n) => n.startsWith('Plăcint') || n.includes('Placinta'))).toBe(true)
    expect(names('молоко', 10)).toContain('Whole Milk')
    expect(names('mar')[0]).toBe('Apple')
    expect(names('ton')[0]).toBe('Canned Tuna')
    expect(names('курица')[0]).toBe('Chicken Breast')
    expect(names('bucuria', 20).every((n) => n.startsWith('Bucuria'))).toBe(true)
    expect(names('jlc chefir')[0]).toBe('JLC Chefir 2.5%')
  })

  it('puts everyday foods first, then restaurants, then the supermarket', () => {
    const kinds = searchFoods(FOODS, 'burger').map((f) => (isProduct(f) ? 3 : f.brand ? 2 : 1))
    expect(new Set(kinds).size).toBeGreaterThan(1)
    expect(kinds).toEqual([...kinds].sort())
    const milk = searchFoods(FOODS, 'milk')
    expect(isProduct(milk[0])).toBe(false)
  })

  it('stops at the most a list should show', () => {
    expect(searchFoods(FOODS, 'c').length).toBe(FOUND_MAX)
    expect(searchFoods(FOODS, 'c', new Set(), 5).length).toBe(5)
  })

  it('finds your own foods too', () => {
    const own: Food = { id: `${OWN_PREFIX}x1`, name: 'Mom’s Borscht', portion: '1 bowl', kcal: 200, sugar: 2, total: 9, own: true }
    expect(searchFoods([own, ...FOODS], 'moms')[0]).toBe(own)
    expect(foodsById([own], FOODS).get('own-x1')).toBe(own)
  })
})

describe('ideas', () => {
  it('have no sugar that counts, at any hour', () => {
    for (const list of Object.values(IDEAS)) {
      expect(new Set(list).size).toBe(list.length)
      for (const id of list) expect(by(id).sugar, id).toBeLessThan(2)
    }
    for (let h = 0; h < 24; h++) expect(ideasAt(h).length).toBeGreaterThanOrEqual(5)
    expect(ideasAt(8)).toBe(IDEAS.morning)
    expect(ideasAt(13)).toBe(IDEAS.midday)
    expect(ideasAt(2)).toBe(IDEAS.late)
  })
})

describe('logging an amount', () => {
  it('rounds once, for what was eaten', () => {
    const bread = { ...by('whitebread'), kcal: 80, sugar: 1.3, total: 1.6 }
    expect(eatenOf(bread, 1)).toMatchObject({ kcal: 80, sugar: 1, total: 2, qty: 1 })
    expect(eatenOf(bread, 2)).toMatchObject({ kcal: 160, sugar: 3, total: 3 })
    expect(eatenOf(by('cola'), 0.5)).toMatchObject({ food: 'cola', name: 'Cola', sugar: 17 })
  })

  it('keeps the brand in the name of what you had', () => {
    expect(fullName(by('mcdbigmac'))).toBe('McDonald’s Big Mac')
    expect(eatenOf(by('mcdbigmac'), 1).name).toBe('McDonald’s Big Mac')
    expect(fullName({ name: 'Coca-Cola Zero', brand: 'Coca-Cola' })).toBe('Coca-Cola Zero')
  })

  it('gives one portion back from a logged food', () => {
    const e = { ...eatenOf(by('cola'), 2), key: 'k', at: '12:00' }
    expect(foodOf(e)).toMatchObject({ id: 'cola', name: 'Cola', sugar: 34.5 })
  })
})

describe('sugar facts', () => {
  it('match the food list', () => {
    for (const fact of SUGAR_FACTS) {
      for (const c of fact.claims ?? []) {
        const f = by(c.food)
        if (c.grams !== undefined) expect(Math.abs(Math.round(f.sugar) - c.grams), `${fact.text} (${f.name}: ${f.sugar} g)`).toBeLessThanOrEqual(c.grams === 0 ? 0 : 1)
        if (c.cubes !== undefined) expect(Math.abs(f.sugar / CUBE_G - c.cubes), `${fact.text} (${f.name}: ${f.sugar} g)`).toBeLessThanOrEqual(0.5)
        if (c.share !== undefined) expect(Math.abs((c.all ? f.total : f.sugar) / grams(f) - c.share), `${fact.text} (${f.name})`).toBeLessThanOrEqual(0.05)
      }
      // Every number of grams a sentence names is claimed.
      for (const [, g] of fact.text.matchAll(/(\d+) g\b/g)) {
        if (g === '50' || g === '25') continue
        expect(fact.claims?.some((c) => c.grams === Number(g)), `${fact.text}: ${g} g`).toBe(true)
      }
    }
  })

  it('are short, and none repeats within a month', () => {
    expect(SUGAR_FACTS.length).toBeGreaterThanOrEqual(31)
    expect(new Set(SUGAR_FACTS.map((f) => f.text)).size).toBe(SUGAR_FACTS.length)
    for (const f of SUGAR_FACTS) expect(f.text.length, f.text).toBeLessThanOrEqual(112)
    expect(factFor('2026-12-24')).toBe(factFor('2026-12-24'))
    expect(factFor('2026-12-24')).not.toBe(factFor('2026-12-25'))
    expect(factFor('1969-01-01')).toBeTruthy()
  })
})
