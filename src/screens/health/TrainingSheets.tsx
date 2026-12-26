// Training: an exercise's numbers for the day, and your saved workouts (a name and its exercises, typed like a task list).
import { useRef, useState } from 'react'
import { changeWorkout, createWorkout, deleteWorkout, newExerciseId, removeExercise, saveExercise, useWorkouts } from '../../data/api.ts'
import { MAX_EXERCISES, numbersOf } from '../../domain/health.ts'
import type { Exercise, HealthDay, Numbers, Workout } from '../../domain/health.ts'
import { EXERCISE_IDEAS, STARTERS, startNumbers } from '../../domain/workouts.ts'
import type { Starter } from '../../domain/workouts.ts'
import { GlassButton, Icon, Row, Screen, Section, SegmentedControl, TextFieldRow, haptic, useAlert, useNav } from '../../ui/index.ts'
import { Loading } from '../components/Bits.tsx'
import { SwipeToDelete } from '../components/SwipeToDelete.tsx'
import { numbersLine, plural, whenDay } from './copy.ts'
import { useDay, useSaving, useToday } from './hooks.ts'
import { StepperRow } from './parts.tsx'

type Kind = 'sets' | 'time'
const kindOf = (n: Numbers): Kind => (n.reps === undefined && (n.min !== undefined || n.km !== undefined) ? 'time' : 'sets')

/** Sets and reps, or time and distance: every number of an exercise. */
function NumbersForm({ value, onChange, header }: { value: Numbers; onChange: (n: Numbers) => void; header?: string }) {
  const [kind, setKind] = useState<Kind>(() => kindOf(value))
  // What the other side had, so a look at it loses nothing.
  const other = useRef<Record<Kind, Numbers>>({ sets: { sets: 3, reps: 10 }, time: { min: 30 } })
  const pick = (next: Kind) => {
    if (next === kind) return
    other.current[kind] = value
    setKind(next)
    onChange(other.current[next])
  }
  const set = (patch: Numbers) => onChange(numbersOf({ ...value, ...patch }))
  return (
    <>
      <div className="h-per">
        <SegmentedControl
          aria-label="What to count"
          options={[
            { value: 'sets', label: 'Sets and Reps' },
            { value: 'time', label: 'Time or Distance' },
          ]}
          value={kind}
          onChange={pick}
        />
      </div>
      {kind === 'sets' ? (
        <Section header={header}>
          <StepperRow title="Sets" value={value.sets ?? 3} onChange={(sets) => set({ sets })} step={1} min={1} max={20} unit="" />
          <StepperRow title="Reps" value={value.reps ?? 10} onChange={(reps) => set({ reps: Math.round(reps) })} step={1} min={1} max={200} unit="" />
          <StepperRow title="Weight" value={value.kg ?? 0} onChange={(kg) => set({ kg: kg || undefined })} step={2.5} min={0} max={500} unit="kg" zero="Body" />
        </Section>
      ) : (
        <Section header={header}>
          <StepperRow title="Time" value={value.min ?? 0} onChange={(min) => set({ min: min || undefined })} step={1} min={0} max={600} unit="min" zero="None" />
          <StepperRow title="Distance" value={value.km ?? 0} onChange={(km) => set({ km: km || undefined })} step={0.5} min={0} max={300} unit="km" zero="None" />
          <StepperRow title="Times" value={value.sets ?? 1} onChange={(sets) => set({ sets: sets > 1 ? sets : undefined })} step={1} min={1} max={20} unit="" />
        </Section>
      )}
    </>
  )
}

