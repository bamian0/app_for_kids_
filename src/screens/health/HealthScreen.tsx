// Health: water, food and training for a day, at a glance and one tap to log. Private, like money.
import { useEffect, useRef, useState } from 'react'
import { CheckCircle, GlassButton, Icon, NavigationStack, ProgressBar, Row, Screen, Section, Shimmer, cx, haptic, useAlert, useSheet, useToast } from '../../ui/index.ts'
import { SwipeToDelete } from '../components/SwipeToDelete.tsx'
import '../money.css'
import '../tasks.css'
import { AimSheet, NewAim } from './AimSheet.tsx'
import { FoodSearch } from './FoodSheet.tsx'
import { HealthHelp } from './HelpSheet.tsx'
import { Cubes, Glasses, RoundButton, WeekDots, WeekStrip } from './parts.tsx'
import { dayValue, exerciseLine, kcalOf, litres, num, sugarOf, TODAY, trained, useHealth } from './store.tsx'
import type { Aim, Eaten, Exercise } from './store.tsx'
import { TargetsSheet } from './TargetsSheet.tsx'
import { ExerciseSheet, WorkoutEditor } from './TrainingSheets.tsx'
import './health.css'

export function HealthScreen() {
  const { days, day, selected, select, targets } = useHealth()
  const sheet = useSheet()
  return (
    <Screen
      title="Health"
      subtitle={`${selected === TODAY ? 'Today' : day.name}, ${day.date}`}
      leading={<GlassButton icon="questionmark" aria-label="Help" onClick={() => sheet.present((close) => <HealthHelp close={close} />, { 'aria-label': 'Help' })} />}
      trailing={<GlassButton icon="gear" aria-label="Your targets" onClick={() => sheet.present((close) => <TargetsSheet close={close} />, { 'aria-label': 'Your targets' })} />}
    >
      <WeekStrip
        days={days.map((d) => ({ id: d.id, letter: d.letter, label: `${d.name}, ${d.date}`, value: dayValue(d, targets), future: d.future }))}
        selected={selected}
        today={TODAY}
        onSelect={select}
      />
      <Water />
      <Food />
      <Training />
      <Aims />
      <p className="h-private">
        <Icon name="lock" size={14} weight={2} />
        Only you see this. Friends never do.
      </p>
      <p className="h-sample">Sample week, December 14 to 20. Nothing you tap here is saved.</p>
    </Screen>
  )
}

// ---------- Water ----------

function Water() {
  const { day, targets, drink } = useHealth()
  const count = Math.round(targets.water / targets.glass)
  const filled = day.water / targets.glass
  const met = day.water >= targets.water
  const left = Math.ceil(count - filled)
  // One prism sweep the moment the last glass is in, not when a finished day is opened.
  const before = useRef({ id: day.id, met })
  const [moment, setMoment] = useState(0)
  useEffect(() => {
    if (met && !before.current.met && before.current.id === day.id) setMoment((n) => n + 1)
    before.current = { id: day.id, met }
  }, [met, day.id])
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
              <span className="h-value t-tabular">
                {litres(day.water)}
                <small>{` of ${litres(targets.water)} L`}</small>
              </span>
            </div>
            <div className="h-card__buttons">
              <RoundButton icon="minus" label="Take a glass back" disabled={day.water <= 0} onPress={() => drink(-1)} />
              <RoundButton icon="plus" tone="filled" label="Add a glass" onPress={() => drink(1)} />
            </div>
          </div>
          <Glasses count={count} filled={filled} met={met} />
          <span className="h-line">{met ? 'That’s your water for today.' : left === 1 ? 'One glass to go' : `${left} glasses to go`}</span>
        </div>
      </Shimmer>
    </section>
  )
}

// ---------- Food ----------

