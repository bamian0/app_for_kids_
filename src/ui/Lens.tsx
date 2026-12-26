// The lens of the tab bar and of segmented controls (SPEC §16). At rest it is a plain pill on the place that's picked.
// Touch it and it lifts off as clear glass that magnifies what is under it, follows the finger, stretches with its speed
// and lands like a drop.
//
// Safari can't bend what's behind an element, so the glass shows a second drawing of the row, larger, and the row itself
// is cut away under it. That drawing is in the page only while something moves, and its words are drawn by CSS: nothing
// reads a tab twice.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent, ReactNode, RefObject } from 'react'
import { haptic, isHaptic } from './haptics.ts'
import { LIQUID, animateFrames, lean, move, settled, spring } from './liquid.ts'
import type { Spring } from './liquid.ts'
import { prefersReducedMotion } from './motion.ts'
import './lens.css'

export interface LensOptions {
  /** Places side by side, all equally wide. */
  count: number
  /** The one that's picked; -1 when none is. */
  index: number
  /** Dragged to another place, or held there for a while, and let go. Taps stay the places' own clicks. */
  onPick: (index: number) => void
  disabled?: boolean
  /** Room around the places inside the track, in px. */
  pad?: number
  /** How far the glass reaches past a place once it's lifted, in px. */
  reach: { x: number; y: number }
  zoom?: number
  /** In something that scrolls, a touch may be the start of that. */
  delayMs?: number
  /** Every frame: how far it's lifted (0..1), and how far past the ends it's pulled (in places). */
  onFrame?: (lift: number, past: number) => void
}

export interface Lens {
  /** Meanwhile the row has no picked place: what's picked is what's in the glass. */
  moving: boolean
  /** The place whose colours the pill has: the picked one, only it changes them while it's all glass. */
  worn: number
  track: RefObject<HTMLDivElement | null>
  thumb: RefObject<HTMLSpanElement | null>
  glass: RefObject<HTMLSpanElement | null>
  view: RefObject<HTMLSpanElement | null>
  edge: RefObject<HTMLSpanElement | null>
  handlers: {
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => void
    onPointerMove: (e: ReactPointerEvent<HTMLElement>) => void
    onPointerUp: (e: ReactPointerEvent<HTMLElement>) => void
    onPointerCancel: (e: ReactPointerEvent<HTMLElement>) => void
  }
}

interface Face {
  el: HTMLElement
  x: number
  y: number
  w: number
  h: number
  cut: boolean
}

interface Model {
  /** In places: 1.5 is halfway between the second and the third. */
  pos: Spring
  lift: Spring
  stretch: Spring
  held: boolean
  worn: number
  /** One place, in px. */
  w: number
  h: number
  faces: Face[]
  stop: (() => void) | null
}

/** Past this much lift it's all glass, before it a mix with the pill it was. */
const GLASS_AT = 0.45
/** Less glass than this and it's rather a pill. */
const PILL_UNDER = 0.6
/** What the rim shows of its surroundings, squeezed in like at the edge of a real lens. */
const EDGE_ZOOM = 0.74
/** A finger moves this far before it's a drag. */
const DRAG_PX = 6
/** And this far up or down before it's a scroll, or a sheet on its way out. */
const LEAVE_PX = 10
const HOLD_MS = 350

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))

