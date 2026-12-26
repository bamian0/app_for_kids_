// The supermarket products of the food list: from Open Food Facts (openfoodfacts.org) to products.txt, which build.py
// puts into src/data/foods.json with the rest. Each is read by src/domain/products.ts, as the phone reads one it scans.
//
//   node tools/foods/products.ts <folder of saved answers of search.openfoodfacts.org>
//
// The answers are pages of https://search.openfoodfacts.org/search?q=countries:"en:moldova"&sort_by=-unique_scans_n and
// the same for Romania and Ukraine. In goes everything made in Moldova (barcodes from 484) with numbers that can be
// right, and the products from elsewhere that products-fixes.txt names.
//
// Open Food Facts is made by volunteers and free under the Open Database License (opendatacommons.org/licenses/odbl);
// so products.txt, which is made from it, is too.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { fullName, plain } from '../../src/domain/foods.ts'
import { readProduct } from '../../src/domain/products.ts'

const HERE = new URL('.', import.meta.url).pathname
const [folder] = process.argv.slice(2)
if (!folder) throw new Error('Which folder has the answers?')

type Raw = Record<string, unknown>
const raw = new Map<string, Raw>()
for (const file of readdirSync(folder).filter((f) => f.endsWith('.json')).sort()) {
  for (const hit of (JSON.parse(readFileSync(`${folder}/${file}`, 'utf8')) as { hits: Raw[] }).hits) raw.set(String(hit.code), hit)
}

/** What people here call each kind, so "молоко" and "milk" find Lapte. */
const WORDS: [RegExp, string][] = [
  [/^(milks|cow-milks)$/, 'milk lapte молоко'],
  [/^(kefirs?|ayran|yogurt-drinks|dairy-drinks)$/, 'kefir chefir кефир drink'],
  [/^(yogurts|skyrs|petit-suisse)$/, 'yogurt iaurt йогурт'],
  [/^cottage-cheeses$/, 'cottage cheese branza творог'],
  [/^(cheeses|processed-cheeses|cream-cheeses)$/, 'cheese branza cascaval сыр'],
  [/^(sour-creams|creams)$/, 'sour cream smantana сметана'],
  [/^glazed-curds$/, 'glazed curd сырок'],
  [/^butters$/, 'butter unt масло'],
  [/^(puddings|rice-puddings)$/, 'pudding budinca пудинг'],
  [/^ice-creams$/, 'ice cream inghetata мороженое'],
  [/^(breads|tortillas)$/, 'bread paine хлеб'],
  [/^crispbreads$/, 'crispbread bread paine хлебцы'],
  [/^(pastries|cakes|croissants)$/, 'cake pastry prajitura выпечка'],
  [/^biscuits$/, 'biscuits cookies biscuiti печенье'],
  [/^(chocolates|milk-chocolates|dark-chocolates|white-chocolates|chocolate-candies)$/, 'chocolate ciocolata шоколад'],
  [/^(candies|gummies|lollipops)$/, 'candy sweets bomboane конфеты'],
  [/^chocolate-spreads$/, 'chocolate hazelnut spread crema ciocolata'],
  [/^crisps$/, 'chips crisps chipsuri чипсы'],
  [/^(crackers|pretzels|croutons|sushki)$/, 'crackers pretzels covrigei сухарики'],
  [/^(nuts|seeds|peanuts)$/, 'nuts nuci seminte орехи'],
  [/^peanut-butters$/, 'peanut butter unt arahide арахисовая паста'],
  [/^(breakfast-cereals|granolas|mueslis|rolled-oats)$/, 'cereal cereale хлопья'],
  [/^(cereal-bars|protein-bars)$/, 'bar baton батончик'],
  [/^(sodas|kvass|flavoured-waters)$/, 'soda soft drink suc газировка'],
  [/^iced-teas$/, 'ice tea ceai rece холодный чай'],
  [/^energy-drinks$/, 'energy drink energizant энергетик'],
  [/^(fruit-juices|fruit-nectars|tomato-juices)$/, 'juice suc сок'],
  [/^(beers|alcohol-free-beers)$/, 'beer bere пиво'],
  [/^plant-based-milk-alternatives$/, 'plant milk lapte vegetal молоко'],
  [/^ketchup$/, 'ketchup кетчуп'],
  [/^mayonnaises$/, 'mayonnaise maioneza майонез'],
  [/^mustards$/, 'mustard mustar горчица'],
  [/^(pastas|instant-noodles)$/, 'pasta noodles paste макароны'],
  [/^(pates|vegetable-spreads)$/, 'pate spread pateu паштет'],
  [/^(sausages|hams|salami)$/, 'sausage ham salam sunca колбаса'],
  [/^(fishes|tunas)$/, 'fish peste ton рыба'],
  [/^canned-legumes$/, 'beans fasole фасоль'],
  [/^(meals|dumplings)$/, 'ready meal'],
]

