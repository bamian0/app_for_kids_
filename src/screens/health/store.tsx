// Preview only: everything in memory, on a made-up Thursday. The real tab reads and writes your own private docs.
import { createContext, useContext, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { foodById } from './foods.ts'
import type { Food } from './foods.ts'

export interface Eaten {
  key: string
  food: Food
  qty: number
  at: string
}

export interface Exercise {
  id: string
  name: string
  sets?: number
  reps?: number
  weight?: number
  minutes?: number
  km?: number
  last?: string
}

export interface Workout {
  name: string
  exercises: Exercise[]
  done: Record<string, boolean>
}

export interface Day {
  id: string
  letter: string
  name: string
  date: string
  water: number
  eaten: Eaten[]
  workout: Workout | null
  rest?: boolean
  future?: boolean
}

export interface Routine {
  id: string
  name: string
  exercises: Exercise[]
}

export interface Aim {
  id: string
  name: string
  unit: string
  from: number
  now: number
  target: number
  note: string
  log: { date: string; value: number; note: string }[]
}

/** A task in a space that a target here may tick (the owner's choice, task by task). */
export interface Linked {
  id: string
  title: string
  where: string
  on: boolean
}

export interface Targets {
  water: number
  glass: number
  sugar: number
  kcal: number
  train: number
  showKcal: boolean
}

const eat = (id: string, at: string, qty = 1): Eaten => ({ key: `${id}-${at}`, food: foodById(id), qty, at })

const PUSH: Exercise[] = [
  { id: 'bench', name: 'Bench Press', sets: 4, reps: 8, weight: 80, last: '4 × 8 · 77.5 kg on Dec 10' },
  { id: 'ohp', name: 'Overhead Press', sets: 3, reps: 10, weight: 40, last: '3 × 10 · 40 kg on Dec 10' },
  { id: 'dips', name: 'Dips', sets: 3, reps: 12, last: '3 × 10 on Dec 10' },
  { id: 'lateral', name: 'Lateral Raise', sets: 3, reps: 15, weight: 10, last: '3 × 15 · 8 kg on Dec 10' },
  { id: 'rower', name: 'Rowing Machine', minutes: 12, km: 2.5, last: '10 min · 2.1 km on Dec 10' },
]
const PULL: Exercise[] = [
  { id: 'deadlift', name: 'Deadlift', sets: 3, reps: 5, weight: 120, last: '3 × 5 · 115 kg on Dec 8' },
  { id: 'pullups', name: 'Pull-Ups', sets: 4, reps: 8, last: '4 × 7 on Dec 8' },
  { id: 'row', name: 'Barbell Row', sets: 4, reps: 10, weight: 60, last: '4 × 10 · 60 kg on Dec 8' },
  { id: 'curl', name: 'Biceps Curl', sets: 3, reps: 12, weight: 14, last: '3 × 12 · 12 kg on Dec 8' },
]
const LEGS: Exercise[] = [
  { id: 'squat', name: 'Squat', sets: 4, reps: 6, weight: 100, last: '4 × 6 · 97.5 kg on Dec 12' },
  { id: 'rdl', name: 'Romanian Deadlift', sets: 3, reps: 10, weight: 80, last: '3 × 10 · 75 kg on Dec 12' },
  { id: 'lunge', name: 'Lunges', sets: 3, reps: 12, weight: 20, last: '3 × 12 · 20 kg on Dec 12' },
]
const RUN: Exercise[] = [{ id: 'run', name: 'Easy Run', km: 5, minutes: 28, last: '5 km · 29 min on Dec 13' }]

export const ROUTINES: Routine[] = [
  { id: 'push', name: 'Push Day', exercises: PUSH },
  { id: 'pull', name: 'Pull Day', exercises: PULL },
  { id: 'legs', name: 'Legs', exercises: LEGS },
  { id: 'run', name: 'Run', exercises: RUN },
]

const allDone = (r: Routine): Workout => ({ name: r.name, exercises: r.exercises, done: Object.fromEntries(r.exercises.map((e) => [e.id, true])) })

const DAYS: Day[] = [
  { id: 'mon', letter: 'M', name: 'Monday', date: 'December 14', water: 2500, eaten: [eat('oats', '8:10'), eat('yogurt', '8:10'), eat('chicken', '13:20', 1.5), eat('rice', '13:20'), eat('gyro', '19:40'), eat('avocado', '19:40'), eat('almonds', '22:00', 2), eat('lentils', '19:45')], workout: allDone(ROUTINES[0]) },
  { id: 'tue', letter: 'T', name: 'Tuesday', date: 'December 15', water: 2000, eaten: [eat('croissant', '9:05'), eat('cappuccino', '9:05'), eat('pizza', '14:00', 2), eat('juice', '14:00'), eat('icecream', '21:10')], workout: null, rest: true },
  { id: 'wed', letter: 'W', name: 'Wednesday', date: 'December 16', water: 2500, eaten: [eat('eggs', '8:30'), eat('bread', '8:30', 2), eat('hummus', '8:30'), eat('chicken', '13:00', 2), eat('rice', '13:00', 1.5), eat('banana', '17:00'), eat('whey', '18:30', 2), eat('gyro', '20:00')], workout: allDone(ROUTINES[1]) },
  {
    id: 'thu', letter: 'T', name: 'Thursday', date: 'December 17', water: 1250,
    eaten: [eat('cappuccino', '8:40'), eat('eggs', '9:10'), eat('bread', '9:10', 2), eat('chicken', '13:05'), eat('rice', '13:05'), eat('honey', '15:30')],
    workout: { name: 'Push Day', exercises: PUSH, done: { bench: true, ohp: true } },
  },
  { id: 'fri', letter: 'F', name: 'Friday', date: 'December 18', water: 0, eaten: [], workout: null, future: true },
  { id: 'sat', letter: 'S', name: 'Saturday', date: 'December 19', water: 0, eaten: [], workout: null, future: true },
  { id: 'sun', letter: 'S', name: 'Sunday', date: 'December 20', water: 0, eaten: [], workout: null, future: true },
]

export const TODAY = 'thu'

const AIMS: Aim[] = [
  {
    id: 'bench', name: 'Bench Press', unit: 'kg', from: 60, now: 80, target: 100, note: 'Up 7.5 kg since October',
    log: [
      { date: 'December 17', value: 80, note: '4 × 8' },
      { date: 'December 10', value: 77.5, note: '4 × 8' },
      { date: 'November 26', value: 75, note: '4 × 7' },
      { date: 'October 8', value: 72.5, note: '3 × 8' },
    ],
  },
  {
    id: 'run', name: 'Run Without Stopping', unit: 'km', from: 2, now: 7.5, target: 10, note: 'Up 2.5 km since October',
    log: [
      { date: 'December 13', value: 7.5, note: '44 min' },
      { date: 'November 22', value: 6, note: '37 min' },
      { date: 'October 11', value: 5, note: '32 min' },
    ],
  },
]

function useStore() {
  const [days, setDays] = useState(DAYS)
  const [selected, select] = useState(TODAY)
  const [targets, setTargets] = useState<Targets>({ water: 2500, glass: 250, sugar: 25, kcal: 2200, train: 4, showKcal: true })
  const [routines, setRoutines] = useState(ROUTINES)
  const [aims, setAims] = useState(AIMS)
  const [linked, setLinked] = useState<Linked[]>([
    { id: 'gym', title: 'Gym', where: 'Morning Crew · 4 times a week', on: true },
    { id: 'water', title: 'Drink 2.5 L of water', where: 'Morning Crew · every day', on: false },
    { id: 'sugar', title: 'Under 25 g of sugar', where: 'Morning Crew · every day', on: false },
  ])
  const [usuals, setUsuals] = useState<Food[]>(['cappuccino', 'eggs', 'chicken', 'banana', 'yogurt', 'cola'].map(foodById))
  const day = days.find((d) => d.id === selected)!
  const change = (patch: (d: Day) => Partial<Day>) => setDays((all) => all.map((d) => (d.id === selected ? { ...d, ...patch(d) } : d)))
  return useMemo(
    () => ({
      days,
      day,
      selected,
      select,
      targets,
      setTargets: (p: Partial<Targets>) => setTargets((t) => ({ ...t, ...p })),
      routines,
      usuals,
      aims,
      saveAim: (a: Aim) => setAims((all) => (all.some((x) => x.id === a.id) ? all.map((x) => (x.id === a.id ? a : x)) : [...all, a])),
      removeAim: (id: string) => setAims((all) => all.filter((x) => x.id !== id)),
      linked,
      link: (id: string, on: boolean) => setLinked((all) => all.map((l) => (l.id === id ? { ...l, on } : l))),
      drink: (glasses: number) => change((d) => ({ water: Math.max(0, d.water + glasses * targets.glass) })),
      eat: (food: Food, qty = 1) => {
        const now = new Date()
        const at = `${now.getHours()}:${String(now.getMinutes()).padStart(2, '0')}`
        change((d) => ({ eaten: [...d.eaten, { key: `${food.id}-${now.getTime()}`, food, qty, at }] }))
        setUsuals((u) => [food, ...u.filter((f) => f.id !== food.id)].slice(0, 8))
      },
      uneat: (key: string) => change((d) => ({ eaten: d.eaten.filter((e) => e.key !== key) })),
      train: (routine: Routine | null) => change(() => (routine ? { workout: { name: routine.name, exercises: routine.exercises, done: {} }, rest: false } : { workout: null, rest: false })),
      rest: () => change(() => ({ workout: null, rest: true })),
      tick: (id: string, on: boolean) => change((d) => (d.workout ? { workout: { ...d.workout, done: { ...d.workout.done, [id]: on } } } : {})),
      setExercise: (ex: Exercise) =>
        change((d) =>
          d.workout
            ? { workout: { ...d.workout, exercises: d.workout.exercises.some((e) => e.id === ex.id) ? d.workout.exercises.map((e) => (e.id === ex.id ? ex : e)) : [...d.workout.exercises, ex] } }
            : {},
        ),
      addRoutine: (r: Routine) => setRoutines((all) => [...all, r]),
    }),
    [days, day, selected, targets, routines, usuals, aims, linked],
  )
}

export type HealthStore = ReturnType<typeof useStore>
const Context = createContext<HealthStore | null>(null)

export function PreviewStore({ children }: { children: ReactNode }) {
  return <Context.Provider value={useStore()}>{children}</Context.Provider>
}

export function useHealth(): HealthStore {
  const store = useContext(Context)
  if (!store) throw new Error('useHealth() needs a store')
  return store
}

// ---------- Sums ----------

export const kcalOf = (d: Day) => d.eaten.reduce((sum, e) => sum + e.food.kcal * e.qty, 0)
/** Sugar that counts toward the limit: not the sugar inside whole fruit, vegetables or milk. */
export const sugarOf = (d: Day) => d.eaten.reduce((sum, e) => sum + (e.food.natural ? 0 : e.food.sugar * e.qty), 0)
export const trained = (d: Day) => !!d.workout && d.workout.exercises.some((e) => d.workout!.done[e.id])

/** How full a day's ring is: each target gives an equal share. */
export function dayValue(d: Day, t: Targets): number | null {
  if (d.future || (d.water === 0 && d.eaten.length === 0 && !d.workout && !d.rest)) return null
  const parts = [Math.min(1, d.water / t.water), d.eaten.length > 0 && sugarOf(d) <= t.sugar ? 1 : 0]
  parts.push(d.rest ? 1 : d.workout ? d.workout.exercises.filter((e) => d.workout!.done[e.id]).length / d.workout.exercises.length : 0)
  if (t.showKcal) parts.push(kcalOf(d) > t.kcal * 1.05 ? 0.5 : Math.min(1, kcalOf(d) / (t.kcal * 0.8)))
  return (100 * parts.reduce((a, b) => a + b, 0)) / parts.length
}

export const num = (n: number): string => (Number.isInteger(n) ? n.toLocaleString('en-US') : n.toLocaleString('en-US', { maximumFractionDigits: 2 }))
export const litres = (ml: number): string => num(ml / 1000)

export function exerciseLine(e: Exercise): string {
  const parts: string[] = []
  if (e.sets && e.reps) parts.push(`${e.sets} × ${e.reps}`)
  if (e.weight) parts.push(`${num(e.weight)} kg`)
  if (e.km) parts.push(`${num(e.km)} km`)
  if (e.minutes) parts.push(`${num(e.minutes)} min`)
  return parts.join(' · ')
}
