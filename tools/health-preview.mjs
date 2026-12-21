// Builds the Health preview (health.html) into one self-contained page: node tools/health-preview.mjs <out.html>
// Content only: whoever publishes it adds the document around it. Nothing here is part of the app's own build.
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { build } from 'vite'

const root = resolve(import.meta.dirname, '..')
const out = resolve(process.argv[2] ?? 'health-preview.html')
const dir = mkdtempSync(join(tmpdir(), 'health-preview-'))
await build({
  root,
  base: './',
  configFile: false,
  publicDir: false,
  logLevel: 'warn',
  cacheDir: join(dir, 'cache'),
  plugins: [react()],
  build: {
    outDir: join(dir, 'dist'),
    assetsInlineLimit: 1e8,
    cssCodeSplit: false,
    rolldownOptions: { input: join(root, 'health.html'), output: { codeSplitting: false } },
  },
})
const assets = join(dir, 'dist', 'assets')
const read = (ext) => readFileSync(join(assets, readdirSync(assets).find((f) => f.endsWith(ext))), 'utf8')
const js = read('.js').replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--')
writeFileSync(
  out,
  `<title>Health tab preview</title>
<meta name="claude:search" content="Tappable preview of a planned Health tab for the Stakes app: water in glasses, sugar in cubes, calories, workout checklists and training goals. Uses a made-up sample week and saves nothing.">
<meta name="claude:viewport-fit-sides" content="cover">
<style>${read('.css')}
html, body { height: 100%; margin: 0 }
#root { position: relative; height: 100% }
/* On a computer: one phone-sized column in the middle, not a stretched phone. */
@media (min-width: 560px) {
  body { display: flex; align-items: center; justify-content: center; background: var(--system-gray5) }
  #root { flex-shrink: 0; width: 402px; height: min(874px, calc(100% - 32px)); overflow: hidden; border-radius: 46px; transform: translateZ(0); box-shadow: 0 0 0 1px var(--separator), 0 24px 60px rgba(0, 0, 0, 0.18) }
  .ui-tab-bar__items[data-count="5"] .ui-tab-bar__item { min-width: 68px }
}
</style>
<div id="root"></div>
<script type="module">${js}</script>
`,
)
rmSync(dir, { recursive: true, force: true })
console.log(out)
