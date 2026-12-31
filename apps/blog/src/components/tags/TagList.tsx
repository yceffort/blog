'use client'

import * as stylex from '@stylexjs/stylex'
import Link from 'next/link'
import {useLayoutEffect, useState} from 'react'

import * as archive from '@/app/archive/archive.styles'
import PostDate from '@/components/post/PostDate'
import type {TagWithCount} from '@/type'
import type {Locale} from '@/utils/postPaths'

const STEP = 15
type Entry = {href: string; title: string; date: string; tags: string[]}

export default function TagList({
  tags,
  posts,
  locale,
}: {
  tags: TagWithCount[]
  posts: Entry[]
  locale: Locale
}) {
  const en = locale === 'en'
  const [selected, setSelected] = useState(tags[0]?.tag)
  const [query, setQuery] = useState('')
  const [alpha, setAlpha] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [limit, setLimit] = useState(STEP)

  useLayoutEffect(() => {
    function restore() {
      const hash = location.hash.slice(1)
      const saved = history.state?.tagList
      setSelected(
        tags.find((t) => encodeURIComponent(t.tag) === hash)?.tag ??
          tags[0]?.tag,
      )
      setQuery(saved?.query ?? '')
      setAlpha(saved?.alpha ?? false)
      setExpanded(saved?.expanded ?? false)
      setLimit(saved?.limit ?? STEP)
      if (saved) requestAnimationFrame(() => window.scrollTo(0, saved.y))
    }
    restore()
    window.addEventListener('hashchange', restore)
    return () => window.removeEventListener('hashchange', restore)
  }, [tags])

  function select(tag: string) {
    setSelected(tag)
    setLimit(STEP)
    setExpanded(false)
    setQuery('')
    history.replaceState(
      {...history.state, tagList: null},
      '',
      '#' + encodeURIComponent(tag),
    )
  }

  const search = query.trim().toLowerCase().replace(/^#/, '')
  const matches = tags.filter((t) => t.tag.toLowerCase().includes(search))
  if (alpha) matches.sort((a, b) => a.tag.localeCompare(b.tag, 'en'))
  const visible = expanded || search ? matches : matches.slice(0, 12)
  if (!search && !expanded && !visible.some((t) => t.tag === selected)) {
    const active = tags.find((t) => t.tag === selected)
    if (active) visible[visible.length - 1] = active
  }
  const current =
    visible.find((t) => t.tag === selected)?.tag ?? visible[0]?.tag
  const results = posts.filter((p) => p.tags.includes(current))
  const years = new Map<string, {count: number; shown: Entry[]}>()
  results.forEach((post, index) => {
    const year = post.date.slice(0, 4)
    const group = years.get(year) ?? {count: 0, shown: []}
    group.count++
    if (index < limit) group.shown.push(post)
    years.set(year, group)
  })
  return (
    <>
      <div {...stylex.props(s.tools)}>
        <input
          type="search"
          {...stylex.props(s.search)}
          placeholder={en ? 'Search tags' : '태그 검색'}
          aria-label={en ? 'Search tags' : '태그 검색'}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setLimit(STEP)
          }}
        />
        <button
          aria-pressed={!alpha}
          {...stylex.props(s.action, !alpha && s.active)}
          onClick={() => setAlpha(false)}
        >
          {en ? 'Most posts' : '글 많은 순'}
        </button>
        <button
          aria-pressed={alpha}
          {...stylex.props(s.action, alpha && s.active)}
          onClick={() => setAlpha(true)}
        >
          {en ? 'A to Z' : '이름순'}
        </button>
      </div>
      <div {...stylex.props(s.grid)}>
        {visible.map(({tag, count}) => (
          <button
            key={tag}
            aria-pressed={current === tag}
            {...stylex.props(s.action, s.tag, current === tag && s.active)}
            onClick={() => select(tag)}
          >
            #{tag}
            <span className={archive.element_span}>{count}</span>
          </button>
        ))}
      </div>
      {!matches.length && (
        <output>
          {en ? 'No matching tags.' : '일치하는 태그가 없습니다.'}
        </output>
      )}
      {!search && tags.length > 12 && (
        <button
          {...stylex.props(s.action, s.more)}
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded
            ? en
              ? 'Show less'
              : '접기'
            : en
              ? `Show all ${tags.length} tags`
              : `태그 ${tags.length}개 모두 보기`}
        </button>
      )}
      {matches.length > 0 && (
        <section {...stylex.props(s.results)}>
          <div className={archive.archive_year_head} aria-live="polite">
            <h2 className={archive.element_h2}>#{current}</h2>
            <span className={archive.element_span}>
              {results.length}
              {en ? ' posts' : '개의 글'}
            </span>
          </div>
          {Array.from(years, ([year, {count, shown}]) => {
            if (!shown.length) return null
            return (
              <section key={year} {...stylex.props(s.year)}>
                <h3 {...stylex.props(s.yearHeading)}>
                  {year} <span className={archive.element_span}>{count}</span>
                </h3>
                <ul className={archive.archive_list}>
                  {shown.map((post) => (
                    <li key={post.href}>
                      <Link
                        href={post.href}
                        prefetch={false}
                        className={archive.archive_item}
                        onNavigate={() => {
                          history.replaceState(
                            {
                              ...history.state,
                              tagList: {
                                limit,
                                alpha,
                                expanded,
                                query,
                                y: window.scrollY,
                              },
                            },
                            '',
                          )
                        }}
                      >
                        <span className={archive.archive_date}>
                          <PostDate value={post.date} pattern="MM-dd" />
                        </span>
                        <span className={archive.archive_title}>
                          {post.title}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )
          })}
          {limit < results.length && (
            <button
              {...stylex.props(s.action, s.more)}
              onClick={() => setLimit(limit + STEP)}
            >
              {en ? 'Show more' : '더보기'} ({limit} / {results.length})
            </button>
          )}
        </section>
      )}
    </>
  )
}

const s = stylex.create({
  tools: {
    display: 'flex',
    alignItems: 'center',
    gap: '14px',
    paddingBottom: '10px',
    marginBottom: '12px',
    borderBottomWidth: '1px',
    borderBottomStyle: 'solid',
    borderBottomColor: 'var(--border)',
  },
  search: {
    minWidth: 0,
    flexGrow: 1,
    fontSize: '14px',
    backgroundColor: 'transparent',
    color: 'var(--ink)',
    padding: '6px',
  },
  action: {
    cursor: 'pointer',
    flexShrink: 0,
    fontSize: '13px',
    color: {default: 'var(--ink-3)', ':hover': 'var(--primary)'},
    paddingBlock: '8px',
  },
  active: {color: 'var(--primary)', fontWeight: 700},
  grid: {
    display: 'grid',
    gridTemplateColumns: {
      default: 'repeat(3,minmax(0,1fr))',
      '@media (max-width: 680px)': 'repeat(2,minmax(0,1fr))',
    },
    columnGap: {default: '26px', '@media (max-width: 680px)': '10px'},
  },
  tag: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '4px',
    fontFamily: 'var(--font-mono), monospace',
    fontSize: {default: '13px', '@media (max-width: 480px)': '12px'},
    color: {default: 'var(--ink-2)', ':hover': 'var(--primary)'},
    paddingInline: '4px',
    textAlign: 'left',
    overflowWrap: 'anywhere',
  },
  more: {
    display: 'block',
    marginInline: 'auto',
    marginTop: '10px',
    paddingInline: '14px',
  },
  results: {marginTop: '28px'},
  year: {marginTop: '20px'},
  yearHeading: {
    display: 'flex',
    gap: '10px',
    alignItems: 'baseline',
    fontFamily: 'var(--font-mono), monospace',
    fontSize: '14px',
    fontWeight: 600,
    color: 'var(--ink-3)',
    marginBottom: '6px',
    paddingInline: '8px',
  },
})
