// Health (SPEC §13.10): a day at a glance and one tap to log it, sugar first. Private, except for the friends you choose;
// theirs is at the end, for those who show it to you.
import { useState } from 'react'
import { saveHealthTargets, useAuth, useHealthShares, useHealthTargets, useHealthWeek, useProfiles } from '../../data/api.ts'
import { DEFAULT_TARGETS, addDays, dayValue, mondayOf, weekDates } from '../../domain/health.ts'
import type { DateId, ShareLevel } from '../../domain/health.ts'
import { factFor } from '../../domain/sugarFacts.ts'
import type { UID } from '../../domain/types.ts'
import { Button, EmptyState, GlassButton, Icon, NavigationStack, Row, ScoreRing, Screen, Section, haptic, useNav, useSheet, useTabBar } from '../../ui/index.ts'
import { Loading } from '../components/Bits.tsx'
import { firstName } from '../components/people.ts'
import type { Person } from '../components/people.ts'
import { deviceZone } from '../components/zone.ts'
import { PersonRow, personFor } from '../friends/parts.tsx'
import { cubesText, dayLine, dayTitle, litres, num, plural, seenBy, weekdayLetter } from './copy.ts'
import { Aims, FoodSection, SugarCard, Training, WaterCard } from './day.tsx'
import { FriendHealthScreen } from './FriendHealthScreen.tsx'
import { HealthHelp } from './HelpSheet.tsx'
import { useSaving, useToday } from './hooks.ts'
import { WeekStrip, WeekSwitch } from './parts.tsx'
import { ShareSheet } from './ShareSheet.tsx'
import { SugarWeekScreen } from './SugarWeekScreen.tsx'
import { TargetsSheet } from './TargetsSheet.tsx'
import './health.css'

/** Every tab is mounted at once; this one reads nothing until the first time it's opened. */
export function HealthScreen() {
  const tabs = useTabBar()
  const [opened, setOpened] = useState(!tabs || tabs.selected === 'health')
  if (!opened && tabs?.selected === 'health') setOpened(true)
  return opened ? <Health /> : <Screen title="Health">{null}</Screen>
}

function Health() {
  const me = useAuth().uid ?? ''
  const nav = useNav()
  const tabs = useTabBar()
  const sheet = useSheet()
  const today = useToday()
  // Null is today, so a screen left open overnight is on the new day in the morning.
  const [picked, setPicked] = useState<DateId | null>(null)
  const date = picked ?? today
  const monday = mondayOf(date)
  const targets = useHealthTargets()
  const live = useHealthWeek(me, monday)
  const shares = useHealthShares().data
  const week = live.data
  const day = week?.days.find((d) => d.date === date)
  const food = week?.foods?.find((f) => f.date === date)
  const select = (next: DateId) => setPicked(next >= today ? null : next)

  const toFriends = (close: () => void) => () => {
    close()
    tabs?.select('friends')
  }
  const editTargets = (countKcal?: boolean) =>
    sheet.present((close) => <NavigationStack root={<TargetsSheet countKcal={countKcal} close={close} onFriends={toFriends(close)} />} />, { 'aria-label': 'Your targets' })
  const share = () => sheet.present((close) => <ShareSheet close={close} onFriends={toFriends(close)} />, { 'aria-label': 'Share with friends' })

  return (
    <Screen
      title="Health"
      subtitle={dayTitle(date, today)}
      leading={<GlassButton icon="questionmark" aria-label="How Health works" onClick={() => sheet.present((close) => <HealthHelp close={close} />, { 'aria-label': 'How Health works' })} />}
      trailing={
        <>
          {picked !== null && (
            <GlassButton aria-label="Back to today" onClick={() => setPicked(null)}>
              Today
            </GlassButton>
          )}
          <GlassButton icon="gear" aria-label="Your targets" onClick={() => editTargets()} />
        </>
      }
    >
      <WeekSwitch
        monday={monday}
        today={today}
        onMove={(weeks) => {
          haptic()
          select(addDays(date, 7 * weeks))
        }}
      />
      <WeekStrip
        days={weekDates(monday).map((d, i) => ({ id: d, letter: weekdayLetter(d), label: dayTitle(d, today), value: week ? dayValue(week.days[i], week.foods?.[i] ?? null) : null }))}
        selected={date}
        today={today}
        onSelect={select}
      />
      {targets.data === null && <Start onChange={editTargets} />}
      {!week?.foods || !day || !food ? (
        live.error ? (
          <EmptyState icon="info" title="Can’t load your health" message={live.error.message} />
        ) : (
          <Loading />
        )
      ) : (
        <>
          <SugarCard
            food={food}
            week={week.foods}
            today={today}
            fact={date === today ? factFor(today) : undefined}
            onOpen={() => nav.push(<SugarWeekScreen monday={monday} />, { title: 'Sugar' })}
          />
          <FoodSection key={`food-${date}`} food={food} today={today} mine />
          <WaterCard key={`water-${date}`} day={day} glass={(targets.data ?? DEFAULT_TARGETS).glass} today={today} mine />
          <Training key={`training-${date}`} days={week.days} day={day} today={today} />
          <Aims who={me} today={today} mine />
        </>
      )}
      <Friends theirs={shares?.theirs ?? {}} today={today} />
      {shares && <Sharing mine={shares.mine} onOpen={share} />}
    </Screen>
  )
}

