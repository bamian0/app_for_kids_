// A day in sections: sugar first, then food, water and training, and the goals under them. Yours can be changed; a
// friend's (SPEC §13.4) is the same sections without the buttons.
import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { addWater, clearWorkout, createWorkout, newExerciseId, removeExercise, setRestDay, startWorkout, tickExercise, uneat, useAims, useAuth, useWorkouts } from '../../data/api.ts'
import { aimNow, aimShare, doneCount, foodTotals, lowSugarDays, measured, mondayOf, sameName, trained, waterMet } from '../../domain/health.ts'
import type { Aim, DateId, DayWorkout, Eaten, Exercise, HealthDay, HealthFood, Workout } from '../../domain/health.ts'
import { STARTERS } from '../../domain/workouts.ts'
import type { Starter } from '../../domain/workouts.ts'
import { CheckCircle, Icon, NavigationStack, ProgressBar, Row, Section, Shimmer, cx, haptic, useAlert, useSheet, useToast } from '../../ui/index.ts'
import { CheckDot } from '../components/Bits.tsx'
import { SwipeToDelete } from '../components/SwipeToDelete.tsx'
import { deviceHourCycle } from '../components/zone.ts'
import '../money.css'
import '../tasks.css'
import { AimSheet, NewAim } from './AimSheet.tsx'
import { aimLine, amountText, clockText, litres, lowDaysLine, num, numbersLine, plural, sugarLine, waterLine } from './copy.ts'
import { FoodEntry, FoodSearch } from './FoodSheet.tsx'
import { useSaving } from './hooks.ts'
import { Cube, Cubes, Glasses, RoundButton, SugarMark, WeekDots } from './parts.tsx'
import { ExerciseSheet, WorkoutEditor, WorkoutsSheet } from './TrainingSheets.tsx'
import './health.css'

// ---------- Sugar ----------

export function SugarCard({ food, week, today, fact, mine = true, onOpen }: { food: HealthFood; week: HealthFood[]; today: DateId; fact?: string; mine?: boolean; onOpen: () => void }) {
  const grams = foodTotals(food).sugar
  const limit = food.targets.sugar
  const low = lowDaysLine(lowSugarDays(week, today), mondayOf(food.date) === mondayOf(today), mine ? 'your' : 'their')
  return (
    <section className="ui-section">
      <div className="h-card h-sugar">
        <button type="button" className="h-sugar__open" onClick={onOpen}>
          <span className="h-sugar__top">
            <span className="h-label">
              <Cube size={16} fill={1} still />
              Sugar
            </span>
            <Icon name="chevronRight" size={20} weight={2.6} className="ui-row__chevron" />
          </span>
          <span className="h-value">
            {num(grams)}
            <small>{` g of ${num(limit)} g`}</small>
          </span>
          <Cubes grams={grams} limit={limit} size={38} />
          <span className="h-line">{sugarLine(grams, limit, food.date === today)}</span>
        </button>
        {(low || fact) && (
          <div className="h-sugar__more">
            {low && (
              <p className="h-sugar__low">
                <Icon name="leaf" size={16} weight={1.9} />
                {low}
              </p>
            )}
            {fact && <p className="h-sugar__fact">{fact}</p>}
          </div>
        )}
      </div>
    </section>
  )
}

// ---------- Food ----------

const SHOWN = 4

export function FoodSection({ food, today, mine }: { food: HealthFood; today: DateId; mine: boolean }) {
  const sheet = useSheet()
  const { save } = useSaving()
  const [all, setAll] = useState(false)
  const kcal = foodTotals(food).kcal
  const target = food.targets.kcal
  const rows = [...food.eaten].reverse()
  const shown = all ? rows : rows.slice(0, SHOWN)
  const add = () => sheet.present((close) => <NavigationStack root={<FoodSearch date={food.date} close={close} />} />, { 'aria-label': 'Add food' })
  const open = (e: Eaten) => sheet.present((close) => <NavigationStack root={<FoodEntry date={food.date} entry={e} close={close} />} />, { 'aria-label': e.name })
  const left = target === null ? 0 : target - kcal

  return (
    <Section header="Food" headerStyle="prominent">
      {target !== null && rows.length > 0 && (
        <div className="h-kcal">
          <span className="h-kcal__top">
            <span className="h-kcal__now">
              {num(kcal)}
              <small>{` of ${num(target)} kcal`}</small>
            </span>
            <span className="h-line t-tabular">{left >= 0 ? `${num(left)} left` : `${num(-left)} over`}</span>
          </span>
          <ProgressBar value={Math.min(1, kcal / target)} label={`${num(kcal)} of ${num(target)} calories`} />
        </div>
      )}
      {shown.map((e) =>
        mine ? (
          <SwipeToDelete key={e.key} onDelete={() => save(uneat(food, e.key))}>
            <EatenRow eaten={e} countKcal={target !== null} onOpen={() => open(e)} />
          </SwipeToDelete>
        ) : (
          <EatenRow key={e.key} eaten={e} countKcal={target !== null} />
        ),
      )}
      {rows.length > shown.length && <Row title={`Show All ${rows.length}`} action onPress={() => setAll(true)} />}
      {mine ? (
        <Row title={food.date === today || rows.length > 0 ? 'Add Food' : 'Add What You Ate'} action leading={<Icon name="plus" size={20} weight={2.2} />} onPress={add} />
      ) : (
        rows.length === 0 && <Row className="h-nothing" title="Nothing logged" />
      )}
    </Section>
  )
}

