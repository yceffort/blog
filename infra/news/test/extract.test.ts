import {afterEach, describe, expect, it, vi} from 'vitest'

import {CONTENT_MAX_CHARS} from '../src/config/sources'
import {extractAll, extractFromHtml} from '../src/extract'
import type {Article} from '../src/types'

const ARTICLE_HTML = `<!doctype html><html><head><title>제목</title></head><body>
<nav>메뉴 링크 모음</nav>
<article><h1>제목</h1>
<p>${'본문 문단입니다. '.repeat(60)}</p>
<p>${'두 번째 문단입니다. '.repeat(60)}</p></article>
<footer>푸터</footer></body></html>`

describe('extractFromHtml', () => {
  it('본문 텍스트를 뽑는다', () => {
    const text = extractFromHtml(ARTICLE_HTML, 'https://a.com/1')
    expect(text?.content).toContain('본문 문단입니다')
    expect(text?.content.length).toBeGreaterThan(500)
  })

  it('본문이 짧으면 null을 준다', () => {
    expect(
      extractFromHtml(
        '<html><body><p>짧음</p></body></html>',
        'https://a.com/1',
      ),
    ).toBeNull()
  })

  it.each([CONTENT_MAX_CHARS - 1, CONTENT_MAX_CHARS, CONTENT_MAX_CHARS + 1])(
    '본문 %i자의 실제 잘림 여부를 보존한다',
    (length) => {
      const html = `<html><body><article><p>${'가'.repeat(length)}</p></article></body></html>`
      const text = extractFromHtml(html, 'https://a.com/1')
      expect(text?.content).toHaveLength(Math.min(length, CONTENT_MAX_CHARS))
      if (length <= CONTENT_MAX_CHARS) {
        expect(text?.continuation).toBeUndefined()
      } else {
        expect(text?.continuation).toHaveLength(161)
      }
    },
  )

  it('keepLinks면 링크를 [텍스트](URL)로 남긴다', () => {
    const html = `<html><body><article>
<p><a href="https://github.com/moment/moment/releases/tag/2.31.0">Moment.js 2.31.0</a> ${'보안 패치입니다. '.repeat(60)}</p>
<p><a href="/issues/641">상대 경로</a></p></article></body></html>`
    const text = extractFromHtml(
      html,
      'https://nodeweekly.com/issues/641',
      true,
    )
    expect(text?.content).toContain(
      '[Moment.js 2.31.0](https://github.com/moment/moment/releases/tag/2.31.0)',
    )
    expect(text?.content).toContain(
      '[상대 경로](https://nodeweekly.com/issues/641)',
    )
    expect(
      extractFromHtml(html, 'https://nodeweekly.com/issues/641')?.content,
    ).not.toContain('](')
  })

  it('깨진 입력에 예외를 던지지 않는다', () => {
    expect(() => extractFromHtml('', 'https://a.com/1')).not.toThrow()
  })
})

const article: Article = {
  title: '경계에서 잘린 비교',
  url: 'https://a.com/1',
  description: '',
  source: 'test',
  sourceKind: 'rss',
  publishedAt: '2026-12-05T00:00:00Z',
}
const beforeCut = 'Practice scores rose 48%.'
const afterCut = ' On the unaided exam, scores fell 17%.'
const longBody =
  'a'.repeat(CONTENT_MAX_CHARS - beforeCut.length) +
  beforeCut +
  afterCut +
  ' b'.repeat(CONTENT_MAX_CHARS)

describe('extractAll', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it.each(['readability', 'firecrawl'] as const)(
    '%s에서 잘린 비교를 추가 HTTP 요청 없이 남긴다',
    async (source) => {
      vi.stubEnv('FIRECRAWL_API_KEY', 'test')
      const fetch = vi.fn()
      if (source === 'readability') {
        fetch.mockResolvedValueOnce(
          new Response(
            `<html><body><article><p>${longBody}</p></article></body></html>`,
          ),
        )
      } else {
        fetch
          .mockResolvedValueOnce(new Response(null, {status: 403}))
          .mockResolvedValueOnce(Response.json({data: {markdown: longBody}}))
      }
      vi.stubGlobal('fetch', fetch)

      const {candidates, dropped} = await extractAll([article])
      expect(dropped).toEqual([])
      expect(candidates).toHaveLength(1)
      const [result] = candidates
      expect(result?.contentSource).toBe(source)
      expect(result?.content).toHaveLength(CONTENT_MAX_CHARS)
      expect(result?.content).toContain('48%')
      expect(result?.content).not.toContain('17%')
      expect(result?.continuation).toContain(beforeCut + afterCut)
      expect(result?.continuation).toHaveLength(2160)
      expect(fetch).toHaveBeenCalledTimes(source === 'readability' ? 1 : 2)
    },
  )
})
