#!/usr/bin/env node

/**
 * 포스트에서 의도대로 렌더링되지 않는 마크다운을 잡는 lint 스크립트
 *
 * Usage:
 *   node scripts/check-markdown.mjs [file...]   인자가 없으면 posts와 series 전체
 *   node scripts/check-markdown.mjs --quiet     경고는 건수만 요약하고 오류만 출력
 *
 * 검사는 두 등급이다.
 * - error: 빌드가 깨지거나, 렌더가 틀리거나, 링크가 죽는 것. exit code 1.
 * - warn:  고쳐두면 좋지만 기존 글에 이미 많은 것. exit code에 영향 없음.
 *
 * 링크와 시리즈 검증은 저장소 전체를 알아야 하므로, 인자로 파일을 넘겨도
 * 목록 자체는 항상 전부 읽고 리포트만 넘긴 파일로 좁힌다.
 */

import {existsSync, readdirSync, readFileSync, statSync} from 'node:fs'
import {createRequire} from 'node:module'
import {basename, dirname, join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

import {renderMarkdown} from '@yceffort/markdown-rs'
import frontMatter from 'front-matter'
import GithubSlugger, {slug as slugify} from 'github-slugger'
import {toJsxRuntime} from 'hast-util-to-jsx-runtime'
import {Fragment, jsx, jsxs} from 'react/jsx-runtime'
import remarkCjkFriendly from 'remark-cjk-friendly'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import {unified} from 'unified'

import {
  collectMathCodepoints,
  formatUnicode,
  readSubsetCodepoints,
} from './math-glyphs.mjs'

const BLOG_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const POSTS_DIR = join(BLOG_DIR, 'posts')
const SERIES_DIR = join(BLOG_DIR, 'series')
const PUBLIC_DIR = join(BLOG_DIR, 'public')
// research 슬라이드는 marp로 렌더되어 파이프라인이 다르다. slide 필드 대조용으로만 읽는다.
const SLIDES_DIR = resolve(BLOG_DIR, '../research/research')

// 사이트의 앵커는 Rust 렌더러가 slug_table.rs로 만들고, 이 검사는 JS github-slugger로 앵커를 맞춰 본다.
// 두 버전이 다르면 링크 검사가 실제 앵커와 어긋나므로 시작할 때 막는다.
const SLUG_TABLE = resolve(
  BLOG_DIR,
  '../../packages/markdown-rs/src/slug_table.rs',
)
const sluggerVersion = createRequire(import.meta.url)(
  'github-slugger/package.json',
).version
const tableVersion = readFileSync(SLUG_TABLE, 'utf8').match(
  /github-slugger (\S+) 의/,
)?.[1]
if (tableVersion !== sluggerVersion) {
  console.error(
    `slug_table.rs는 github-slugger ${tableVersion} 기준인데 설치된 버전은 ${sluggerVersion}이다. node packages/markdown-rs/scripts/gen-slug-table.mjs로 다시 만들 것`,
  )
  process.exit(1)
}

const REQUIRED_POST_FIELDS = [
  'title',
  'tags',
  'published',
  'date',
  'description',
]

function* walkFiles(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) {
      yield* walkFiles(path)
    } else if (/\.mdx?$/.test(name)) {
      yield path
    }
  }
}

function* walkNodes(node) {
  yield node
  // 코드 안쪽 내용은 검사하지 않는다. 노드 자체는 언어 태그를 보려고 넘긴다.
  if (node.type === 'code' || node.type === 'inlineCode') {
    return
  }
  for (const child of node.children ?? []) {
    yield* walkNodes(child)
  }
}

function textOf(node) {
  return node.value ?? (node.children ?? []).map(textOf).join('')
}

/** posts/2026/08/foo.md -> 2026/08/foo. postPaths.ts의 pathToSlug와 같은 규칙이다. */
function pathToSlug(file) {
  return file
    .slice(POSTS_DIR.length + 1)
    .replace(/\.en\.mdx?$/, '')
    .replace(/\.mdx?$/, '')
}