export function useLens(options: LensOptions): Lens {
  const { index, count, disabled } = options
  const latest = useRef(options)
  latest.current = options
  const [moving, setMoving] = useState(false)
  const [worn, setWorn] = useState(index)
  const track = useRef<HTMLDivElement>(null)
  const thumb = useRef<HTMLSpanElement>(null)
  const glass = useRef<HTMLSpanElement>(null)
  const view = useRef<HTMLSpanElement>(null)
  const edge = useRef<HTMLSpanElement>(null)
  const model = useRef<Model>({ pos: spring(Math.max(0, index)), lift: spring(), stretch: spring(), held: false, worn: index, w: 0, h: 0, faces: [], stop: null })
  const press = useRef<{ id: number; x: number; y: number; at: number; since: number; dragged: boolean; timer: number } | null>(null)
  const home = useRef(0)

  const wear = useCallback((place: number) => {
    if (model.current.worn === place) return
    model.current.worn = place
    setWorn(place)
  }, [])

  const draw = useCallback(() => {
    const m = model.current
    const { count: n, reach, zoom = 1.18, pad = 0, index: picked, onFrame } = latest.current
    if (!m.w) return
    const { at } = m.pos
    const lift = m.lift.at
    const alpha = clamp(lift / GLASS_AT, 0, 1)
    const grownX = 1 + (2 * reach.x * lift) / m.w
    const grownY = 1 + (2 * reach.y * lift) / m.h
    const sx = grownX * (1 + m.stretch.at)
    const sy = grownY * (1 - m.stretch.at * 0.55)
    const cx = (at + 0.5) * m.w
    const cy = m.h / 2

    if (thumb.current) {
      thumb.current.style.transform = `translateX(${(at * 100).toFixed(2)}%) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`
      thumb.current.style.opacity = picked < 0 ? '0' : (1 - alpha).toFixed(3)
    }
    if (glass.current) {
      glass.current.style.transform = `translate3d(${(pad + at * m.w).toFixed(2)}px, ${pad}px, 0) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`
      glass.current.style.setProperty('--glass', alpha.toFixed(3))
      if (alpha < PILL_UNDER) glass.current.dataset.pill = ''
      else delete glass.current.dataset.pill
      const show = (el: HTMLElement | null, scale: number) => {
        if (el) el.style.transform = `scale(${(scale / grownX).toFixed(4)}, ${(scale / grownY).toFixed(4)}) translate(${(-cx).toFixed(2)}px, ${-cy}px)`
      }
      show(view.current, 1 + (zoom - 1) * lift)
      show(edge.current, 1 + (EDGE_ZOOM - 1) * lift)
    }
    // The row is cut away where the glass is.
    const hw = (m.w / 2) * sx
    const hh = (m.h / 2) * sy
    const r = Math.min(m.w, m.h) / 2
    const rx = Math.min(hw, r * sx)
    const ry = Math.min(hh, r * sy)
    for (const f of m.faces) {
      const l = cx - hw - f.x
      const right = cx + hw - f.x
      const covered = glass.current && right > 0 && l < f.w
      if (!covered) {
        if (f.cut) f.el.style.clipPath = ''
        f.cut = false
        continue
      }
      const t = cy - hh - f.y
      const b = cy + hh - f.y
      const arc = `A${rx.toFixed(1)} ${ry.toFixed(1)} 0 0 1 `
      const p = (x: number, y: number) => `${x.toFixed(1)} ${y.toFixed(1)}`
      f.el.style.clipPath = `path(evenodd, "M-40 -40H${f.w + 40}V${f.h + 40}H-40Z M${p(l + rx, t)}L${p(right - rx, t)}${arc}${p(right, t + ry)}L${p(right, b - ry)}${arc}${p(right - rx, b)}L${p(l + rx, b)}${arc}${p(l, b - ry)}L${p(l, t + ry)}${arc}${p(l + rx, t)}Z")`
      f.cut = true
    }
    if (alpha === 1 || m.lift.to === 0) wear(picked)
    onFrame?.(lift, at - clamp(at, 0, n - 1))
  }, [wear])

  const rest = useCallback(() => {
    const m = model.current
    m.stop?.()
    m.stop = null
    m.stretch = spring()
    m.lift = spring()
    m.pos = spring(Math.max(0, latest.current.index))
    for (const f of m.faces) f.el.style.clipPath = ''
    m.faces = []
    if (thumb.current) {
      thumb.current.style.transform = `translateX(${m.pos.at * 100}%)`
      thumb.current.style.opacity = latest.current.index < 0 ? '0' : ''
    }
    latest.current.onFrame?.(0, 0)
    wear(latest.current.index)
    setMoving(false)
  }, [wear])

  /** Measures the row and starts the clock, if it isn't running. */
  const wake = useCallback(() => {
    const m = model.current
    const el = track.current
    if (m.stop || !el) return
    const { count: n, pad = 0 } = latest.current
    m.w = (el.clientWidth - 2 * pad) / n
    m.h = el.clientHeight - 2 * pad
    const box = el.getBoundingClientRect()
    const scale = box.width / el.offsetWidth || 1
    m.faces = [...el.querySelectorAll<HTMLElement>('[data-face]')].map((face) => {
      const f = face.getBoundingClientRect()
      return { el: face, x: (f.left - box.left) / scale - pad, y: (f.top - box.top) / scale - pad, w: f.width / scale, h: f.height / scale, cut: false }
    })
    m.stop = animateFrames((dt) => {
      const near = !m.held && Math.abs(m.pos.at - m.pos.to) < 0.4
      if (near) m.lift.to = 0
      move(m.pos, press.current?.dragged ? LIQUID.follow : LIQUID.land, dt)
      move(m.lift, m.lift.to === 0 ? LIQUID.settle : LIQUID.lift, dt)
      m.stretch.to = Math.min(0.26, Math.abs(m.pos.speed * m.w) / 5200)
      move(m.stretch, LIQUID.jelly, dt)
      if (near && settled(m.pos, 0.003) && settled(m.lift, 0.006) && settled(m.stretch, 0.004)) {
        m.stop = null
        rest()
        return false
      }
      draw()
      return true
    })
    setMoving(true)
  }, [draw, rest])

  useEffect(
    () => () => {
      model.current.stop?.()
      window.clearTimeout(home.current)
      window.clearTimeout(press.current?.timer)
    },
    [],
  )

  // The drawing in the glass just came in: place it before anyone sees it.
  useLayoutEffect(() => {
    const m = model.current
    if (!moving || !glass.current) return
    glass.current.style.width = `${m.w}px`
    glass.current.style.height = `${m.h}px`
    for (const el of [view.current, edge.current]) {
      if (!el) continue
      el.style.width = `${m.w * count}px`
      el.style.height = `${m.h}px`
    }
    draw()
  }, [moving, count, draw])

  // Picked: by a tap, the keyboard, or from elsewhere in the app.
  const was = useRef(index)
  useLayoutEffect(() => {
    if (was.current === index) return
    const nowhere = was.current < 0 || index < 0
    was.current = index
    const m = model.current
    if (prefersReducedMotion()) return rest()
    if (nowhere) {
      m.pos = spring(Math.max(0, index))
      m.lift.at = Math.max(m.lift.at, 0.5)
    }
    m.pos.to = Math.max(0, index)
    if (!m.held) m.lift.to = 1
    wake()
    draw()
  }, [index, wake, draw, rest])

  const placeAt = (x: number) => {
    const el = track.current
    if (!el) return 0
    const box = el.getBoundingClientRect()
    return clamp((x - box.left) / (box.width / latest.current.count) - 0.5, -0.5, latest.current.count - 0.5)
  }

  const lift = () => {
    const p = press.current
    if (!p) return
    p.timer = 0
    const m = model.current
    const place = clamp(Math.round(placeAt(p.x)), 0, latest.current.count - 1)
    if (latest.current.index < 0 && !m.stop) m.pos = spring(place)
    p.at = place
    m.held = true
    m.pos.to = place
    m.lift.to = 1
    wake()
  }

  /** Lets go; without a click that picks another place it goes back to the one it had. */
  const letGo = () => {
    window.clearTimeout(press.current?.timer)
    press.current = null
    const m = model.current
    m.held = false
    window.clearTimeout(home.current)
    home.current = window.setTimeout(() => {
      if (!m.held && m.stop) m.pos.to = Math.max(0, latest.current.index)
    }, 120)
  }

  /** Nothing is picked, and it goes back at once. */
  const cancel = () => {
    letGo()
    const m = model.current
    if (m.stop) m.pos.to = Math.max(0, latest.current.index)
  }

  const handlers: Lens['handlers'] = {
    onPointerDown(e) {
      if (disabled || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0) || prefersReducedMotion()) return
      if (press.current) cancel()
      const id = e.pointerId
      press.current = { id, x: e.clientX, y: e.clientY, at: index, since: performance.now(), dragged: false, timer: 0 }
      // A mouse can be let go anywhere, and then the row itself never hears of it.
      const over = (up: PointerEvent) => {
        if (up.pointerId !== id) return
        window.removeEventListener('pointerup', over)
        window.removeEventListener('pointercancel', over)
        if (press.current?.id === id) cancel()
      }
      window.addEventListener('pointerup', over)
      window.addEventListener('pointercancel', over)
      const { delayMs = 0 } = latest.current
      if (delayMs === 0 || e.pointerType === 'mouse') lift()
      else press.current.timer = window.setTimeout(lift, delayMs)
    },
    onPointerMove(e) {
      const p = press.current
      if (!p || p.id !== e.pointerId) return
      if (!p.dragged) {
        const dx = Math.abs(e.clientX - p.x)
        const dy = Math.abs(e.clientY - p.y)
        if (dy > LEAVE_PX && dy > dx) return cancel()
        if (dx < DRAG_PX || dx < dy) return
        if (p.timer) {
          window.clearTimeout(p.timer)
          lift()
        }
        p.dragged = true
        e.currentTarget.setPointerCapture(e.pointerId)
      }
      const last = latest.current.count - 1
      const place = placeAt(e.clientX)
      const inside = clamp(place, 0, last)
      model.current.pos.to = inside + lean(place - inside, 0.12)
      const over = Math.round(inside)
      if (over !== p.at) {
        p.at = over
        haptic()
      }
    },
    onPointerUp(e) {
      const p = press.current
      if (!p || p.id !== e.pointerId) return
      const { index: picked, onPick } = latest.current
      // (A long press may never become a click.)
      if (p.dragged || (p.timer === 0 && p.at !== picked && performance.now() - p.since > HOLD_MS)) {
        swallowClick()
        model.current.pos.to = p.at
        if (p.at !== picked) {
          haptic()
          onPick(p.at)
        }
      }
      letGo()
    },
    onPointerCancel(e) {
      if (press.current?.id === e.pointerId) cancel()
    },
  }

  return { moving, worn, track, thumb, glass, view, edge, handlers }
}

/** The glass itself; `children` draw the row once more, every place as if it were the picked one. */
export function LensGlass({ lens, children }: { lens: Lens; children: ReactNode }) {
  if (!lens.moving) return null
  return (
    <span ref={lens.glass} className="ui-lens" aria-hidden>
      <span className="ui-lens__body" />
      <span className="ui-lens__window">
        <span ref={lens.view} className="ui-lens__view">
          {children}
        </span>
      </span>
      <span className="ui-lens__window ui-lens__window--edge">
        <span ref={lens.edge} className="ui-lens__view">
          {children}
        </span>
      </span>
      <span className="ui-lens__shine" />
    </span>
  )
}

/** Words in the glass: drawn, not written. */
export function LensText({ children, className }: { children: string; className?: string }) {
  return <span className={className ? `ui-lens__text ${className}` : 'ui-lens__text'} data-text={children} />
}

/** The end of a drag isn't a tap on whatever it ended over. */
function swallowClick() {
  const stop = (e: Event) => {
    if (!e.isTrusted || isHaptic(e)) return
    e.stopPropagation()
    e.preventDefault()
  }
  window.addEventListener('click', stop, { capture: true })
  window.setTimeout(() => window.removeEventListener('click', stop, { capture: true }), 80)
}