function EatenRow({ eaten, countKcal, onOpen }: { eaten: Eaten; countKcal: boolean; onOpen?: () => void }) {
  const at = clockText(eaten.at, deviceHourCycle())
  const amount = amountText(eaten.qty, eaten.portion)
  return (
    <Row
      className="h-food"
      title={eaten.name}
      subtitle={at ? `${at} · ${amount}` : amount}
      accessory={
        <span className="h-food__end t-tabular">
          <SugarMark grams={eaten.sugar} />
          {countKcal && <span className="h-food__kcal">{`${num(eaten.kcal)} kcal`}</span>}
        </span>
      }
      onPress={onOpen}
    />
  )
}

// ---------- Water ----------

export function WaterCard({ day, glass, today, mine }: { day: HealthDay; glass: number; today: DateId; mine: boolean }) {
  const { save } = useSaving()
  const met = waterMet(day)
  // One prism sweep the moment the last glass is in, not when a finished day is opened.
  const before = useRef({ date: day.date, met })
  const [moment, setMoment] = useState(0)
  useEffect(() => {
    if (met && !before.current.met && before.current.date === day.date) setMoment((n) => n + 1)
    before.current = { date: day.date, met }
  }, [met, day.date])
  return (
    <section className="ui-section">
      <Shimmer trigger={moment || undefined} radius="var(--radius-group)">
        <div className="h-card">
          <div className="h-card__top">
            <div className="h-card__text">
              <span className="h-label">
                <Icon name="drop" size={17} weight={1.9} />
                Water
              </span>
              <span className="h-value">
                {litres(day.water)}
                <small>{` of ${litres(day.targets.water)} L`}</small>
              </span>
            </div>
            {mine && (
              <div className="h-card__buttons">
                <RoundButton icon="minus" label="Take a glass back" disabled={day.water <= 0} onPress={() => save(addWater(day, -glass))} />
                <RoundButton icon="plus" tone="filled" label="Add a glass" onPress={() => save(addWater(day, glass))} />
              </div>
            )}
          </div>
          <Glasses count={Math.max(1, Math.min(16, Math.round(day.targets.water / glass)))} filled={day.water / glass} met={met} />
          <span className="h-line">{waterLine(day, glass, day.date === today)}</span>
        </div>
      </Shimmer>
    </section>
  )
}

// ---------- Training ----------

function WorkoutHead({ workout, menu }: { workout: DayWorkout; menu?: ReactNode }) {
  const done = doneCount(workout)
  return (
    <div className="h-workout">
      <span className="h-workout__icon" aria-hidden>
        <Icon name="dumbbell" size={22} weight={1.9} />
      </span>
      <span className="h-workout__text">
        <span className="h-workout__name">{workout.name}</span>
        <span className="h-line">{done === workout.exercises.length ? 'All done' : `${done} of ${workout.exercises.length} done`}</span>
      </span>
      {menu}
    </div>
  )
}

const dots = (days: HealthDay[], day: HealthDay, today: DateId) => (
  <WeekDots done={days.filter(trained).length} of={day.targets.train} thisWeek={mondayOf(day.date) === mondayOf(today)} />
)

/** A friend's training that day. */
export function TrainingOf({ days, day, today }: { days: HealthDay[]; day: HealthDay; today: DateId }) {
  return (
    <Section header="Training" headerStyle="prominent" headerAccessory={dots(days, day, today)}>
      {day.workout ? (
        <>
          <WorkoutHead workout={day.workout} />
          {day.workout.exercises.map((e) => (
            <Row key={e.id} title={e.name} subtitle={numbersLine(e) || undefined} leading={<CheckDot done={!!day.workout?.done[e.id]} label={day.workout?.done[e.id] ? 'Done' : 'Not done'} />} />
          ))}
        </>
      ) : (
        <Row className="h-nothing" title={day.rest ? 'Rest day' : 'Nothing logged'} />
      )}
    </Section>
  )
}

