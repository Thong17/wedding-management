import { describe, expect, it } from 'vitest'
import { MAX_WISH } from '../config'
import { coverColour, safeCoverText, safeWish, wishFits, wishText } from '../richtext'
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

describe('safeCoverText', () => {
  it("keeps the cover description's formatting in the few forms allowed", () => {
    const cases: [string, string][] = [
      ['<div style="text-align: center;">Hi <b>there</b> <i>you</i> <u>all</u></div>', '<div class="al-center">Hi <b>there</b> <i>you</i> <u>all</u></div>'],
      ['<p align="right">r</p><p class="al-left">l</p>', '<p class="al-right">r</p><p class="al-left">l</p>'],
      ['<font size="5" color="#FF0000">big red</font>', '<span class="sz-xl" style="color:#ff0000">big red</span>'],
      ['<font size="1">small</font><font size="3">usual</font>', '<span class="sz-s">small</span>usual'],
      ['<span style="color: rgb(1, 2, 3); font-size: large">c</span>', '<span class="sz-l" style="color:#010203">c</span>'],
      ['line one<br>line two<hr>after', 'line one<br>line two<hr>after'],
      ['<ul><li>a</li><li>b</li></ul><ol><li>one</li></ol>', '<ul><li>a</li><li>b</li></ul><ol><li>one</li></ol>'],
      ['<strong>s</strong><em>e</em>', '<b>s</b><i>e</i>'],
      ['<span style="--fs: 18">a</span>', '<span style="--fs:18">a</span>'],
      ['<font color="#C9A14A"><span style="--fs:24">a</span></font>', '<span style="color:#c9a14a"><span style="--fs:24">a</span></span>'],
      ['<span style="color:red;--fs:20">a</span>', '<span style="--fs:20">a</span>'],
      ['<span style="--fs:9">a</span><span style="--fs:49">b</span><span style="--fs:1e1">c</span><span style="--fs:calc(9)">d</span>', 'abcd'],
      ['<div style="text-align: center;"><hr><b>after</b></div>', '<div class="al-center"><hr><b>after</b></div>'],
    ]
    for (const [given, kept] of cases) expect(safeCoverText(given)).toBe(kept)
  })

  it('drops anything else, and is blank for nothing', () => {
    const cases: [string, string][] = [
      ['<script>alert(1)</script>words', 'words'],
      ['<span onclick="x()" class="sz-l evil">c</span>', '<span class="sz-l">c</span>'],
      ['<span style="background:url(javascript:x); color: red">c</span>', 'c'],
      ['<a href="javascript:x()">link</a><img src=x onerror=alert(1)>', 'link'],
      ['<iframe src=x>inside</iframe><style>p{}</style>ok', 'ok'],
    ]
    for (const [given, kept] of cases) expect(safeCoverText(given)).toBe(kept)
    for (const blank of [null, undefined, '', '   ', '<p><br></p>', '<span></span>']) expect(safeCoverText(blank)).toBe('')
    expect(safeCoverText('<hr>')).toBe('<hr>') // a line alone is something
    expect([coverColour('#ABC'), coverColour('rgb(300, 0, 0)'), coverColour('red')]).toEqual(['#aabbcc', null, null])
  })
})
