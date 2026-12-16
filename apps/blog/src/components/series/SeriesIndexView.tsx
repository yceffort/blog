import {buildOgImageUrl} from '@yceffort/shared/utils'
import type {Metadata} from 'next'

import * as recentStyles from '@/components/home/recent.styles'
import * as pageStyles from '@/components/layout/page.styles'
import SeriesRow from '@/components/series/SeriesRow'
import {SiteConfig} from '@/config'
import {openGraphBase} from '@/utils/metadata'
import type {Locale} from '@/utils/Post'
import {getAllSeries} from '@/utils/Series'

const LABELS = {
  ko: {
    pathPrefix: '',
    sub: '하나의 질문을 여러 편에 걸쳐 파고든 글 묶음입니다. 각 시리즈 페이지에서 소개와 전체 목록을 볼 수 있습니다.',
  },
  en: {
    pathPrefix: '/en',
    sub: 'Collections of posts that dig into a single question across several parts. Each series page has an introduction and the full list.',
  },
} as const

export function seriesIndexMetadata(locale: Locale): Metadata {
  const {pathPrefix} = LABELS[locale]
  return {
    title: 'Series',
    description: 'All series',
    openGraph: {
      ...openGraphBase(locale),
      title: 'Series',
      description: 'All series',
      url: `${SiteConfig.url}${pathPrefix}/series`,
      images: [
        {
          url: buildOgImageUrl({
            title: 'Series',
            description: 'All series',
            path: `${pathPrefix}/series`,
            type: 'page',
          }),
          width: 1200,
          height: 630,
        },
      ],
    },
    alternates: {
      canonical: `${SiteConfig.url}${pathPrefix}/series`,
      languages:
        locale === 'en'
          ? {ko: `${SiteConfig.url}/series`}
          : {en: `${SiteConfig.url}/en/series`},
    },
  }
}

export default async function SeriesIndexView({locale}: {locale: Locale}) {
  const {pathPrefix, sub} = LABELS[locale]
  const series = await getAllSeries(locale)
  const totalPosts = series.reduce((sum, s) => sum + s.posts.length, 0)
  return (
    <div className="page-view">
      <section className={`page-hero ${pageStyles.page_hero}`}>
        <h1 className={`page-title ${pageStyles.page_title}`}>Series</h1>
        <p className={pageStyles.page_meta}>
          {series.length} series, {totalPosts} posts
        </p>
        <p className={`page-sub ${pageStyles.page_sub}`}>{sub}</p>
      </section>
      <section className={`rec-list ${recentStyles.rec_list}`}>
        {series.map((s) => (
          <SeriesRow key={s.slug} series={s} pathPrefix={pathPrefix} />
        ))}
      </section>
    </div>
  )
}
