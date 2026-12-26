// Finding any food (SPEC §15), in iPhone-sized browsers against the emulators with the real rules: the built-in lists to
// look through, Open Food Facts by name (answered here, never by the real site), and the scanner: a barcode held to a fake
// camera, a typed one, one nobody has added, and a photo when there is no camera.
//
// Run alone:
//   npx firebase emulators:exec --only auth,firestore --project demo-stakes "npx playwright test foods"
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page, type Request } from '@playwright/test'
import { createAccount, resetEmulators } from './emulator.ts'
import { bars, film, withCheck } from './barcode.ts'
import { readHealth, setTargets } from './health-seed.ts'
import { phone, sheet, snap } from './helpers.ts'

const SCANNED = withCheck('484000000001')
const NOBODY = withCheck('484000000002')
const FILM = join(mkdtempSync(join(tmpdir(), 'stakes-film-')), 'pack.y4m')
film(FILM, SCANNED)

test.use({
  actionTimeout: 30_000,
  launchOptions: {
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-gpu-rasterization', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${FILM}`],
    ...(process.env.E2E_CHROMIUM ? { executablePath: process.env.E2E_CHROMIUM } : {}),
  },
})

const ANA = { name: 'Ana Silva', email: 'ana@example.com', password: 'secret123' }

/** As the two addresses of Open Food Facts answer. */
const YOGURT = {
  product_name_ro: 'Iaurt cu căpșuni',
  brands: ['xx:latti'],
  quantity: '150 g',
  nutriments: { 'energy-kcal_100g': 77, sugars_100g: 12 },
  countries: ['en:moldova'],
}
const HITS = [
  { code: withCheck('484000000004'), ...YOGURT, product_name_ro: 'Iaurt cu mure' },
  { code: withCheck('484000000003'), product_name: 'Iaurt de casă', brands: ['xx:ferma'], nutriments: {}, countries: ['en:moldova'] },
]

async function open(page: Page): Promise<Request[]> {
  const asked: Request[] = []
  await page.route('https://search.openfoodfacts.org/**', (route) => {
    asked.push(route.request())
    const near = (new URL(route.request().url()).searchParams.get('q') ?? '').includes('countries:')
    return route.fulfill({ json: { hits: near ? HITS : [...HITS, { code: '80177173', product_name: 'Nutella', nutriments: { 'energy-kcal_100g': 539, sugars_100g: 56 } }] }, headers: { 'access-control-allow-origin': '*' } })
  })
  await page.route('https://world.openfoodfacts.org/**', (route) => {
    asked.push(route.request())
    const code = /product\/(\d+)/.exec(route.request().url())?.[1]
    return code === SCANNED
      ? route.fulfill({ json: { code, product: { ...YOGURT, brands: 'Latti', categories_tags: ['en:yogurts'], countries_tags: ['en:moldova'] } }, headers: { 'access-control-allow-origin': '*' } })
      : route.fulfill({ status: 404, json: { status: 0 }, headers: { 'access-control-allow-origin': '*' } })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'I Have an Account' }).click()
  await page.getByLabel('Email').fill(ANA.email)
  await page.getByLabel('Password').fill(ANA.password)
  await page.getByRole('button', { name: 'Sign In', exact: true }).click()
  await page.getByRole('tab', { name: 'Health', exact: true }).click()
  await page.getByRole('button', { name: 'Add Food' }).click()
  await expect(sheet(page).getByText('Moldovan Dishes')).toBeVisible()
  return asked
}

const top = (page: Page) => sheet(page).locator('.ui-nav__page:not([aria-hidden="true"])')
const row = (page: Page, name: string | RegExp) => top(page).getByRole('button', { name })
const foods = (uid: string) => readHealth(`users/${uid}/healthFood/${new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Berlin' })}`)

async function setup() {
  await resetEmulators()
  const ana = await createAccount(ANA, '#AF52DE', Date.now() - 86_400_000)
  await setTargets(ana)
  return ana
}

