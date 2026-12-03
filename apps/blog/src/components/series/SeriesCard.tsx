'use client'

import {stripTitleEmphasis} from '@yceffort/shared/utils'
import Link from 'next/link'
import {ViewTransition} from 'react'

import {EmphasizedTitle} from '@/components/post/EmphasizedTitle'
import * as listStyles from '@/components/post/list.styles'
import PostDate from '@/components/post/PostDate'
import type {Series} from '@/type'
export default function SeriesCard({
  series,
  pathPrefix = '',
}: {
  series: Series
  pathPrefix?: string
}) {
  const {slug, title, description, posts} = series
  const latest = posts.reduce(
    (acc, p) => (p.frontMatter.date > acc ? p.frontMatter.date : acc),
    posts[0].frontMatter.date,
  )
  return (
    <article className={`post-card ${listStyles.post_card}`}>
      <Link
        href={`${pathPrefix}/series/${slug}`}
        aria-label={stripTitleEmphasis(title)}
        prefetch={false}
        className={listStyles.element_a}
      />
      <div className={`body ${listStyles.body}`}>
        <ViewTransition name={`series-${slug}`} share="morph">
          <h3 className={listStyles.element_h3}>
            <EmphasizedTitle title={title} />
          </h3>
        </ViewTransition>
        {description && <p className={listStyles.desc}>{description}</p>}
        <div className={`meta ${listStyles.meta}`}>
          <span>
            {pathPrefix ? `${posts.length} posts` : `${posts.length}편의 글`}
          </span>
          <span aria-hidden="true">{'\u2003'}</span>
          <span>
            {pathPrefix ? 'Updated ' : ''}
            <PostDate value={latest} />
            {pathPrefix ? '' : ' 업데이트'}
          </span>
        </div>
      </div>
    </article>
  )
}
