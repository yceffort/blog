/**
 * figures/{시리즈}/{편}-{view}.svg 원본을 편별 HTML 한 장으로 묶는다.
 * 글에서는 /demos/{시리즈}-{편}/index.html?view={view}&lang=en 으로 부른다.
 *
 * 사용법: node apps/blog/scripts/build-figures.mjs k8s-for-frontend
 */
import {mkdir, readdir, readFile, writeFile} from 'node:fs/promises'
import path from 'node:path'

const LIGHT =
  '--bg:#fbfaf7;--ink:#252338;--muted:#6a6777;--axis:#b9b4c6;--box:#f1eff5;--pod:#2a6fd6;--pod-bg:#e3ecfa;--service:#0f7a57;--service-bg:#dff1ea;--control:#7a52c7;--control-bg:#ece6f8;--fail:#c44a18;--fail-bg:#fbe6dc'
const DARK =
  '--bg:#181820;--ink:#f0eef8;--muted:#a9a4ba;--axis:#5d5975;--box:#25242f;--pod:#4f92f0;--pod-bg:#1f2f4a;--service:#25a577;--service-bg:#1a3a31;--control:#a07fee;--control-bg:#32284d;--fail:#e8733f;--fail-bg:#43281f'

const marker = (name, color) =>
  `<marker id="arrow-${name}" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0L8 4L0 8Z" style="fill:var(--${color})"/></marker>`
const DEFS = `<defs>${marker('request', 'ink')}${marker('signal', 'control')}${marker('fail', 'fail')}</defs>`

const series = process.argv[2]
const blog = path.resolve(import.meta.dirname, '..')
const source = path.join(blog, 'figures', series)
const style = await readFile(path.join(source, 'style.css'), 'utf8')

const parts = new Map()
for (const file of (await readdir(source)).toSorted()) {
  const [, part, view] = /^(\d+)-(.+)\.svg$/.exec(file) ?? []
  if (!part) {
    continue
  }
  const svg = (await readFile(path.join(source, file), 'utf8')).trim()
  parts.set(part, [...(parts.get(part) ?? []), {view, svg}])
}

for (const [part, figures] of parts) {
  const html = `<!doctype html>
<!-- scripts/build-figures.mjs 가 figures/${series} 에서 만든 파일이다. 직접 고치지 않는다 -->
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${series}-${part}</title>
<style>
:root { color-scheme: light dark; ${LIGHT} }
@media (prefers-color-scheme: dark) { :root { ${DARK} } }
body { margin: 0; padding: 3%; background: var(--bg); }
figure { display: none; margin: 0 auto; max-width: 480px; }
figure.on, figure svg { display: block; }
${style}</style>
</head>
<body>
<svg width="0" height="0" style="position:absolute">${DEFS}</svg>
${figures.map(({view, svg}) => `<figure id="${view}">\n${svg}\n</figure>`).join('\n')}
<script>
const params = new URLSearchParams(location.search)
document.getElementById(params.get('view'))?.classList.add('on')
if (params.get('lang') === 'en') {
  document.documentElement.lang = 'en'
  for (const el of document.querySelectorAll('[data-en]')) el.textContent = el.dataset.en
}
</script>
</body>
</html>
`
  const demo = path.join(blog, 'public/demos', `${series}-${part}`)
  await mkdir(demo, {recursive: true})
  await writeFile(path.join(demo, 'index.html'), html)

  for (const {view, svg} of figures) {
    const [, width, height] = /viewBox="0 0 (\d+) (\d+)"/.exec(svg)
    // iframe 높이. 본문 폭에 비례하다가, 그림이 max-width(480px)에 닿는 데스크톱 본문 폭(960px)의 높이에서 멈춘다
    const ratio = Math.ceil(0.06 * width + 0.94 * height + 2)
    const max = Math.ceil(0.06 * 960 + (480 / width) * height + 2)
    console.log(
      `${part}-${view}: aspectRatio="${width} / ${ratio}" maxHeight={${max}}`,
    )
  }
}
