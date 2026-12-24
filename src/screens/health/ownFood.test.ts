import { describe, expect, it } from 'vitest'
import { emptyForm, foodFrom, formOf } from './ownFood.ts'
import type { FoodForm } from './ownFood.ts'

const form = (patch: Partial<FoodForm>): FoodForm => ({ ...emptyForm('Protein Bar'), ...patch })

describe('your own food, from its label', () => {
  it('takes one portion as it is written', () => {
    expect(foodFrom(form({ portion: '1 bar', kcal: '210', sugar: '2,5' })).food).toEqual({ name: 'Protein Bar', portion: '1 bar', kcal: 210, sugar: 2.5, total: 2.5 })
    expect(foodFrom(form({ kcal: '210', sugar: '12', natural: true })).food).toMatchObject({ sugar: 0, total: 12 })
    expect(foodFrom(form({})).food).toMatchObject({ kcal: 0, sugar: 0 })
  })

  it('works out a portion from the numbers for 100 g', () => {
    expect(foodFrom(form({ per: '100', portion: '40 g', kcal: '450', sugar: '30' })).food).toEqual({ name: 'Protein Bar', portion: '40 g', kcal: 180, sugar: 12, total: 12 })
    expect(foodFrom(form({ per: '100', portion: '330ml', kcal: '42', sugar: '10,6' })).food).toMatchObject({ portion: '330 ml', kcal: 139, sugar: 35 })
    expect(foodFrom(form({ per: '100', portion: '62.5', kcal: '400' })).food).toMatchObject({ portion: '62.5 g', kcal: 250 })
  })

  it('catches the kJ number and anything that can’t be', () => {
    const problem = (patch: Partial<FoodForm>) => foodFrom(form(patch)).problem
    expect(problem({ per: '100', portion: '40 g', kcal: '1883' })).toMatch(/kJ/)
    expect(problem({ per: '100', portion: '40 g', sugar: '120' })).toMatch(/100 g/)
    expect(problem({ per: '100', portion: 'one', kcal: '100' })).toMatch(/weight/)
    expect(problem({ kcal: '12x' })).toMatch(/Numbers/)
    expect(problem({ kcal: '6000' })).toMatch(/too much/)
  })

  it('waits quietly for what isn’t filled in yet', () => {
    expect(foodFrom(form({ name: ' ', kcal: '100' }))).toEqual({ food: null, problem: null })
    expect(foodFrom(form({ per: '100', kcal: '100' }))).toEqual({ food: null, problem: null })
  })

  it('opens a saved one as it was', () => {
    const food = { id: 'own-1', name: 'Kefir', portion: '1 glass', kcal: 120, sugar: 0, total: 11.5, own: true }
    expect(foodFrom(formOf(food)).food).toEqual({ name: 'Kefir', portion: '1 glass', kcal: 120, sugar: 0, total: 11.5 })
  })
})
