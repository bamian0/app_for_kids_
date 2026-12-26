// Foods from outside the built-in list (SPEC §15): a search of Open Food Facts, and the barcode scanner. What you type or
// scan goes there and nothing else; pictures stay on the phone.
import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { findProduct, searchProducts } from '../../data/api.ts'
import { PRODUCT_PREFIX, fullName, ownProductId } from '../../domain/foods.ts'
import type { Food } from '../../domain/foods.ts'
import { barcode, validBarcode } from '../../domain/products.ts'
import type { Product } from '../../domain/products.ts'
import { ActivityIndicator, Button, EmptyState, Icon, Row, Screen, Section, TextFieldRow, cx, haptic, useNav, useNavPage } from '../../ui/index.ts'
import { Loading } from '../components/Bits.tsx'
import { errorText } from '../money/write.ts'
import { Done, FoodDetail, FromOff, OwnFood, useAdder, useFoods } from './food.tsx'
import type { AddTo } from './food.tsx'
import { emptyForm, formFor } from './ownFood.ts'
import { frameOf, loadReader, readCode } from './scan.ts'

const MISSING = 'Open Food Facts knows this one, but not all its numbers. Copy the rest from the label.'

/** The food behind a barcode, if the phone already knows it: yours before the list's. */
const known = (byId: ReadonlyMap<string, Food>, code: string) => byId.get(ownProductId(code)) ?? byId.get(PRODUCT_PREFIX + code)

// ---------- By name ----------

export function OnlineFoods({ text, ...props }: { text: string } & AddTo) {
  const nav = useNav()
  const { byId } = useFoods()
  const { row, count, to } = useAdder(props)
  const [found, setFound] = useState<Product[] | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const left = new AbortController()
    setFound(null)
    setProblem(null)
    searchProducts(text, left.signal).then(setFound, (e: unknown) => {
      if (!left.signal.aborted) setProblem(errorText(e))
    })
    return () => left.abort()
  }, [text, attempt])

  const own = () => nav.push(<OwnFood {...to} start={emptyForm(text)} />, { title: 'New Food' })
  let body: ReactNode
  if (problem) {
    body = <EmptyState icon="globe" title="No Answer" message={problem} action={<Button onClick={() => setAttempt((n) => n + 1)}>Try Again</Button>} />
  } else if (!found) {
    body = <Loading label="Searching" />
  } else if (found.length === 0) {
    body = <EmptyState icon="search" title="Nothing by That Name" message="Try fewer words, or copy it from its label once." action={<Button onClick={own}>Add It Yourself</Button>} />
  } else {
    body = (
      <Section footer={<FromOff>Labels typed in by people, the ones sold here first.</FromOff>}>
        {found.map((p) =>
          p.food ? (
            row(known(byId, p.code) ?? p.food)
          ) : (
            <Row key={p.code} title={fullName(p)} subtitle="Numbers missing" chevron onPress={() => nav.push(<OwnFood {...to} start={formFor(p)} code={p.code} note={MISSING} />, { title: 'New Food' })} />
          ),
        )}
      </Section>
    )
  }
  return (
    <Screen title={`“${text}”`} titleDisplay="inline" trailing={<Done count={count} close={props.close} />}>
      {body}
    </Screen>
  )
}

// ---------- By barcode ----------

type Camera = 'starting' | 'on' | 'denied' | 'none'

/** Frames without a barcode before the same one counts as a new scan: the pack left the view. */
const GONE_AFTER = 8
const FRAME_MS = 90

/** The camera while `on`, read many times a second. `onCode` hears each barcode once for as long as it stays in view. */
function useCamera(on: boolean, onCode: (code: string) => void) {
  const video = useRef<HTMLVideoElement>(null)
  const [camera, setCamera] = useState<Camera>('starting')
  const hear = useRef(onCode)
  hear.current = onCode
  const last = useRef<{ code: string; missed: number } | null>(null)
  useEffect(() => {
    if (!on) return
    let stopped = false
    let stream: MediaStream | null = null
    let timer = 0
    const canvas = document.createElement('canvas')
    const look = async () => {
      const el = video.current
      const frame = el && frameOf(el, canvas)
      const code = frame ? await readCode(frame).catch(() => null) : null
      if (stopped) return
      if (code && code === last.current?.code) last.current.missed = 0
      else if (code) {
        last.current = { code, missed: 0 }
        hear.current(code)
      } else if (frame && last.current && ++last.current.missed >= GONE_AFTER) last.current = null
      timer = window.setTimeout(() => void look(), FRAME_MS)
    }
    const start = async () => {
      setCamera('starting')
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } })
        const el = video.current
        if (stopped || !el) throw new DOMException('left', 'AbortError')
        el.srcObject = stream
        await el.play()
        await loadReader()
        if (stopped) return
        setCamera('on')
        void look()
      } catch (e) {
        stream?.getTracks().forEach((t) => t.stop())
        if (!stopped) setCamera((e as DOMException).name === 'NotAllowedError' ? 'denied' : 'none')
      }
    }
    void start()
    return () => {
      stopped = true
      window.clearTimeout(timer)
      stream?.getTracks().forEach((t) => t.stop())
      if (video.current) video.current.srcObject = null
    }
  }, [on])
  return { video, camera }
}

