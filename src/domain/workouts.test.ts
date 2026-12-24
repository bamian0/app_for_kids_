import { describe, expect, it } from 'vitest'
import { MAX_EXERCISES } from './health.ts'
import { NAME_MAX, WORKOUT_NAME_MAX } from './healthDecode.ts'
import { EXERCISE_IDEAS, STARTERS, startNumbers } from './workouts.ts'

describe('ready-made workouts', () => {
  it('starts an exercise with the numbers its name suggests', () => {
    for (const name of ['Run', 'Easy run', 'Bike', 'Cycling', 'Swim', 'Rowing Machine', 'Treadmill', 'Walk', 'Jump Rope']) expect(startNumbers(name), name).toEqual({ min: 30 })
    for (const name of ['Stretching', 'Yoga', 'Warm-Up']) expect(startNumbers(name), name).toEqual({ min: 10 })
    for (const name of ['Plank', 'Side plank', 'Dead Hang']) expect(startNumbers(name), name).toEqual({ sets: 3, min: 1 })
    for (const name of ['Bench Press', 'Barbell Row', 'Walking Lunges', 'Farmers Walk', 'Mountain Climbers', 'Crunches', 'Приседания', '']) expect(startNumbers(name), name).toEqual({ sets: 3, reps: 10 })
  })

  it('fits what a workout may hold', () => {
    for (const s of STARTERS) {
      expect(s.name.length).toBeLessThanOrEqual(WORKOUT_NAME_MAX)
      expect(s.exercises.length).toBeLessThanOrEqual(MAX_EXERCISES)
      expect(new Set(s.exercises.map((e) => e.name)).size).toBe(s.exercises.length)
      for (const e of s.exercises) expect(e.name.length).toBeLessThanOrEqual(NAME_MAX)
    }
    expect(new Set(EXERCISE_IDEAS).size).toBe(EXERCISE_IDEAS.length)
  })
})
