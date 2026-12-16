import * as stylex from '@stylexjs/stylex'

const sx = stylex.create({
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
const tagClassName = stylex.props(sx.tagClassName).className
const Tag = ({text}: {text: string}) => (
  <span className={tagClassName}>{text.split(' ').join('-')}</span>
)
export default Tag