/** The page is in front, not behind another app: a camera left running there shows its green dot for nothing. */
function useVisible(): boolean {
  const [visible, setVisible] = useState(() => document.visibilityState === 'visible')
  useEffect(() => {
    const change = () => setVisible(document.visibilityState === 'visible')
    document.addEventListener('visibilitychange', change)
    return () => document.removeEventListener('visibilitychange', change)
  }, [])
  return visible
}

type Lookup = { kind: 'idle' } | { kind: 'looking' | 'unknown'; code: string } | { kind: 'failed'; code: string; problem: string }

export function Scanner(to: AddTo) {
  const nav = useNav()
  const top = useNavPage()?.isTop ?? true
  const visible = useVisible()
  const { byId } = useFoods()
  const [lookup, setLookup] = useState<Lookup>({ kind: 'idle' })
  const [typed, setTyped] = useState('')
  const [noCode, setNoCode] = useState(false)
  const left = useRef<AbortController | null>(null)
  useEffect(() => () => left.current?.abort(), [])

  const look = async (code: string) => {
    setNoCode(false)
    haptic()
    const here = known(byId, code)
    if (here) {
      setLookup({ kind: 'idle' })
      nav.push(<FoodDetail {...to} food={here} />, { title: 'Food' })
      return
    }
    left.current?.abort()
    const now = new AbortController()
    left.current = now
    setLookup({ kind: 'looking', code })
    try {
      const product = await findProduct(code, now.signal)
      if (now.signal.aborted) return
      if (!product?.name) {
        setLookup({ kind: 'unknown', code })
        return
      }
      setLookup({ kind: 'idle' })
      if (product.food) nav.push(<FoodDetail {...to} food={product.food} />, { title: 'Food' })
      else nav.push(<OwnFood {...to} start={formFor(product)} code={code} note={MISSING} />, { title: 'New Food' })
    } catch (e) {
      if (!now.signal.aborted) setLookup({ kind: 'failed', code, problem: errorText(e) })
    }
  }
  const { video, camera } = useCamera(top && visible, (code) => {
    if (lookup.kind !== 'looking') void look(code)
  })
  const picked = async (file: File | undefined) => {
    if (!file) return
    const code = await readCode(file, true).catch(() => null)
    if (code) void look(code)
    else setNoCode(true)
  }

  const number = barcode(typed)
  const off = camera === 'denied' || camera === 'none'
  const line = noCode
    ? 'No barcode in that photo. Get closer, with the bars sharp and straight.'
    : lookup.kind === 'looking'
      ? 'Looking it up…'
      : camera === 'denied'
        ? 'Stakes can’t use the camera. You can allow it in Settings, or do without it below.'
        : camera === 'none'
          ? 'There’s no camera to use here. You can do without it below.'
          : 'Hold the barcode inside the frame.'
  return (
    <Screen title="Scan a Barcode" titleDisplay="inline">
      <div className={cx('h-scan', off && 'is-off')} data-on={camera === 'on' || undefined} data-found={lookup.kind === 'looking' || undefined}>
        <video ref={video} playsInline muted aria-hidden />
        {off ? (
          <Icon name="barcode" size={64} weight={1.2} />
        ) : (
          <span className="h-scan__lens" aria-hidden>
            {lookup.kind === 'looking' && <ActivityIndicator color="#fff" label="Looking it up" />}
          </span>
        )}
      </div>
      <p className="h-scan__line" role="status">
        {line}
      </p>
      {lookup.kind === 'unknown' && (
        <Section footer="Copy its label once. From then on a scan finds it.">
          <Row title={`Nobody has added ${lookup.code} yet`} />
          <Row title="Add It Yourself" action leading={<Icon name="pencil" size={20} weight={2} />} onPress={() => nav.push(<OwnFood {...to} start={{ ...emptyForm(''), per: '100' }} code={lookup.code} />, { title: 'New Food' })} />
        </Section>
      )}
      {lookup.kind === 'failed' && (
        <Section>
          <Row title={lookup.problem} />
          <Row title="Try Again" action onPress={() => void look(lookup.code)} />
        </Section>
      )}
      <Section footer={<FromOff>Only the number goes out, to look it up. The picture stays on your phone.</FromOff>}>
        <TextFieldRow className="m-field-end" label="Number" labelWidth={92} value={typed} onChange={(v) => setTyped(v.replace(/[^\d ]/g, '').slice(0, 20))} placeholder="Under the bars" inputMode="numeric" autoComplete="off" />
        <Row title="Look It Up" action disabled={!number || !validBarcode(number) || lookup.kind === 'looking'} onPress={() => number && void look(number)} />
        {off && (
          <label className="ui-row ui-row--action h-scan__photo">
            <span className="ui-row__main">
              <span className="ui-row__title">Use a Photo of It</span>
            </span>
            <input type="file" accept="image/*" onChange={(e) => void picked(e.currentTarget.files?.[0])} />
          </label>
        )}
      </Section>
    </Screen>
  )
}