/** One exercise of a day: change its numbers, take it out, or add another one. */
export function ExerciseSheet({ day: opened, exercise, saved, close }: { day: HealthDay; exercise: Exercise | null; saved: Workout | undefined; close: () => void }) {
  const today = useToday()
  const { save } = useSaving()
  const day = useDay(opened.date)?.day ?? opened
  const [e, setE] = useState<Exercise>(() => exercise ?? { id: newExerciseId(), name: '', ...startNumbers('') })
  // A new one's numbers follow its name until you touch them.
  const [touched, setTouched] = useState(false)
  const [keep, setKeep] = useState(true)
  const room = !!saved && saved.exercises.length < MAX_EXERCISES

  const rename = (name: string) => setE((x) => (touched ? { ...x, name } : { id: x.id, name, ...startNumbers(name) }))
  const numbers = (n: Numbers) => {
    setTouched(true)
    setE((x) => ({ id: x.id, name: x.name, ...(x.last ? { last: x.last } : {}), ...n }))
  }
  const submit = () => {
    haptic()
    save(saveExercise(day, e))
    if (!exercise && saved && room && keep) save(changeWorkout(saved.id, { name: saved.name, exercises: [...saved.exercises, { ...e, last: undefined }] }))
    close()
  }
  const last = e.last && numbersLine(e.last)
  const ideas = exercise ? [] : EXERCISE_IDEAS.filter((i) => !day.workout?.exercises.some((x) => x.name === i)).slice(0, 8)
  return (
    <Screen
      title={exercise?.name ?? 'New Exercise'}
      titleDisplay="inline"
      leading={<GlassButton icon="xmark" aria-label="Cancel" onClick={close} />}
      trailing={<GlassButton prominent icon="checkmark" aria-label={exercise ? 'Save' : 'Add'} disabled={!e.name.trim()} onClick={submit} />}
    >
      {!exercise && (
        <>
          <Section>
            <TextFieldRow label="Name" labelWidth={72} className="m-field-end" value={e.name} onChange={rename} placeholder="Incline Press" autoCapitalize="words" autoFocus />
          </Section>
          {!e.name.trim() && <Ideas ideas={ideas} onPick={rename} />}
        </>
      )}
      <NumbersForm key={exercise ? 'numbers' : `${kindOf(e)}-${touched}`} value={numbersOf(e)} onChange={numbers} header={last && e.last ? `Last time, ${whenDay(e.last.on, today)}: ${last}` : undefined} />
      {!exercise && saved && (
        <Section footer={room ? undefined : `“${saved.name}” has all ${MAX_EXERCISES} exercises it can hold.`}>
          <Row title={`Keep in ${saved.name}`} toggle={room && keep} onToggle={setKeep} disabled={!room} />
        </Section>
      )}
      {exercise && (
        <Section>
          <Row
            title={day.date === today ? 'Take Out of Today' : 'Take Out of This Day'}
            destructive
            onPress={() => {
              haptic()
              save(removeExercise(day, exercise.id))
              close()
            }}
          />
        </Section>
      )}
    </Screen>
  )
}

function Ideas({ ideas, onPick }: { ideas: readonly string[]; onPick: (name: string) => void }) {
  return (
    <div className="h-chips h-chips--ideas">
      {ideas.map((i) => (
        <button
          key={i}
          type="button"
          data-liquid
          onClick={() => {
            haptic()
            onPick(i)
          }}
        >
          <Icon name="plus" size={14} weight={2.4} />
          {i}
        </button>
      ))}
    </div>
  )
}

