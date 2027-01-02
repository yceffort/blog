import {strict as assert} from 'node:assert'
import {spawnSync} from 'node:child_process'
import {mkdtempSync, mkdirSync, readFileSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {test} from 'node:test'

import {renderFrontendSlides} from '../src/lib/frontendSlides.ts'
import {getSlideGroups} from '../src/lib/slideNavigation.ts'

const source = `<!doctype html>
<title>새 발표</title>
<meta name="research-status" content="unlisted">
<style>:root{--ink:#111} body{color:var(--ink)} @font-face{font-family:test;src:url(/test.woff2)}</style>
<main class="deck-stage">
  <section class="slide cover" aria-label="1. 시작"><h1>시작</h1><svg viewBox="0 0 10 10"><text>그림</text></svg></section>
  <section class="slide hidden-slide" aria-label="2. 끝"><h2>끝</h2></section>
</main>
<nav>독립 메뉴</nav><script>document.onclick = next</script>`
const script =
  '## 단원\n### 1. 시작\n\n**1분**\n\n발표자 전용\n\n### 2. 끝\n마무리\n\n## 부록\n별도 설명'

await test('원본 디자인과 숨김 장을 유지하고 독립 탐색과 대본은 본문에서 분리한다', () => {
  const {rendered, markdown, published, unlisted} = renderFrontendSlides(
    source,
    script,
  )
  assert.ok(published && unlisted)
  assert.equal(rendered.html.length, 2)
  assert.deepEqual(getSlideGroups(rendered.html).hidden, [1])
  assert.deepEqual(rendered.notes, ['1분\n\n발표자 전용', '마무리'])
  assert.match(rendered.html[0], /viewBox="0 0 1920 1080"/)
  assert.match(rendered.html[0], /viewBox="0 0 10 10"/)
  assert.match(rendered.html[0], /cover active visible/)
  assert.match(rendered.css, /\.frontend-root\{--ink/)
  assert.doesNotMatch(rendered.css, /@font-face/)
  assert.match(rendered.fonts[0], /test\.woff2/)
  assert.match(markdown, /그림/)
  assert.doesNotMatch(
    markdown + rendered.html.join(''),
    /독립 메뉴|document\.onclick|발표자 전용/,
  )
})

await test('대본은 선택 사항이고 제공한 경우 순서와 제목을 검증한다', () => {
  assert.deepEqual(renderFrontendSlides(source).rendered.notes, ['', ''])
  for (const invalid of [
    '',
    script.replace('2. 끝', '2. 변경'),
    script.replace('2. 끝', '1. 끝'),
  ]) {
    assert.throws(() => renderFrontendSlides(source, invalid), /대본/)
  }
  assert.throws(
    () => renderFrontendSlides(source.replace('<h1>', '<h1 onclick="next()">')),
    /실행 코드/,
  )
  assert.throws(
    () => renderFrontendSlides(source.replaceAll('class="slide ', 'class="')),
    /section.slide/,
  )
})

await test('새 초안과 대본을 만들고 재실행해도 기존 파일을 덮어쓰지 않는다', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'research-deck-'))
  t.after(() => rmSync(cwd, {recursive: true, force: true}))
  mkdirSync(join(cwd, 'research'))
  const run = (cmd) =>
    spawnSync(process.execPath, [resolve('scripts/deck.mjs'), cmd, 'example'], {
      cwd,
      encoding: 'utf8',
    })
  const created = run('init')
  assert.equal(created.status, 0, created.stderr)
  assert.match(run('check').stdout, /2장 .*대본 2장/)
  const file = join(cwd, 'research/example.html')
  const original = readFileSync(file, 'utf8')
  assert.equal(renderFrontendSlides(original).published, false)
  assert.notEqual(run('init').status, 0)
  assert.equal(readFileSync(file, 'utf8'), original)
})
