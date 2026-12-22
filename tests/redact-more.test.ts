import { describe, expect, test } from 'claude-code/testing'

import { redact } from '../shared/redact'

// Fake secrets are built by concatenation so scanners do not flag this file.
const A = (n: number) => 'a'.repeat(n)

describe('redact, wider', () => {
  test('key=value secrets match after an underscore or as a suffix', () => {
    expect(redact('OPENAI_API_KEY=x then')).toBe('*** then')
    expect(redact('GITHUB_TOKEN=x then')).toBe('*** then')
    expect(redact('access_token=x then')).toBe('*** then')
    expect(redact('client_secret: x then')).toBe('*** then')
  })
  test('Bearer tokens, fine-grained and live keys, and vendor tokens are masked', () => {
    expect(redact('Authorization: Bearer ' + 'abc.def' + A(20))).toBe('Authorization: ***')
    expect(redact('x ' + 'github_pat_' + A(30) + ' y')).toBe('x *** y')
    expect(redact('x ' + 'sk_' + 'live_' + A(24) + ' y')).toBe('x *** y')
    expect(redact('x ' + 'rk_' + 'live_' + A(24) + ' y')).toBe('x *** y')
    expect(redact('x ' + 'pk_' + 'live_' + A(24) + ' y')).toBe('x *** y')
    expect(redact('x ' + 'glpat-' + A(20) + ' y')).toBe('x *** y')
    expect(redact('x ' + 'npm_' + A(36) + ' y')).toBe('x *** y')
    expect(redact('x ' + 'AIza' + A(35) + ' y')).toBe('x *** y')
  })
  test('PEM blocks are masked whole, newlines included', () => {
    const pem = '-----BEGIN ' + 'PRIVATE KEY-----\nMIIabc\ndef\n-----END ' + 'PRIVATE KEY-----'
    expect(redact('k ' + pem + ' done')).toBe('k *** done')
  })
  test('a PEM block with no end is masked to the end', () => {
    const begin = '-----BEGIN ' + 'PRIVATE KEY-----'
    expect(redact('k ' + begin + '\nMIIabc')).toBe('k ***')
    expect(redact('k ' + begin + ' ' + A(9000) + ' -----END ' + 'PRIVATE KEY-----')).toBe('k ***')
  })
  test('a quoted secret is masked whole, spaces included, and so is a JSON one', () => {
    expect(redact('password="my long secret" then')).toBe('*** then')
    expect(redact("secret: 'a b' then")).toBe('*** then')
    expect(redact('{"password": "a b", "x": 1}')).toBe('{"***, "x": 1}')
    expect(redact('password="never closed here')).toBe('***')
  })
  test('Basic credentials and temporary AWS keys are masked, the word basic is not', () => {
    expect(redact('Authorization: Basic ' + 'dXNlcjpw' + 'YXNz')).toBe('Authorization: ***')
    expect(redact('add basic authentication')).toBe('add basic authentication')
    expect(redact('x ' + 'ASIA' + 'A1'.repeat(8) + ' y')).toBe('x *** y')
  })
  test('a Windows home is masked from WSL and with slashes', () => {
    expect(redact('/mnt/c/Users/bob/src')).toBe('~/src')
    expect(redact('C:/Users/bob/src')).toBe('~/src')
  })
  test('URL userinfo without a colon is masked', () => expect(redact('https://' + A(12) + '@host.example/x')).toBe('https://***@host.example/x'))
  test('the cut is by code point, no lone surrogate', () => {
    const out = redact('😀'.repeat(20), 5)
    expect(Array.from(out).length).toBe(5)
    expect(out).toBe('😀😀😀😀…')
  })
  test('a long run of letters and underscores is cheap', () => {
    const big = 'ab_'.repeat(34000)
    const t0 = performance.now()
    const out = redact(big)
    expect(performance.now() - t0).toBeLessThan(50)
    expect(Array.from(out).length).toBeLessThanOrEqual(80)
  })
  test('only the first 4096 code points are looked at', () => {
    expect(redact('x '.repeat(3000) + 'password=hunter2', 100000)).not.toContain('password')
  })
  test('a prefixed key=value still matches and the scheme is the whole run', () => {
    expect(redact('OPENAI_API_KEY=x')).toBe('***')
    expect(redact('xhttps://u@h')).toBe('xhttps://***@h')
  })
})