/** Your training that day: pick a workout, tick off its exercises. */
export function Training({ days, day, today }: { days: HealthDay[]; day: HealthDay; today: DateId }) {
  const me = useAuth().uid ?? ''
  const workouts = useWorkouts().data
  const aims = useAims(me).data ?? []
  const sheet = useSheet()
  const toast = useToast()
  const { actionSheet, confirm } = useAlert()
  const { save, create } = useSaving()
  const [shimmer, setShimmer] = useState<{ id: string; n: number } | null>(null)
  const workout = day.workout
  const saved = workout ? workouts?.find((w) => w.id === workout.from) : undefined

  const editExercise = (exercise: Exercise | null) =>
    sheet.present((close) => <ExerciseSheet day={day} exercise={exercise} saved={saved} close={close} />, { 'aria-label': exercise?.name ?? 'New exercise' })
  const editWorkout = (w: Workout | null) =>
    sheet.present((close) => <NavigationStack root={<WorkoutEditor workout={w} onMade={(made) => save(startWorkout(day, made))} close={close} />} />, { 'aria-label': w?.name ?? 'New workout' })
  const editAll = () => sheet.present((close) => <NavigationStack root={<WorkoutsSheet close={close} />} />, { 'aria-label': 'Your workouts' })

  const start = (w: Workout) => {
    haptic()
    save(startWorkout(day, w))
  }
  // A ready-made one becomes yours the moment you use it, so next time it has your numbers.
  const startReady = (s: Starter) => {
    const made = create(() => createWorkout({ name: s.name, exercises: s.exercises.map((e) => ({ ...e, id: newExerciseId() })) }))
    if (made) start(made)
  }
  const drop = async (then: () => Promise<void>, title: string) => {
    const done = workout ? doneCount(workout) : 0
    if (done > 0 && !(await confirm({ title, message: `${plural(done, 'exercise')} ticked off will go.`, confirmLabel: 'Change', destructive: true }))) return
    save(then())
  }
  const menu = async () => {
    const edit = saved ? `Edit “${saved.name}”` : null
    const choice = await actionSheet({ actions: [{ label: 'Change Workout' }, ...(edit ? [{ label: edit }] : []), { label: 'Make It a Rest Day' }] })
    if (choice === 'Change Workout') void drop(() => clearWorkout(day), 'Change this workout?')
    if (choice === 'Make It a Rest Day') void drop(() => setRestDay(day), 'Make it a rest day?')
    if (saved && choice === edit) editWorkout(saved)
  }
  const check = (e: Exercise, on: boolean) => {
    save(tickExercise(day, e.id, on))
    if (!on || !workout) return
    setShimmer((s) => ({ id: e.id, n: (s?.n ?? 0) + 1 }))
    const best = newBest(e, aims)
    if (doneCount(workout) + 1 === workout.exercises.length) {
      const done = days.filter((d) => trained(d) || d.date === day.date).length
      const week = done >= day.targets.train ? `That’s all ${num(day.targets.train)} for the week.` : `${num(done)} of ${num(day.targets.train)} this week.`
      toast({ title: `${workout.name} done`, message: best ? `${best}. ${week}` : week, icon: 'dumbbell', tone: 'success' })
    } else if (best) toast({ title: best, icon: 'trophy', tone: 'success' })
  }

  return (
    <Section header="Training" headerStyle="prominent" headerAccessory={dots(days, day, today)}>
      {workout ? (
        <>
          <WorkoutHead
            workout={workout}
            menu={
              <button type="button" className="m-balance__menu h-workout__menu" data-liquid aria-label="Workout options" onClick={() => void menu()}>
                <Icon name="ellipsis" size={19} weight={2} />
              </button>
            }
          />
          {workout.exercises.map((e) => (
            <SwipeToDelete key={e.id} onDelete={() => save(removeExercise(day, e.id))}>
              <Shimmer trigger={shimmer?.id === e.id ? shimmer.n : undefined}>
                <div className="ui-row ui-row--subtitle h-ex">
                  <span className="ui-row__leading">
                    <CheckCircle checked={!!workout.done[e.id]} onChange={(on) => check(e, on)} aria-label={e.name} />
                  </span>
                  <button type="button" className="ui-row__main h-ex__press" onClick={() => editExercise(e)}>
                    <span className="ui-row__text">
                      <span className={cx('ui-row__title', workout.done[e.id] && 'c-secondary')}>{e.name}</span>
                      {numbersLine(e) && <span className="ui-row__subtitle">{numbersLine(e)}</span>}
                    </span>
                    <Icon name="chevronRight" size={20} weight={2.6} className="ui-row__chevron" />
                  </button>
                </div>
              </Shimmer>
            </SwipeToDelete>
          ))}
          <Row title="Add Exercise" action leading={<Icon name="plus" size={20} weight={2.2} />} onPress={() => editExercise(null)} />
        </>
      ) : (
        <div className="m-note h-pick">
          <span className="m-note__icon" aria-hidden>
            <Icon name={day.rest ? 'moon' : 'dumbbell'} size={27} weight={1.7} />
          </span>
          <span className="m-note__title">{day.rest ? 'Rest day' : day.date === today ? 'What are you training?' : 'What did you train?'}</span>
          <span className="m-note__text">{day.rest ? 'Resting is part of the plan. Changed your mind? Pick a workout.' : 'Pick one, then tick off each exercise.'}</span>
          <div className="h-chips">
            {workouts?.map((w) => (
              <button key={w.id} type="button" data-liquid onClick={() => start(w)}>
                {w.name}
              </button>
            ))}
            {workouts?.length === 0 &&
              STARTERS.map((s) => (
                <button key={s.name} type="button" data-liquid onClick={() => startReady(s)}>
                  {s.name}
                </button>
              ))}
            {!day.rest && (
              <button
                type="button"
                onClick={() => {
                  haptic()
                  save(setRestDay(day))
                }}
              >
                Rest Day
              </button>
            )}
            <button type="button" className="is-plain" onClick={() => editWorkout(null)}>
              <Icon name="plus" size={15} weight={2.4} />
              New
            </button>
          </div>
          {!!workouts?.length && (
            <button type="button" className="h-quiet" onClick={editAll}>
              Edit Workouts
            </button>
          )}
        </div>
      )}
    </Section>
  )
}