test('looks through a restaurant’s menu and adds from it', async ({ browser }) => {
  await setup()
  const { page, errors, context } = await phone(browser)
  await open(page)
  await snap(page, 'foods-01-add')
  await row(page, /^Restaurants/).click()
  await expect(top(page).getByText('Five Guys')).toBeVisible()
  await snap(page, 'foods-02-places')
  await row(page, /^McDonald’s/).click()
  // Two things of one menu: the + adds and stays; a food's own page comes back to the menu.
  await row(page, 'Add French Fries, Medium').click()
  await expect(row(page, 'French Fries, Medium added')).toBeVisible()
  await snap(page, 'foods-03-menu')
  await top(page).getByText('Big Mac', { exact: true }).click()
  await expect(top(page).getByRole('heading', { name: 'McDonald’s Big Mac' }).first()).toBeVisible()
  await snap(page, 'foods-04-bigmac')
  await row(page, 'Add to Today').click()
  await expect(row(page, 'Big Mac added')).toBeVisible()
  await row(page, 'Done').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByText('McDonald’s Big Mac', { exact: true })).toBeVisible()
  await expect(page.getByText('McDonald’s French Fries, Medium', { exact: true })).toBeVisible()

  // The shelves: the least sugar first.
  await page.getByRole('button', { name: 'Add Food' }).click()
  await row(page, /^Supermarket/).click()
  await row(page, /^Dairy and Eggs/).click()
  await expect(top(page).getByText('Least counted sugar first.')).toBeAttached()
  await snap(page, 'foods-05-dairy')
  expect(errors).toEqual([])
  await context.close()
})

test('finds a product online by name, and has it from then on', async ({ browser }) => {
  const ana = await setup()
  const { page, errors, context } = await phone(browser)
  const asked = await open(page)
  const field = sheet(page).getByLabel('What did you eat?')
  await field.fill('iaurt mure latti')
  await row(page, 'Search Online for “iaurt mure latti”').click()
  await expect(top(page).getByText('Latti Iaurt cu Mure')).toBeVisible()
  await expect(top(page).getByText('Numbers missing')).toBeVisible()
  await snap(page, 'foods-06-online')

  // Two questions, one about the shops here; nothing about who asks.
  // (React's development mode asks them twice.)
  expect(new Set(asked.map((r) => r.url())).size).toBe(2)
  for (const request of asked) {
    const headers = await request.allHeaders()
    expect(headers.cookie).toBeUndefined()
    expect(headers.referer).toBeUndefined()
    expect(headers.authorization).toBeUndefined()
    expect(request.url()).not.toContain('ana')
  }

  await row(page, 'Add Latti Iaurt cu Mure').click()
  await expect(row(page, 'Latti Iaurt cu Mure added')).toBeVisible()
  await expect.poll(() => readHealth(`users/${ana}/foods/b${HITS[0].code}`)).toMatchObject({ name: 'Latti Iaurt cu Mure', kcal: 116, sugar: 10.5, total: 18 })

  // One without its numbers starts the form, and keeps its barcode.
  await top(page).getByText('Numbers missing').click()
  await expect(top(page).getByLabel('Name')).toHaveValue('Ferma Iaurt de Casă')
  await top(page).getByLabel('Calories').fill('60')
  await top(page).getByLabel('Sugar', { exact: true }).fill('4')
  await top(page).getByLabel('One Portion').last().fill('200 g')
  await snap(page, 'foods-07-missing')
  await row(page, 'Add').click()
  await expect.poll(() => readHealth(`users/${ana}/foods/b${HITS[1].code}`)).toMatchObject({ kcal: 120, total: 8, portion: '200 g' })

  // No connection: what was found before is there, and the search says why it can't.
  await context.setOffline(true)
  await field.fill('mure latti')
  await expect(top(page).getByText('Latti Iaurt cu Mure')).toBeVisible()
  await row(page, /^Search Online/).click()
  await expect(top(page).getByText('You’re offline. Check your connection and try again.')).toBeVisible()
  await context.setOffline(false)
  await row(page, 'Try Again').click()
  await expect(top(page).getByText('Latti Iaurt cu Mure')).toBeVisible()
  expect(errors).toEqual([])
  await context.close()
})

