// Friends add tasks to your list (SPEC §14) end to end, in iPhone-sized browsers against the emulators with the real
// rules: a task waits on a friend's list and counts once accepted (before the lock, after it, and once this week takes no
// more), declined with "Lena passed", and taken back.
//
// Time, as in batch25.spec.ts: the week's stored window is seeded around the real time, because the emulator judges every
// write by it; the screens then may say "This week’s times are off", which is expected here.
//
// Run alone:
//   npx firebase emulators:exec --only auth,firestore --project demo-stakes "npx playwright test offers"
import { expect, test, type Locator, type Page } from '@playwright/test'
import { addWeeks, utcOffsetMinutes, weekIdFor } from '../../src/domain/time.ts'
import { createAccount, db, resetEmulators, setPlan, setSpace, setWeek, ts, type SeedTask } from './emulator.ts'
import { centerOn, phone, sheet, shown, snap } from './helpers.ts'

// A step that can't find its button fails in seconds instead of using up the whole test's time.
test.use({ actionTimeout: 30_000 })

const HOUR = 60 * 60_000
const DAY = 24 * HOUR
const TZ = 'Europe/Rome'

type Who = { name: string; email: string; password: string }
const person = (name: string, email: string): Who => ({ name, email, password: 'secret123' })
const LENA = person('Lena Fischer', 'lena@example.com')
const SAM = person('Sam Okafor', 'sam@example.com')
const KIM = person('Kim Park', 'kim@example.com')

const SPACE_ID = 'film-club'
const SPACE = { name: 'Film Club', reward: 'Dinner at Da Enzo, on them', penalty: 'Coffee for everyone, for a week' }
const SWIM: SeedTask = { id: 'l1', title: 'Swim 3 times' }
const RUN: SeedTask = { id: 's1', title: 'Run 20 km' }

// ---------- Seeding ----------

/** Lena and Sam play in Film Club, Kim only rates. This real week locks and opens its reviews at these offsets from now. */
async function filmClub(t0: number, lock: number, reviews: number) {
  await resetEmulators()
  const at = t0 - 60 * DAY
  const [lena, sam, kim] = [await createAccount(LENA, '#AF52DE', at), await createAccount(SAM, '#34C759', at), await createAccount(KIM, '#FF2D55', at)]
  const members = [lena, sam, kim]
  await setSpace(SPACE_ID, { ...SPACE, members, judges: [kim], timezone: TZ, utcOffsetMin: utcOffsetMinutes(TZ, t0), inviteCode: 'FCLB2345', at: t0 - 50 * DAY })
  const week = weekIdFor(t0, TZ)
  await setWeek(SPACE_ID, week, { startAt: t0 - 3 * DAY, lockAt: t0 + lock, reviewOpenAt: t0 + reviews, deadlineAt: t0 + reviews + DAY, members, judges: [kim], submittedBy: [] })
  await setPlan(SPACE_ID, week, lena, [SWIM], t0 - 3 * DAY)
  await setPlan(SPACE_ID, week, sam, [RUN], t0 - 3 * DAY)
  return { lena, sam, kim, week }
}

const offersRef = () => db.collection(`spaces/${SPACE_ID}/offers`)
/** An offer as offerTask leaves it. */
async function setOffer(to: string, by: string, slot: number, title: string, week: string, at: number, steps?: string[]): Promise<void> {
  await offersRef().doc(`${to}_${by}_${slot}`).set({ to, by, task: `f_${by}_abcdefgh0${slot}`, title, ...(steps ? { steps } : {}), week, at: ts(at) })
}
const stored = async () => (await offersRef().get()).docs.map((d) => d.data())
const tasksOf = async (week: string, uid: string) => ((await db.doc(`spaces/${SPACE_ID}/weeks/${week}/plans/${uid}`).get()).get('tasks') ?? []) as SeedTask[]

// ---------- Browser ----------

const spacesTab = (page: Page) => page.getByRole('tab', { name: /^Spaces/ })

async function signIn(page: Page, who: Who): Promise<void> {
  await page.goto('/')
  await page.getByRole('button', { name: 'I Have an Account' }).click()
  await page.getByLabel('Email').fill(who.email)
  await page.getByLabel('Password').fill(who.password)
  await page.getByRole('button', { name: 'Sign In', exact: true }).click()
  await expect(spacesTab(page)).toHaveAttribute('aria-selected', 'true')
}

const spaceCard = (page: Page) => page.getByRole('button', { name: new RegExp(SPACE.name) }).first()
async function openSpace(page: Page): Promise<void> {
  await spaceCard(page).click()
  await expect(page.getByRole('heading', { name: SPACE.name })).toBeVisible()
}

/** A member's card on the screen on top. */
const card = (page: Page, name: string) =>
  page
    .locator('.ui-nav__page:not([aria-hidden="true"]) .ui-section')
    .filter({ visible: true })
    .filter({ has: page.locator('.ui-row__title').filter({ hasText: new RegExp(`^${name}$`) }) })
    .first()
/** A friend's task that waits, on either side. */
const waiting = (scope: Page | Locator, title: string) => scope.getByRole('group', { name: new RegExp(`^${title}, `) }).filter({ visible: true })
const toast = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text }).first()

