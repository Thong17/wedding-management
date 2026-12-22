import { describe, expect, it } from 'vitest'
import { MAX_WISH } from '../config'
import { safeWish, wishFits, wishText } from '../richtext'
import { timeAgo } from '../timeAgo'

describe('wishes as rich text', () => {
  it('keeps only simple formatting, without attributes', () => {
    expect(safeWish('<b onclick="x">Hi</b> <script>alert(1)</script>there')).toBe('<b>Hi</b> there')
    expect(safeWish('<strong>s</strong><em>e</em><u>u</u>')).toBe('<b>s</b><i>e</i><u>u</u>')
    expect(safeWish('<a href="javascript:x">link</a><img src=x onerror="alert(1)">')).toBe('link')
    expect(safeWish('<ul><li>one</li><li>two</li></ul><div>line<br>break</div>')).toBe('<ul><li>one</li><li>two</li></ul><p>line<br>break</p>')
    expect(safeWish('<style>p{}</style><svg><text>z</text></svg>&lt;b&gt;')).toBe('&lt;b&gt;')
  })

  it('counts its words, not its tags, against the limit', () => {
    expect(wishText('<b>Hi</b> <i>there</i>')).toBe('Hi there')
    expect(wishFits('<b>' + 'x'.repeat(MAX_WISH) + '</b>')).toBe(true)
    expect(wishFits('x'.repeat(MAX_WISH + 1))).toBe(false)
    expect(wishFits('<b> </b>')).toBe(false)
  })
})

describe('timeAgo', () => {
  const now = Date.parse('2026-12-22T12:00:00Z')
  it('says how long ago, in the invitation language', () => {
    expect(timeAgo('2026-12-22T11:59:30Z', now, 'en')).toBe('now')
    expect(timeAgo('2026-12-22T11:55:00Z', now, 'en')).toBe('5 minutes ago')
    expect(timeAgo('2026-12-22T09:00:00Z', now, 'en')).toBe('3 hours ago')
    expect(timeAgo('2026-12-21T09:00:00Z', now, 'en')).toBe('yesterday')
    expect(timeAgo('2026-12-01T12:00:00Z', now, 'en')).toBe('3 weeks ago')
    expect(timeAgo('2025-01-02T12:00:00Z', now, 'en')).toBe('Jan 2, 2025')
    expect(timeAgo('2026-12-22T11:55:00Z', now, 'km')).not.toBe('5 minutes ago')
    expect(timeAgo('', now, 'en')).toBe('')
  })
})
