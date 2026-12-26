// Liquid motion (SPEC §16): springs that keep their speed when they get somewhere new to go, one clock for all of them,
// the swell of whatever you press, and where a thing that opens flows from. It only ever moves, scales and clips, so no
// frame needs a layout, and nothing runs while everything is at rest. With Reduce Motion on, none of it happens.
import { isHaptic } from './haptics.ts'
import { prefersReducedMotion } from './motion.ts'

// ---------- Springs ----------

export interface Spring {
  at: number
  /** Per second. */
  speed: number
  to: number
}

export interface SpringKind {
  stiffness: number
  damping: number
}

export const spring = (at = 0): Spring => ({ at, speed: 0, to: at })

export const LIQUID = {
  /** Under a finger: right behind it, with some weight. */
  follow: { stiffness: 900, damping: 48 },
  /** On its way somewhere else, on its own. */
  land: { stiffness: 230, damping: 23 },
  /** Lifting off. */
  lift: { stiffness: 420, damping: 25 },
  /** And coming down. */
  settle: { stiffness: 210, damping: 21 },
  /** What it keeps wobbling with. */
  jelly: { stiffness: 560, damping: 15 },
} satisfies Record<string, SpringKind>

/** Moves a spring on by `dt` seconds. Solved, not stepped: 60 or 120 frames a second, or a late one, land on one path. */
export function move(s: Spring, { stiffness, damping }: SpringKind, dt: number): void {
  const w = Math.sqrt(stiffness)
  const x = s.at - s.to
  const v = s.speed
  const zeta = damping / (2 * w)
  if (zeta < 1) {
    const wd = w * Math.sqrt(1 - zeta * zeta)
    const fade = Math.exp(-zeta * w * dt)
    const cos = Math.cos(wd * dt)
    const sin = Math.sin(wd * dt)
    const b = (v + zeta * w * x) / wd
    s.at = s.to + fade * (x * cos + b * sin)
    s.speed = fade * ((b * wd - zeta * w * x) * cos - (x * wd + zeta * w * b) * sin)
  } else {
    const fade = Math.exp(-w * dt)
    const b = v + w * x
    s.at = s.to + fade * (x + b * dt)
    s.speed = fade * (b - w * (x + b * dt))
  }
}

/** Close enough to where it's going, and slow enough, that nobody sees the rest. */
export const settled = (s: Spring, near: number): boolean => Math.abs(s.at - s.to) < near && Math.abs(s.speed) < near * 24

// ---------- The clock ----------

/** Called once a frame with the seconds since the last one, until it answers false. */
export type Tick = (dt: number) => boolean

const running = new Set<Tick>()
let frame = 0
let last = 0

function run(now: number) {
  // A page that was away comes back where it was, not where it would have been.
  const dt = Math.min(0.034, Math.max(0.001, (now - last) / 1000))
  last = now
  for (const tick of [...running]) if (!tick(dt)) running.delete(tick)
  frame = running.size > 0 ? requestAnimationFrame(run) : 0
}

export function animateFrames(tick: Tick): () => void {
  running.add(tick)
  if (!frame) {
    last = performance.now()
    frame = requestAnimationFrame(run)
  }
  return () => running.delete(tick)
}

// ---------- What you press ----------

/** Glass swells under the finger, leans after it, and wobbles back when you let go. */
const PRESSABLE = '.ui-button, .ui-glass-button, .ui-alert__button, .ui-actionsheet__cancel, [data-liquid]'
/** In a page that scrolls, a touch may be the start of that, and shouldn't set things off on its way. */
const SCROLL_DELAY_MS = 80
/** How far past its edge the finger still holds it. */
const HOLD_PX = 44

interface Body {
  el: HTMLElement
  w: number
  h: number
  /** Cards give way under the finger instead of swelling. */
  sinks: boolean
  held: boolean
  x0: number
  y0: number
  swell: Spring
  x: Spring
  y: Spring
  jelly: Spring
}

const bodies = new Map<HTMLElement, Body>()

/** How far it leans for how far the finger went: easily at first, never more than `most`. */
export const lean = (d: number, most: number): number => Math.sign(d) * most * (1 - Math.exp(-Math.abs(d) / (most * 5)))

