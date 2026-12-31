import {stripTitleEmphasis} from '@yceffort/shared/utils'
import Link from 'next/link'
import {ViewTransition} from 'react'

import * as recentStyles from '@/components/home/recent.styles'
import {EmphasizedTitle} from '@/components/post/EmphasizedTitle'
import LinkPendingHint from '@/components/post/LinkPendingHint'
import * as listStyles from '@/components/post/list.styles'
import PostDate from '@/components/post/PostDate'
import Tag from '@/components/post/Tag'
import type {Post} from '@/type'
const ROW_CLASS = {
  default: recentStyles.rec_row,
  series: recentStyles.series_row,
  plain: recentStyles.plain_row,
} as const
export default function RecentRow({
  post,
  index,
  variant = 'default',
  pathPrefix = '',
}: {
  post: Post
  index: number
  variant?: keyof typeof ROW_CLASS
  pathPrefix?: string
}) {
  const {
    fields: {slug},
    frontMatter: {date, updated, title: rawTitle, description, tags, published},
    readingTime,
  } = post
  const plainTitle = stripTitleEmphasis(rawTitle)
  const transitionName = `post-${slug.replace(/\//g, '-')}`
  return (
    <div className={`rec-row ${ROW_CLASS[variant]}`}>
      <Link
        href={`${pathPrefix}/${slug}`}
        aria-label={plainTitle}
        prefetch={false}
        className={recentStyles.element_a}
      >
        <LinkPendingHint />
      </Link>
      {!published && <span className={listStyles.draft_badge}>Draft</span>}
      {variant !== 'plain' && (
        <div className={`rn ${recentStyles.rn}`}>
          {String(index + 1).padStart(2, '0')}
        </div>
      )}
      <div>
        <ViewTransition name={transitionName} share="morph">
          <h4 className={recentStyles.element_h4}>
            <EmphasizedTitle title={rawTitle} />
          </h4>
        </ViewTransition>
        <ViewTransition name={`${transitionName}-tags`} share="morph">
          <div className={`rtags ${recentStyles.rtags}`}>
            {tags.slice(0, 3).map((t) => (
              <Tag key={t} text={t} pathPrefix={pathPrefix} variant="plain" />
            ))}
          </div>
        </ViewTransition>
      </div>
      <div className={`rd ${recentStyles.rd}`}>{description}</div>
      <div className={`rmeta ${recentStyles.rmeta}`}>
        <b className={recentStyles.element_b}>
          <PostDate value={date} />
        </b>
        {updated && (
          <>
            {pathPrefix ? 'Updated' : '수정'} <PostDate value={updated} />
            <br />
          </>
        )}
        {pathPrefix ? `${readingTime} min read` : `${readingTime}분`}
      </div>
    </div>
  )
}
