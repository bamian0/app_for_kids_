// Ready-made workouts and the numbers a new exercise starts with, so the first one takes a tap and not a form. Pure.
import type { Numbers } from './health.ts'

const STRENGTH = /\b(lunges?|farmers?|press|curls?|squats?|raises?|row|climbers?)\b/i
const EASY = /\b(stretch\w*|yoga|pilates|mobility|warm|cool|foam)\b/i
const TIMED =
  /\b(runs?|running|jog\w*|sprints?|bik(e|ing)|cycl\w*|spin\w*|swim\w*|rower|rowing|walks?|walking|hik\w*|treadmill|elliptical|stairs?|stairmaster|cardio|rope|boxing|danc\w*|climbing|bouldering|football|soccer|basketball|volleyball|tennis|padel|ski\w*|skat\w*)\b/i
const HELD = /\b(plank|hold|hang|wall sit)\b/i

/** A run starts as 30 minutes, a plank as three holds, anything else as 3 × 10. */
export function startNumbers(name: string): Numbers {
  if (EASY.test(name)) return { min: 10 }
  if (HELD.test(name)) return { sets: 3, min: 1 }
  if (TIMED.test(name) && !STRENGTH.test(name)) return { min: 30 }
  return { sets: 3, reps: 10 }
}

export interface Starter {
  name: string
  exercises: (Numbers & { name: string })[]
}

export const STARTERS: readonly Starter[] = [
  {
    name: 'Push Day',
    exercises: [
      { name: 'Bench Press', sets: 3, reps: 8 },
      { name: 'Overhead Press', sets: 3, reps: 10 },
      { name: 'Dips', sets: 3, reps: 10 },
      { name: 'Lateral Raise', sets: 3, reps: 12 },
      { name: 'Triceps Pushdown', sets: 3, reps: 12 },
    ],
  },
  {
    name: 'Pull Day',
    exercises: [
      { name: 'Deadlift', sets: 3, reps: 5 },
      { name: 'Pull-Ups', sets: 3, reps: 8 },
      { name: 'Barbell Row', sets: 3, reps: 10 },
      { name: 'Face Pull', sets: 3, reps: 15 },
      { name: 'Biceps Curl', sets: 3, reps: 12 },
    ],
  },
  {
    name: 'Leg Day',
    exercises: [
      { name: 'Squat', sets: 3, reps: 8 },
      { name: 'Romanian Deadlift', sets: 3, reps: 10 },
      { name: 'Lunges', sets: 3, reps: 12 },
      { name: 'Leg Curl', sets: 3, reps: 12 },
      { name: 'Calf Raise', sets: 3, reps: 15 },
    ],
  },
  {
    name: 'Full Body',
    exercises: [
      { name: 'Squat', sets: 3, reps: 8 },
      { name: 'Push-Ups', sets: 3, reps: 12 },
      { name: 'Barbell Row', sets: 3, reps: 10 },
      { name: 'Lunges', sets: 3, reps: 12 },
      { name: 'Plank', sets: 3, min: 1 },
    ],
  },
  { name: 'Run', exercises: [{ name: 'Easy Run', min: 30 }, { name: 'Stretching', min: 10 }] },
]

/** One tap in the editor. */
export const EXERCISE_IDEAS: readonly string[] = ['Bench Press', 'Squat', 'Deadlift', 'Pull-Ups', 'Push-Ups', 'Plank', 'Lunges', 'Overhead Press', 'Run', 'Bike', 'Swim', 'Stretching']
