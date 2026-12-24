// Health end to end (SPEC §13), in iPhone-sized browsers against the emulators with the real rules: a first day (targets,
// water, food, sugar over the limit and what to try instead), a workout whose numbers carry over and move a goal, your
// own food from a label for 100 g, sharing with one friend and taking it back while they look, and tasks in a space
// that tick themselves once, by the days in Health.
//
// Time: every phone stands on Thursday, 10:00, of the real current week. `?now=` moves only the phone's clock, the
// emulator judges every write by the real one; Health's rules don't look at dates. For the tasks the stored week is open
// around both times, so the space says "This week’s times are off", which is expected here.
//
// Run alone:
//   npx firebase emulators:exec --only auth,firestore --project demo-stakes "npx playwright test health"
import { expect, test, type Browser, type Page } from '@playwright/test'
import { momentAt, utcOffsetMinutes, weekBounds, weekIdFor } from '../../src/domain/time.ts'
import { createAccount, resetEmulators, setPlan, setSpace, setWeek, weekDoc } from './emulator.ts'
import { setPair } from './friends-seed.ts'
import { TZ, addDays, readHealth, setAim, setDay, setLink, setShare, setTargets, setWorkout } from './health-seed.ts'
import { centerOn, phone, sheet, shown, snap } from './helpers.ts'

const HOUR = 3_600_000
const DAY = 24 * HOUR

// A name that isn't there fails after this, not at the end of the test.
test.use({ actionTimeout: 15_000 })

type Who = { name: string; email: string; password: string }
const person = (name: string, email: string): Who => ({ name, email, password: 'secret123' })
const ANA = person('Ana Silva', 'ana@example.com')
const BEN = person('Ben Carter', 'ben@example.com')
const CLEO = person('Cleo Duarte', 'cleo@example.com')

const REAL = Date.now()
const WEEK = weekIdFor(REAL, TZ)
/** Thursday, 10:00. */
const NOW = momentAt(WEEK, TZ, 3 * 1440 + 600)
const [MON, TUE, WED, THU] = [0, 1, 2, 3].map((n) => addDays(WEEK, n))
const FRIENDS_SINCE = REAL - 40 * DAY

const PUSH = [
  { id: 'e1', name: 'Bench Press', sets: 4, reps: 8, kg: 80 },
  { id: 'e2', name: 'Plank', sets: 3, min: 1 },
]
const RUN = [{ id: 'r1', name: 'Run', min: 28, km: 5 }]

async function setup(): Promise<{ ana: string; ben: string; cleo: string }> {
  await resetEmulators()
  const ana = await createAccount(ANA, '#AF52DE', FRIENDS_SINCE)
  const ben = await createAccount(BEN, '#34C759', FRIENDS_SINCE)
  const cleo = await createAccount(CLEO, '#FF9500', FRIENDS_SINCE)
  for (const friend of [ben, cleo]) await setPair(ana, friend, { by: ana, state: 'friends', at: FRIENDS_SINCE })
  return { ana, ben, cleo }
}

const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true })

async function open(browser: Browser, who: Who, start: 'Health' | 'Spaces' | 'Friends') {
  const p = await phone(browser)
  await p.page.goto(`/?now=${new Date(NOW).toISOString()}`)
  await p.page.getByRole('button', { name: 'I Have an Account' }).click()
  await p.page.getByLabel('Email').fill(who.email)
  await p.page.getByLabel('Password').fill(who.password)
  await p.page.getByRole('button', { name: 'Sign In', exact: true }).click()
  await expect(tab(p.page, 'Spaces')).toHaveAttribute('aria-selected', 'true')
  if (start !== 'Spaces') await tab(p.page, start).click()
  return p
}

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name })
/** A question or a choice over everything else. */
const dialog = (page: Page) => page.locator('.ui-dialog-layer').last()
/** The back button in the bar of the screen on top. */
const back = (page: Page) => front(page, '.ui-bar__back').first().click()
/** On the screen on top: a pushed screen leaves the one below it in the page, hidden from VoiceOver. */
const front = (page: Page, css: string) => page.locator(`.ui-nav__page:not([aria-hidden="true"]) ${css}`).filter({ visible: true })
/** The text of the sugar card: "10 g of 20 g … 10 g left, 2½ cubes". */
const sugar = (page: Page) => front(page, '.h-sugar__open').first()