/** imageMetadata.ts가 상대 경로를 public 아래 어디로 바꾸는지 그대로 재현한다. */
function toPublicPath(postPath, src) {
  const dir = postPath.slice(
    postPath.indexOf('/posts') + '/posts'.length,
    postPath.lastIndexOf('/'),
  )
  const parts = dir.split('/')
  const imgDir = parts.length > 2 ? [parts[1], parts[2]].join('/') : dir
  return `/${imgDir}/${src.slice(src.indexOf('/') + 1)}`
}

// 본문 휴리스틱(취소선, 짝 안 맞는 강조)용 트리. 위치 정보가 필요해 remark로 읽는다.
const parser = unified().use(remarkParse).use(remarkGfm).use(remarkCjkFriendly)

const postFiles = [...walkFiles(POSTS_DIR)]
const seriesFiles = readdirSync(SERIES_DIR)
  .filter((name) => name.endsWith('.md'))
  .map((name) => join(SERIES_DIR, name))

const postSlugs = new Set(postFiles.map(pathToSlug))
const seriesSlugs = new Set(seriesFiles.map((file) => basename(file, '.md')))
const isEnglish = (file) => /\.en\.mdx?$/.test(file)
const englishFiles = [...postFiles, ...seriesFiles].filter(isEnglish)
const toUrlPath = (file) =>
  file.startsWith(SERIES_DIR)
    ? `/series/${basename(file, '.en.md')}`
    : `/${pathToSlug(file)}`
/** 영문본이 있는 글과 시리즈의 한국어 주소. 영문 주소는 앞에 /en을 붙인다. */
const translatedPaths = new Set(englishFiles.map(toUrlPath))
const seriesNames = new Set(
  seriesFiles.map(
    (file) => frontMatter(readFileSync(file, 'utf8')).attributes.name,
  ),
)
const slideSlugs = new Set(
  existsSync(SLIDES_DIR)
    ? readdirSync(SLIDES_DIR)
        .filter((name) => name.endsWith('.md'))
        .map((name) => basename(name, '.md'))
    : [],
)

function checkFrontMatter(file, attributes, rawFrontMatter, report) {
  const isSeries = file.startsWith(SERIES_DIR)

  if (isSeries) {
    for (const field of ['name', 'description']) {
      if (!attributes[field]) {
        report('error', 0, `시리즈 frontmatter에 ${field}가 없다`)
      }
    }
    return
  }

  for (const field of REQUIRED_POST_FIELDS) {
    if (attributes[field] === undefined) {
      report('error', 0, `frontmatter에 ${field}가 없다`)
    }
  }

  // 앱은 YAML로 파싱해 참거짓을 보고 알림과 수정일 스크립트는 글자를 비교한다.
  // 'false'나 True처럼 쓰면 둘의 판정이 갈리므로 따옴표 없는 소문자만 받는다.
  if (
    attributes.published !== undefined &&
    !/^published: (true|false)$/m.test(rawFrontMatter)
  ) {
    report('error', 0, 'published는 따옴표 없이 true 또는 false로 써야 한다')
  }
  // 주간 메일 렌더러는 promotion === true만 거른다. 'true'로 쓰면 광고성 글이 메일에 그대로 실린다
  if (
    attributes.promotion !== undefined &&
    !/^promotion: (true|false)$/m.test(rawFrontMatter)
  ) {
    report('error', 0, 'promotion은 따옴표 없이 true 또는 false로 써야 한다')
  }

  // Post.ts가 new Date(date).toISOString()을 무조건 호출하므로 파싱에 실패하면 빌드가 죽는다.
  if (attributes.date !== undefined) {
    const date = new Date(attributes.date)
    if (Number.isNaN(date.getTime())) {
      report('error', 0, `date를 파싱할 수 없다: ${attributes.date}`)
    } else {
      // Post.ts가 toISOString()으로 UTC 날짜를 쓰므로 여기도 UTC로 읽는다.
      // 로컬 시간대로 읽으면 같은 글이 KST와 CI에서 다른 달로 떨어진다.
      // 경로는 초안을 만든 달이고 date는 발행 시각이라, 다음 달 이후에 발행하면 date가 늦는 게 정상이다.
      const pathYearMonth = file.slice(POSTS_DIR.length + 1).slice(0, 7)
      const dateYearMonth = date.toISOString().slice(0, 7).replace('-', '/')
      if (
        /^\d{4}\/\d{2}$/.test(pathYearMonth) &&
        dateYearMonth < pathYearMonth
      ) {
        report(
          'warn',
          0,
          `date(${dateYearMonth})가 경로(${pathYearMonth})보다 이르다`,
        )
      }
    }
  }

  if (attributes.tags !== undefined && !Array.isArray(attributes.tags)) {
    report('error', 0, 'tags가 배열이 아니다')
  }

  // 시리즈명이 어긋나면 Series.ts가 조용히 그 글을 시리즈에서 빼버린다.
  // 번역본은 영문 시리즈명을 쓰고 /en/series 라우트가 없으므로 원문만 대조한다.
  if (attributes.series) {
    if (!/\.en\.mdx?$/.test(file) && !seriesNames.has(attributes.series)) {
      report('error', 0, `series/*.md에 없는 시리즈다: ${attributes.series}`)
    }
    if (attributes.seriesOrder === undefined) {
      report('error', 0, 'series를 쓰면 seriesOrder도 있어야 한다')
    }
  }

  if (attributes.slide && !slideSlugs.has(attributes.slide)) {
    report('error', 0, `research에 없는 슬라이드다: ${attributes.slide}`)
  }
}

