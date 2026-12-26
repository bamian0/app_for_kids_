// The liquid motion (SPEC §16) under real touches: the lens of the tab bar and of the pickers, the press of a button,
// and a sheet that grows out of what was tapped. What matters is what's left when it ends: the right place picked once,
// and no trace of the animation on anything. On the component gallery, so no accounts are needed.
//
//   npx firebase emulators:exec --only auth,firestore --project demo-stakes "npx playwright test liquid"
import { expect, test, type Locator, type Page } from '@playwright/test'

test.use({ actionTimeout: 30_000 })

/** A finger, moved by hand: Playwright's own touchscreen can only tap. */
async function finger(page: Page) {
  const cdp = await page.context().newCDPSession(page)
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', at?: { x: number; y: number }) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at ? [at] : [] })
  return {
    down: (x: number, y: number) => send('touchStart', { x, y }),
    up: () => send('touchEnd'),
    /** In steps, over about `ms`. */
    async drag(from: { x: number; y: number }, to: { x: number; y: number }, ms = 260) {
      const steps = 12
      for (let i = 1; i <= steps; i++) {
        await send('touchMove', { x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps })
        await page.waitForTimeout(ms / steps)
      }
    },
  }
}

async function middle(of: Locator) {
  const b = await of.boundingBox()
  if (!b) throw new Error('not on screen')
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
}

/** Inline styles the motion leaves on elements: none, once everything has come to rest. */
const traces = (page: Page) =>
  page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>('*'))
      .filter((el) => el.style.clipPath || el.style.scale || el.style.translate || el.style.willChange || el.matches('.ui-lens, [data-lit]'))
      .map((el) => `${el.className || el.tagName}: ${el.getAttribute('style') ?? ''}`),
  )

const lens = (page: Page) => page.locator('.ui-lens')
const tab = (page: Page, name: string) => page.getByRole('tab', { name })
const option = (page: Page, name: string) => page.getByRole('radio', { name, exact: true })

test.describe('the tab bar', () => {
  test.beforeEach(({ page }) => page.goto('/gallery.html?tabs'))

  test('picks by a tap, by a drag along it, and by holding a tab', async ({ page }) => {
    const touch = await finger(page)
    const picks = await page.evaluateHandle(() => {
      const seen: string[] = []
      new MutationObserver(() => {
        const now = document.querySelector('.ui-tab-bar [aria-selected="true"]')?.textContent ?? ''
        if (seen.at(-1) !== now) seen.push(now)
      }).observe(document.querySelector('.ui-tab-bar')!, { subtree: true, attributes: true, attributeFilter: ['aria-selected'] })
      return seen
    })

    await tab(page, 'Overview').tap()
    await expect(tab(page, 'Overview')).toHaveAttribute('aria-selected', 'true')
    await expect(lens(page)).toHaveCount(0)

    // Along the bar, past Health and Goals, and let go over Friends.
    const from = await middle(tab(page, 'Overview'))
    const to = await middle(tab(page, 'Friends'))
    await touch.down(from.x, from.y)
    await touch.drag(from, to)
    await expect(lens(page)).toHaveCount(1)
    await expect(tab(page, 'Overview')).toHaveAttribute('aria-selected', 'true')
    await touch.up()
    await expect(tab(page, 'Friends')).toHaveAttribute('aria-selected', 'true')
    await expect(lens(page)).toHaveCount(0)

    // Held in one place for longer than a tap.
    const goals = await middle(tab(page, 'Goals'))
    await touch.down(goals.x, goals.y)
    await page.waitForTimeout(600)
    await touch.up()
    await expect(tab(page, 'Goals')).toHaveAttribute('aria-selected', 'true')
    await expect(lens(page)).toHaveCount(0)

    // Every one of them once, and none on the way.
    expect(await picks.jsonValue()).toEqual(['Overview', '2Friends', 'Goals'])
    await expect.poll(() => traces(page)).toEqual([])
  })

  test('goes back when a drag is let go where it began', async ({ page }) => {
    const touch = await finger(page)
    const from = await middle(tab(page, 'Spaces'))
    const over = await middle(tab(page, 'Health'))
    await touch.down(from.x, from.y)
    await touch.drag(from, over)
    await touch.drag(over, from)
    await touch.up()
    await expect(lens(page)).toHaveCount(0)
    await expect(tab(page, 'Spaces')).toHaveAttribute('aria-selected', 'true')
    await expect.poll(() => traces(page)).toEqual([])
  })
})

