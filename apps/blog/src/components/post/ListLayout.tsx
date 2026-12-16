import {ViewTransition} from 'react'

import * as sectionStyles from '@/components/layout/section.styles'
import * as listStyles from '@/components/post/list.styles'
import PostRow from '@/components/post/PostRow'
import type {Post} from '@/type'
export default function ListLayout({
  posts,
  title,
  hint,
  titleTransitionName,
  pathPrefix = '',
}: {
  posts: Post[]
  title: string
  hint: string
  titleTransitionName?: string
  pathPrefix?: string
}) {
  const heading = <h2 className={sectionStyles.element_h2}>{title}</h2>
  return (
    <div className="page-view">
      <div className={`sec-head ${sectionStyles.sec_head}`}>
        <div>
          {titleTransitionName ? (
            <ViewTransition name={titleTransitionName} share="morph">
              {heading}
            </ViewTransition>
          ) : (
            heading
          )}
        </div>
        <div className={`line ${sectionStyles.line}`} />
        <div className={`hint ${sectionStyles.hint}`}>{hint}</div>
      </div>
      <ul className={`post-row-list ${listStyles.post_row_list}`}>
        {posts.map((post, index) => (
          <li
            key={`${post.fields.slug}_${index}`}
            className={listStyles.post_row_list_li}
          >
            <PostRow post={post} pathPrefix={pathPrefix} />
          </li>
        ))}
      </ul>
    </div>
  )
}
