import Link from 'next/link'
import {ViewTransition} from 'react'

import * as recentStyles from '@/components/home/recent.styles'
import {EmphasizedTitle} from '@/components/post/EmphasizedTitle'
import PostDate from '@/components/post/PostDate'
import type {Series} from '@/type'
export default function SeriesRow({
  series,
  pathPrefix = '',
}: {
  series: Series
  pathPrefix?: string
}) {
  const {slug, name, title, description, posts} = series
  const latest = posts.reduce(
    (acc, p) => (p.frontMatter.date > acc ? p.frontMatter.date : acc),
    posts[0].frontMatter.date,
  )
  const firstYear = Math.min(
    ...posts.map((p) => new Date(p.frontMatter.date).getFullYear()),
  )
  const lastYear = new Date(latest).getFullYear()
  const period =
    firstYear === lastYear ? `${firstYear}` : `${firstYear}–${lastYear}`
  return (
    <div className={`rec-row ${recentStyles.plain_row}`}>
      <Link
        href={`${pathPrefix}/series/${slug}`}
        aria-label={name}
        prefetch={false}
        className={recentStyles.element_a}
      />
      <div>
        <ViewTransition name={`series-${slug}`} share="morph">
          <h4 className={recentStyles.element_h4}>
            <EmphasizedTitle title={title} />
          </h4>
        </ViewTransition>
        <div className={`rtags ${recentStyles.rtags}`}>
          <span>{posts.length} posts</span>
          <span>
            {'\u2003'}
            {period}
          </span>
        </div>
      </div>
      <div className={`rd ${recentStyles.rd}`}>{description}</div>
      <div className={`rmeta ${recentStyles.rmeta}`}>
        <b className={recentStyles.element_b}>
          <PostDate value={latest} />
        </b>
        {pathPrefix ? 'last updated' : '마지막 업데이트'}
      </div>
    </div>
  )
}