test('scans a pack, reads a typed number, and learns what nobody has added', async ({ browser }) => {
  const ana = await setup()
  const { page, errors, context } = await phone(browser)
  const asked = await open(page)
  await sheet(page).getByRole('button', { name: 'Scan a Barcode' }).first().click()
  // The pack is already in view: its page opens by itself.
  await expect(top(page).getByRole('heading', { name: 'Latti Iaurt cu Căpșuni' }).first()).toBeVisible()
  expect(asked).toHaveLength(1)
  await expect(top(page).getByText(/Its label says 18 g/)).toBeVisible()
  await snap(page, 'foods-08-scanned')
  // Its numbers can be put right, and then a scan has yours.
  await row(page, 'Fix the Numbers').click()
  await top(page).getByLabel('Calories').fill('130')
  await row(page, 'Save').click()
  await expect(top(page).getByText('130 kcal')).toBeVisible()
  await expect.poll(() => readHealth(`users/${ana}/foods/b${SCANNED}`)).toMatchObject({ kcal: 130, sugar: 10.5, total: 18 })
  await top(page).locator('.ui-bar__back').click()
  await expect(top(page).getByText('Hold the barcode inside the frame.')).toBeVisible()
  await snap(page, 'foods-09-scanner')
  // Still in view, it doesn't open again by itself.
  await page.waitForTimeout(2500)
  await expect(top(page).getByRole('heading', { name: 'Scan a Barcode' }).first()).toBeVisible()

  const number = top(page).getByLabel('Number')
  await number.fill('5449000000995')
  await expect(row(page, 'Look It Up')).toBeDisabled()
  await number.fill('80177173')
  await row(page, 'Look It Up').click()
  await expect(top(page).getByRole('heading', { name: 'Nutella' }).first()).toBeVisible()
  await top(page).locator('.ui-bar__back').click()
  expect(asked).toHaveLength(1)

  await number.fill(NOBODY)
  await row(page, 'Look It Up').click()
  await expect(top(page).getByText(`Nobody has added ${NOBODY} yet`)).toBeVisible()
  await row(page, 'Add It Yourself').click()
  await top(page).getByLabel('Name').fill('Grandma’s Jam')
  await top(page).getByLabel('Calories').fill('250')
  await top(page).getByLabel('Sugar', { exact: true }).fill('60')
  await top(page).getByLabel('One Portion').last().fill('20 g')
  await row(page, 'Add').click()
  await expect(sheet(page).getByText('Grandma’s Jam added')).toBeVisible()
  await expect.poll(() => readHealth(`users/${ana}/foods/b${NOBODY}`)).toMatchObject({ name: 'Grandma’s Jam', kcal: 50, sugar: 12 })
  await expect.poll(async () => ((await foods(ana)) as { eaten?: Record<string, { f: string }> } | null)?.eaten && Object.values((await foods(ana) as { eaten: Record<string, { f: string }> }).eaten).map((e) => e.f)).toEqual([`own-b${NOBODY}`])
  expect(errors).toEqual([])
  await context.close()
})

test('without a camera, reads a photo', async ({ browser }) => {
  await setup()
  const { page, errors, context } = await phone(browser)
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('no', 'NotAllowedError'))
  })
  await open(page)
  await sheet(page).getByRole('button', { name: 'Scan a Barcode' }).first().click()
  await expect(top(page).getByText(/Stakes can’t use the camera/)).toBeVisible()
  await snap(page, 'foods-10-nocamera')
  const photo = async (pattern: string) =>
    Buffer.from(
      (
        await page.evaluate((modules) => {
          const canvas = document.createElement('canvas')
          canvas.width = 900
          canvas.height = 700
          const draw = canvas.getContext('2d')!
          draw.fillStyle = '#ddd'
          draw.fillRect(0, 0, 900, 700)
          draw.translate(450, 350)
          draw.rotate(0.12)
          draw.fillStyle = '#181818'
          ;[...modules].forEach((m, i) => m === '1' && draw.fillRect(-285 + i * 6, -90, 6, 180))
          return canvas.toDataURL('image/png')
        }, pattern)
      ).split(',')[1],
      'base64',
    )
  const input = top(page).locator('input[type=file]')
  await input.setInputFiles({ name: 'blank.png', mimeType: 'image/png', buffer: await photo('0') })
  await expect(top(page).getByText(/No barcode in that photo/)).toBeVisible()
  await input.setInputFiles({ name: 'pack.png', mimeType: 'image/png', buffer: await photo(bars('5449000000996')) })
  await expect(top(page).getByRole('heading', { name: 'Coca-Cola' }).first()).toBeVisible()
  expect(errors).toEqual([])
  await context.close()
})