/** "New best: Bench Press, 82.5 kg" when a ticked exercise moves the goal with its name. */
function newBest(e: Exercise, aims: Aim[]): string | null {
  for (const aim of aims) {
    const v = sameName(aim.name, e.name) ? measured(e, aim.unit) : null
    if (v === null) continue
    const now = aimNow(aim)
    if (aim.target >= aim.from ? v > now : v < now) return aimShare({ ...aim, log: [{ date: '', value: v }] }) >= 1 ? `Goal reached: ${aim.name}, ${num(v)} ${aim.unit}` : `New best: ${aim.name}, ${num(v)} ${aim.unit}`
  }
  return null
}

// ---------- Training goals ----------

export function Aims({ who, today, mine }: { who: string; today: DateId; mine: boolean }) {
  const aims = useAims(who).data
  const sheet = useSheet()
  const open = (aim: Aim) => sheet.present((close) => <NavigationStack root={<AimSheet aimId={aim.id} close={close} />} />, { 'aria-label': aim.name })
  const add = () => sheet.present((close) => <NewAim close={close} />, { 'aria-label': 'New goal' })
  if (!mine && !aims?.length) return null
  return (
    <Section header="Aiming For" headerStyle="prominent" footer={mine ? (aims?.length ? 'Moves on its own when you tick off a heavier set or a longer run.' : 'A weight to lift, a distance to run, or your own weight.') : undefined}>
      {aims?.map((a) =>
        mine ? (
          <button key={a.id} type="button" className="m-goal" onClick={() => open(a)}>
            <AimBar aim={a} today={today} />
            <Icon name="chevronRight" size={20} weight={2.6} className="m-goal__chevron" />
          </button>
        ) : (
          <div key={a.id} className="m-goal">
            <AimBar aim={a} today={today} />
          </div>
        ),
      )}
      {mine && <Row title="Add a Goal" action leading={<Icon name="plus" size={20} weight={2.2} />} onPress={add} />}
    </Section>
  )
}

function AimBar({ aim, today }: { aim: Aim; today: DateId }) {
  const now = `${num(aimNow(aim))} of ${num(aim.target)} ${aim.unit}`
  const share = aimShare(aim)
  return (
    <span className="m-goal__main">
      <span className="m-goal__top">
        <span className="m-goal__name">{aim.name}</span>
        <span className="m-goal__cost t-tabular">{now}</span>
      </span>
      <ProgressBar className="m-goal__bar" value={share} tone={share >= 1 ? 'iridescent' : 'label'} label={`${aim.name}: ${now}`} />
      <span className="m-goal__line t-tabular">{aimLine(aim, today)}</span>
    </span>
  )
}
