import * as stylex from '@stylexjs/stylex'
import Link from 'next/link'

import * as listStyles from './list.styles'

const sx = stylex.create({
  link: {
    position: 'relative',
    zIndex: 4,
    textDecorationLine: {default: 'none', ':hover': 'underline'},
  },
  tagClassName: {
    '@layer utilities': {
      borderRadius: 'calc(infinity * 1px)',
      backgroundColor: {
        default: 'oklch(96.7% 0.001 286.375)',
        ':is(.dark *)':
          'color-mix(in oklab, oklch(37% 0.013 285.805) 50%, transparent)',
      },
      paddingInline: 'calc(var(--spacing) * 2.5)',
      paddingBlock: 'var(--spacing)',
      fontSize: 'var(--text-xs)',
      lineHeight: 'var(--blog-leading, var(--text-xs--line-height))',
      fontWeight: 'var(--font-weight-medium)',
      color: {
        default: 'oklch(44.2% 0.017 285.786)',
        ':is(.dark *)': 'oklch(87.1% 0.006 286.286)',
      },
    },
  },
})
export default function Tag({
  text,
  pathPrefix,
  variant = 'detail',
}: {
  text: string
  pathPrefix: string
  variant?: 'chip' | 'plain' | 'detail'
}) {
  const link = stylex.props(
    sx.link,
    variant === 'detail' && sx.tagClassName,
  ).className
  return (
    <Link
      href={pathPrefix + '/tags#' + encodeURIComponent(text)}
      prefetch={false}
      className={
        variant === 'chip'
          ? 'tag-chip ' + listStyles.tag_chip + ' ' + link
          : link
      }
    >
      {variant === 'detail' ? text.replaceAll(' ', '-') : '#' + text}
    </Link>
  )
}
