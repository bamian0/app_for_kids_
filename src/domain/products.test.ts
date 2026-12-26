import { describe, expect, it } from 'vitest'
import { fullName } from './foods.ts'
import { accentsOf, barcode, productQuery, readProduct, validBarcode } from './products.ts'

// As Open Food Facts answers, cut down to what's read. The first ones are real.
const LATTI = { code: '4841259001280', product_name_ro: 'Iaurt cu căpșuni', brands: ['xx:Latti'], nutriments: { 'energy-kcal_100g': 77, 'energy-kj_100g': 322.8, sugars_100g: 12 }, countries: ['en:moldova'] }
const NUTELLA = {
  code: '80177173', product_name: 'Nutella', brands: ['xx:Ferrero'], quantity: '15.0 g', categories: ['en:breakfasts', 'en:spreads', 'en:sweet-spreads', 'en:hazelnut-spreads', 'en:chocolate-spreads'],
  ingredients_tags: ['en:sugar', 'en:added-sugar', 'en:palm-oil', 'en:hazelnut'], nutriments: { 'energy-kcal_100g': 539, carbohydrates_100g: 57.5, sugars_100g: 56.3, proteins_100g: 6.3, fat_100g: 30.9 }, countries: ['en:france', 'en:romania'],
}
const COKE = {
  code: '5449000000996', product_name: 'Coca-Cola Original', brands: ['xx:COCA-COLA SERVICES SA/NV'], quantity: '330 ml', categories: ['en:beverages', 'en:carbonated-drinks', 'en:sodas', 'en:colas'],
  ingredients_tags: ['en:carbonated-water', 'en:sugar', 'en:added-sugar'], nutriments: { 'energy-kcal_100g': 44, carbohydrates_100g: 10.9, sugars_100g: 10.9, proteins_100g: 0, fat_100g: 0 }, countries: ['en:germany'],
}
const make = (over: object) => ({ code: '4840000000019', product_name: 'Something', categories: [], nutriments: {}, ...over })
const per100 = (kcal: number, sugars: number) => ({ 'energy-kcal_100g': kcal, sugars_100g: sugars })
const food = (over: object) => readProduct(make(over))!.food!