/** The scale of something `w` by `h` that is `swell` (0..1) swollen, leaning by x and y, wobbling by `jelly` px. */
export function shapeOf(w: number, h: number, swell: number, x: number, y: number, jelly: number, sinks = false): [sx: number, sy: number] {
  // The same few points on every side, so a wide button doesn't grow like a round one.
  const tall = Math.max(h, w * 0.3)
  const grow = sinks ? -5 : Math.min(4.5, Math.min(w, h) * 0.1)
  const pull = (Math.abs(x) - Math.abs(y)) * 0.7
  return [1 + (2 * grow * swell + 2 * jelly + pull) / w, 1 + (2 * grow * swell - 2 * jelly - pull) / tall]
}

function draw(b: Body) {
  const [sx, sy] = shapeOf(b.w, b.h, b.swell.at, b.x.at, b.y.at, b.jelly.at, b.sinks)
  b.el.style.scale = `${sx.toFixed(4)} ${sy.toFixed(4)}`
  b.el.style.translate = `${b.x.at.toFixed(2)}px ${b.y.at.toFixed(2)}px`
}

function tickBody(b: Body): Tick {
  return (dt) => {
    move(b.swell, LIQUID.lift, dt)
    move(b.x, b.held ? LIQUID.follow : LIQUID.lift, dt)
    move(b.y, b.held ? LIQUID.follow : LIQUID.lift, dt)
    move(b.jelly, LIQUID.jelly, dt)
    if (!b.held && settled(b.swell, 0.01) && settled(b.x, 0.05) && settled(b.y, 0.05) && settled(b.jelly, 0.04)) {
      b.el.style.scale = ''
      b.el.style.translate = ''
      b.el.style.willChange = ''
      bodies.delete(b.el)
      return false
    }
    draw(b)
    return true
  }
}

function hold(el: HTMLElement, x: number, y: number): Body {
  let b = bodies.get(el)
  if (!b) {
    b = { el, w: el.offsetWidth || 1, h: el.offsetHeight || 1, sinks: el.dataset.liquid === 'sink', held: false, x0: x, y0: y, swell: spring(), x: spring(), y: spring(), jelly: spring() }
    bodies.set(el, b)
    el.style.willChange = 'transform'
    animateFrames(tickBody(b))
  }
  b.x0 = x
  b.y0 = y
  b.held = true
  b.swell.to = 1
  return b
}

function letGo(b: Body, tapped: boolean) {
  b.held = false
  b.swell.to = 0
  b.x.to = 0
  b.y.to = 0
  b.jelly.speed += b.sinks ? 14 : 34
  // A quick tap still swells once, or it would be over before it showed.
  if (tapped && b.swell.at < 0.6) b.swell.speed += b.sinks ? 9 : 15
}

/** Where the finger is on it, for the light under it (glass.css). */
function light(el: HTMLElement, x: number, y: number) {
  const r = el.getBoundingClientRect()
  el.style.setProperty('--press-x', `${(x - r.left).toFixed(0)}px`)
  el.style.setProperty('--press-y', `${(y - r.top).toFixed(0)}px`)
}