function checkBody(file, body, tree, report) {
  const isPost = file.startsWith(POSTS_DIR)
  const slugger = new GithubSlugger()
  const headingSlugs = new Set()
  const seenHeadings = new Set()

  for (const node of walkNodes(tree)) {
    if (node.type !== 'heading') {
      continue
    }
    const text = textOf(node)
    headingSlugs.add(slugger.slug(text))
    // rehype-slug이 중복 제목에 -1을 붙여 앵커가 흔들린다.
    if (seenHeadings.has(slugify(text))) {
      report(
        'warn',
        node.position.start.line,
        `제목이 중복된다: "${text.slice(0, 40)}"`,
      )
    }
    seenHeadings.add(slugify(text))
  }

  for (const node of walkNodes(tree)) {
    if (!node.position) {
      continue
    }
    const line = node.position.start.line

    if (node.type === 'delete') {
      // "0~~9", "10~~30개"처럼 범위 표기로 쓴 물결이 취소선으로 파싱되는 실수.
      // 의도적인 취소선(~~농담~~)은 구분자 밖이 공백이라 걸리지 않는다.
      const before = body[node.position.start.offset - 1] ?? ' '
      const after = body[node.position.end.offset] ?? ' '
      if (!/\s/.test(before) && !/\s/.test(after)) {
        report(
          'error',
          line,
          `의도치 않은 취소선: "${textOf(node).slice(0, 60).replace(/\n/g, ' ')}" (범위 표기라면 \\~ 로 이스케이프할 것)`,
        )
      }
    }

    // 파싱 후에도 text 노드에 리터럴 ** 나 ~~ 가 남아 있으면 구분자 짝이 맞지 않아
    // 본문에 그대로 노출된다는 뜻이다. 한글 조사 인접 케이스는 remark-cjk-friendly가
    // 구제하므로 여기까지 걸리는 것은 진짜 오타다.
    if (
      node.type === 'text' &&
      (node.value.includes('**') || node.value.includes('~~'))
    ) {
      const source = body.slice(
        node.position.start.offset,
        node.position.end.offset,
      )
      const leftover = source.match(/(?<!\\)(\*\*|~~)/)
      if (leftover) {
        report(
          'error',
          line,
          `파싱되지 않은 강조: "${node.value.slice(0, 60).replace(/\n/g, ' ')}" (${leftover[1]} 짝이 맞는지 확인할 것)`,
        )
      }
    }

    // 예전 MDX 파이프라인은 import/export를 실행했지만 지금은 평문으로 렌더된다.
    // 문장이 아니라 진짜 구문일 때만 잡는다.
    if (
      node.type === 'paragraph' &&
      node.children[0]?.type === 'text' &&
      /^(?:import\s.*\sfrom\s['"]|export\s(?:default|const|function|class)\s)/.test(
        node.children[0].value,
      )
    ) {
      report(
        'error',
        line,
        'MDX import/export는 지원하지 않는다 (본문에 그대로 보인다)',
      )
    }

    if (node.type === 'image' && isPost && !/^https?:/.test(node.url)) {
      const publicPath = toPublicPath(file, node.url)
      if (!existsSync(join(PUBLIC_DIR, publicPath))) {
        report(
          'error',
          line,
          `이미지가 public에 없다: ${node.url} -> public${publicPath}`,
        )
      }
    }

    if (node.type === 'link') {
      const url = node.url ?? ''
      const path = url
        .replace(/^https?:\/\/(?:www\.)?yceffort\.kr(?=\/)/, '')
        .replace(/[#?].*$/, '')
        .replace(/\/$/, '')
      // 주소를 글자 그대로 적은 것은 화면 문구 인용일 수 있어 넘긴다
      if (
        isEnglish(file) &&
        translatedPaths.has(path) &&
        textOf(node) !== url
      ) {
        report(
          'error',
          line,
          `영문본이 있는데 한국어판을 가리킨다: ${url} -> ${url.replace(path, `/en${path}`)}`,
        )
      }
      if (url.startsWith('#')) {
        if (!headingSlugs.has(decodeURIComponent(url.slice(1)))) {
          report('error', line, `이 글에 없는 제목을 가리킨다: ${url}`)
        }
      } else if (/^\/(?:en\/)?\d{4}\//.test(url)) {
        const target = url
          .replace(/^\/(?:en\/)?/, '')
          .replace(/[#?].*$/, '')
          .replace(/\/$/, '')
        if (!postSlugs.has(target)) {
          report('error', line, `없는 글을 가리킨다: ${url}`)
        }
      } else if (path.startsWith('/en/series/')) {
        if (!translatedPaths.has(path.replace('/en', ''))) {
          report('error', line, `영문본이 없는 시리즈를 가리킨다: ${url}`)
        }
      } else if (url.startsWith('/series/')) {
        const target = url.replace('/series/', '').replace(/[#?/].*$/, '')
        if (!seriesSlugs.has(target)) {
          report('error', line, `없는 시리즈를 가리킨다: ${url}`)
        }
      } else if (url.startsWith('http://')) {
        report('warn', line, `https가 아닌 링크다: ${url}`)
      }
    }
  }
}

// renderPost.tsx의 MDXComponents 자리를 메우는 스텁. tsx라 이 스크립트에서 못 읽으므로
// 이름이 무엇이든 컴포넌트가 있다고 보고 넘긴다. 여기서 잡는 것은 컴포넌트가 실제로
// 있는지가 아니라 트리가 JSX로 바뀌는지다.
const stub = () => null
const jsxStubs = new Proxy({}, {get: () => stub, has: () => true})
const createStubEvaluater = () => ({
  evaluateExpression(expression) {
    if (expression.type !== 'Identifier') {
      throw new Error(`MDX expression is not supported: ${expression.type}`)
    }
    return stub
  },
  evaluateProgram() {
    throw new Error('MDX import/export is not supported')
  },
})

// 수식 글꼴은 글에서 쓰는 글리프만 남긴 서브셋이라(scripts/subset-math-font.mjs) 서브셋에 없는
// 글자는 시스템 글꼴로 떨어져 모양이 어긋난다. hast 에는 위치가 없어 줄 번호는 못 준다.
const subsetCodepoints = readSubsetCodepoints()
function checkMathGlyphs(tree, report) {
  if (!subsetCodepoints) {
    return
  }
  const missing = [...collectMathCodepoints(tree)].filter(
    (codepoint) => !subsetCodepoints.has(codepoint),
  )
  if (missing.length > 0) {
    report(
      'warn',
      0,
      `수식 글꼴 서브셋에 없는 글자: ${missing
        .map(
          (codepoint) =>
            `${String.fromCodePoint(codepoint)}(${formatUnicode(codepoint)})`,
        )
        .join(
          ' ',
        )} (node scripts/subset-math-font.mjs 로 서브셋을 다시 만들 것)`,
    )
  }
}

// 렌더러가 JSX 리터럴 태그로 그대로 통과시키는 것 중 프로덕션에서만 문제가 되는 것.
// script 는 글 안의 스크립트가 그대로 실행되고, 원본 <img> 는 이미지 크기 처리를 거치지 않으며,
// 문자열 style 은 React 가 렌더 시점에 던진다. 스텁 렌더로는 셋 다 잡히지 않는다.
function checkJsxNodes(tree, report) {
  const visit = (node) => {
    if (
      node.type === 'mdxJsxFlowElement' ||
      node.type === 'mdxJsxTextElement'
    ) {
      const line = node.position?.start.line
      if (node.name === 'script') {
        report(
          'error',
          line,
          '<script>는 렌더 결과에 그대로 실행된다. iframe 등으로 바꿀 것',
        )
      }
      if (node.name === 'img') {
        report(
          'error',
          line,
          '원본 <img> 태그는 크기 처리를 거치지 않는다. 마크다운 이미지 문법을 쓸 것',
        )
      }
      for (const attr of node.attributes ?? []) {
        if (attr.name === 'style' && typeof attr.value === 'string') {
          report(
            'error',
            line,
            'style 속성 문자열은 React 가 거부한다. 클래스나 컴포넌트로 옮길 것',
          )
        }
      }
    }
    for (const child of node.children ?? []) {
      visit(child)
    }
  }
  visit(tree)
}

function checkFile(file) {
  const raw = readFileSync(file, 'utf8')
  const {attributes, body, frontmatter: rawFrontMatter} = frontMatter(raw)
  const lineOffset = raw.split('\n').length - body.split('\n').length

  const found = []
  const report = (severity, line, message) => {
    found.push({severity, line: line ? line + lineOffset : 1, message})
  }

  checkFrontMatter(file, attributes, rawFrontMatter, report)

  // 본문을 MDX로 읽으므로 { 나 < 하나가 빌드를 통째로 깨뜨린다. hast를 만드는 데서
  // 멈추지 않고 renderPost.tsx와 같은 JSX 변환까지 돌린다. 실제 컴포넌트 구현은 없어도
  // 되지만(이름은 스텁으로 잇는다) 트리를 JSX로 못 바꾸는 글은 여기서 걸린다.
  try {
    const tree = renderMarkdown(body, file)
    checkMathGlyphs(tree, report)
    checkJsxNodes(tree, report)
    toJsxRuntime(tree, {
      Fragment,
      jsx,
      jsxs,
      components: jsxStubs,
      createEvaluater: createStubEvaluater,
    })
  } catch (error) {
    found.push({
      severity: 'error',
      line: 1,
      message: `렌더할 수 없다: ${error.message}`,
    })
  }

  checkBody(file, body, parser.parse(body), report)

  return found.toSorted((a, b) => a.line - b.line)
}

const args = process.argv.slice(2)
const quiet = args.includes('--quiet')
const targets = args.filter((arg) => /\.mdx?$/.test(arg))
// posts와 series만 이 파이프라인으로 렌더된다. README 같은 문서는 검사 대상이 아니다.
const files = targets.length
  ? targets
      .map((file) => resolve(file))
      .filter(
        (file) => file.startsWith(POSTS_DIR) || file.startsWith(SERIES_DIR),
      )
  : [...postFiles, ...seriesFiles]

// 번역이 새로 생기면 그 글의 한국어판을 가리키던 다른 영문 글도 고쳐야 하므로 함께 검사한다.
if (targets.length) {
  const changed = files.filter(isEnglish).map(toUrlPath)
  for (const file of englishFiles) {
    const raw = readFileSync(file, 'utf8')
    if (!files.includes(file) && changed.some((path) => raw.includes(path))) {
      files.push(file)
    }
  }
}

// renderPost.tsx 와 같은 조건으로 렌더한다. 바인딩이 최초 호출 시 작업 디렉터리의
// public 을 WASI 에 연결하므로 이미지 단계를 거치려면 그 전에 옮겨야 한다.
process.chdir(BLOG_DIR)

let errorCount = 0
let warnCount = 0

for (const file of files) {
  for (const {severity, line, message} of checkFile(file)) {
    if (severity === 'error') {
      errorCount += 1
      console.error(`${file}:${line} ${message}`)
    } else {
      warnCount += 1
      if (!quiet) {
        console.warn(`${file}:${line} [warn] ${message}`)
      }
    }
  }
}

if (quiet && warnCount > 0) {
  console.warn(`경고 ${warnCount}건 (--quiet 없이 실행하면 전부 출력된다)`)
}

process.exit(errorCount > 0 ? 1 : 0)