test('a tap counts however soon it comes after a drag', async ({ page }) => {
  await page.goto('/gallery.html')
  const touch = await finger(page)
  await page.getByRole('radiogroup', { name: 'Week' }).evaluate((el) => el.scrollIntoView({ block: 'center' }))
  const week = await middle(option(page, 'This Week'))
  const month = await middle(option(page, 'Month'))
  const bell = await middle(page.getByRole('button', { name: 'Reminders' }))
  await touch.down(week.x, week.y)
  await touch.drag(week, month)
  await touch.up()
  await touch.down(bell.x, bell.y)
  await touch.up()
  await expect(option(page, 'Month')).toHaveAttribute('aria-checked', 'true')
  await expect(page.locator('.ui-banner')).toHaveCount(1)
})

test('going back, the page under it takes a tap before the last of the old one has crept away', async ({ page }) => {
  await page.goto('/gallery.html')
  const touch = await finger(page)
  const bell = await middle(page.getByRole('button', { name: 'Reminders' }))
  await page.getByRole('button', { name: 'Push a screen' }).tap()
  const pages = page.locator('.ui-nav__page')
  await expect(pages).toHaveCount(2)
  await expect.poll(() => pages.nth(1).evaluate((el) => el.style.transform)).toBe('')
  await pages.nth(1).locator('.ui-bar__back').tap()
  const there = await page.waitForFunction(() => {
    const [under, ...over] = Array.from(document.querySelectorAll<HTMLElement>('.ui-nav__page'))
    return !under.inert && { left: over.length, shut: over.every((el) => el.inert) }
  })
  await touch.down(bell.x, bell.y)
  await touch.up()
  expect(await there.jsonValue()).toEqual({ left: 1, shut: true })
  await expect(page.locator('.ui-banner')).toHaveCount(1)
  await expect(pages).toHaveCount(1)
  await expect(pages.first()).not.toHaveAttribute('aria-hidden')
})

test('a mouse let go somewhere else picks nothing and leaves nothing floating', async ({ page }) => {
  await page.goto('/gallery.html?tabs')
  const goals = await middle(tab(page, 'Goals'))
  await page.mouse.move(goals.x, goals.y)
  await page.mouse.down()
  await expect(lens(page)).toHaveCount(1)
  await page.mouse.move(goals.x + 2, goals.y - 300)
  await page.mouse.up()
  await expect(lens(page)).toHaveCount(0)
  await expect(tab(page, 'Spaces')).toHaveAttribute('aria-selected', 'true')
  await tab(page, 'Goals').click()
  await expect(tab(page, 'Goals')).toHaveAttribute('aria-selected', 'true')
  await expect(lens(page)).toHaveCount(0)
  await expect.poll(() => traces(page)).toEqual([])
})