describe('a product read as a food', () => {
  it('has a portion people eat, with its brand beside its name', () => {
    expect(readProduct(COKE)).toMatchObject({
      code: '5449000000996', name: 'Original', brand: 'Coca-Cola', near: false, size: { amount: 330, unit: 'ml' },
      food: { id: 'off5449000000996', portion: '1 can, 330 ml', group: 'drink', kcal: 145, sugar: 36, total: 36 },
    })
    expect(fullName(readProduct(COKE)!.food!)).toBe('Coca-Cola Original')
    const nutella = readProduct(NUTELLA)!
    expect(nutella).toMatchObject({ name: 'Nutella', brand: 'Ferrero', near: true })
    expect(nutella.food).toMatchObject({ portion: '1 tablespoon, 20 g', kcal: 108, total: 11.3, sugar: 9.9 })
  })

  it('counts what was put into a yogurt, not the milk’s own', () => {
    const read = readProduct(LATTI)!
    expect(read).toMatchObject({ name: 'Iaurt cu Căpșuni', brand: 'Latti', near: true, total: 12, sugar: 7 })
    expect(read.food).toMatchObject({ portion: '150 g', kcal: 116, total: 18, sugar: 10.5 })
  })

  it('counts nothing in whole food, all of a juice, and all of a dark chocolate', () => {
    expect(food({ product_name: 'Lapte 2.5%', categories: ['en:milks'], nutriments: per100(53, 4.7) })).toMatchObject({ portion: '1 glass, 250 ml', sugar: 0, total: 11.8 })
    expect(food({ product_name: 'Chefir', categories: ['en:kefirs'], nutriments: per100(51, 4) }).sugar).toBe(0)
    expect(food({ product_name: 'Caise uscate', nutriments: per100(240, 53) })).toMatchObject({ group: 'fruit', sugar: 0 })
    expect(food({ product_name: 'Suc de mere', quantity: '1 l', nutriments: per100(46, 11) })).toMatchObject({ portion: '1 glass, 250 ml', sugar: 27.5, total: 27.5 })
    expect(food({ product_name: 'Ciocolată neagră 70%', categories: ['en:dark-chocolates'], quantity: '100 g', nutriments: per100(580, 29) })).toMatchObject({ portion: '25 g', sugar: 7.3, total: 7.3 })
  })

  it('believes the ingredients when they name sugar, and a label that says there’s none', () => {
    const plain = { product_name: 'Кефир', categories: ['en:kefirs'], nutriments: per100(60, 5.5) }
    expect(food(plain).sugar).toBe(0)
    expect(food({ ...plain, ingredients_tags: ['en:milk', 'en:sugar'] }).sugar).toBeGreaterThan(0)
    const apples = { product_name: 'Piure de mere', categories: ['en:apple-compotes'], quantity: '100 g', nutriments: per100(70, 15.5) }
    expect(food(apples).sugar).toBe(5.5)
    expect(food({ ...apples, labels: ['en:no-added-sugar'] }).sugar).toBe(0)
    // Ingredients without sugar prove nothing: people often type in only the first few.
    expect(food({ ...apples, ingredients_tags: ['en:apple'] }).sugar).toBe(5.5)
  })

  it('reads kJ typed in as kcal', () => {
    expect(readProduct(make({ product_name: 'Biscuiți', nutriments: { 'energy-kcal_100g': 1950, 'energy-kj_100g': 1950, sugars_100g: 24 } }))!.kcal).toBe(466.1)
    expect(readProduct(make({ product_name: 'Biscuiți', nutriments: { 'energy-kj_100g': 1950, sugars_100g: 24 } }))!.kcal).toBe(466.1)
  })

  it('has no food when a number is missing or can’t be right, and keeps what there is', () => {
    expect(readProduct(make({ product_name: 'Halva', nutriments: { 'energy-kcal_100g': 520 } }))).toMatchObject({ food: null, kcal: 520, total: null, sugar: null })
    expect(readProduct(make({ product_name: 'Halva' }))).toMatchObject({ food: null, kcal: null, total: null })
    // More sugar than calories for it, more than all the carbohydrates, calories far from what's in it.
    expect(readProduct(make({ product_name: 'Halva', nutriments: per100(40, 45) }))!.food).toBeNull()
    expect(readProduct(make({ product_name: 'Halva', nutriments: { ...per100(520, 45), carbohydrates_100g: 30 } }))!.food).toBeNull()
    expect(readProduct(make({ product_name: 'Halva', nutriments: { ...per100(150, 30), carbohydrates_100g: 40, proteins_100g: 12, fat_100g: 30 } }))!.food).toBeNull()
    expect(readProduct(make({ product_name: 'Halva', nutriments: { 'energy-kcal_100g': 'x', sugars_100g: -4 } }))!.food).toBeNull()
  })

  it('takes a small pack whole, and part of a big one', () => {
    const snack = { product_name: 'Chips cu sare', categories: ['en:crisps'], nutriments: per100(530, 1) }
    expect(food({ ...snack, quantity: '25 g' })).toMatchObject({ portion: '1 bag, 25 g', kcal: 133 })
    expect(food({ ...snack, quantity: '150g' }).portion).toBe('1 handful, 30 g')
    expect(food({ ...snack, quantity: '6 x 22 g' }).portion).toBe('1 bag, 22 g')
    expect(food({ product_name: 'Sprite', quantity: '0,5 L', nutriments: per100(40, 9.8) }).portion).toBe('1 bottle, 500 ml')
    expect(food({ product_name: 'Chefir', quantity: '330 g', nutriments: per100(50, 4) }).portion).toBe('1 bottle, 330 ml')
    expect(food({ product_name: '3in1 Classic', categories: ['en:coffees'], quantity: '17,5 g', nutriments: per100(430, 62) })).toMatchObject({ portion: '1 sachet, 18 g', sugar: 11.2 })
  })

  it('cleans up the name', () => {
    const name = (product_name: string, brands?: string) => readProduct(make({ product_name, ...(brands && { brands }) }))!
    expect(name('IAURT GRECESC OLYMPUS 10% 150 GRAME', 'olympus')).toMatchObject({ name: 'Iaurt Grecesc 10%', brand: 'Olympus' })
    expect(name('Pufuleți dulci 50g', 'Fabricat în Republica Moldova').brand).toBeUndefined()
    expect(name('Ciocolata &quot;Meteorit&quot; 100 г', 'xx:bucuria').name).toBe('Ciocolata ”Meteorit”')
    expect(name('Coca-Cola', 'Coca-Cola')).toMatchObject({ name: 'Coca-Cola' })
    expect(name('Coca-Cola', 'Coca-Cola').brand).toBeUndefined()
    expect(name('Kinder Bueno', 'Ferrero, Kinder').brand).toBe('Kinder')
    expect(name('a'.repeat(90)).name.length).toBeLessThanOrEqual(40)
    // Romanian first, and Latin letters before others; the other names still find it.
    const both = readProduct(make({ product_name: 'Сырок глазированный', product_name_ro: 'Brânzică glazurată', nutriments: per100(380, 30) }))!
    expect(both.name).toBe('Brânzică Glazurată')
    expect(both.food!.words).toContain('Сырок')
  })

  it('is nothing without a barcode, and has no food without a name', () => {
    for (const raw of [null, 'x', {}, { code: 'abc', product_name: 'X' }, { code: '12' }]) expect(readProduct(raw)).toBeNull()
    expect(readProduct({ code: '4840000000019', nutriments: per100(100, 1) })).toMatchObject({ name: '', food: null })
  })

  it('fits what a logged food may be', () => {
    for (const quantity of ['1 g', '5000 kg', '0 ml', 'две штуки', '330 ml']) {
      const f = food({ product_name: 'Ă'.repeat(80), brands: 'B'.repeat(80), quantity, nutriments: per100(500, 50) })
      expect(f.portion.length).toBeLessThanOrEqual(40)
      expect(`${f.brand} ${f.name}`.length).toBeLessThanOrEqual(70)
      expect(f.kcal).toBeLessThanOrEqual(5000)
    }
  })
})

