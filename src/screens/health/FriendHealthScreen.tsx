// A friend's health, as much of it as they show you (SPEC §13.4): their days, read only. No ranking and no comparing.
import { useState } from 'react'
import { stopSeeingHealth, useHealthShares, useHealthWeek } from '../../data/api.ts'
import { addDays, dayValue, mondayOf, weekDates } from '../../domain/health.ts'
import type { DateId, ShareLevel } from '../../domain/health.ts'
import type { UID } from '../../domain/types.ts'
import { EmptyState, Row, Screen, Section, haptic, useAlert, useNav, useToast } from '../../ui/index.ts'
import { Loading } from '../components/Bits.tsx'
import { firstName } from '../components/people.ts'
import { errorText } from '../friends/parts.tsx'
import { dayTitle, weekdayLetter } from './copy.ts'
import { Aims, FoodSection, SugarCard, TrainingOf, WaterCard } from './day.tsx'
import { useToday } from './hooks.ts'
import { WeekStrip, WeekSwitch } from './parts.tsx'
import { SugarWeekScreen } from './SugarWeekScreen.tsx'

/** A friend's glass isn't shared; theirs is drawn at this size. */
const GLASS_ML = 250

export function FriendHealthScreen({ uid, name }: { uid: UID; name: string }) {
  const shares = useHealthShares()
  const level = shares.data?.theirs[uid]
  const title = `${firstName(name)}’s Health`
  if (!level) {
    return (
      <Screen title={title} titleDisplay="inline">
        {shares.data ? <EmptyState icon="lock" title="Not shared with you" message={`${firstName(name)} stopped showing you this.`} /> : <Loading />}
      </Screen>
    )
  }
  // A new level starts over: what the old one showed is dropped with it.
  return <Shown key={level} uid={uid} name={name} level={level} title={title} />
}

function Shown({ uid, name, level, title }: { uid: UID; name: string; level: ShareLevel; title: string }) {
  const nav = useNav()
  const today = useToday()
  const toast = useToast()
  const { confirm } = useAlert()
  const [picked, setPicked] = useState<DateId | null>(null)
  const [busy, setBusy] = useState(false)
  const date = picked ?? today
  const monday = mondayOf(date)
  const live = useHealthWeek(uid, monday, level)
  const week = live.data
  const day = week?.days.find((d) => d.date === date)
  const food = week?.foods?.find((f) => f.date === date)
  const who = firstName(name)
  const select = (next: DateId) => setPicked(next >= today ? null : next)

  const stop = async () => {
    if (!(await confirm({ title: `Stop seeing ${who}’s health?`, message: `${who} can show it to you again any time.`, confirmLabel: 'Stop', destructive: true }))) return
    setBusy(true)
    try {
      await stopSeeingHealth(uid)
      haptic()
      nav.pop()
    } catch (e) {
      toast({ title: 'Couldn’t change it', message: errorText(e), tone: 'error' })
      setBusy(false)
    }
  }
  return (
    <Screen title={title} subtitle={dayTitle(date, today)}>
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
      {!week || !day ? (
        live.error ? (
          <EmptyState icon="info" title="Can’t load this week" message={live.error.message} />
        ) : (
          <Loading />
        )
      ) : (
        <>
          {food && week.foods && (
            <>
              <SugarCard food={food} week={week.foods} today={today} mine={false} onOpen={() => nav.push(<SugarWeekScreen who={uid} monday={monday} title={`${who}’s Sugar`} />, { title: 'Sugar' })} />
              <FoodSection key={`food-${date}`} food={food} today={today} mine={false} />
            </>
          )}
          <WaterCard key={`water-${date}`} day={day} glass={GLASS_ML} today={today} mine={false} />
          <TrainingOf days={week.days} day={day} today={today} />
          <Aims who={uid} today={today} mine={false} />
        </>
      )}
      <Section>
        <Row title="Stop Seeing This" destructive disabled={busy} onPress={() => void stop()} />
      </Section>
    </Screen>
  )
}

