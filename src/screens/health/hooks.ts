// What every Health screen and sheet needs: the day it is, who sees it, and saving without waiting for the server.
import { useAuth, useHealthShares, useHealthWeek, useProfiles } from '../../data/api.ts'
import type { Created } from '../../data/api.ts'
import { now } from '../../domain/clock.ts'
import { dateIdFor, mondayOf } from '../../domain/health.ts'
import type { DateId, HealthDay, HealthFood } from '../../domain/health.ts'
import { useToast } from '../../ui/index.ts'
import { useNow } from '../components/clock.ts'
import { firstName } from '../components/people.ts'
import { deviceZone } from '../components/zone.ts'
import { personFor } from '../friends/parts.tsx'
import { errorText } from '../money/write.ts'

/** The day it is on this device. A screen left open moves on at midnight. */
export function useToday(): DateId {
  return dateIdFor(useNow(), deviceZone())
}

/** 'HH:MM' on this device, now: the time a new entry shows. */
export function clockNow(): string {
  return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: deviceZone() }).format(now())
}

/** The first names of the friends you show your health to. Null while that loads. */
export function useSeers(): string[] | null {
  const mine = useHealthShares().data?.mine
  const uids = Object.keys(mine ?? {})
  const profiles = useProfiles(uids)
  return mine ? uids.map((uid) => firstName(personFor(profiles, uid).name)).sort((a, b) => a.localeCompare(b)) : null
}

export interface Saving {
  /** What was written shows at once and reaches the server when it can: only a refusal is worth a word. */
  save: (write: Promise<unknown>) => void
  /** Makes something and returns it at once, or says why not and returns null. */
  create: <T>(make: () => Created<T>) => T | null
}

export function useSaving(): Saving {
  const toast = useToast()
  const failed = (e: unknown) => toast({ title: 'Couldn’t save', message: errorText(e), tone: 'error' })
  return {
    save: (write) => {
      write.catch(failed)
    },
    create: (make) => {
      try {
        const { item, saved } = make()
        saved.catch(failed)
        return item
      } catch (e) {
        failed(e)
        return null
      }
    },
  }
}

/** Your day as it is now, for a sheet that stays open while it changes. Null while it loads. */
export function useDay(date: DateId): { day: HealthDay; food: HealthFood } | null {
  const me = useAuth().uid ?? ''
  const week = useHealthWeek(me, mondayOf(date)).data
  const day = week?.days.find((d) => d.date === date)
  const food = week?.foods?.find((f) => f.date === date)
  return day && food ? { day, food } : null
}
