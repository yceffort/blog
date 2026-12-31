import {stripTitleEmphasis} from '@yceffort/shared/utils'
import type {Metadata} from 'next'

import * as archive from '@/app/archive/archive.styles'
import {SiteConfig} from '@/config'
import {getAllPosts, getAllTagsFromPosts, type Locale} from '@/utils/Post'
import {pathPrefixOf} from '@/utils/postPaths'

import TagList from './TagList'

export function tagsMetadata(locale: Locale): Metadata {
  const languages = {
    ko: SiteConfig.url + '/tags',
    en: SiteConfig.url + '/en/tags',
  }
  return {
    title: locale === 'ko' ? '태그' : 'Tags',
    alternates: {canonical: languages[locale], languages},
  }
}

export default async function TagsPage({locale}: {locale: Locale}) {
  const [posts, tags] = await Promise.all([
    getAllPosts(locale),
    getAllTagsFromPosts(locale),
  ])
  const entries = posts.map(({fields, frontMatter}) => ({
    href: pathPrefixOf(locale) + '/' + fields.slug,
    date: frontMatter.date,
    title: stripTitleEmphasis(frontMatter.title),
    tags: frontMatter.tags,
  }))
  return (
    <div className="page-view">
      <header className={archive.archive_head}>
        <h1 className={archive.element_h1}>
          {locale === 'ko' ? '태그' : 'Tags'}
        </h1>
        <p className={archive.archive_sub}>
          {locale === 'ko'
            ? `${tags.length}개 태그\u2003${posts.length}개의 글`
            : `${tags.length} tags\u2003${posts.length} posts`}
        </p>
      </header>
      <TagList posts={entries} tags={tags} locale={locale} />
    </div>
  )
}