/** Listens for presses anywhere below `root` (UIProvider starts it once). */
export function attachLiquid(root: Document): () => void {
  let pointer = -1
  let timer = 0
  let el: HTMLElement | null = null
  let body: Body | null = null
  let start = { x: 0, y: 0 }

  const begin = () => {
    if (!el) return
    el.dataset.lit = ''
    if (!prefersReducedMotion()) body = hold(el, start.x, start.y)
  }
  const end = (tapped: boolean) => {
    window.clearTimeout(timer)
    if (el) {
      if (!body && tapped) begin()
      if (body) letGo(body, tapped)
      const lit = el
      window.setTimeout(() => delete lit.dataset.lit, tapped ? 90 : 0)
    }
    el = null
    body = null
    pointer = -1
  }

  const down = (e: PointerEvent) => {
    if (!e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return
    // (The one before never said it was over.)
    if (pointer !== -1) end(false)
    const target = e.target instanceof Element ? e.target.closest<HTMLElement>(PRESSABLE) : null
    if (!target || target.matches(':disabled, [aria-disabled="true"], [data-loading]')) return
    el = target
    pointer = e.pointerId
    start = { x: e.clientX, y: e.clientY }
    light(target, e.clientX, e.clientY)
    if (e.pointerType === 'mouse' || !target.closest('.ui-screen__scroll')) begin()
    else timer = window.setTimeout(begin, SCROLL_DELAY_MS)
  }
  const moved = (e: PointerEvent) => {
    if (e.pointerId !== pointer || !el) return
    const dx = e.clientX - start.x
    const dy = e.clientY - start.y
    if (body) {
      if (Math.abs(dx) > body.w / 2 + HOLD_PX || Math.abs(dy) > body.h / 2 + HOLD_PX) return end(false)
      const most = body.sinks ? 3 : 9
      body.x.to = lean(dx, most)
      body.y.to = lean(dy, most)
      light(el, e.clientX, e.clientY)
    } else if (Math.hypot(dx, dy) > 10) end(false)
  }
  const up = (e: PointerEvent) => {
    if (e.pointerId === pointer) end(true)
  }
  const cancel = (e: PointerEvent) => {
    if (e.pointerId === pointer) end(false)
  }

  const passive = { capture: true, passive: true } as const
  root.addEventListener('pointerdown', down, passive)
  root.addEventListener('pointermove', moved, passive)
  root.addEventListener('pointerup', up, passive)
  root.addEventListener('pointercancel', cancel, passive)
  root.addEventListener('click', remember, passive)
  return () => {
    end(false)
    root.removeEventListener('pointerdown', down, passive)
    root.removeEventListener('pointermove', moved, passive)
    root.removeEventListener('pointerup', up, passive)
    root.removeEventListener('pointercancel', cancel, passive)
    root.removeEventListener('click', remember, passive)
  }
}

// ---------- Where things flow from ----------

export interface Box {
  x: number
  y: number
  w: number
  h: number
}

/** What was tapped just before something opened. */
export interface Source {
  el: HTMLElement
  /** On screen, when it was tapped. */
  box: Box
  radius: number
  color: string
}

/** A thing that opens later than this after a tap wasn't the tap's doing. */
const RECENT_MS = 700

let tapped: { el: HTMLElement; at: number } | null = null

function remember(e: MouseEvent) {
  if (!e.isTrusted || isHaptic(e) || !(e.target instanceof Element)) return
  const el = e.target.closest<HTMLElement>('button, a, label, [role="button"]')
  tapped = el && { el, at: performance.now() }
}

const boxOf = (el: Element): Box => {
  const r = el.getBoundingClientRect()
  return { x: r.left, y: r.top, w: r.width, h: r.height }
}

/** The colour something shows: its own, or what it lies on. */
export function colorOf(el: HTMLElement): string {
  for (let n: HTMLElement | null = el; n; n = n.parentElement) {
    const { backgroundColor } = getComputedStyle(n)
    if (backgroundColor && !/^(transparent|rgba\(\d+, \d+, \d+, 0(\.[0-4]\d*)?\))$/.test(backgroundColor)) return backgroundColor
  }
  return ''
}

/** In the page and on the screen, big enough to be seen. */
export function inView(el: HTMLElement): boolean {
  if (!el.isConnected || el.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) === false) return false
  const { x, y, w, h } = boxOf(el)
  return w >= 4 && h >= 4 && y + h > 0 && y < window.innerHeight && x + w > 0 && x < window.innerWidth
}

/** What to flow out of now, if a tap opened this. Null with Reduce Motion, and when it's gone from the screen already. */
export function sourceNow(): Source | null {
  if (!tapped || performance.now() - tapped.at > RECENT_MS || prefersReducedMotion()) return null
  const { el } = tapped
  if (!inView(el)) return null
  const box = boxOf(el)
  const radius = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0
  return { el, box, radius: Math.min(radius, box.w / 2, box.h / 2), color: colorOf(el) }
}

export const mix = (a: number, b: number, t: number): number => a + (b - a) * t

/** Between two boxes: `t` 0 is the first, 1 the second. It gets wide before it gets tall, like a drop on a table. */
export function flow(from: Box, to: Box, t: number): Box {
  const wide = 1 - (1 - Math.min(1, t)) ** 1.7
  const w = mix(from.w, to.w, wide)
  const h = mix(from.h, to.h, t)
  return { x: mix(from.x + from.w / 2, to.x + to.w / 2, wide) - w / 2, y: mix(from.y, to.y, t), w, h }
}
