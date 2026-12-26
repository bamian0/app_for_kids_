// Open Food Facts (SPEC §15): labels people have typed in, by barcode and by name. What you type or scan goes there and
// nothing else: no name, no account, no cookies, and nothing of what you logged.
import { FOODS } from './foods.ts'
import { MSG } from './errors.ts'
import { fullName } from '../domain/foods.ts'
import { accentsOf, productQuery, readProduct } from '../domain/products.ts'
import type { Product } from '../domain/products.ts'

const SEARCH = 'https://search.openfoodfacts.org/search'
const PRODUCT = 'https://world.openfoodfacts.org/api/v2/product/'
const NAMES = 'code,product_name,product_name_ro,product_name_ru,product_name_en,generic_name,brands,quantity,product_quantity,product_quantity_unit,serving_quantity,nutriments,ingredients_tags'
const TIMEOUT_MS = 12_000
const NO_ANSWER = 'Open Food Facts isn’t answering. Try again in a moment.'

/** The answer, or null for a 404. Anything else is an error in words to show; one you left behind stays an AbortError. */
async function ask(url: string, left?: AbortSignal): Promise<unknown> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new Error(MSG.offline)
  const stop = new AbortController()
  const abort = () => stop.abort()
  const timer = setTimeout(abort, TIMEOUT_MS)
  left?.addEventListener('abort', abort)
  try {
    const res = await fetch(url, { signal: stop.signal, credentials: 'omit', referrerPolicy: 'no-referrer' })
    if (res.status === 404) return null
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return await res.json()
  } catch (e) {
    throw left?.aborted ? e : new Error(NO_ANSWER, { cause: e })
  } finally {
    clearTimeout(timer)
    left?.removeEventListener('abort', abort)
  }
}

/** The product with this barcode, or null when nobody has added it. */
export async function findProduct(code: string, left?: AbortSignal): Promise<Product | null> {
  const answer = (await ask(`${PRODUCT}${code}.json?fields=${NAMES},categories_tags,labels_tags,countries_tags`, left)) as { product?: unknown } | null
  const product = answer?.product
  return product && typeof product === 'object' ? readProduct({ ...product, code }) : null
}

let accents: Map<string, string[]> | null = null

/** Products by name or brand: the ones sold here first, then the rest of the world's; those without numbers last. */
export async function searchProducts(text: string, left?: AbortSignal): Promise<Product[]> {
  accents ??= accentsOf(FOODS)
  const find = async (near: boolean): Promise<Product[]> => {
    const q = productQuery(text, accents!, near)
    if (!q) return []
    const params = new URLSearchParams({ q, langs: 'ro,ru,en', page_size: '30', sort_by: '-unique_scans_n', fields: `${NAMES},categories,labels,countries` })
    const answer = (await ask(`${SEARCH}?${params}`, left)) as { hits?: unknown } | null
    return Array.isArray(answer?.hits) ? answer.hits.flatMap((hit) => readProduct(hit) ?? []) : []
  }
  const [near, far] = await Promise.allSettled([find(true), find(false)])
  if (near.status === 'rejected' && far.status === 'rejected') throw near.reason
  const seen = new Set<string>()
  const all = [near, far].flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
  const once = all.filter((p) => {
    if (!p.name) return false
    // The same thing is often there under several barcodes, one for each country.
    const key = p.food ? `${fullName(p.food)}|${p.food.portion}`.toLowerCase() : p.code
    if (seen.has(p.code) || seen.has(key)) return false
    seen.add(p.code).add(key)
    return true
  })
  return [...once.filter((p) => p.food), ...once.filter((p) => !p.food)]
}