async function closeAll(...phones: { context: { close: () => Promise<void> }; errors: string[] }[]): Promise<void> {
  for (const p of phones) expect(p.errors).toEqual([])
  for (const p of phones) await p.context.close()
}

// =====================================================================================================

test('a friend’s task waits on your list and counts once you accept it', async ({ browser }) => {
  const t0 = Date.now()
  const { lena: lenaUid, sam: samUid, week } = await filmClub(t0, DAY, 2 * DAY)
  const l = await phone(browser)
  const s = await phone(browser)
  const [lena, sam] = [l.page, s.page]
  const TITLE = 'Call the festival office'

  await test.step('Sam adds a task with a step to Lena’s list', async () => {
    await signIn(sam, SAM)
    await openSpace(sam)
    const hers = card(sam, LENA.name)
    const add = hers.getByRole('button', { name: 'Add a Task for Lena', exact: true })
    await expect(add).toBeVisible()
    // Nobody adds to the list of someone who only rates: there is none.
    await expect(sam.getByRole('button', { name: 'Add a Task for Kim' })).toHaveCount(0)
    await centerOn(add)
    await snap(sam, 'offers-01-add-row')
    await add.click()
    const form = sheet(sam)
    const submit = form.getByRole('button', { name: 'Add to Lena’s List', exact: true })
    await expect(submit).toBeDisabled()
    await expect(shown(form, 'Lena sees it right away. It counts once Lena accepts it.')).toBeVisible()
    await form.getByLabel('Title', { exact: true }).fill(TITLE)
    await form.getByRole('button', { name: 'Add Step', exact: true }).click()
    await form.getByLabel('Step 1', { exact: true }).fill('Ask about the deadline')
    await expect(form.getByRole('radio', { name: 'This Week', exact: true })).toHaveAttribute('aria-checked', 'true')
    await expect(form.getByRole('radio', { name: 'Next Week', exact: true })).toBeVisible()
    await snap(sam, 'offers-02-sheet')
    await submit.click()
    await expect(sam.getByRole('dialog')).toHaveCount(0)
    await expect(toast(sam, 'Added to Lena’s list')).toBeVisible()
    await expect(waiting(hers, TITLE)).toContainText('From you, waiting for Lena')
    await centerOn(waiting(hers, TITLE))
    await snap(sam, 'offers-03-waiting-for-lena')
    expect(await stored()).toEqual([
      expect.objectContaining({ to: lenaUid, by: samUid, title: TITLE, steps: ['Ask about the deadline'], week, task: expect.stringMatching(new RegExp(`^f_${samUid}_[a-z0-9]{10}$`)) }),
    ])
  })

  await test.step('Lena finds it from the badge and the space’s card, and accepts it', async () => {
    await signIn(lena, LENA)
    await expect(lena.getByRole('tab', { name: 'Spaces, 1 new', exact: true })).toBeVisible()
    await expect(spaceCard(lena)).toContainText('New task from Sam')
    await snap(lena, 'offers-04-spaces-badge')
    await openSpace(lena)
    const offer = waiting(lena, TITLE)
    await expect(offer).toContainText('From Sam')
    await expect(offer).toContainText('Ask about the deadline')
    await centerOn(offer)
    await snap(lena, 'offers-05-waiting-on-your-list')
    await offer.getByRole('button', { name: `Accept ${TITLE}`, exact: true }).click()
    await expect(offer).toHaveCount(0)
    // On the list like any other: a field you can still edit, with who it came from.
    const field = lena.locator('.s-task').filter({ visible: true }).filter({ has: lena.locator('textarea', { hasText: TITLE }) })
    await expect(field).toContainText('From Sam')
    await expect.poll(async () => (await tasksOf(week, lenaUid)).map((t) => t.title)).toEqual([SWIM.title, TITLE])
    await expect.poll(stored).toEqual([])
    await centerOn(field)
    await snap(lena, 'offers-06-accepted')
    await lena.getByRole('button', { name: 'Back to Spaces', exact: true }).click()
    await expect(lena.getByRole('tab', { name: 'Spaces', exact: true })).toBeVisible()
  })

  await test.step('Sam sees it on Lena’s list, no longer waiting', async () => {
    const hers = card(sam, LENA.name)
    await expect(waiting(hers, TITLE)).toHaveCount(0)
    await expect(hers.locator('.tk-row').filter({ hasText: TITLE })).toContainText('From you')
    await expect(shown(hers, 'Ask about the deadline', true)).toBeVisible()
  })

  await closeAll(l, s)
})

