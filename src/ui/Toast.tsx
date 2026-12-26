// Top notification banner: a drop falls from the top edge and spreads into it (SPEC §16), auto-dismisses, swipe up
// to dismiss.
import { useEffect, useLayoutEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { AnimatePresence, animate, motion, useMotionValue, usePresence } from 'motion/react'
import { useRequiredUI, useUI } from './context.ts'
import type { ToastOptions } from './context.ts'
import { Icon, iconNames } from './icons.tsx'
import type { IconName } from './icons.tsx'
import { mix } from './liquid.ts'
import { prefersReducedMotion } from './motion.ts'
import { cx } from './press.ts'
import './toast.css'

export type { ToastOptions }

/** Show a banner: toast('Saved') or toast({ title, message, icon, tone }). Needs <UIProvider>. */
export function useToast(): (options: ToastOptions | string) => void {
  const ui = useRequiredUI('useToast()')
  const show = ui.showToast
  return (options) => show(typeof options === 'string' ? { title: options } : options)
}

function leadingIcon(t: ToastOptions): ReactNode {
  if (t.icon != null && typeof t.icon !== 'string') return t.icon
  const name: IconName =
    typeof t.icon === 'string' && (iconNames as string[]).includes(t.icon)
      ? (t.icon as IconName)
      : t.tone === 'success'
        ? 'checkmark'
        : t.tone === 'error'
          ? 'xmark'
          : 'bell'
  return <Icon name={name} size={18} weight={2.2} />
}

export interface BannerProps extends ToastOptions {
  onDismiss: () => void
}

/** The drop. With the page under the status bar it starts out as the Dynamic Island (which needs this much room). */
const DROP = { w: 122, h: 37, islandTop: 11, islandNeeds: 51 }
/** Between the safe area and the banner (toast.css). */
const GAP = 8

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))

/** The banner view itself (normally shown through useToast()). */
export function Banner({ onDismiss, onPress, ...toast }: BannerProps) {
  const safeTop = useUI()?.safeTop ?? 0
  const island = safeTop >= DROP.islandNeeds
  const root = useRef<HTMLDivElement>(null)
  const glass = useRef<HTMLSpanElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const t = useMotionValue(0)
  const [present, remove] = usePresence()

  useLayoutEffect(() => {
    const paint = (v: number) => {
      const el = root.current
      if (!el || !glass.current || !content.current) return
      const w = el.offsetWidth
      const h = el.offsetHeight
      if (prefersReducedMotion()) {
        el.style.opacity = clamp01(v).toFixed(3)
        return
      }
      const from = island ? DROP.islandTop - safeTop - GAP : -safeTop - GAP - DROP.h - 14
      // It falls, then spreads.
      const fall = 1 - (1 - v) ** 2
      const spread = v < 1 ? clamp01((v - 0.12) / 0.88) : v
      const g = glass.current.style
      const width = mix(DROP.w, w, spread)
      const top = mix(from, 0, fall)
      g.left = `${((w - width) / 2).toFixed(1)}px`
      g.width = `${width.toFixed(1)}px`
      g.top = `${top.toFixed(1)}px`
      g.height = `${mix(DROP.h, h, spread).toFixed(1)}px`
      g.borderRadius = `${mix(DROP.h / 2, 26, clamp01(spread)).toFixed(1)}px`
      g.setProperty('--island', island ? (1 - clamp01((v - 0.1) / 0.5)).toFixed(3) : '0')
      const c = content.current.style
      c.opacity = clamp01((v - 0.45) / 0.4).toFixed(3)
      // (Inside the glass all the way.)
      c.transform = v === 1 ? '' : `translateY(${top.toFixed(1)}px) scale(${(width / w).toFixed(3)})`
    }
    paint(t.get())
    const off = t.on('change', paint)
    const still = prefersReducedMotion()
    const playing = present
      ? animate(t, 1, still ? { duration: 0.2 } : { type: 'spring', stiffness: 230, damping: 22, restDelta: 0.001 })
      : animate(t, 0, { duration: still ? 0.2 : 0.3, ease: [0.5, 0, 0.8, 0.5], onComplete: remove })
    return () => {
      off()
      playing.stop()
    }
  }, [present, remove, t, island, safeTop])

  const timer = useRef<number | undefined>(undefined)
  const arm = () => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(onDismiss, toast.durationMs ?? 3200)
  }
  useEffect(() => {
    arm()
    return () => window.clearTimeout(timer.current)
    // Re-arm only for a new banner.
  }, [toast.title, toast.message])

  return (
    <motion.div
      ref={root}
      className={cx('ui-banner', toast.tone && `ui-banner--${toast.tone}`)}
      role="status"
      aria-live="polite"
      drag="y"
      dragConstraints={{ top: 0, bottom: 0 }}
      dragElastic={{ top: 0.9, bottom: 0.12 }}
      onDragStart={() => window.clearTimeout(timer.current)}
      onDragEnd={(_, info) => {
        if (info.offset.y < -24 || info.velocity.y < -250) onDismiss()
        else arm()
      }}
      onTap={() => {
        onPress?.()
        if (onPress) onDismiss()
      }}
    >
      <span ref={glass} className="ui-banner__glass" aria-hidden />
      <div ref={content} className="ui-banner__content">
        <span className="ui-banner__icon">{leadingIcon(toast)}</span>
        <span className="ui-banner__text">
          <span className="ui-banner__title">{toast.title}</span>
          {toast.message && <span className="ui-banner__message">{toast.message}</span>}
        </span>
      </div>
    </motion.div>
  )
}

export function ToastLayer({ toast, onDismiss }: { toast: (ToastOptions & { id: number }) | null; onDismiss: () => void }) {
  return (
    <div className="ui-toast-layer">
      <AnimatePresence>{toast && <Banner key={toast.id} {...toast} onDismiss={onDismiss} />}</AnimatePresence>
    </div>
  )
}
