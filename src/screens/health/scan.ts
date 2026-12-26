// Reading the barcode in a picture (SPEC §15): ZXing, compiled to WebAssembly. It runs on the phone, so no picture leaves it.
import { prepareZXingModule, purgeZXingModule, readBarcodes } from 'zxing-wasm/reader'
import reader from 'zxing-wasm/reader/zxing_reader.wasm?url'
import { barcode, validBarcode } from '../../domain/products.ts'

let ready: Promise<unknown> | null = null

/** Gets the reader the first time the scanner opens, about 400 kB, from this app's own files and not a CDN. */
export function loadReader(): Promise<unknown> {
  ready ??= prepareZXingModule({ overrides: { locateFile: (file: string, dir: string) => (file.endsWith('.wasm') ? reader : dir + file) }, fireImmediately: true }).catch((e: unknown) => {
    ready = null
    purgeZXingModule()
    throw e
  })
  return ready
}

/** The product's number in a picture, or null. `hard` takes longer, for a photo there's only one of. */
export async function readCode(picture: ImageData | Blob, hard = false): Promise<string | null> {
  await loadReader()
  const found = await readBarcodes(picture, { formats: ['EAN13', 'EAN8', 'UPCA'], tryHarder: true, tryRotate: true, tryInvert: hard, tryDownscale: hard, maxNumberOfSymbols: 1 })
  for (const { isValid, text } of found) {
    const code = isValid ? barcode(text) : null
    if (code && validBarcode(code)) return code
  }
  return null
}

/** Wide enough for the thinnest bars at arm's length, small enough to read many times a second. */
const WIDTH_MAX = 1280

/** The part of the camera's picture that its box shows (it fills it, cut at the edges). Null until there is one. */
export function frameOf(video: HTMLVideoElement, canvas: HTMLCanvasElement): ImageData | null {
  const { videoWidth: w, videoHeight: h, clientWidth, clientHeight } = video
  if (video.readyState < 2 || w === 0 || h === 0 || clientWidth === 0 || clientHeight === 0) return null
  const scale = Math.max(clientWidth / w, clientHeight / h)
  const [sw, sh] = [Math.min(w, clientWidth / scale), Math.min(h, clientHeight / scale)]
  const to = Math.min(1, WIDTH_MAX / sw)
  const [cw, ch] = [Math.round(sw * to), Math.round(sh * to)]
  if (canvas.width !== cw || canvas.height !== ch) {
    canvas.width = cw
    canvas.height = ch
  }
  const draw = canvas.getContext('2d', { willReadFrequently: true })
  if (!draw) return null
  draw.drawImage(video, (w - sw) / 2, (h - sh) / 2, sw, sh, 0, 0, cw, ch)
  return draw.getImageData(0, 0, cw, ch)
}