/** A saved workout: its name and exercises. At a sheet's root it closes the sheet; pushed, it goes back. */
export function WorkoutEditor({ workout, onMade, close }: { workout: Workout | null; onMade?: (w: Workout) => void; close?: () => void }) {
  const nav = useNav()
  const { save, create } = useSaving()
  const { confirm } = useAlert()
  const [name, setName] = useState(workout?.name ?? '')
  const [list, setList] = useState<Exercise[]>(workout?.exercises ?? [])
  const [text, setText] = useState('')
  const full = list.length >= MAX_EXERCISES
  const leave = close ?? (() => nav.pop())

  const withTyped = (typed: string): Exercise[] => {
    const clean = typed.trim()
    return clean && !full ? [...list, { id: newExerciseId(), name: clean, ...startNumbers(clean) }] : list
  }
  const add = (typed: string) => {
    if (!typed.trim() || full) return
    haptic()
    setList(withTyped(typed))
    setText('')
  }
  const startFrom = (s: Starter) => {
    haptic()
    if (!name.trim()) setName(s.name)
    setList(s.exercises.map((e) => ({ ...e, id: newExerciseId() })))
  }
  const edit = (e: Exercise) => nav.push(<ExerciseEditor exercise={e} onDone={(next) => setList((l) => l.map((x) => (x.id === e.id ? next : x)))} />, { title: 'Exercise' })

  // What is still in the field counts too: Save is a tap away from typing it.
  const exercises = withTyped(text)
  const ready = name.trim() !== '' && exercises.length > 0
  const submit = () => {
    haptic()
    if (workout) save(changeWorkout(workout.id, { name, exercises }))
    else {
      const made = create(() => createWorkout({ name, exercises }))
      if (!made) return
      onMade?.(made)
    }
    leave()
  }
  const remove = async () => {
    if (!workout || !(await confirm({ title: `Delete “${workout.name}”?`, message: 'Days you did it on keep it.', confirmLabel: 'Delete', destructive: true }))) return
    save(deleteWorkout(workout.id))
    leave()
  }
  const ideas = EXERCISE_IDEAS.filter((i) => !list.some((e) => e.name === i)).slice(0, 7)
  return (
    <Screen
      title={workout ? 'Edit Workout' : 'New Workout'}
      titleDisplay="inline"
      leading={close && <GlassButton icon="xmark" aria-label="Cancel" onClick={close} />}
      trailing={<GlassButton prominent icon="checkmark" aria-label="Save" disabled={!ready} onClick={submit} />}
    >
      <Section>
        <TextFieldRow label="Name" labelWidth={72} className="m-field-end" value={name} onChange={setName} placeholder="Upper Body" autoCapitalize="words" autoFocus={!workout} />
      </Section>
      <Section header="Exercises" footer={workout ? 'Changes count from the next time you start it. Today keeps what it has.' : 'Next time, one tap brings the whole list back, with your last numbers.'}>
        {list.map((e, i) => (
          <SwipeToDelete key={e.id} onDelete={() => setList((l) => l.filter((x) => x.id !== e.id))}>
            <Row title={e.name} leading={<span className="s-task__index t-tabular">{i + 1}</span>} subtitle={numbersLine(e) || undefined} chevron onPress={() => edit(e)} />
          </SwipeToDelete>
        ))}
        {!full && (
          <TextFieldRow
            value={text}
            onChange={setText}
            placeholder="Add an exercise"
            aria-label="Add an exercise"
            autoCapitalize="words"
            enterKeyHint="next"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) add(text)
            }}
          />
        )}
      </Section>
      {!full && <Ideas ideas={ideas} onPick={add} />}
      {!workout && list.length === 0 && (
        <Section header="Or Start From">
          {STARTERS.map((s) => (
            <Row key={s.name} title={s.name} subtitle={s.exercises.map((e) => e.name).join(', ')} chevron onPress={() => startFrom(s)} />
          ))}
        </Section>
      )}
      {workout && (
        <Section>
          <Row title="Delete Workout" destructive onPress={() => void remove()} />
        </Section>
      )}
    </Screen>
  )
}

function ExerciseEditor({ exercise, onDone }: { exercise: Exercise; onDone: (e: Exercise) => void }) {
  const nav = useNav()
  const [e, setE] = useState(exercise)
  return (
    <Screen
      title="Exercise"
      titleDisplay="inline"
      trailing={
        <GlassButton
          prominent
          icon="checkmark"
          aria-label="Done"
          disabled={!e.name.trim()}
          onClick={() => {
            haptic()
            onDone(e)
            nav.pop()
          }}
        />
      }
    >
      <Section>
        <TextFieldRow label="Name" labelWidth={72} className="m-field-end" value={e.name} onChange={(name) => setE((x) => ({ ...x, name }))} autoCapitalize="words" />
      </Section>
      <NumbersForm value={numbersOf(e)} onChange={(n) => setE((x) => ({ id: x.id, name: x.name, ...(x.on ? { on: x.on } : {}), ...n }))} />
    </Screen>
  )
}

/** All your saved workouts. */
export function WorkoutsSheet({ close }: { close?: () => void }) {
  const nav = useNav()
  const workouts = useWorkouts().data
  return (
    <Screen title="Your Workouts" titleDisplay="inline" leading={close && <GlassButton icon="xmark" aria-label="Close" onClick={close} />}>
      {workouts === undefined ? (
        <Loading />
      ) : (
        <Section>
          {workouts.map((w) => (
            <Row key={w.id} title={w.name} subtitle={plural(w.exercises.length, 'exercise')} chevron onPress={() => nav.push(<WorkoutEditor workout={w} />, { title: 'Edit Workout' })} />
          ))}
          <Row title="New Workout" action leading={<Icon name="plus" size={20} weight={2.2} />} onPress={() => nav.push(<WorkoutEditor workout={null} />, { title: 'New Workout' })} />
        </Section>
      )}
    </Screen>
  )
}