describe('barcodes', () => {
  it('are checked by their last digit', () => {
    for (const ok of ['5449000000996', '80177173', '4841259001280', '036000291452']) expect(validBarcode(ok), ok).toBe(true)
    for (const wrong of ['5449000000995', '5449000000969', '80177174', '123', '', 'abcdefgh', '54490000009961']) expect(validBarcode(wrong), wrong).toBe(false)
  })

  it('are read as digits', () => {
    expect(barcode(' 5449000 000996 ')).toBe('5449000000996')
    // An American one is the same number with a zero in front.
    expect(barcode('036000291452')).toBe('0036000291452')
    expect(barcode('0036000291452')).toBe('0036000291452')
    expect(barcode('04841259001280')).toBe('4841259001280')
    expect(barcode('123')).toBeNull()
    expect(barcode(5449000000996)).toBeNull()
  })
})

describe('a question to Open Food Facts', () => {
  const accents = accentsOf([{ id: 'x', name: 'Iaurt cu Căpșuni', portion: '1', kcal: 0, sugar: 0, total: 0 }, { id: 'y', name: 'Brânză', portion: '1', kcal: 0, sugar: 0, total: 0 }])

  it('takes every word as a name or a brand, however its accents are typed', () => {
    expect(productQuery('Căpșuni', accents, false)).toBe('(căpșuni OR capsuni OR brands:(*capsuni* OR *Capsuni* OR *CAPSUNI*))')
    expect(productQuery('capsuni', accents, false)).toBe('(capsuni OR căpșuni OR brands:(*capsuni* OR *Capsuni* OR *CAPSUNI*))')
    expect(productQuery('jlc lapte', accents, true)).toBe('(jlc OR brands:(*jlc* OR *Jlc* OR *JLC*)) AND (lapte OR brands:(*lapte* OR *Lapte* OR *LAPTE*)) AND countries:("en:moldova" OR "en:romania")')
  })

  it('can’t be changed by what is typed', () => {
    expect(productQuery('") OR brands:* (', accents, false)).toBe('(or OR brands:(*or* OR *Or* OR *OR*)) AND (brands OR brands:(*brands* OR *Brands* OR *BRANDS*))')
    expect(productQuery('*** ~ ^', accents, false)).toBeNull()
    expect(productQuery('a', accents, false)).toBeNull()
    expect(productQuery('unu doi trei patru cinci sase sapte opt', accents, false)!.split(' AND ')).toHaveLength(6)
  })
})
