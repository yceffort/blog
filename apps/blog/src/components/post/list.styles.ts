import * as stylex from '@stylexjs/stylex'
const styles = stylex.create({
  post_row_list: {
    '@layer site': {
      display: 'flex',
      flexDirection: 'column',
      borderTopWidth: '1px',
      borderTopStyle: 'solid',
      borderTopColor: 'var(--border)',
    },
  },
  post_row_list_li: {
    '@layer site': {
      borderBottomWidth: '1px',
      borderBottomStyle: 'solid',
      borderBottomColor: 'var(--border)',
    },
  },
  post_row: {
    '@layer site': {
      position: 'relative',
      display: 'grid',
      gridTemplateColumns: '1fr',
      alignItems: 'center',
      gap: {
        default: '20px',
        '@media (max-width: 640px)': '14px',
      },
      padding: {
        default: '18px 14px',
        '@media (max-width: 640px)': '14px 8px',
      },
      transition:
        'background-color 200ms ease,\n    transform 220ms cubic-bezier(0.2, 0.9, 0.2, 1)',
      backgroundColor: {
        default: null,
        ':hover': 'var(--surface)',
        '@supports (color: color-mix(in lab, red, red))': {
          default: null,
          ':hover': 'color-mix(in oklab, var(--surface) 60%, transparent)',
        },
      },
      backgroundImage: {
        default: null,
        ':hover': 'none',
        '@supports (color: color-mix(in lab, red, red))': {
          default: null,
          ':hover': 'none',
        },
      },
      backgroundPosition: {
        default: null,
        ':hover': 'initial',
        '@supports (color: color-mix(in lab, red, red))': {
          default: null,
          ':hover': 'initial',
        },
      },
      backgroundSize: {
        default: null,
        ':hover': 'auto',
        '@supports (color: color-mix(in lab, red, red))': {
          default: null,
          ':hover': 'auto',
        },
      },
      backgroundRepeat: {
        default: null,
        ':hover': 'repeat',
        '@supports (color: color-mix(in lab, red, red))': {
          default: null,
          ':hover': 'repeat',
        },
      },
      backgroundOrigin: {
        default: null,
        ':hover': 'padding-box',
        '@supports (color: color-mix(in lab, red, red))': {
          default: null,
          ':hover': 'padding-box',
        },
      },
      backgroundClip: {
        default: null,
        ':hover': 'border-box',
        '@supports (color: color-mix(in lab, red, red))': {
          default: null,
          ':hover': 'border-box',
        },
      },
      backgroundAttachment: {
        default: null,
        ':hover': 'scroll',
        '@supports (color: color-mix(in lab, red, red))': {
          default: null,
          ':hover': 'scroll',
        },
      },
      '--post-row-title-color': {
        default: null,
        ':hover': 'var(--primary)',
      },
    },
  },
  post_row_link: {
    '@layer site': {
      position: 'absolute',
      inset: '0',
      zIndex: '3',
    },
  },
  post_row_body: {
    '@layer site': {
      display: 'flex',
      flexDirection: 'column',
      minWidth: '0',
      gap: '6px',
    },
  },
  post_row_head: {
    '@layer site': {
      display: 'flex',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: '8px',
    },
  },
  series: {
    '@layer site': {
      fontWeight: '500',
    },
  },
  series_in_post_row: {
    '@layer site': {
      fontSize: '12px',
      lineHeight: '1.4',
      color: 'var(--ink-3)',
    },
  },
  post_row_tags: {
    '@layer site': {
      display: 'flex',
      flexWrap: 'wrap',
      gap: '6px',
    },
  },
  post_row_title: {
    '@layer site': {
      overflow: 'hidden',
      display: '-webkit-box',
      fontSize: {
        default: '17px',
        '@media (max-width: 640px)': '15.5px',
      },
      fontWeight: '700',
      lineHeight: '1.35',
      letterSpacing: '-0.015em',
      color: 'var(--post-row-title-color, var(--ink))',
      WebkitLineClamp: {
        default: '2',
        '@media (max-width: 640px)': '3',
      },
      WebkitBoxOrient: 'vertical',
    },
  },
  post_row_desc: {
    '@layer site': {
      overflow: 'hidden',
      display: {
        default: '-webkit-box',
        '@media (max-width: 640px)': 'none',
      },
      fontSize: '13px',
      lineHeight: '1.55',
      color: 'var(--ink-3)',
      WebkitLineClamp: '1',
      WebkitBoxOrient: 'vertical',
    },
  },
  post_row_meta: {
    '@layer site': {
      display: 'flex',
      alignItems: 'center',
      marginTop: '2px',
      fontFamily: 'var(--font-mono), monospace',
      fontSize: '11px',
      letterSpacing: '0.02em',
      color: 'var(--ink-4)',
      gap: '6px',
    },
  },
  post_card: {
    '@layer site': {
      overflow: 'hidden',
      position: 'relative',
      display: 'flex',
      flexDirection: 'column',
      borderWidth: '1px',
      borderStyle: 'solid',
      borderColor: {
        default: 'var(--border)',
        '@supports (color: color-mix(in lab, red, red))': {
          default: null,
          ':hover': 'color-mix(in oklab, var(--primary) 50%, var(--border))',
        },
        ':hover': 'var(--primary)',
      },
      borderRadius: 'var(--radius)',
      backgroundColor: 'var(--surface)',
      transition: 'border-color 300ms',
    },
  },
  element_a: {
    '@layer site': {
      position: 'absolute',
      inset: '0',
      zIndex: '3',
    },
  },
  body: {
    '@layer site': {
      display: 'flex',
      flex: '1',
      flexDirection: 'column',
      padding: '18px 20px 20px',
      gap: '10px',
    },
  },
  element_h3: {
    '@layer site': {
      overflow: 'hidden',
      display: '-webkit-box',
      marginTop: '2px',
      fontSize: '17px',
      fontWeight: '700',
      lineHeight: '1.35',
      letterSpacing: '-0.015em',
      color: 'var(--ink)',
      transform: 'translateZ(20px)',
      WebkitLineClamp: '2',
      WebkitBoxOrient: 'vertical',
    },
  },
  desc: {
    '@layer site': {
      overflow: 'hidden',
      display: '-webkit-box',
      fontSize: '13px',
      lineHeight: '1.55',
      color: 'var(--ink-3)',
      transform: 'translateZ(8px)',
      WebkitLineClamp: '2',
      WebkitBoxOrient: 'vertical',
    },
  },
  meta: {
    '@layer site': {
      display: 'flex',
      alignItems: 'center',
      marginTop: 'auto',
      paddingTop: '10px',
      fontSize: '12px',
      color: 'var(--ink-4)',
      transform: 'translateZ(6px)',
      gap: '6px',
    },
  },
  draft_badge: {
    '@layer site': {
      position: 'absolute',
      top: 'calc(var(--spacing) * 2)',
      right: 'calc(var(--spacing) * 2)',
      zIndex: '10',
      borderRadius: 'var(--radius-md)',
      backgroundColor: 'var(--color-amber-500)',
      paddingInline: 'calc(var(--spacing) * 2)',
      paddingBlock: 'calc(var(--spacing) * 0.5)',
      fontSize: 'var(--text-xs)',
      lineHeight: 'var(--blog-leading, var(--text-xs--line-height))',
      fontWeight: 'var(--font-weight-bold)',
      color: 'var(--color-white)',
      '--blog-shadow':
        '0 1px 3px 0 var(--blog-shadow-color, rgb(0 0 0 / 0.1)), 0 1px 2px -1px var(--blog-shadow-color, rgb(0 0 0 / 0.1))',
      boxShadow:
        'var(--blog-inset-shadow), var(--blog-inset-ring-shadow), var(--blog-ring-offset-shadow), var(--blog-ring-shadow), var(--blog-shadow)',
    },
  },
  tag_chip: {
    '@layer site': {
      padding: '3px 9px',
      borderWidth: '1px',
      borderStyle: 'solid',
      borderColor: 'var(--border)',
      borderRadius: '999px',
      backgroundColor: 'var(--surface-2)',
      fontSize: '11px',
      fontWeight: '500',
      whiteSpace: 'nowrap',
      color: 'var(--ink-2)',
    },
  },
})

// Resolve locally so the compiler can erase style composition.
export const post_row_list = stylex.props(styles.post_row_list).className!
export const post_row_list_li = stylex.props(styles.post_row_list_li).className!
export const post_row = stylex.props(styles.post_row).className!
export const post_row_link = stylex.props(styles.post_row_link).className!
export const post_row_body = stylex.props(styles.post_row_body).className!
export const post_row_head = stylex.props(styles.post_row_head).className!
export const post_row_series = stylex.props(
  styles.series,
  styles.series_in_post_row,
).className!
export const post_row_tags = stylex.props(styles.post_row_tags).className!
export const post_row_title = stylex.props(styles.post_row_title).className!
export const post_row_desc = stylex.props(styles.post_row_desc).className!
export const post_row_meta = stylex.props(styles.post_row_meta).className!
export const post_card = stylex.props(styles.post_card).className!
export const element_a = stylex.props(styles.element_a).className!
export const body = stylex.props(styles.body).className!
export const element_h3 = stylex.props(styles.element_h3).className!
export const desc = stylex.props(styles.desc).className!
export const meta = stylex.props(styles.meta).className!
export const draft_badge = stylex.props(styles.draft_badge).className!
export const tag_chip = stylex.props(styles.tag_chip).className!
