import * as stylex from '@stylexjs/stylex'
import {stripTitleEmphasis} from '@yceffort/shared/utils'
import Link from 'next/link'
import {ViewTransition} from 'react'

import {EmphasizedTitle} from '@/components/post/EmphasizedTitle'
import LinkPendingHint from '@/components/post/LinkPendingHint'
import * as listStyles from '@/components/post/list.styles'
import PostDate from '@/components/post/PostDate'
import Tag from '@/components/post/Tag'
import type {Post} from '@/type'
const sx = stylex.create({
  article: {
    '@layer utilities': {
      position: 'relative',
    },
  },
})
export default function PostRow({
  post,
  pathPrefix = '',
}: {
  post: Post
  pathPrefix?: string
}) {
  const {
    fields: {slug},
    frontMatter: {
      date,
      updated,
      title: rawTitle,
      description,
      tags,
      series,
      seriesOrder,
      published,
    },
    readingTime,
  } = post
  const plainTitle = stripTitleEmphasis(rawTitle)
  const transitionName = `post-${slug.replace(/\//g, '-')}`
  return (
    <article
      className={`post-row ${listStyles.post_row} ${stylex.props(sx.article).className}`}
    >
      <Link
        href={`${pathPrefix}/${slug}`}
        aria-label={plainTitle}
        className={`post-row-link ${listStyles.post_row_link}`}
        prefetch={false}
      >
        <LinkPendingHint />
      </Link>
      {!published && <span className={listStyles.draft_badge}>Draft</span>}
      <div className={`post-row-body ${listStyles.post_row_body}`}>
        <div className={`post-row-head ${listStyles.post_row_head}`}>
          {series && (
            <span className={`series ${listStyles.post_row_series}`}>
              {series}
              {seriesOrder != null &&
                `\u2003${pathPrefix ? `Part ${seriesOrder}` : `${seriesOrder}편`}`}
            </span>
          )}
          <ViewTransition name={`${transitionName}-tags`} share="morph">
            <div className={`post-row-tags ${listStyles.post_row_tags}`}>
              {tags.slice(0, 3).map((tag) => (
                <Tag
                  key={tag}
                  text={tag}
                  pathPrefix={pathPrefix}
                  variant="chip"
                />
              ))}
            </div>
          </ViewTransition>
        </div>

        <ViewTransition name={transitionName} share="morph">
          <h3 className={`post-row-title ${listStyles.post_row_title}`}>
            <EmphasizedTitle title={rawTitle} />
          </h3>
        </ViewTransition>

        {description && (
          <p className={`post-row-desc ${listStyles.post_row_desc}`}>
            {description}
          </p>
        )}

        <div className={`post-row-meta ${listStyles.post_row_meta}`}>
          <PostDate value={date} />
          {updated && (
            <>
              <span aria-hidden="true">{'\u2003'}</span>
              <span>
                {pathPrefix ? 'Updated' : '수정'} <PostDate value={updated} />
              </span>
            </>
          )}
          <span aria-hidden="true">{'\u2003'}</span>
          <span>
            {pathPrefix ? `${readingTime} min read` : `${readingTime}분`}
          </span>
        </div>
      </div>
    </article>
  )
}