function Food() {
  const { day, targets, uneat } = useHealth()
  const sheet = useSheet()
  const kcal = Math.round(kcalOf(day))
  const sugar = Math.round(sugarOf(day))
  const sugarLeft = targets.sugar - sugar
  const kcalLeft = targets.kcal - kcal
  const [all, setAll] = useState(false)
  const rows = [...day.eaten].reverse()
  const shown = all ? rows : rows.slice(0, 3)
  const add = () => sheet.present((close) => <NavigationStack root={<FoodSearch close={close} />} />, { 'aria-label': 'Add food' })

  return (
    <Section header="Food" headerStyle="prominent">
      <div className={cx('h-meters', !targets.showKcal && 'is-one')}>
        <div className="h-meter">
          <span className="h-label">Sugar</span>
          <span className="h-value t-tabular">
            {sugar}
            <small> g</small>
          </span>
          <Cubes grams={sugar} limit={targets.sugar} />
          <span className="h-line">{sugarLeft >= 0 ? `${sugarLeft} g left of ${targets.sugar}` : `${-sugarLeft} g over ${targets.sugar}`}</span>
        </div>
        {targets.showKcal && (
          <div className="h-meter">
            <span className="h-label">Calories</span>
            <span className="h-value t-tabular">{num(kcal)}</span>
            <span className="h-meter__bar">
              <ProgressBar value={kcal / targets.kcal} label={`${num(kcal)} of ${num(targets.kcal)} calories`} />
            </span>
            <span className="h-line">{kcalLeft >= 0 ? `${num(kcalLeft)} left of ${num(targets.kcal)}` : `${num(-kcalLeft)} over ${num(targets.kcal)}`}</span>
          </div>
        )}
      </div>
      {shown.map((e) => (
        <SwipeToDelete key={e.key} onDelete={() => uneat(e.key)}>
          <FoodRow eaten={e} showKcal={targets.showKcal} />
        </SwipeToDelete>
      ))}
      {!all && rows.length > shown.length && <Row title={`Show All ${rows.length}`} action onPress={() => setAll(true)} />}
      <Row title="Add Food" action leading={<Icon name="plus" size={20} weight={2.2} />} onPress={add} />
    </Section>
  )
}

function FoodRow({ eaten, showKcal }: { eaten: Eaten; showKcal: boolean }) {
  const { food, qty, at } = eaten
  const sugar = Math.round(food.sugar * qty)
  return (
    <div className="ui-row ui-row--subtitle h-food">
      <span className="ui-row__main">
        <span className="ui-row__text">
          <span className="ui-row__title">{food.name}</span>
          <span className="ui-row__subtitle">{`${at} · ${qty === 1 ? '' : `${num(qty)} × `}${food.portion}`}</span>
        </span>
        <span className="h-food__end t-tabular">
          {showKcal && <span>{`${num(Math.round(food.kcal * qty))} kcal`}</span>}
          <span className={cx('h-food__sugar', food.natural && 'is-natural')}>
            {food.natural && <Icon name="leaf" size={13} weight={2} />}
            {sugar === 0 ? 'no sugar' : `${sugar} g sugar`}
          </span>
        </span>
      </span>
    </div>
  )
}

// ---------- Training ----------