test('a first day: targets, water, food, and what sugar adds up to', async ({ browser }) => {
  const { ana } = await setup()
  const { page, errors, context } = await open(browser, ANA, 'Health')

  await expect(shown(page, 'Start With These')).toBeVisible()
  await snap(page, 'health-01-first')
  await button(page, 'Looks Good').click()
  await expect(shown(page, 'Start With These')).toBeHidden()
  await expect.poll(() => readHealth(`users/${ana}/health/targets`)).toMatchObject({ sugar: 20, water: 2000, countKcal: true, train: 4 })

  // Water: one tap, one glass, and a full day.
  const more = button(page, 'Add a glass')
  await more.click()
  await expect(shown(page, '7 glasses to go')).toBeVisible()
  for (let i = 0; i < 7; i++) await more.click()
  await expect(shown(page, 'That’s your water for today')).toBeVisible()
  await button(page, 'Take a glass back').click()
  await expect(shown(page, 'One glass to go')).toBeVisible()
  await expect.poll(async () => (await readHealth(`users/${ana}/healthDays/${THU}`))?.water).toBe(1750)

  // Food: a cappuccino has no added sugar; a cola alone is over the limit, and says what else there is.
  await button(page, 'Add Food').click()
  await sheet(page).getByLabel('What did you eat?').fill('cappuccino')
  await sheet(page).getByRole('button', { name: 'Add Cappuccino', exact: true }).click()
  await expect(sheet(page).getByText('Cappuccino added')).toBeVisible()
  await sheet(page).getByLabel('What did you eat?').fill('cola')
  await sheet(page).getByText('Cola', { exact: true }).first().click()
  await expect(sheet(page).getByText('Try Instead')).toBeVisible()
  await snap(page, 'health-02-food')
  await sheet(page).getByRole('button', { name: 'Add to Today' }).click()
  await expect(sheet(page).getByText('Cola added')).toBeVisible()
  await sheet(page).getByRole('button', { name: 'Done' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(sugar(page)).toContainText('34 g of 20 g')
  await expect(sugar(page)).toContainText('14 g over. Tomorrow starts at zero.')
  await snap(page, 'health-03-over')

  // Half of it, then none: editing and deleting what was logged.
  await button(page, /^Cola/).click()
  await sheet(page).getByRole('button', { name: 'Less: Portions' }).click()
  await expect(sheet(page).getByText('½ × 330 ml can')).toBeVisible()
  await sheet(page).getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(sugar(page)).toContainText('17 g of 20 g')
  await button(page, /^Cola/).click()
  await sheet(page).getByRole('button', { name: 'Delete' }).click()
  await expect(sugar(page)).toContainText('20 g left, 5 cubes')

  // Another day's page, and back; then everything is still there after a restart.
  await tab(page, 'Health').waitFor()
  await page.getByRole('tab', { name: /^Yesterday/ }).click()
  await expect(button(page, 'Add What You Ate')).toBeVisible()
  await button(page, 'Back to today').click()
  await page.reload()
  await expect(button(page, /^Cappuccino/)).toBeVisible()
  await expect(shown(page, 'One glass to go')).toBeVisible()
  await expect(shown(page, 'Only you see this.')).toBeVisible()
  expect(errors).toEqual([])
  await context.close()
})

test('a workout: ticking it off, a new best, and the numbers for next time', async ({ browser }) => {
  const { ana } = await setup()
  await setTargets(ana)
  await setWorkout(ana, 'w1', 'Push Day', PUSH)
  await setAim(ana, 'a1', { name: 'Bench Press', unit: 'kg', from: 60, target: 100, log: { [MON]: 80 } })
  const { page, errors, context } = await open(browser, ANA, 'Health')

  await button(page, 'Push Day').click()
  await expect(shown(page, '4 × 8 · 80 kg')).toBeVisible()
  // Heavier today.
  await button(page, /^Bench Press/).first().click()
  await sheet(page).getByRole('button', { name: 'More: Weight' }).click()
  await sheet(page).getByRole('button', { name: 'Save' }).click()
  await expect(shown(page, '4 × 8 · 82.5 kg')).toBeVisible()
  await page.getByRole('checkbox', { name: 'Bench Press' }).click()
  await expect(shown(page, 'New best: Bench Press, 82.5 kg')).toBeVisible()
  await page.getByRole('checkbox', { name: 'Plank' }).click()
  await expect(shown(page, 'Push Day done')).toBeVisible()
  await expect(shown(page, '1 of 4 this week')).toBeVisible()
  await centerOn(shown(page, 'Aiming For'))
  await expect(shown(page, '82.5 of 100 kg')).toBeVisible()
  await snap(page, 'health-04-training')
  // The saved workout has the new numbers for next time.
  await expect.poll(async () => ((await readHealth(`users/${ana}/workouts/w1`))?.exercises as { kg?: number }[])[0].kg).toBe(82.5)
  await expect.poll(async () => (await readHealth(`users/${ana}/aims/a1`))?.log).toEqual({ [MON]: 80, [THU]: 82.5 })

  // Yesterday was a rest day, said after the fact.
  await page.getByRole('tab', { name: /^Yesterday/ }).click()
  await button(page, 'Rest Day').click()
  await expect(shown(page, 'Rest day')).toBeVisible()
  await expect.poll(async () => (await readHealth(`users/${ana}/healthDays/${WED}`))?.rest).toBe(true)
  expect(errors).toEqual([])
  await context.close()
})

test('your own food, from a label for 100 g', async ({ browser }) => {
  const { ana } = await setup()
  await setTargets(ana)
  const { page, errors, context } = await open(browser, ANA, 'Health')
  await button(page, 'Add Food').click()
  await sheet(page).getByLabel('What did you eat?').fill('grandma’s bar')
  await sheet(page).getByRole('button', { name: /Yourself$/ }).click()
  await expect(sheet(page).getByLabel('Name')).toHaveValue('Grandma’s bar')
  await sheet(page).getByRole('radio', { name: '100 g or ml' }).click()
  await sheet(page).getByLabel('Calories').fill('450')
  await sheet(page).getByLabel('Sugar', { exact: true }).fill('30')
  await sheet(page).getByLabel('One Portion').fill('40 g')
  await snap(page, 'health-05-own')
  await sheet(page).getByRole('button', { name: 'Add', exact: true }).click()
  await sheet(page).getByRole('button', { name: 'Done' }).click()
  await expect(sugar(page)).toContainText('12 g of 20 g')
  await expect(button(page, /^Grandma’s bar/).first()).toContainText('180 kcal')
  // It's in the list from now on.
  await button(page, 'Add Food').click()
  await sheet(page).getByLabel('What did you eat?').fill('grand')
  await expect(sheet(page).getByRole('button', { name: 'Add Grandma’s bar' })).toBeVisible()
  expect(errors).toEqual([])
  await context.close()
})

test('only the friend you approve sees it, only as much as you say, and only until you stop', async ({ browser }) => {
  const { ana, ben, cleo } = await setup()
  await setTargets(ana)
  await setDay(ana, THU, { water: 1000, workout: { from: 'w1', name: 'Push Day', exercises: PUSH, done: ['e1'] }, eaten: [['08:05', 'cola']] })
  await setShare(cleo, ana, 'training', FRIENDS_SINCE)
  await setDay(cleo, THU, { water: 1500, workout: { name: 'Run', exercises: RUN, done: ['r1'] } })
  const his = await open(browser, BEN, 'Friends')
  const hers = await open(browser, ANA, 'Health')

  // Nobody sees anything yet: Ben's page of Ana offers only what Ana can see of his.
  await button(his.page, /Ana Silva/).first().click()
  await expect(button(his.page, 'What Ana Sees')).toContainText('Nothing')
  await expect(button(his.page, /^Ana’s Health/)).toBeHidden()

  // Ana sees Cleo, who shares, but not Cleo's food.
  await centerOn(button(hers.page, /^Share With Friends/))
  await button(hers.page, /Cleo Duarte/).click()
  await expect(shown(hers.page, 'Cleo’s Health')).toBeVisible()
  await expect(shown(hers.page, '1.5')).toBeVisible()
  await expect(front(hers.page, '.h-sugar')).toHaveCount(0)
  await back(hers.page)

  // Training and water first.
  await button(hers.page, /^Share With Friends/).click()
  await expect(sheet(hers.page).getByRole('button', { name: 'Ben Carter, Sees nothing' })).toBeVisible()
  await sheet(hers.page).getByRole('button', { name: /Ben Carter/ }).click()
  await dialog(hers.page).getByRole('button', { name: 'Training and Water', exact: true }).click()
  await expect(sheet(hers.page).getByRole('button', { name: /^Ben Carter, .*Training and Water/ })).toBeVisible()
  await expect(sheet(hers.page).getByRole('button', { name: 'Cleo Duarte, Sees nothing' })).toBeVisible()
  await snap(hers.page, 'health-06-share')
  await expect.poll(() => readHealth(`healthShares/${ana}_${ben}`)).toMatchObject({ owner: ana, viewer: ben, level: 'training' })

  await button(his.page, /^Ana’s Health/).click()
  await expect(shown(his.page, 'Push Day')).toBeVisible()
  await expect(front(his.page, '.h-sugar')).toHaveCount(0)
  await expect(shown(his.page, 'Cola')).toBeHidden()

  // Everything: her food appears on the page Ben has open, and what she adds follows.
  await sheet(hers.page).getByRole('button', { name: /Ben Carter/ }).click()
  await dialog(hers.page).getByRole('button', { name: 'Everything', exact: true }).click()
  await expect(sheet(hers.page).getByRole('button', { name: /^Ben Carter, .*Everything/ })).toBeVisible()
  await expect(shown(his.page, 'Cola')).toBeVisible()
  await expect(sugar(his.page)).toContainText('34 g of 20 g')
  await snap(his.page, 'health-07-friend')

  // A goal can be her own weight, so a new one says who would see it.
  await sheet(hers.page).getByRole('button', { name: 'Close' }).click()
  await expect(hers.page.getByRole('dialog')).toHaveCount(0)
  await button(hers.page, 'Add a Goal').click()
  await expect(sheet(hers.page).getByText('Ben will see this goal.')).toBeVisible()
  await sheet(hers.page).getByRole('button', { name: 'Cancel' }).click()
  await expect(hers.page.getByRole('dialog')).toHaveCount(0)

  // And nothing again, while he looks.
  await button(hers.page, /^Share With Friends/).click()
  await sheet(hers.page).getByRole('button', { name: /Ben Carter/ }).click()
  await dialog(hers.page).getByRole('button', { name: 'Nothing', exact: true }).click()
  await expect(shown(his.page, 'Not shared with you')).toBeVisible()
  await expect(shown(his.page, 'Cola')).toBeHidden()
  expect(await readHealth(`healthShares/${ana}_${ben}`)).toBeNull()

  // Ana stops seeing Cleo's from Cleo's page.
  await sheet(hers.page).getByRole('button', { name: 'Close' }).click()
  await expect(hers.page.getByRole('dialog')).toHaveCount(0)
  await button(hers.page, /Cleo Duarte/).click()
  await button(hers.page, 'Stop Seeing This').click()
  await dialog(hers.page).getByRole('button', { name: 'Stop', exact: true }).click()
  await expect(button(hers.page, /Cleo Duarte/)).toBeHidden()
  await expect.poll(() => readHealth(`healthShares/${cleo}_${ana}`)).toBeNull()
  expect([...his.errors, ...hers.errors]).toEqual([])
  await his.context.close()
  await hers.context.close()
})

test('a task ticks itself when the days are there, once, and friends see only the tick', async ({ browser }) => {
  const { ana, ben } = await setup()
  const targets = await setTargets(ana)
  await setDay(ana, MON, { water: 2000, workout: { name: 'Push Day', exercises: PUSH, done: ['e1', 'e2'] }, eaten: [['12:00', 'chicken']] })
  await setDay(ana, TUE, { water: 2000, workout: { name: 'Run', exercises: RUN, done: ['r1'] }, eaten: [['12:00', 'cola']] })
  await setDay(ana, WED, { water: 2000, rest: true, eaten: [['12:00', 'apple']] }, targets)
  await setDay(ana, THU, { water: 1750, workout: { name: 'Push Day', exercises: PUSH, done: [] } })
  await setSpace('crew', { name: 'Morning Crew', reward: 'Dinner on me', penalty: 'Car wash', members: [ana, ben], timezone: TZ, utcOffsetMin: utcOffsetMinutes(TZ, REAL), inviteCode: 'MCREW234', at: FRIENDS_SINCE })
  const week = weekBounds(WEEK, TZ)
  await setWeek('crew', WEEK, {
    startAt: week.startAt,
    lockAt: Math.min(REAL, NOW) - HOUR,
    reviewOpenAt: Math.max(REAL, NOW) + DAY,
    deadlineAt: Math.max(REAL, NOW) + 2 * DAY,
    members: [ana, ben],
    submittedBy: [],
  })
  await setPlan('crew', WEEK, ana, [{ id: 't1', title: 'Gym 3 times' }, { id: 't2', title: 'Water 4 days' }, { id: 't3', title: 'Read', subs: ['s1|Monday'] }, { id: 't4', title: '2 days low on sugar' }], week.startAt + HOUR)
  await setPlan('crew', WEEK, ben, [{ id: 'b1', title: 'Finish the edit' }], week.startAt + HOUR)
  // Linked weeks ago and ticked last week: it goes on by itself.
  await setLink(ana, 'crew', 'water 4 days', 'water', 4, addDays(WEEK, -7))
  const done = async () => ((await weekDoc('crew', WEEK).collection('progress').doc(ana).get()).get('done') ?? {}) as Record<string, boolean>

  const { page, errors, context } = await open(browser, ANA, 'Spaces')
  await button(page, /Morning Crew/).first().click()
  await expect(button(page, /^Water 4 days/)).toContainText('3 of 4 days')

  // The switch in the task sheet: the title says how many days.
  await button(page, /^Gym 3 times/).click()
  await sheet(page).getByRole('switch', { name: 'Ticks Itself From Health' }).click()
  await expect(sheet(page).getByText('Ticked once you’ve trained on 3 days this week.')).toBeVisible()
  await snap(page, 'health-08-switch')
  await sheet(page).getByRole('button', { name: 'Done' }).click()
  await expect(button(page, /^Gym 3 times/)).toContainText('2 of 3 days')
  await button(page, /^2 days low on sugar/).click()
  await sheet(page).getByRole('switch', { name: 'Ticks Itself From Health' }).click()
  await sheet(page).getByRole('radio', { name: 'Low Sugar' }).click()
  await expect(sheet(page).getByText('Ticked once you’ve stayed under your sugar limit on 2 days this week.')).toBeVisible()
  await sheet(page).getByRole('button', { name: 'Done' }).click()
  // Monday and Wednesday were: it's ticked right away. The others aren't there yet.
  await expect(shown(page, '“2 days low on sugar” is ticked')).toBeVisible()
  await expect.poll(done).toEqual({ t4: true })

  // The last exercise day and the last glass, in Health.
  await back(page)
  await tab(page, 'Health').click()
  await page.getByRole('checkbox', { name: 'Plank' }).click()
  await expect(shown(page, '“Gym 3 times” is ticked')).toBeVisible()
  await button(page, 'Add a glass').click()
  // The banner quotes the task the way it's written in the list.
  await expect(shown(page, /“Water 4 days” is ticked/)).toBeVisible()
  await expect.poll(done).toEqual({ t1: true, t2: true, t4: true })
  await tab(page, 'Spaces').click()
  await button(page, /Morning Crew/).first().click()
  await expect(button(page, /^Gym 3 times/)).toContainText('3 of 3 days')
  await centerOn(button(page, /^Gym 3 times/))
  await snap(page, 'health-09-ticked')

  // Taken back by hand it stays that way, also after a restart.
  await page.getByRole('checkbox', { name: 'Gym 3 times' }).click()
  await expect.poll(done).toEqual({ t1: false, t2: true, t4: true })
  await page.reload()
  await button(page, /Morning Crew/).first().click()
  await expect(button(page, /^Gym 3 times/)).toContainText('3 of 3 days')
  await page.waitForTimeout(1500)
  await expect(page.getByRole('checkbox', { name: 'Gym 3 times' })).not.toBeChecked()

  // The targets list the links, and turn them off.
  await back(page)
  await tab(page, 'Health').click()
  await button(page, 'Your targets').click()
  await centerOn(sheet(page).getByText('Tasks That Tick Themselves'))
  await expect(sheet(page).getByRole('button', { name: /^Gym 3 times/ })).toContainText('Morning Crew · Training, 3 days a week')
  await sheet(page).getByRole('button', { name: /^Gym 3 times/ }).click()
  await dialog(page).getByRole('button', { name: 'Turn Off', exact: true }).click()
  await expect(sheet(page).getByRole('button', { name: /^Gym 3 times/ })).toBeHidden()

  // Ben sees ticks, and nothing of how they came about.
  const his = await open(browser, BEN, 'Spaces')
  await button(his.page, /Morning Crew/).first().click()
  await expect(shown(his.page, 'Water 4 days')).toBeVisible()
  await expect(shown(his.page, /of \d days/)).toBeHidden()
  await expect(shown(his.page, '2 of 4 done')).toBeVisible()
  expect([...errors, ...his.errors]).toEqual([])
  await his.context.close()
  await context.close()
})
