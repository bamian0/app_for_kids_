// Who sees your health (SPEC §13.4): no one, until you say so for each friend. What they see is your choice too.
import { useState } from 'react'
import { shareHealth, useAuth, useHealthShares, useProfiles } from '../../data/api.ts'
import type { ShareLevel } from '../../domain/health.ts'
import type { UID } from '../../domain/types.ts'
import { ActivityIndicator, EmptyState, GlassButton, Row, Screen, Section, haptic, useAlert, useToast } from '../../ui/index.ts'
import { Loading } from '../components/Bits.tsx'
import { firstName } from '../components/people.ts'
import { PersonRow, errorText, personFor, useView } from '../friends/parts.tsx'
import { LEVEL_NAME } from './copy.ts'

const NOTHING = 'Nothing'

/** Asks what a friend may see and saves it. Both the sharing sheet and their page do it this way. */
export function useShareLevel(): { busy: UID | null; choose: (uid: UID, name: string, now: ShareLevel | undefined) => Promise<void> } {
  const toast = useToast()
  const { actionSheet } = useAlert()
  const [busy, setBusy] = useState<UID | null>(null)
  const choose = async (uid: UID, name: string, now: ShareLevel | undefined) => {
    const who = firstName(name)
    const choice = await actionSheet({
      title: `What can ${who} see?`,
      message: 'Today and the days before it, read only.',
      actions: [
        { label: LEVEL_NAME.training },
        { label: LEVEL_NAME.all },
        ...(now ? [{ label: NOTHING, style: 'destructive' as const }] : []),
      ],
    })
    if (!choice) return
    const level = choice === LEVEL_NAME.all ? 'all' : choice === LEVEL_NAME.training ? 'training' : null
    if (level === (now ?? null)) return
    setBusy(uid)
    try {
      await shareHealth(uid, level)
      haptic()
      toast(level ? { title: `${who} sees your health`, message: level === 'all' ? 'Food and sugar included.' : 'Training, water and goals. Not your food.', icon: 'heart', tone: 'success' } : { title: `${who} no longer sees it`, icon: 'lock' })
    } catch (e) {
      toast({ title: 'Couldn’t change it', message: errorText(e), tone: 'error' })
    } finally {
      setBusy(null)
    }
  }
  return { busy, choose }
}

/** At a sheet's root it has a Close; pushed, it goes back. `onFriends` closes the sheet and opens the Friends tab. */
export function ShareSheet({ close, onFriends }: { close?: () => void; onFriends?: () => void }) {
  const me = useAuth().uid
  const { view, loaded } = useView()
  const shares = useHealthShares()
  const friends = view.friends.filter((f) => f.uid !== me)
  const profiles = useProfiles(friends.map((f) => f.uid))
  const { busy, choose } = useShareLevel()
  const people = friends.map((f) => ({ uid: f.uid, person: personFor(profiles, f.uid) })).sort((a, b) => a.person.name.localeCompare(b.person.name))
  return (
    <Screen title="Share With Friends" titleDisplay="inline" leading={close && <GlassButton icon="xmark" aria-label="Close" onClick={close} />}>
      {!loaded || !shares.data ? (
        shares.error ? (
          <EmptyState icon="info" title="Can’t load this" message={shares.error.message} />
        ) : (
          <Loading />
        )
      ) : people.length === 0 ? (
        <>
          <EmptyState icon="person2" title="No friends yet" message="Add a friend first, then choose what they can see. Until then only you see your health." />
          {onFriends && (
            <Section>
              <Row title="Go to Friends" action onPress={onFriends} />
            </Section>
          )}
        </>
      ) : (
        <>
          <Section header="Who Can See It" footer="No one does until you choose them here. Friends in your spaces only ever see a task’s tick.">
            {people.map(({ uid, person }) => {
              const level = shares.data?.mine[uid]
              return (
                <PersonRow
                  key={uid}
                  person={person}
                  subtitle={level ? LEVEL_NAME[level] : 'Sees nothing'}
                  trailing={busy === uid ? <ActivityIndicator /> : undefined}
                  chevron={busy !== uid}
                  onOpen={busy ? undefined : () => void choose(uid, person.name, level)}
                />
              )
            })}
          </Section>
          <Section header="What They See">
            <Row title={LEVEL_NAME.training} subtitle="Your workouts, exercises, water and goals, your own weight too if it’s one of them." />
            <Row title={LEVEL_NAME.all} subtitle="All of that, plus what you eat, your sugar, and your calories if you count them." />
          </Section>
        </>
      )}
    </Screen>
  )
}
