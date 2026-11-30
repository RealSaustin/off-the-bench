import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PRIVACY, TERMS } from './legal'

const root = resolve(__dirname, '../..')
const privacy = readFileSync(resolve(root, 'public/privacy/index.html'), 'utf8')
const terms = readFileSync(resolve(root, 'public/terms/index.html'), 'utf8')
const css = readFileSync(resolve(root, 'public/legal.css'), 'utf8')

describe('legal pages', () => {
  it('are static HTML with no JavaScript', () => {
    expect(privacy).toMatch(/<!doctype html>/i)
    expect(terms).toMatch(/<!doctype html>/i)
    expect(privacy.toLowerCase()).not.toContain('<script')
    expect(terms.toLowerCase()).not.toContain('<script')
    expect(css).toContain('#0090e8')
  })
  it('name the owner, contact, effective date and storage honestly', () => {
    for (const html of [privacy, terms]) {
      expect(html).toContain('Austin Perkins')
      expect(html).toContain('austinjperkins11@gmail.com')
      expect(html).toContain('November 28, 2026')
      expect(html).toContain('Must be 21+ where betting is legal')
      expect(html).toContain('no real-money wagering')
      expect(html).not.toMatch(/LLC|Inc\.|Ltd|corporation/i)
    }
    expect(privacy).toContain('password hash')
    expect(privacy).toContain('Cloudflare')
    expect(privacy).toContain('We do not sell your information')
    expect(privacy).toContain('Delete account')
    expect(privacy).toContain('starred teams')
    expect(privacy).toContain('slip')
    expect(privacy).toContain('alert')
    expect(privacy).toContain('push subscription')
    expect(privacy).toContain('Google')
    expect(privacy).toContain('work signed out')
    expect(terms).toContain('works fully signed out')
    expect(terms).toContain('not betting advice')
    expect(terms).toContain('/privacy/')
  })
  it('use stable root paths', () => {
    expect(PRIVACY).toBe('/privacy/')
    expect(TERMS).toBe('/terms/')
    expect(privacy).toContain('rel="canonical" href="https://lilac-cipher-r42e.here.now/privacy/"')
    expect(terms).toContain('rel="canonical" href="https://lilac-cipher-r42e.here.now/terms/"')
  })
  it('are linked from More, the sign-in sheet and the footer', () => {
    const more = readFileSync(resolve(root, 'src/hub/More.tsx'), 'utf8')
    const forms = readFileSync(resolve(root, 'src/account/AuthForms.tsx'), 'utf8')
    const chrome = readFileSync(resolve(root, 'src/hub/Chrome.tsx'), 'utf8')
    expect(more).toContain('<LegalLinks')
    expect(forms).toContain('<LegalNote')
    expect(chrome).toContain('<LegalLinks')
    // Footer is the only change we make in Chrome.tsx; the header / status-strip stay as they are
    expect(chrome).toContain('status-strip')
  })
})
