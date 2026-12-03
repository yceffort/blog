import * as stylex from '@stylexjs/stylex'
const styles = stylex.create({
  page_hero: {
    '@layer site': {
      padding: '32px 0 28px',
    },
  },
  page_title: {
    '@layer site': {
      marginBottom: '14px',
      fontSize: 'clamp(28px, 4vw, 48px)',
      fontWeight: '900',
      lineHeight: '1.05',
      letterSpacing: '-0.03em',
      color: 'var(--ink)',
    },
  },
  page_meta: {
    '@layer site': {
      marginBottom: '10px',
      fontSize: '13px',
      color: 'var(--ink-3)',
    },
  },
  page_sub: {
    '@layer site': {
      fontSize: '15px',
      lineHeight: '1.6',
      color: 'var(--ink-2)',
    },
  },
})

// Resolve locally so the compiler can erase style composition.
export const page_hero = stylex.props(styles.page_hero).className!
export const page_title = stylex.props(styles.page_title).className!
export const page_meta = stylex.props(styles.page_meta).className!
export const page_sub = stylex.props(styles.page_sub).className!
