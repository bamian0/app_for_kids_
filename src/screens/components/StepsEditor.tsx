// A task's steps while they're being written, like subtasks in Reminders: used by the task sheet and by the sheet that
// adds a task to a friend's list.
import { useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { MAX_SUBTASKS, newTaskId } from '../../domain/ids.ts'
import type { Subtask } from '../../domain/types.ts'
import { Icon, Row, Section } from '../../ui/index.ts'
import { SwipeToDelete } from './SwipeToDelete.tsx'
import { TaskTitleInput } from './TaskTitleInput.tsx'
import '../tasks.css'

export interface StepsDraft {
  steps: Subtask[]
  /** Trimmed, without the blank ones. */
  clean: () => Subtask[]
  change: (id: string, title: string) => void
  /** An emptied step goes when its field is left, like an emptied task in the list. */
  dropBlank: (id: string) => void
  remove: (id: string) => void
  /** Adds an empty step (after `after`, else at the end) and puts the cursor in it. */
  add: (after?: string) => void
  /** Return in the title: on to the first step, or a new one. false when there is nowhere to go. */
  enter: (canAdd: boolean) => boolean
  fieldRef: (id: string) => (el: HTMLTextAreaElement | null) => void
  blur: (id: string) => void
}

export function useSteps(initial: Subtask[]): StepsDraft {
  const [steps, setSteps] = useState(initial)
  const fields = useRef(new Map<string, HTMLTextAreaElement>())

  // Rendered at once, so the new field can take focus inside the tap and iOS raises the keyboard.
  const add = (after?: string) => {
    if (steps.length >= MAX_SUBTASKS) return
    const step = { id: newTaskId(), title: '' }
    flushSync(() =>
      setSteps((list) => {
        const at = after ? list.findIndex((s) => s.id === after) + 1 : list.length
        return [...list.slice(0, at), step, ...list.slice(at)]
      }),
    )
    fields.current.get(step.id)?.focus()
  }

  return {
    steps,
    clean: () => steps.map((s) => ({ id: s.id, title: s.title.trim() })).filter((s) => s.title !== ''),
    change: (id, title) => setSteps((list) => list.map((s) => (s.id === id ? { ...s, title } : s))),
    dropBlank: (id) => setSteps((list) => list.filter((s) => s.id !== id || s.title.trim() !== '')),
    remove: (id) => setSteps((list) => list.filter((s) => s.id !== id)),
    add,
    enter: (canAdd) => {
      const first = steps[0]
      if (first) fields.current.get(first.id)?.focus()
      else if (canAdd) add()
      return !!first || canAdd
    },
    fieldRef: (id) => (el) => {
      if (el) fields.current.set(id, el)
      else fields.current.delete(id)
    },
    blur: (id) => fields.current.get(id)?.blur(),
  }
}

/** The Steps section: a field per step (Return adds the next one, a swipe deletes) and Add Step. */
export function StepsSection({ draft }: { draft: StepsDraft }) {
  const { steps } = draft
  const [focused, setFocused] = useState<string | null>(null)
  const room = steps.length < MAX_SUBTASKS
  return (
    <Section
      header="Steps"
      headerAccessory={steps.length > 0 ? <span className="s-count t-tabular">{`${steps.length} of ${MAX_SUBTASKS}`}</span> : undefined}
      footer="Friends review the task as a whole. It’s done once every step is ticked."
    >
      {steps.map((step, i) => (
        <SwipeToDelete key={step.id} onDelete={() => draft.remove(step.id)}>
          <div className="tk-edit-step">
            <span className="tk-edit-step__lead" aria-hidden>
              <span className="tk-step__bullet" />
            </span>
            <span className="s-task__main">
              <TaskTitleInput
                inputRef={draft.fieldRef(step.id)}
                value={step.title}
                placeholder="Step"
                aria-label={`Step ${i + 1}`}
                enterKeyHint={room ? 'next' : 'done'}
                onChange={(v) => draft.change(step.id, v)}
                onFocus={() => setFocused(step.id)}
                onBlur={() => {
                  setFocused((f) => (f === step.id ? null : f))
                  draft.dropBlank(step.id)
                }}
                onEnter={() => {
                  // Return adds the next step, like Reminders; on an empty or the last possible step it just closes the keyboard.
                  if (step.title.trim() && room) draft.add(step.id)
                  else draft.blur(step.id)
                }}
              />
              {focused === step.id && (
                <button
                  type="button"
                  className="s-task__delete"
                  aria-label={`Delete ${step.title || 'step'}`}
                  onPointerDown={(e) => e.preventDefault()}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => draft.remove(step.id)}
                >
                  <Icon name="xmarkCircleFill" size={20} />
                </button>
              )}
            </span>
          </div>
        </SwipeToDelete>
      ))}
      {room && (
        <Row
          leading={
            <span className="tk-action-icon" aria-hidden>
              <Icon name="plus" size={20} weight={2.2} />
            </span>
          }
          title="Add Step"
          action
          onPress={() => draft.add()}
        />
      )}
    </Section>
  )
}
