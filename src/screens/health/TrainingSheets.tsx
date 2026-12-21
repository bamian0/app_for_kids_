// An exercise's numbers for today, and a new workout (a name and its exercises, typed like a task list).
import { useRef, useState } from 'react'
import { GlassButton, Icon, Row, Screen, Section, TextFieldRow, haptic } from '../../ui/index.ts'
import { StepperRow } from './parts.tsx'
import { num, useHealth } from './store.tsx'
import type { Exercise } from './store.tsx'

export function ExerciseSheet({ exercise, close }: { exercise?: Exercise; close: () => void }) {
  const { setExercise } = useHealth()
  const [e, setE] = useState<Exercise>(exercise ?? { id: `x${Date.now()}`, name: '', sets: 3, reps: 10 })
  const set = (patch: Partial<Exercise>) => setE((x) => ({ ...x, ...patch }))
  const cardio = !!exercise && !exercise.sets && (!!exercise.minutes || !!exercise.km)
  const [kind, setKind] = useState<'sets' | 'cardio'>(cardio ? 'cardio' : 'sets')
  const save = () => {
    haptic()
    setExercise({ ...e, name: e.name.trim(), ...(kind === 'sets' ? { minutes: undefined, km: undefined } : { sets: undefined, reps: undefined, weight: undefined }) })
    close()
  }
  return (
    <Screen
      title={exercise?.name ?? 'New Exercise'}
      titleDisplay="inline"
      leading={<GlassButton icon="xmark" aria-label="Cancel" onClick={close} />}
      trailing={<GlassButton prominent icon="checkmark" aria-label="Save" disabled={!e.name.trim()} onClick={save} />}
    >
      {!exercise && (
        <Section>
          <TextFieldRow label="Name" labelWidth={72} className="m-field-end" value={e.name} onChange={(name) => set({ name })} placeholder="Incline Press" autoCapitalize="words" autoFocus />
        </Section>
      )}
      {kind === 'sets' ? (
        <Section header={exercise?.last ? `Last time: ${exercise.last}` : undefined}>
          <StepperRow title="Sets" value={e.sets ?? 3} onChange={(sets) => set({ sets })} step={1} min={1} max={20} format={num} />
          <StepperRow title="Reps" value={e.reps ?? 10} onChange={(reps) => set({ reps })} step={1} min={1} max={100} format={num} />
          <StepperRow title="Weight" value={e.weight ?? 0} onChange={(weight) => set({ weight })} step={2.5} min={0} max={500} format={(v) => (v === 0 ? 'Body' : `${num(v)} kg`)} />
        </Section>
      ) : (
        <Section header={exercise?.last ? `Last time: ${exercise.last}` : undefined}>
          <StepperRow title="Time" value={e.minutes ?? 20} onChange={(minutes) => set({ minutes })} step={1} min={1} max={600} format={(v) => `${num(v)} min`} />
          <StepperRow title="Distance" value={e.km ?? 0} onChange={(km) => set({ km })} step={0.5} min={0} max={200} format={(v) => (v === 0 ? 'None' : `${num(v)} km`)} />
        </Section>
      )}
      <Section>
        <Row title={kind === 'sets' ? 'Count Time and Distance Instead' : 'Count Sets and Reps Instead'} action onPress={() => setKind((k) => (k === 'sets' ? 'cardio' : 'sets'))} />
      </Section>
    </Screen>
  )
}

const IDEAS = ['Bench Press', 'Squat', 'Deadlift', 'Pull-Ups', 'Plank', 'Overhead Press', 'Lunges', 'Run', 'Bike', 'Stretching']

export function WorkoutEditor({ close }: { close: () => void }) {
  const { addRoutine, train } = useHealth()
  const [name, setName] = useState('')
  const [list, setList] = useState<Exercise[]>([])
  const [text, setText] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const add = (title: string) => {
    const clean = title.trim()
    if (!clean || list.length >= 25) return
    haptic()
    setList((l) => [...l, { id: `n${Date.now()}${l.length}`, name: clean, sets: 3, reps: 10 }])
    setText('')
  }
  const save = () => {
    const routine = { id: `r${Date.now()}`, name: name.trim(), exercises: list }
    haptic()
    addRoutine(routine)
    train(routine)
    close()
  }
  const ideas = IDEAS.filter((i) => !list.some((e) => e.name === i)).slice(0, 7)
  return (
    <Screen
      title="New Workout"
      titleDisplay="inline"
      leading={<GlassButton icon="xmark" aria-label="Cancel" onClick={close} />}
      trailing={<GlassButton prominent icon="checkmark" aria-label="Save" disabled={!name.trim() || list.length === 0} onClick={save} />}
    >
      <Section>
        <TextFieldRow label="Name" labelWidth={72} className="m-field-end" value={name} onChange={setName} placeholder="Upper Body" autoCapitalize="words" autoFocus />
      </Section>
      <Section header="Exercises" footer="Next time, one tap brings the whole list back, with your last numbers.">
        {list.map((e, i) => (
          <Row key={e.id} title={e.name} leading={<span className="s-task__index t-tabular">{i + 1}</span>} detail={`${e.sets} × ${e.reps}`} />
        ))}
        <TextFieldRow
          inputRef={input}
          value={text}
          onChange={setText}
          placeholder="Add an exercise"
          autoCapitalize="words"
          enterKeyHint="next"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) add(text)
          }}
        />
      </Section>
      <div className="h-chips h-chips--ideas">
        {ideas.map((i) => (
          <button key={i} type="button" onClick={() => add(i)}>
            <Icon name="plus" size={14} weight={2.4} />
            {i}
          </button>
        ))}
      </div>
    </Screen>
  )
}
