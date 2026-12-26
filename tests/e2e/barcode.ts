// A printed EAN-13 barcode for the scanner's tests: as a film for Chromium's fake camera, and as bars to draw.
import { writeFileSync } from 'node:fs'

const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011']
const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL']
const flip = (s: string) => s.replace(/./g, (c) => (c === '0' ? '1' : '0'))
const R = L.map(flip)
const G = R.map((s) => [...s].reverse().join(''))

/** The 12 digits with their check digit. */
export function withCheck(twelve: string): string {
  const sum = [...twelve].reduce((n, d, i) => n + Number(d) * (i % 2 === 0 ? 1 : 3), 0)
  return twelve + ((10 - (sum % 10)) % 10)
}

/** 95 modules, '1' is black. */
export function bars(code: string): string {
  const digits = [...code].map(Number)
  const left = digits.slice(1, 7).map((d, i) => (PARITY[digits[0]][i] === 'L' ? L[d] : G[d]))
  return `101${left.join('')}01010${digits.slice(7).map((d) => R[d]).join('')}101`
}

/** A few seconds of a pack held to the camera, as an uncompressed film. */
export function film(path: string, code: string, width = 640, height = 480): void {
  const pattern = bars(code)
  const module = 4
  const x0 = Math.round((width - pattern.length * module) / 2)
  const chroma = Buffer.alloc((width * height) / 2, 128)
  const frames: Buffer[] = [Buffer.from(`YUV4MPEG2 W${width} H${height} F15:1 Ip A1:1 C420jpeg\n`)]
  for (let f = 0; f < 15; f++) {
    const luma = Buffer.alloc(width * height, 210)
    const dx = Math.round(Math.sin((f / 15) * Math.PI * 2) * 6)
    for (let y = 150; y < 330; y++) {
      for (let i = 0; i < pattern.length; i++) {
        if (pattern[i] === '1') luma.fill(28, y * width + x0 + dx + i * module, y * width + x0 + dx + (i + 1) * module)
      }
    }
    frames.push(Buffer.from('FRAME\n'), luma, chroma)
  }
  writeFileSync(path, Buffer.concat(frames))
}