test('after the lock accepting is final; declined and taken back', async ({ browser }) => {
  const t0 = Date.now()
  const { lena: lenaUid, sam: samUid, week } = await filmClub(t0, -DAY, DAY)
  await setOffer(lenaUid, samUid, 1, 'Run 5 km', week, t0 - 3 * HOUR)
  await setOffer(lenaUid, samUid, 2, 'Clean the lenses', week, t0 - 2 * HOUR)
  await setOffer(lenaUid, samUid, 3, 'Back up the footage', week, t0 - HOUR, ['Card A', 'Card B'])
  const l = await phone(browser)
  const s = await phone(browser)
  const [lena, sam] = [l.page, s.page]
  await signIn(lena, LENA)
  await expect(lena.getByRole('tab', { name: 'Spaces, 3 new', exact: true })).toBeVisible()
  await expect(spaceCard(lena)).toContainText('3 new tasks from Sam')
  await openSpace(lena)
  await signIn(sam, SAM)
  await openSpace(sam)
  const hers = card(sam, LENA.name)

  await test.step('Accept says it’s final, and adds it with the day', async () => {
    await expect(waiting(lena, 'Run 5 km')).toBeVisible()
    await centerOn(waiting(lena, 'Clean the lenses'))
    await snap(lena, 'offers-07-locked-waiting')
    await lena.getByRole('button', { name: 'Accept Run 5 km', exact: true }).click()
    const alert = lena.getByRole('alertdialog')
    await expect(alert).toContainText('Accept “Run 5 km”?')
    await expect(alert).toContainText('Your list is locked, so once it’s added it can’t be edited or removed.')
    await snap(lena, 'offers-08-accept-final')
    await alert.getByRole('button', { name: 'Accept', exact: true }).click()
    await expect(waiting(lena, 'Run 5 km')).toHaveCount(0)
    const row = lena.locator('.tk-row').filter({ visible: true }).filter({ hasText: 'Run 5 km' })
    await expect(row).toContainText('From Sam')
    await expect(row).toContainText(/Added \w+/)
    expect((await tasksOf(week, lenaUid)).map((t) => t.title)).toEqual([SWIM.title, 'Run 5 km'])
    await centerOn(row)
    await snap(lena, 'offers-09-locked-accepted')
  })

  await test.step('Declined: Sam sees that Lena passed, and clears it', async () => {
    await lena.getByRole('button', { name: 'Decline Clean the lenses', exact: true }).click()
    const ask = lena.getByRole('dialog', { name: 'Decline “Clean the lenses”?', exact: true })
    await expect(ask).toContainText('Sam will see that you passed.')
    await ask.getByRole('button', { name: 'Decline', exact: true }).click()
    await expect(waiting(lena, 'Clean the lenses')).toHaveCount(0)
    await expect(waiting(hers, 'Clean the lenses')).toContainText('Lena passed')
    await centerOn(waiting(hers, 'Clean the lenses'))
    await snap(sam, 'offers-10-passed')
    await sam.getByRole('button', { name: 'Clear Clean the lenses', exact: true }).click()
    await expect(waiting(hers, 'Clean the lenses')).toHaveCount(0)
  })

  await test.step('Taken back: it leaves Lena’s list', async () => {
    await expect(waiting(lena, 'Back up the footage')).toBeVisible()
    await sam.getByRole('button', { name: 'Take back Back up the footage', exact: true }).click()
    await expect(waiting(hers, 'Back up the footage')).toHaveCount(0)
    await expect(waiting(lena, 'Back up the footage')).toHaveCount(0)
    expect(await stored()).toEqual([])
  })

  await closeAll(l, s)
})

test('once this week’s reviews are open, a friend’s task goes to next week', async ({ browser }) => {
  const t0 = Date.now()
  const { lena: lenaUid, week } = await filmClub(t0, -2 * DAY, -HOUR)
  const next = addWeeks(week, 1)
  const l = await phone(browser)
  const s = await phone(browser)
  const [lena, sam] = [l.page, s.page]

  await test.step('Sam can add one whenever: the sheet says where it goes', async () => {
    await signIn(sam, SAM)
    await openSpace(sam)
    await sam.getByRole('button', { name: 'Add a Task for Lena', exact: true }).click()
    const form = sheet(sam)
    await expect(shown(form, 'This week takes no more tasks.')).toBeVisible()
    await expect(form.getByRole('radio', { name: 'This Week', exact: true })).toHaveCount(0)
    await form.getByLabel('Title', { exact: true }).fill('Book the studio')
    await snap(sam, 'offers-11-next-week-sheet')
    await form.getByRole('button', { name: 'Add to Lena’s List', exact: true }).click()
    await expect(toast(sam, 'Added to Lena’s list')).toBeVisible()
  })

  await test.step('Lena finds it from this week, on next week’s list', async () => {
    await signIn(lena, LENA)
    await openSpace(lena)
    const pointer = lena.getByRole('button', { name: /^New task from Sam/ }).filter({ visible: true })
    await expect(pointer).toContainText('Waiting on your list for next week.')
    await centerOn(pointer)
    await snap(lena, 'offers-12-pointer')
    await pointer.click()
    await expect(waiting(lena, 'Book the studio')).toContainText('From Sam')
    await snap(lena, 'offers-13-next-week-list')
    await lena.getByRole('button', { name: 'Accept Book the studio', exact: true }).click()
    await expect.poll(async () => (await tasksOf(next, lenaUid)).map((t) => t.title)).toEqual(['Book the studio'])
    await expect.poll(stored).toEqual([])
  })

  await closeAll(l, s)
})
