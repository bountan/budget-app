import { describe, expect, it } from 'vitest'
import { deriveKey, fromBase64 } from '../src/data/crypto'
import { linkMark, openLink, unpack } from '../src/data/link'

describe('link of an app icon', () => {
  it('hands over repository and token for one day and only with the passphrase', async () => {
    const vault = { salt: 'AAECAwQFBgcICQoLDA0ODw==', iterations: 1000 }, key = await deriveKey('a long test phrase', fromBase64(vault.salt), 1000), text = await linkMark('rnd-duo-winter', key, vault, 'o/data', 'secret-token', 1000), l = unpack(text.slice(6))!
    expect(text).toMatch(/^#link=[\w-]+$/); expect(l.icon).toBe('rnd-duo-winter'); expect(JSON.stringify(l)).not.toContain('secret-token'); expect(JSON.stringify(l)).not.toContain('o/data'); expect(text.length).toBeLessThan(1500)
    expect(await openLink(l, 'a long test phrase', 2000)).toMatchObject({ repo: 'o/data', token: 'secret-token' })
    await expect(openLink(l, 'another test phrase', 2000)).rejects.toThrow('not correct'); await expect(openLink(l, 'a long test phrase', 90000000)).rejects.toThrow('expired')
    expect(unpack('nonsense')).toBeNull(); expect(unpack('')).toBeNull()
  })
})