// ---------- The first time ----------

/** The targets to start with, for a look: everything under it works with them already. */
function Start({ onChange }: { onChange: (countKcal: boolean) => void }) {
  const { save } = useSaving()
  const [countKcal, setCountKcal] = useState(DEFAULT_TARGETS.countKcal)
  const t = DEFAULT_TARGETS
  return (
    <Section header="Start With These" headerStyle="prominent" footer="Change them any time with the gear at the top.">
      <Row title="Sugar" subtitle={`${cubesText(t.sugar)} a day, at most`} detail={`${num(t.sugar)} g`} />
      <Row title="Water" subtitle={`${plural(t.water / t.glass, 'glass', 'glasses')} a day`} detail={`${litres(t.water)} L`} />
      <Row title="Training" detail={`${plural(t.train, 'day')} a week`} />
      <Row title="Count Calories" toggle={countKcal} onToggle={setCountKcal} />
      <div className="h-start">
        <Button variant="gray" onClick={() => onChange(countKcal)}>
          Change
        </Button>
        <Button
          onClick={() => {
            haptic()
            save(saveHealthTargets({ ...t, countKcal }, deviceZone()))
          }}
        >
          Looks Good
        </Button>
      </div>
    </Section>
  )
}

// ---------- Friends ----------

function Friends({ theirs, today }: { theirs: Record<UID, ShareLevel>; today: DateId }) {
  const uids = Object.keys(theirs)
  const profiles = useProfiles(uids)
  if (uids.length === 0) return null
  const people = uids.map((uid) => ({ uid, person: personFor(profiles, uid) })).sort((a, b) => a.person.name.localeCompare(b.person.name))
  return (
    <Section header="Friends Today" headerStyle="prominent">
      {people.map(({ uid, person }) => (
        <FriendRow key={`${uid}-${theirs[uid]}`} uid={uid} person={person} level={theirs[uid]} today={today} />
      ))}
    </Section>
  )
}

function FriendRow({ uid, person, level, today }: { uid: UID; person: Person; level: ShareLevel; today: DateId }) {
  const nav = useNav()
  const week = useHealthWeek(uid, mondayOf(today), level).data
  const day = week?.days.find((d) => d.date === today)
  const food = week?.foods?.find((f) => f.date === today) ?? null
  const value = day ? dayValue(day, food) : null
  return (
    <PersonRow
      person={person}
      subtitle={day ? dayLine(day, !!food?.eaten.length) : ' '}
      trailing={<ScoreRing key={value === null ? 'empty' : 'score'} value={value} threshold={100} size={34} stroke={4} aria-label={value === null ? 'Nothing logged today' : `${Math.floor(value)}% of today’s targets`} />}
      chevron
      onOpen={() => nav.push(<FriendHealthScreen uid={uid} name={person.name} />, { title: firstName(person.name) })}
    />
  )
}

function Sharing({ mine, onOpen }: { mine: Record<UID, ShareLevel>; onOpen: () => void }) {
  const uids = Object.keys(mine)
  const profiles = useProfiles(uids)
  const names = uids.map((uid) => firstName(personFor(profiles, uid).name)).sort((a, b) => a.localeCompare(b))
  return (
    <Section>
      <Row title="Share With Friends" subtitle={seenBy(names)} leading={<Icon name={names.length === 0 ? 'lock' : 'person2'} size={22} weight={1.8} />} chevron onPress={onOpen} />
    </Section>
  )
}
