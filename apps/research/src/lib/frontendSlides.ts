import {existsSync, readFileSync} from 'node:fs'
import {join} from 'node:path'

import {parse, serializeOuter} from 'parse5'
import type {DefaultTreeAdapterTypes as Html} from 'parse5'
import {parse as parseCss} from 'postcss'

function* elements(root: Html.ParentNode): Generator<Html.Element> {
  for (const child of root.childNodes) {
    if ('tagName' in child) {
      yield child
      yield* elements(child)
    }
  }
}

function attr(el: Html.Element, name: string) {
  return el.attrs.find((a) => a.name === name)?.value
}

function text(node: Html.Node): string {
  if ('value' in node) return node.value
  if (!('childNodes' in node)) return ''
  return node.childNodes.map(text).join(node.nodeName === 'style' ? '' : ' ')
}

function presenterNotes(script: string | undefined, slides: Html.Element[]) {
  if (script === undefined) return slides.map(() => '')
  const notes = script
    .replaceAll('\r\n', '\n')
    .split(/(?=^#{1,3} )/m)
    .flatMap((chunk) => {
      const match = /^### (\d+)\. (.+)\n([\s\S]*)$/.exec(chunk)
      return match ? [match] : []
    })
  if (notes.length !== slides.length) {
    throw new Error(
      `슬라이드 ${slides.length}장과 대본 ${notes.length}장의 수가 다릅니다.`,
    )
  }
  return notes.map(([, number, title, body], i) => {
    const label = attr(slides[i], 'aria-label')
    if (
      Number(number) !== i + 1 ||
      (label && label !== `${number}. ${title.trim()}`) ||
      !body.trim()
    ) {
      throw new Error(
        `${i + 1}장 대본의 번호, 제목, 본문을 확인하세요. ${label ?? ''}`,
      )
    }
    return body.trim().replace(/^\*\*(.+)\*\*$/gm, '$1')
  })
}

// 저장소에서 관리하는 HTML만 읽는다. 원본의 뷰포트와 탐색 스크립트는 공통 뷰어가 대신한다.
export function renderFrontendSlides(source: string, script?: string) {
  const nodes = [...elements(parse(source))]
  if (
    nodes.some(
      (el) => el.tagName === 'link' && attr(el, 'rel') === 'stylesheet',
    )
  ) {
    throw new Error('공통 뷰어에서 사용할 CSS는 style 태그에 넣으세요.')
  }
  const title = nodes.find((el) => el.tagName === 'title')
  const meta = new Map(
    nodes
      .filter((el) => el.tagName === 'meta')
      .map((el) => [attr(el, 'name'), attr(el, 'content')]),
  )
  const slides = nodes.filter(
    (el) =>
      el.tagName === 'section' &&
      attr(el, 'class')?.split(/\s+/).includes('slide'),
  )
  if (!title || !text(title).trim() || !slides.length)
    throw new Error('title과 section.slide가 필요합니다.')
  const fonts: string[] = []
  const styles = parseCss(
    nodes
      .filter((el) => el.tagName === 'style')
      .map(text)
      .join('\n'),
  )
  styles.walkAtRules('font-face', (rule) => {
    fonts.push(rule.toString())
    rule.remove()
  })
  styles.walkAtRules('import', () => {
    throw new Error('외부 CSS 대신 style 안에 글꼴과 스타일을 적으세요.')
  })
  styles.walkRules((rule) => {
    rule.selector = rule.selector.replace(
      /(^|,\s*)(:root|html|body)(?=[\s,.#:]|$)/g,
      '$1.frontend-root',
    )
  })
  styles.prepend(
    ':where(.slide) { width:1920px; height:1080px; box-sizing:border-box; overflow:hidden; position:relative; }',
  )
  const html = slides.map((slide, i) => {
    for (const el of [slide, ...elements(slide)]) {
      if (el !== slide && slides.includes(el))
        throw new Error(`${i + 1}장에 다른 슬라이드를 중첩할 수 없습니다.`)
      if (
        ['script', 'iframe', 'object', 'embed'].includes(el.tagName) ||
        el.attrs.some(
          ({name, value}) =>
            name.startsWith('on') || /^javascript:/i.test(value.trim()),
        )
      ) {
        throw new Error(
          `${i + 1}장에 실행 코드가 있습니다. 정적 HTML로 작성하세요.`,
        )
      }
    }
    const classes = slide.attrs.find((a) => a.name === 'class')!
    classes.value = [
      ...new Set([...classes.value.split(/\s+/), 'active', 'visible']),
    ].join(' ')
    return `<svg data-marpit-svg="" data-frontend-slide="" viewBox="0 0 1920 1080" width="100%" xmlns="http://www.w3.org/2000/svg"><foreignObject class="frontend-root deck-stage" width="1920" height="1080" style="width:1920px;height:1080px">${serializeOuter(slide)}</foreignObject></svg>`
  })
  const status = meta.get('research-status') ?? 'draft'
  if (!['draft', 'published', 'unlisted'].includes(status))
    throw new Error(`잘못된 research-status 값: ${status}`)
  return {
    title: text(title).trim(),
    description: meta.get('description'),
    date: meta.get('date'),
    tags: meta
      .get('keywords')
      ?.split(',')
      .map((tag) => tag.trim()),
    published: status !== 'draft',
    unlisted: status === 'unlisted',
    featured: false,
    markdown: slides
      .map(
        (slide, i) =>
          `## ${i + 1}\n\n${text(slide).replace(/\s+/g, ' ').trim()}`,
      )
      .join('\n\n---\n\n'),
    rendered: {
      html,
      css: styles.toString(),
      fonts,
      notes: presenterNotes(script, slides),
    },
  }
}

export function readFrontendSlides(slug: string) {
  if (!/^[a-zA-Z0-9_-]+$/.test(slug))
    throw new Error('올바른 슬라이드 이름이 필요합니다.')
  if (
    existsSync(join(process.cwd(), 'research', `${slug}.md`)) ||
    existsSync(join(process.cwd(), 'public/decks', slug, 'index.html'))
  ) {
    throw new Error(`슬라이드 이름이 중복됩니다. ${slug}`)
  }
  const script = join(process.cwd(), 'notes', `${slug}-script.md`)
  const source = join(process.cwd(), 'research', `${slug}.html`)
  return renderFrontendSlides(
    readFileSync(source, 'utf8'),
    existsSync(script) ? readFileSync(script, 'utf8') : undefined,
  )
}