function Training() {
  const { days, day, targets, routines, linked, train, rest, tick } = useHealth()
  const sheet = useSheet()
  const toast = useToast()
  const { actionSheet } = useAlert()
  const [shimmer, setShimmer] = useState<{ id: string; n: number } | null>(null)
  const done = days.filter(trained).length
  const gym = linked.find((l) => l.id === 'gym' && l.on)
  const workout = day.workout
  const ticked = workout ? workout.exercises.filter((e) => workout.done[e.id]).length : 0
  const complete = !!workout && ticked === workout.exercises.length

  const edit = (exercise?: Exercise) => sheet.present((close) => <ExerciseSheet exercise={exercise} close={close} />, { detents: ['medium', 'large'], 'aria-label': 'Exercise' })
  const create = () => sheet.present((close) => <WorkoutEditor close={close} />, { 'aria-label': 'New workout' })
  const menu = async () => {
    const choice = await actionSheet({ actions: [{ label: 'Change Workout' }, { label: 'Make It a Rest Day' }] })
    if (choice === 'Change Workout') train(null)
    if (choice === 'Make It a Rest Day') rest()
  }
  const check = (exercise: Exercise, on: boolean) => {
    tick(exercise.id, on)
    if (!on || !workout) return
    setShimmer((s) => ({ id: exercise.id, n: (s?.n ?? 0) + 1 }))
    if (ticked + 1 === workout.exercises.length) toast({ title: `${workout.name} done`, message: gym ? `“${gym.title}” is ticked in ${gym.where.split(' · ')[0]}.` : `${done} of ${targets.train} this week`, icon: 'dumbbell', tone: 'success' })
  }

  return (
    <Section header="Training" headerStyle="prominent" headerAccessory={<WeekDots done={done} of={targets.train} />}>
      {workout ? (
        <>
          <div className="h-workout">
            <span className="h-workout__icon" aria-hidden>
              <Icon name="dumbbell" size={22} weight={1.9} />
            </span>
            <span className="h-workout__text">
              <span className="h-workout__name">{workout.name}</span>
              <span className="h-line">{complete ? 'All done' : `${ticked} of ${workout.exercises.length} done`}</span>
            </span>
            <button type="button" className="m-balance__menu h-workout__menu" aria-label="Workout options" onClick={() => void menu()}>
              <Icon name="ellipsis" size={19} weight={2} />
            </button>
          </div>
          {workout.exercises.map((e) => (
            <Shimmer key={e.id} trigger={shimmer?.id === e.id ? shimmer.n : undefined}>
              <div className="ui-row ui-row--subtitle h-ex">
                <span className="ui-row__leading">
                  <CheckCircle checked={!!workout.done[e.id]} onChange={(on) => check(e, on)} aria-label={e.name} />
                </span>
                <button type="button" className="ui-row__main h-ex__press" onClick={() => edit(e)}>
                  <span className="ui-row__text">
                    <span className={cx('ui-row__title', workout.done[e.id] && 'c-secondary')}>{e.name}</span>
                    {exerciseLine(e) && <span className="ui-row__subtitle">{exerciseLine(e)}</span>}
                  </span>
                  <Icon name="chevronRight" size={20} weight={2.6} className="ui-row__chevron" />
                </button>
              </div>
            </Shimmer>
          ))}
          <Row title="Add Exercise" action leading={<Icon name="plus" size={20} weight={2.2} />} onPress={() => edit()} />
        </>
      ) : (
        <div className="m-note h-pick">
          <span className="m-note__icon" aria-hidden>
            <Icon name={day.rest ? 'moon' : 'dumbbell'} size={27} weight={1.7} />
          </span>
          <span className="m-note__title">{day.rest ? 'Rest day' : 'What are you training?'}</span>
          <span className="m-note__text">{day.rest ? 'Resting is part of the plan. Changed your mind? Pick a workout.' : 'Pick one and tick off each exercise as you go.'}</span>
          <div className="h-chips">
            {routines.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => {
                  haptic()
                  train(r)
                }}
              >
                {r.name}
              </button>
            ))}
            {!day.rest && (
              <button
                type="button"
                onClick={() => {
                  haptic()
                  rest()
                }}
              >
                Rest Day
              </button>
            )}
            <button type="button" className="is-plain" onClick={create}>
              <Icon name="plus" size={15} weight={2.4} />
              New
            </button>
          </div>
        </div>
      )}
    </Section>
  )
}

// ---------- Training goals ----------

function Aims() {
  const { aims } = useHealth()
  const sheet = useSheet()
  const open = (aim: Aim) => sheet.present((close) => <AimSheet aim={aim} close={close} />, { 'aria-label': aim.name })
  const add = () => sheet.present((close) => <NewAim close={close} />, { 'aria-label': 'New goal' })
  return (
    <Section header="Aiming For" headerStyle="prominent" footer="Moves on its own when you log a better set or a longer run.">
      {aims.map((a) => (
        <button key={a.id} type="button" className="m-goal" onClick={() => open(a)}>
          <span className="m-goal__main">
            <span className="m-goal__top">
              <span className="m-goal__name">{a.name}</span>
              <span className="m-goal__cost t-tabular">{`${num(a.now)} of ${num(a.target)} ${a.unit}`}</span>
            </span>
            <ProgressBar className="m-goal__bar" value={Math.min(1, (a.now - a.from) / Math.max(0.1, a.target - a.from))} label={`${a.name}: ${num(a.now)} of ${num(a.target)} ${a.unit}`} />
            <span className="m-goal__line t-tabular">{a.now >= a.target ? `You’re there · ${a.note}` : `${num(a.target - a.now)} ${a.unit} to go · ${a.note}`}</span>
          </span>
          <Icon name="chevronRight" size={20} weight={2.6} className="m-goal__chevron" />
        </button>
      ))}
      <Row title="Add a Goal" action leading={<Icon name="plus" size={20} weight={2.2} />} onPress={add} />
    </Section>
  )
}
