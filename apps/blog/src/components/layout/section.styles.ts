import * as stylex from '@stylexjs/stylex'
const styles = stylex.create({
  sec_head: {
    '@layer site': {
      display: 'flex',
      marginTop: '8px',
      gap: '20px',
    },
  },
  sec_head_lg: {
    '@layer site': {
      alignItems: 'flex-end',
      padding: '28px 0 20px',
    },
  },
  sec_head_sm: {
    '@layer site': {
      alignItems: 'center',
      padding: '28px 0 16px',
    },
  },
  element_h2: {
    '@layer site': {
      fontSize: 'clamp(28px, 4vw, 48px)',
      fontWeight: '900',
      lineHeight: '1.05',
      letterSpacing: '-0.03em',
      color: 'var(--ink)',
    },
  },
  sec_title: {
    '@layer site': {
      fontSize: '20px',
      fontWeight: '700',
      lineHeight: '1.2',
      letterSpacing: '-0.01em',
      color: 'var(--ink)',
    },
  },
  line: {
    '@layer site': {
      flex: '1',
      height: '1px',
      backgroundColor: 'transparent',
      backgroundImage: {
        default:
          'linear-gradient(\n    90deg,\n    var(--border-2),\n    var(--border)\n  )',
        '@supports (color: color-mix(in lab, red, red))':
          'linear-gradient(\n    90deg,\n    var(--border-2),\n    color-mix(in oklab, var(--border) 30%, transparent)\n  )',
      },
    },
  },
  hint: {
    '@layer site': {
      fontSize: '13px',
      whiteSpace: 'nowrap',
      color: 'var(--ink-3)',
    },
  },
  hint_link: {
    '@layer site': {
      color: 'var(--primary)',
    },
  },
  // 큰 제목 옆에서는 선과 힌트를 글자 밑줄 높이로 올린다
  baseline_offset: {
    '@layer site': {
      marginBottom: '18px',
    },
  },
})

// Resolve locally so the compiler can erase style composition.
export const sec_head = stylex.props(
  styles.sec_head,
  styles.sec_head_lg,
).className!
export const sec_head_sm = stylex.props(
  styles.sec_head,
  styles.sec_head_sm,
).className!
export const element_h2 = stylex.props(styles.element_h2).className!
export const sec_title = stylex.props(styles.sec_title).className!
export const line = stylex.props(styles.line, styles.baseline_offset).className!
export const line_flush = stylex.props(styles.line).className!
export const hint = stylex.props(styles.hint, styles.baseline_offset).className!
export const hint_flush = stylex.props(styles.hint).className!
export const hint_link = stylex.props(styles.hint_link).className!
