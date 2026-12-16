import * as stylex from '@stylexjs/stylex'

const styles = stylex.create({
  home_hero: {
    '@layer site': {
      padding: {
        default: '32px 0 28px',
        '@media (max-width: 640px)': '20px 0 16px',
      },
    },
  },
  hero_title: {
    '@layer site': {
      fontSize: 'clamp(28px, 4vw, 48px)',
      fontWeight: '900',
      lineHeight: '1.05',
      letterSpacing: '-0.03em',
      wordSpacing: '0.14em',
      color: 'var(--ink)',
    },
  },
  hero_sub_p: {
    '@layer site': {
      marginTop: '14px',
      fontSize: '15px',
      lineHeight: '1.6',
      color: 'var(--ink-2)',
    },
  },
})

// Resolve locally so the compiler can erase style composition.
export const home_hero = stylex.props(styles.home_hero).className!
export const hero_title = stylex.props(styles.hero_title).className!
export const hero_sub_p = stylex.props(styles.hero_sub_p).className!
