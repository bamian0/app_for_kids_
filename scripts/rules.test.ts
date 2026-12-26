import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { knownVersion, sameRules } from './rules.ts'

const RULES = readFileSync('firestore.rules', 'utf8')

describe('comparing the live rules', () => {
  it('ignores line ends and empty lines at the end, nothing else', () => {
    expect(sameRules(RULES, RULES)).toBe(true)
    expect(sameRules(RULES.replace(/\n/g, '\r\n'), RULES)).toBe(true)
    expect(sameRules(RULES + '\n\n', RULES)).toBe(true)
    expect(sameRules(RULES.trimEnd(), RULES)).toBe(true)
    expect(sameRules(RULES.replace('allow read', 'allow  read'), RULES)).toBe(false)
    expect(sameRules(`${RULES}// x`, RULES)).toBe(false)
    expect(sameRules('', RULES)).toBe(false)
  })

  it('finds which version is live, newest first, or says none', () => {
    const versions = [{ commit: 'c', source: 'new\n' }, { commit: 'b', source: 'old' }, { commit: 'a', source: 'old\r\n' }]
    expect(knownVersion('new', versions)?.commit).toBe('c')
    expect(knownVersion('old\n', versions)?.commit).toBe('b')
    expect(knownVersion('changed by hand', versions)).toBeNull()
  })
})
