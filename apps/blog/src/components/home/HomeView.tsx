import * as stylex from '@stylexjs/stylex'
import {cacheLife, cacheTag} from 'next/cache'
import Link from 'next/link'
import {connection} from 'next/server'
import {Suspense} from 'react'

import FeaturedPost from '@/components/home/FeaturedPost'
import Hero from '@/components/home/HeroE'
import * as recentStyles from '@/components/home/recent.styles'
import RecentRow from '@/components/home/RecentRow'
import * as sectionStyles from '@/components/layout/section.styles'
import SeriesCard from '@/components/series/SeriesCard'
import {HOME_SERIES_COUNT} from '@/constants'
import {getFeaturedPosts} from '@/utils/Post'
import type {Locale} from '@/utils/Post'
import {getAllSeries} from '@/utils/Series'

const LABELS = {
  ko: {pathPrefix: ''},
  en: {pathPrefix: '/en'},
} as const

const sx = stylex.create({
  section: {
    '@layer utilities': {
      display: 'grid',
      // 시리즈 카드 4장이 어느 폭에서도 빈자리 없이 떨어지도록 1열, 2열, 4열만 쓴다
      gridTemplateColumns: {
        default: 'repeat(1, minmax(0, 1fr))',
        '@media (width >= 48rem)': 'repeat(2, minmax(0, 1fr))',
        '@media (width >= 80rem)': 'repeat(4, minmax(0, 1fr))',
      },
      gap: 'calc(var(--spacing) * 8)',
    },
  },
})
async function getCachedHomeData(locale: Locale) {
  'use cache'

  cacheLife('hours')
  cacheTag(`home:${locale}`)
  return getHomeData(locale)
}
async function getHomeData(locale: Locale) {
  const [{popular: posts, recent}, series] = await Promise.all([
    getFeaturedPosts(locale),
    getAllSeries(locale),
  ])
  // 대표 글은 썸네일이 있는 가장 새 글. 공지처럼 썸네일이 없는 글은 줄 목록으로만 보여준다
  const featured = recent.find((p) => p.frontMatter.thumbnail) ?? null
  const recentPosts = recent.filter((p) => p !== featured)
  const seriesCards = series.slice(0, HOME_SERIES_COUNT)
  return {
    featured,
    posts,
    recentPosts,
    seriesCards,
  }
}
export default function HomeView({locale}: {locale: Locale}) {
  if (process.env.NODE_ENV !== 'production') {
    // 경계는 개발 모드의 connection()에만 필요하다. 프로덕션에서 감싸면 React가 완성된 경계도
    // hidden 세그먼트로 빼내서 JS 없는 크롤러가 홈의 글 목록을 못 읽는다
    return (
      <Suspense>
        <HomeContent locale={locale} />
      </Suspense>
    )
  }
  return <HomeContent locale={locale} />
}
async function HomeContent({locale}: {locale: Locale}) {
  if (process.env.NODE_ENV !== 'production') {
    await connection()
  }
  const homeData =
    process.env.NODE_ENV === 'production'
      ? await getCachedHomeData(locale)
      : await getHomeData(locale)
  const {featured, posts, recentPosts, seriesCards} = homeData
  const {pathPrefix} = LABELS[locale]
  return (
    <div className="page-view">
      <Hero />

      {featured && (
        <>
          <div className={`sec-head ${sectionStyles.sec_head_sm}`}>
            <div>
              <h2 className={sectionStyles.sec_title}>Latest</h2>
            </div>
            <div className={`line ${sectionStyles.line_flush}`} />
            <div className={`hint ${sectionStyles.hint_flush}`}>
              just published
            </div>
          </div>
          <FeaturedPost post={featured} pathPrefix={pathPrefix} />
        </>
      )}

      {posts.length > 0 && (
        <>
          <div className={`sec-head ${sectionStyles.sec_head_sm}`}>
            <div>
              <h2 className={sectionStyles.sec_title}>Popular this season</h2>
            </div>
            <div className={`line ${sectionStyles.line_flush}`} />
            <div className={`hint ${sectionStyles.hint_flush}`}>30 days</div>
          </div>
          <section className={`rec-list ${recentStyles.rec_list}`}>
            {posts.map((post, i) => (
              <RecentRow
                key={post.fields.slug}
                post={post}
                index={i}
                pathPrefix={pathPrefix}
              />
            ))}
          </section>
        </>
      )}

      {recentPosts.length > 0 && (
        <>
          <div className={`sec-head ${sectionStyles.sec_head_sm}`}>
            <div>
              <h2 className={sectionStyles.sec_title}>Recent</h2>
            </div>
            <div className={`line ${sectionStyles.line_flush}`} />
            <div className={`hint ${sectionStyles.hint_flush}`}>
              latest writing
            </div>
          </div>
          <section className={`rec-list ${recentStyles.rec_list}`}>
            {recentPosts.map((post, i) => (
              <RecentRow
                key={post.fields.slug}
                post={post}
                index={i}
                variant="plain"
                pathPrefix={pathPrefix}
              />
            ))}
          </section>
        </>
      )}

      {seriesCards.length > 0 && (
        <>
          <div className={`sec-head ${sectionStyles.sec_head_sm}`}>
            <div>
              <h2 className={sectionStyles.sec_title}>Series</h2>
            </div>
            <div className={`line ${sectionStyles.line_flush}`} />
            <div className={`hint ${sectionStyles.hint_flush}`}>
              <Link
                href={`${pathPrefix}/series`}
                className={sectionStyles.hint_link}
              >
                view all
              </Link>
            </div>
          </div>
          <section className={stylex.props(sx.section).className}>
            {seriesCards.map((series) => (
              <SeriesCard
                key={series.slug}
                series={series}
                pathPrefix={pathPrefix}
              />
            ))}
          </section>
        </>
      )}
    </div>
  )
}