const out = new Set<string>()
const named = new Set<string>()
const portions = new Map<string, string>()
const kinds = new Map<string, string>()
for (const line of readFileSync(`${HERE}products-fixes.txt`, 'utf8').split('\n')) {
  if (!line.trim() || line.startsWith('#')) continue
  const [code, name = '', brand = '', kind = '', portion = ''] = line.split('|').map((c) => c.trim())
  if (named.has(code) || out.has(code)) throw new Error(`${code} is there twice`)
  if (name === '-') {
    out.add(code)
    continue
  }
  const p = raw.get(code)
  if (!p) throw new Error(`${code} (${name}) isn't in the answers`)
  named.add(code)
  if (name) {
    const other = [p.product_name, p.product_name_ru, p.product_name_en].filter((n) => typeof n === 'string').join(' ')
    Object.assign(p, { product_name: name, product_name_ro: name, product_name_mo: undefined, product_name_en: undefined, product_name_ru: undefined, generic_name: other })
  }
  if (brand) p.brands = [brand]
  if (kind) p.categories = [`en:${kind}`]
  if (kind) kinds.set(code, kind)
  if (portion) portions.set(code, portion)
}

const round = (n: number) => String(Math.round(n * 10) / 10)
const seen = new Map<string, string>()
const rows: { heading: string; brand: string; name: string; line: string }[] = []
const odd: string[] = []
for (const [code, r] of [...raw].sort((a, b) => Number(b[1].unique_scans_n ?? 0) - Number(a[1].unique_scans_n ?? 0) || (a[0] < b[0] ? -1 : 1))) {
  if (out.has(code) || !(named.has(code) || code.startsWith('484'))) continue
  const p = readProduct(r)
  const f = p?.food
  if (!p || !f) {
    if (named.has(code)) odd.push(`${code} ${String(r.product_name)}: its numbers can't be right`)
    continue
  }
  const full = plain(fullName(f))
  const twin = seen.get(full)
  if (twin) {
    odd.push(`${code} ${fullName(f)}: the same name as ${twin}`)
    continue
  }
  seen.set(full, code)
  const portion = portions.get(code) ?? f.portion
  const amount = Number(/(\d+)\s*(?:g|ml)(?: dry)?$/.exec(portion)?.[1])
  if (!amount) throw new Error(`${code}: how much is "${portion}"?`)
  const kind = kinds.get(code) ?? ''
  const mine = plain(`${p.brand ?? ''} ${p.name}`).split(' ')
  const words = new Set(plain(`${f.words ?? ''} ${WORDS.find(([is]) => is.test(kind))?.[1] ?? ''}`).split(' ').filter((w) => w.length > 2 && !/\d/.test(w) && !mine.includes(w)))
  const counts = [p.kcal!, p.total!, p.sugar!].map((n) => (n * amount) / 100)
  rows.push({
    heading: `@ ${f.group}${p.brand ? ` | ${p.brand}` : ''}`,
    brand: p.brand ?? '~',
    name: p.name,
    line: `${f.id} | ${p.name} | ${portion} | ${amount} | = ${Math.round(counts[0])} ${round(counts[1])} ${round(counts[2])} | ${[...words].slice(0, 9).join(' ')}`.trim(),
  })
}

const lines = [
  '# Supermarket products, written by products.ts from Open Food Facts (openfoodfacts.org), made by its volunteers and free',
  '# under the Open Database License, as this file is: opendatacommons.org/licenses/odbl. Corrections go to products-fixes.txt.',
]
let heading = ''
for (const row of rows.sort((a, b) => a.brand.localeCompare(b.brand) || a.heading.localeCompare(b.heading) || a.name.localeCompare(b.name))) {
  if (row.heading !== heading) lines.push((heading = row.heading))
  lines.push(row.line)
}
writeFileSync(`${HERE}products.txt`, `${lines.join('\n')}\n`)
console.log(odd.join('\n'))
console.log(`${raw.size} products read, ${rows.length} written`)
