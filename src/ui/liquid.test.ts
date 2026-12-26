import { describe, expect, it } from 'vitest'
import { LIQUID, flow, lean, move, settled, shapeOf, spring } from './liquid.ts'
import type { SpringKind } from './liquid.ts'

/** Where a spring is after `seconds`, in frames of `fps`. */
function after(kind: SpringKind, seconds: number, fps: number) {
  const s = spring(0)
  s.to = 1
  for (let i = 0; i < Math.round(seconds * fps); i++) move(s, kind, 1 / fps)
  return s
}

describe('springs', () => {
  it('take the same path at any frame rate', () => {
    for (const kind of [...Object.values(LIQUID), { stiffness: 200, damping: 60 }]) {
      const slow = after(kind, 0.2, 60)
      const fast = after(kind, 0.2, 120)
      const late = after(kind, 0.2, 30)
      expect(fast.at).toBeCloseTo(slow.at, 6)
      expect(late.at).toBeCloseTo(slow.at, 6)
      expect(fast.speed).toBeCloseTo(slow.speed, 4)
    }
  })

  it('arrive and rest, soon', () => {
    for (const [name, kind] of Object.entries(LIQUID)) {
      const s = after(kind, 1.2, 60)
      expect(settled(s, 0.01), name).toBe(true)
      expect(s.at, name).toBeCloseTo(1, 2)
    }
    expect(settled(after(LIQUID.land, 0.1, 60), 0.01)).toBe(false)
  })

  it('overshoot a little, never wildly', () => {
    const most = (kind: SpringKind) => {
      const s = spring(0)
      s.to = 1
      let top = 0
      for (let i = 0; i < 120; i++) {
        move(s, kind, 1 / 120)
        top = Math.max(top, s.at)
      }
      return top
    }
    expect(most(LIQUID.land)).toBeGreaterThan(1.01)
    expect(most(LIQUID.land)).toBeLessThan(1.12)
    expect(most(LIQUID.follow)).toBeLessThan(1.06)
  })

  it('keep their speed when they get a new place to go', () => {
    const s = after(LIQUID.follow, 0.03, 120)
    const speed = s.speed
    s.to = 0
    move(s, LIQUID.follow, 0.0001)
    expect(s.speed).toBeCloseTo(speed, 0)
  })
})

describe('what a press does', () => {
  it('grows by the same few points on every side, whatever the shape', () => {
    const [round] = shapeOf(44, 44, 1, 0, 0, 0)
    expect(round * 44 - 44).toBeCloseTo(8.8, 1)
    const [wide, tall] = shapeOf(343, 52, 1, 0, 0, 0)
    expect(wide * 343 - 343).toBeCloseTo(9, 1)
    expect(tall).toBeLessThan(1.1)
    const [card] = shapeOf(343, 160, 1, 0, 0, 0, true)
    expect(card * 343 - 343).toBeCloseTo(-10, 1)
  })

  it('leans after the finger, but holds on', () => {
    expect(lean(0, 9)).toBe(0)
    expect(lean(4, 9)).toBeGreaterThan(0.5)
    expect(lean(500, 9)).toBeLessThanOrEqual(9)
    expect(lean(-30, 9)).toBeCloseTo(-lean(30, 9))
    // Pulled sideways it gets longer and thinner.
    const [sx, sy] = shapeOf(44, 44, 1, 8, 0, 0)
    const [ax, ay] = shapeOf(44, 44, 1, 0, 0, 0)
    expect(sx).toBeGreaterThan(ax)
    expect(sy).toBeLessThan(ay)
  })
})

describe('flowing from one box to another', () => {
  const button = { x: 330, y: 60, w: 44, h: 44 }
  const sheet = { x: 0, y: 70, w: 390, h: 774 }

  it('starts on one and ends on the other', () => {
    expect(flow(button, sheet, 0)).toEqual(button)
    expect(flow(button, sheet, 1)).toEqual(sheet)
  })

  it('stays between them on the way', () => {
    for (let t = 0.05; t < 1; t += 0.05) {
      const b = flow(button, sheet, t)
      expect(b.x).toBeGreaterThanOrEqual(0)
      expect(b.x + b.w).toBeLessThanOrEqual(390.01)
      expect(b.w).toBeGreaterThan(44)
      expect(b.h).toBeGreaterThan(44)
    }
  })
})