test.describe('the pickers', () => {
  test.beforeEach(({ page }) => page.goto('/gallery.html'))

  test('pick by a drag, and leave a scroll alone', async ({ page }) => {
    const touch = await finger(page)
    await page.getByRole('radiogroup', { name: 'Week' }).evaluate((el) => el.scrollIntoView({ block: 'center' }))
    const week = await middle(option(page, 'This Week'))
    const month = await middle(option(page, 'Month'))
    await touch.down(week.x, week.y)
    await touch.drag(week, month)
    // What's picked is only in the glass meanwhile, so nothing in the row is drawn for a pill that isn't there.
    await expect(option(page, 'This Week')).toHaveAttribute('aria-checked', 'true')
    await expect(page.getByRole('radiogroup', { name: 'Week' }).locator('[data-face].is-selected')).toHaveCount(0)
    await touch.up()
    await expect(option(page, 'Month')).toHaveAttribute('aria-checked', 'true')
    await expect(lens(page)).toHaveCount(0)
    await expect(option(page, 'Month').locator('.is-selected')).toHaveCount(1)

    // A finger that starts on it and goes up is a scroll.
    const scroller = page.locator('.ui-screen__scroll').first()
    const before = await scroller.evaluate((el) => el.scrollTop)
    const at = await middle(option(page, 'This Week'))
    await touch.down(at.x, at.y)
    await touch.drag(at, { x: at.x, y: at.y - 160 })
    await touch.up()
    expect(await scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(before + 80)
    await expect(option(page, 'Month')).toHaveAttribute('aria-checked', 'true')
    await expect(lens(page)).toHaveCount(0)
    await expect.poll(() => traces(page)).toEqual([])
  })

  test('leave a sheet alone that is dragged by one of them', async ({ page }) => {
    const touch = await finger(page)
    const row = page.getByRole('button', { name: 'Sheet (medium + large)' })
    await row.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await row.tap()
    const dialog = page.getByRole('dialog')
    const repeat = dialog.getByRole('radiogroup', { name: 'Repeat' })
    await expect.poll(() => dialog.evaluate((el) => Math.round(el.getBoundingClientRect().top))).toBe(422)
    // Slowly, so it was held long enough to pick by itself, and back up again before it's let go.
    const at = await middle(repeat.getByRole('radio', { name: 'Monthly' }))
    await touch.down(at.x, at.y)
    await page.waitForTimeout(120)
    await touch.drag(at, { x: at.x, y: at.y + 90 }, 500)
    expect(await dialog.evaluate((el) => el.getBoundingClientRect().top)).toBeGreaterThan(480)
    await touch.drag({ x: at.x, y: at.y + 90 }, at, 300)
    await touch.up()
    await expect.poll(() => dialog.evaluate((el) => Math.round(el.getBoundingClientRect().top))).toBe(422)
    await expect(repeat.getByRole('radio', { name: 'Once' })).toHaveAttribute('aria-checked', 'true')
    // And along it, the sheet stays where it is.
    const once = await middle(repeat.getByRole('radio', { name: 'Once' }))
    await touch.down(once.x, once.y)
    await touch.drag(once, at)
    expect(await dialog.evaluate((el) => Math.round(el.getBoundingClientRect().top))).toBe(422)
    await touch.up()
    await expect(repeat.getByRole('radio', { name: 'Monthly' })).toHaveAttribute('aria-checked', 'true')
    await expect(lens(page)).toHaveCount(0)
    await expect.poll(() => traces(page)).toEqual([])
  })

  test('a mark that has none yet comes up where it is tapped', async ({ page }) => {
    const none = page.locator('.ui-mark:not([data-mark])').first()
    const label = await none.getAttribute('aria-label')
    const mark = page.getByRole('radiogroup', { name: label! })
    await mark.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await mark.getByRole('radio', { name: 'Half' }).tap()
    await expect(mark).toHaveAttribute('data-mark', '0.5')
    await mark.getByRole('radio', { name: 'Not done' }).tap()
    await expect(mark).toHaveAttribute('data-mark', '0')
    await expect(lens(page)).toHaveCount(0)
    await expect(mark.locator('.ui-mark__thumb')).toHaveCSS('opacity', '1')
    await expect.poll(() => traces(page)).toEqual([])
  })
})

test('a button swells while it is held and comes back; a finger that slides off it does not press it', async ({ page }) => {
  await page.goto('/gallery.html')
  const touch = await finger(page)
  const bell = page.getByRole('button', { name: 'Reminders' })
  const at = await middle(bell)
  await touch.down(at.x, at.y)
  await expect.poll(() => bell.evaluate((el) => parseFloat(el.style.scale || '1'))).toBeGreaterThan(1.05)
  await touch.drag(at, { x: at.x - 40, y: at.y + 150 }, 160)
  await touch.up()
  await expect.poll(() => traces(page)).toEqual([])
  await expect(page.locator('.ui-banner')).toHaveCount(0)
})

test('a sheet grows out of the button and flows back into it', async ({ page }) => {
  await page.goto('/gallery.html')
  await page.getByRole('button', { name: 'New space' }).tap()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  // On its way it's cut to the shape it has so far; once there, to nothing but itself.
  const panel = dialog.locator('.ui-sheet__panel')
  await expect.poll(() => panel.evaluate((el) => el.style.clipPath)).toBe('')
  await expect.poll(() => dialog.evaluate((el) => Math.round(el.getBoundingClientRect().top))).toBe(10)
  await dialog.getByRole('button', { name: /Cancel|Close/ }).first().tap()
  await expect(dialog).toHaveCount(0)
  await expect.poll(() => traces(page)).toEqual([])
})

test('with Reduce Motion everything still works, and none of it moves', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/gallery.html?tabs')
  const touch = await finger(page)
  const seen = await page.evaluateHandle(() => {
    const found = { lens: 0, moved: 0, cut: 0 }
    new MutationObserver((records) => {
      for (const r of records) {
        if (r.type === 'childList') r.addedNodes.forEach((n) => n instanceof Element && (n.matches('.ui-lens') || n.querySelector('.ui-lens')) && found.lens++)
        else if (r.target instanceof HTMLElement) {
          if (r.target.style.scale || r.target.style.translate) found.moved++
          if (r.target.style.clipPath) found.cut++
        }
      }
    }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['style'] })
    return found
  })
  await tab(page, 'Health').tap()
  await expect(tab(page, 'Health')).toHaveAttribute('aria-selected', 'true')
  const add = page.locator('.ui-tabs__panel.is-active').getByRole('button', { name: 'Add' })
  const at = await middle(add)
  await touch.down(at.x, at.y)
  // The light under the finger isn't motion.
  await expect(add).toHaveAttribute('data-lit', '')
  await touch.up()
  await page.waitForTimeout(300)
  expect(await seen.jsonValue()).toEqual({ lens: 0, moved: 0, cut: 0 })
})
