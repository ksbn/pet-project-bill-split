import { describe, it, expect } from 'vitest'
import { revolutLink, isHttpsLink } from '../utils/links.js'

describe('revolutLink', () => {
  it.each([
    ['https://revolut.me/alice', 'https://revolut.me/alice'],
    ['  https://REVOLUT.me/alice  ', 'https://revolut.me/alice'],
    ['https://revolut.me/alice/eur20', 'https://revolut.me/alice/eur20'],
  ])('accepts %s', (link, expected) => expect(revolutLink(link)).toBe(expected))

  it.each([
    'https://evil.example/alice',
    'https://revolut.me.evil.example/alice',
    'https://evil-revolut.me/alice',
    'https://evil.example/revolut.me/alice',
    'https://revolut.me@evil.example/alice',
    'https://user:pass@revolut.me/alice',
    'https://evil.example\\@revolut.me/alice',
    'https://revolut.me:8443/alice',
    'https://rеvolut.me/alice', // Cyrillic "е"
    'http://revolut.me/alice',
    'javascript:alert(1)//revolut.me/alice',
    'revolut.me/alice',
    'https://revolut.me',
    `https://revolut.me/${'a'.repeat(500)}`,
    '', null, undefined, 5, {}, ['https://revolut.me/alice'],
  ])('rejects %s', (link) => expect(revolutLink(link)).toBeNull())
})

describe('isHttpsLink', () => {
  it.each(['https://example.org', 'https://www.example.org/a?b=c'])('accepts %s', (l) => expect(isHttpsLink(l)).toBe(true))
  it.each(['http://example.org', 'javascript:alert(1)', 'data:text/html,x', 'https://bank.example@evil.example', 'example', null])(
    'rejects %s', (l) => expect(isHttpsLink(l)).toBe(false))
})
