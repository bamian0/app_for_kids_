// The database rules, from GitHub (docs/SPEC.md §4 "Rules before the app"): compares the live Firestore rules with
// firestore.rules in this checkout, and publishes them when the Deploy workflow is started by hand.
//
//   FIREBASE_SERVICE_ACCOUNT='<service account JSON>' node scripts/rules.ts check | publish | restore <ruleset>
//
// check only reads. publish refuses when the live rules are no version this repository ever had (someone changed them
// in the Firebase console), reads back what is live afterwards, and says how to go back. restore puts an earlier
// ruleset back in force. Without the secret it does nothing and says so.
import { execFileSync } from 'node:child_process'
import { appendFileSync, readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { cert, deleteApp, initializeApp, type App, type ServiceAccount } from 'firebase-admin/app'
import { getSecurityRules, type SecurityRules } from 'firebase-admin/security-rules'

const FILE = 'firestore.rules'
/** New rules reach new requests within about a minute: the app that needs them goes out after that. */
const SETTLE_MS = 60_000

/** The rules as text that compares: the console's editor may change line ends and the last empty lines. */
export function normalized(source: string): string {
  return source.replace(/\r\n?/g, '\n').replace(/[ \t\n]+$/, '')
}

export function sameRules(a: string, b: string): boolean {
  return normalized(a) === normalized(b)
}

/** The newest version (newest first) that is the live one, or null: then they were changed somewhere else. */
export function knownVersion<T extends { source: string }>(live: string, versions: Iterable<T>): T | null {
  for (const version of versions) if (sameRules(live, version.source)) return version
  return null
}

const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })

function* versions(): Generator<{ commit: string; source: string }> {
  for (const commit of git('rev-list', 'HEAD', '--', FILE).split('\n').filter(Boolean)) {
    yield { commit, source: git('show', `${commit}:${FILE}`) }
  }
}

function connect(raw: string): App {
  let account: ServiceAccount & { project_id?: string }
  try {
    account = JSON.parse(raw)
  } catch {
    throw new Error('FIREBASE_SERVICE_ACCOUNT is not valid JSON. Paste the whole service account key file as the secret.')
  }
  return initializeApp({ credential: cert(account), projectId: account.project_id ?? account.projectId })
}

async function live(rules: SecurityRules) {
  const ruleset = await rules.getFirestoreRuleset()
  return { name: ruleset.name, createTime: ruleset.createTime, source: ruleset.source.map((f) => f.content).join('\n') }
}

/** A value for the workflow's next steps. */
function output(name: string, value: string): void {
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`)
}

async function main(mode: string, arg: string | undefined): Promise<void> {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT?.trim()
  if (!raw) {
    console.log('FIREBASE_SERVICE_ACCOUNT is not set, so the live rules were not looked at.')
    output('changed', 'unknown')
    return
  }
  const app = connect(raw)
  try {
    const rules = getSecurityRules(app)
    const now = await live(rules)
    const mine = readFileSync(FILE, 'utf8')
    const known = knownVersion(now.source, versions())
    console.log(`Live rules: ${now.name}, published ${now.createTime}, ${normalized(now.source).split('\n').length} lines.`)
    console.log(known ? `They are this repository's version of ${git('log', '-1', '--format=%h (%ad)', '--date=short', known.commit).trim()}.` : 'They are no version this repository ever had.')
    const changed = !sameRules(now.source, mine)
    console.log(changed ? 'firestore.rules here is different.' : 'firestore.rules here is the same.')
    output('changed', String(changed))
    if (mode === 'check') return

    if (mode === 'restore') {
      if (!arg) throw new Error('Say which ruleset: node scripts/rules.ts restore <ruleset>')
      await rules.releaseFirestoreRuleset(arg)
      const after = await live(rules)
      if (after.name !== arg) throw new Error(`Asked for ${arg}, but ${after.name} is live.`)
      console.log(`Back in force: ${after.name}, from ${after.createTime}.`)
      return
    }

    if (mode !== 'publish') throw new Error(`Unknown mode: ${mode}`)
    if (!changed) return
    if (!known) throw new Error('The live rules were changed outside this repository, so they are not overwritten. Bring that change into firestore.rules first.')
    const made = await rules.releaseFirestoreRulesetFromSource(mine)
    const after = await live(rules)
    if (after.name !== made.name || !sameRules(after.source, mine)) throw new Error(`Published ${made.name}, but the live rules (${after.name}) are different.`)
    console.log(`Published: ${after.name}. To go back: node scripts/rules.ts restore ${now.name}`)
    await new Promise((resolve) => setTimeout(resolve, SETTLE_MS))
  } finally {
    await deleteApp(app)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv[2] ?? 'check', process.argv[3]).catch((e: unknown) => {
    // Only the message: an error of the admin tools can carry the request, never the key, but there is no need for either.
    console.error(e instanceof Error ? e.message : String(e))
    process.exitCode = 1
  })
}
