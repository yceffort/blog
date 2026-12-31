import {stripTitleEmphasis} from '@yceffort/shared/utils'
import Image from 'next/image'
import Link from 'next/link'
import {ViewTransition} from 'react'

import * as featuredStyles from '@/components/home/featured.styles'
import {EmphasizedTitle} from '@/components/post/EmphasizedTitle'
import LinkPendingHint from '@/components/post/LinkPendingHint'
import * as listStyles from '@/components/post/list.styles'
import PostDate from '@/components/post/PostDate'
import Tag from '@/components/post/Tag'
import type {Post} from '@/type'
export default function FeaturedPost({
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
      title: rawTitle,
      description,
      tags,
      thumbnail,
      series,
      published,
    },
    readingTime,
  } = post
  const transitionName = `post-${slug.replace(/\//g, '-')}`
  return (
    <article className={`featured-post ${featuredStyles.featured}`}>
      <Link
        href={`${pathPrefix}/${slug}`}
        aria-label={stripTitleEmphasis(rawTitle)}
        prefetch={false}
        className={listStyles.element_a}
      >
        <LinkPendingHint />
      </Link>
      <ViewTransition name={`${transitionName}-thumbnail`}>
        <div className={featuredStyles.thumb}>
          {thumbnail && (
            <Image
              src={thumbnail}
              alt=""
              fill
              priority
              sizes="(min-width: 1024px) 560px, 100vw"
              className={featuredStyles.thumb_img}
            />
          )}
          {!published && <span className={listStyles.draft_badge}>Draft</span>}
        </div>
      </ViewTransition>
      <div className={featuredStyles.body}>
        {series && (
          <span className={`series ${listStyles.post_row_series}`}>
            {series}
          </span>
        )}
        <ViewTransition name={transitionName} share="morph">
          <h3 className={featuredStyles.title}>
            <EmphasizedTitle title={rawTitle} />
          </h3>
        </ViewTransition>
        {description && <p className={featuredStyles.desc}>{description}</p>}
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
        <div className={featuredStyles.meta}>
          <PostDate value={date} />
          {pathPrefix
            ? `\u2003${readingTime} min read`
            : `\u2003${readingTime}분`}
        </div>
      </div>
    </article>
  )
}
