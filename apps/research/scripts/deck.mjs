import {existsSync, mkdirSync, readdirSync, writeFileSync} from 'node:fs'

import {readFrontendSlides} from '../src/lib/frontendSlides.ts'

const [, , command, slug] = process.argv

if (command === 'init' && slug && /^[a-zA-Z0-9_-]+$/.test(slug)) {
  const source = `research/${slug}.html`
  const notes = `notes/${slug}-script.md`
  const files = [
    source,
    notes,
    `research/${slug}.md`,
    `public/decks/${slug}/index.html`,
  ]
  const existing = files.find(existsSync)
  if (existing) throw new Error(`기존 파일을 유지합니다. ${existing}`)
  mkdirSync('notes', {recursive: true})
  writeFileSync(
    source,
    `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<title>${slug}</title>
<meta name="research-status" content="draft">
<style>
body { margin: 0; font: 48px/1.45 sans-serif; color: #172040 }
.slide { padding: 110px; background: #faf9f5; word-break: keep-all }
h1, h2 { font-size: 96px }
</style>
</head>
<body>
<section class="slide" aria-label="1. 발표 제목">
<h1>발표 제목</h1>
</section>
<section class="slide" aria-label="2. 첫 번째 질문">
<h2>첫 번째 질문</h2>
</section>
</body>
</html>
`,
    {flag: 'wx'},
  )
  writeFileSync(
    notes,
    `# ${slug}

### 1. 발표 제목

발표를 시작합니다.

### 2. 첫 번째 질문

질문을 제시합니다.
`,
    {flag: 'wx'},
  )
} else if (command !== 'check') {
  throw new Error(
    'pnpm --filter research deck init <slug> 또는 deck check [slug]',
  )
}

const names = slug
  ? [slug]
  : readdirSync('research')
      .filter((file) => file.endsWith('.html'))
      .map((file) => file.slice(0, -5))
for (const name of names) {
  const {rendered, title} = readFrontendSlides(name)
  console.log(
    `${name} / ${title} / ${rendered.html.length}장 / 대본 ${rendered.notes.filter(Boolean).length}장`,
  )
}
