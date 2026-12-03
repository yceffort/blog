import * as stylex from '@stylexjs/stylex'
const styles = stylex.create({
  site_header: {
    '@layer site': {
      position: 'sticky',
      top: '0',
      zIndex: '40',
      borderBottomWidth: '1px',
      borderBottomStyle: 'solid',
      borderBottomColor: 'var(--border)',
      backgroundColor: {
        default: 'var(--bg)',
        '@supports (color: color-mix(in lab, red, red))':
          'color-mix(in oklab, var(--bg) 70%, transparent)',
      },
      WebkitBackdropFilter: 'blur(14px) saturate(140%)',
      backdropFilter: 'blur(14px) saturate(140%)',
      transition: {
        default: null,
        '@media (width < 53rem)':
          'transform 260ms cubic-bezier(0.2, 0.9, 0.2, 1)',
        '@media (prefers-reduced-motion: reduce)': 'none',
      },
      transform: {
        default: null,
        '@media (width < 53rem)': {
          default: null,
          ':is([data-hidden="true"])': 'translateY(-100%)',
        },
      },
    },
  },
  site_header_inner: {
    '@layer site': {
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      maxWidth: '1440px',
      margin: '0 auto',
      padding: '16px 32px',
      gap: '16px',
    },
  },
  logo_link: {
    '@layer site': {
      display: 'flex',
      alignItems: 'center',
      gap: '0.75rem',
    },
  },
  avatar: {
    '@layer site': {
      height: '2.5rem',
      width: '2.5rem',
      borderRadius: '9999px',
    },
  },
  logo_ring: {
    '@layer site': {
      display: 'grid',
      flexShrink: '0',
      width: '44px',
      height: '44px',
      padding: '2px',
      borderRadius: '50%',
      backgroundColor: 'var(--border-2)',
      placeItems: 'center',
    },
  },
  logo_ring_span: {
    '@layer site': {
      overflow: 'hidden',
      display: 'grid',
      width: '100%',
      height: '100%',
      borderRadius: '50%',
      backgroundColor: 'var(--bg)',
      backgroundImage: 'none',
      backgroundPosition: 'initial',
      backgroundSize: 'auto',
      backgroundRepeat: 'repeat',
      backgroundOrigin: 'padding-box',
      backgroundClip: 'border-box',
      backgroundAttachment: 'scroll',
      placeItems: 'center',
    },
  },
  logo_name: {
    '@layer site': {
      fontSize: '18px',
      fontWeight: '800',
      lineHeight: '1.1',
      letterSpacing: '-0.02em',
      color: 'var(--ink)',
      display: {
        default: null,
        '@media (width < 53rem)': 'none',
      },
    },
  },
  // 배지가 있으면 모바일에서도 배지는 남기고 이름 글자만 숨긴다
  logo_name_badged: {
    '@layer site': {
      display: 'flex',
      alignItems: 'center',
      gap: '8px',
    },
  },
  logo_text: {
    '@layer site': {
      display: {
        default: null,
        '@media (width < 53rem)': 'none',
      },
    },
  },
  logo_badge: {
    '@layer site': {
      fontSize: '13px',
      fontWeight: '500',
      color: 'var(--ink-3)',
    },
  },
  header_right: {
    '@layer site': {
      display: 'flex',
      alignItems: 'center',
      gap: '10px',
    },
  },
  header_icons: {
    '@layer site': {
      display: 'flex',
      alignItems: 'center',
      gap: '2px',
    },
  },
  header_sep: {
    '@layer site': {
      display: {
        default: 'none',
        '@media (width >= 53rem)': 'inline-block',
      },
      width: '1px',
      height: '22px',
      backgroundColor: 'transparent',
      backgroundImage:
        'linear-gradient(\n    180deg,\n    transparent,\n    var(--border-2),\n    transparent\n  )',
    },
  },
  nav_pills: {
    '@layer site': {
      display: {
        default: 'none',
        '@media (width >= 53rem)': 'flex',
      },
      alignItems: 'center',
      position: 'relative',
      padding: '4px',
      borderWidth: '1px',
      borderStyle: 'solid',
      borderColor: 'var(--border)',
      borderRadius: '999px',
      backgroundColor: {
        default: 'var(--surface)',
        '@supports (color: color-mix(in lab, red, red))':
          'color-mix(in oklab, var(--surface) 55%, transparent)',
      },
      gap: '2px',
      WebkitBackdropFilter: 'blur(10px) saturate(140%)',
      backdropFilter: 'blur(10px) saturate(140%)',
    },
  },
  nav_link: {
    '@layer site': {
      position: 'relative',
      display: 'inline-flex',
      alignItems: 'center',
      padding: '7px 14px',
      borderRadius: '999px',
      fontSize: '13.5px',
      fontWeight: '500',
      letterSpacing: '-0.005em',
      color: {
        default: 'var(--ink-3)',
        ':hover': 'var(--ink)',
        ':is([data-active="true"])': 'var(--ink)',
        ':is([data-active="true"]):hover': 'var(--ink)',
      },
      transition:
        'color 180ms ease,\n    background-color 220ms ease,\n    box-shadow 220ms ease',
      gap: '6px',
      backgroundColor: {
        default: null,
        ':hover': 'var(--surface-2)',
        '@supports (color: color-mix(in lab, red, red))': {
          default: null,
          ':hover': 'color-mix(in oklab, var(--surface-2) 80%, transparent)',
          ':is([data-active="true"])': 'transparent',
          ':is([data-active="true"]):hover': 'transparent',
        },
        ':is([data-active="true"])': 'transparent',
        ':is([data-active="true"]):hover': 'transparent',
      },
      backgroundImage: {
        default: null,
        ':hover': 'none',
        '@supports (color: color-mix(in lab, red, red))': {
          default: null,
          ':hover': 'none',
          ':is([data-active="true"])':
            'linear-gradient(\n    180deg,\n    color-mix(in oklab, var(--primary) 12%, var(--surface)),\n    color-mix(in oklab, var(--primary) 12%, var(--surface))\n  )',
          ':is([data-active="true"]):hover':
            'linear-gradient(\n    180deg,\n    color-mix(in oklab, var(--primary) 12%, var(--surface)),\n    color-mix(in oklab, var(--primary) 12%, var(--surface))\n  )',
        },
        ':is([data-active="true"])':
          'linear-gradient(\n    180deg,\n    var(--primary),\n    var(--primary)\n  )',
        ':is([data-active="true"]):hover':
          'linear-gradient(\n    180deg,\n    var(--primary),\n    var(--primary)\n  )',
      },
      backgroundPosition: {
        default: null,
        ':hover': 'initial',
        '@supports (color: color-mix(in lab, red, red))': {
          default: null,
          ':hover': 'initial',
          ':is([data-active="true"])': 'initial',
          ':is([data-active="true"]):hover': 'initial',
        },
        ':is([data-active="true"])': 'initial',
        ':is([data-active="true"]):hover': 'initial',
      },
      backgroundSize: {
        default: null,
        ':hover': 'auto',
        '@supports (color: color-mix(in lab, red, red))': {
          default: null,
          ':hover': 'auto',
          ':is([data-active="true"])': 'auto',
          ':is([data-active="true"]):hover': 'auto',
        },
        ':is([data-active="true"])': 'auto',
        ':is([data-active="true"]):hover': 'auto',
      },
      backgroundRepeat: {
        default: null,
        ':hover': 'repeat',
        '@supports (color: color-mix(in lab, red, red))': {
          default: null,
          ':hover': 'repeat',
          ':is([data-active="true"])': 'repeat',
          ':is([data-active="true"]):hover': 'repeat',
        },
        ':is([data-active="true"])': 'repeat',
        ':is([data-active="true"]):hover': 'repeat',
      },
      backgroundOrigin: {
        default: null,
        ':hover': 'padding-box',
        '@supports (color: color-mix(in lab, red, red))': {
          default: null,
          ':hover': 'padding-box',
          ':is([data-active="true"])': 'padding-box',
          ':is([data-active="true"]):hover': 'padding-box',
        },
        ':is([data-active="true"])': 'padding-box',
        ':is([data-active="true"]):hover': 'padding-box',
      },
      backgroundClip: {
        default: null,
        ':hover': 'border-box',
        '@supports (color: color-mix(in lab, red, red))': {
          default: null,
          ':hover': 'border-box',
          ':is([data-active="true"])': 'border-box',
          ':is([data-active="true"]):hover': 'border-box',
        },
        ':is([data-active="true"])': 'border-box',
        ':is([data-active="true"]):hover': 'border-box',
      },
      backgroundAttachment: {
        default: null,
        ':hover': 'scroll',
        '@supports (color: color-mix(in lab, red, red))': {
          default: null,
          ':hover': 'scroll',
          ':is([data-active="true"])': 'scroll',
          ':is([data-active="true"]):hover': 'scroll',
        },
        ':is([data-active="true"])': 'scroll',
        ':is([data-active="true"]):hover': 'scroll',
      },
      boxShadow: {
        default: null,
        '@supports (color: color-mix(in lab, red, red))': {
          default: null,
          ':focus-visible':
            '0 0 0 2px var(--bg),\n    0 0 0 4px var(--primary)',
          ':is([data-active="true"])':
            'inset 0 0 0 1px color-mix(in oklab, var(--primary) 35%, transparent)',
        },
        ':focus-visible': '0 0 0 2px var(--bg),\n    0 0 0 4px var(--primary)',
        ':is([data-active="true"])': 'inset 0 0 0 1px var(--primary)',
      },
      outline: {
        default: null,
        ':focus-visible': 'none',
      },
      '--nav-link-ext-opacity': {
        default: null,
        ':is([data-external="true"]):hover': '1',
      },
      '--nav-link-ext-transform': {
        default: null,
        ':is([data-external="true"]):hover': 'translate(2px, -2px)',
      },
    },
  },
  nav_active_dot: {
    '@layer site': {
      display: 'inline-block',
      width: '4px',
      height: '4px',
      marginRight: '8px',
      borderRadius: '50%',
      backgroundColor: 'var(--primary)',
      verticalAlign: 'middle',
      transform: 'translateY(-1px)',
    },
  },
  nav_link_ext: {
    '@layer site': {
      transition:
        'transform 220ms cubic-bezier(0.2, 0.9, 0.2, 1),\n    opacity 180ms ease',
      opacity: 'var(--nav-link-ext-opacity, 0.55)',
      transform: 'var(--nav-link-ext-transform, none)',
    },
  },
  icon_svg: {
    '@layer site': {
      height: '18px',
      width: '18px',
    },
  },
  icon_btn: {
    '@layer site': {
      display: 'grid',
      width: '36px',
      height: '36px',
      borderRadius: '10px',
      color: {
        default: 'var(--ink-3)',
        ':hover': 'var(--ink)',
        ':focus-visible': 'var(--ink)',
        ':is([aria-expanded="true"])': 'var(--primary)',
        ':is([aria-expanded="true"]):hover': 'var(--primary)',
        ':is([aria-expanded="true"]):focus-visible': 'var(--primary)',
      },
      transition:
        'color 180ms ease,\n    background-color 180ms ease,\n    transform 180ms cubic-bezier(0.2, 0.9, 0.2, 1)',
      placeItems: 'center',
      backgroundColor: {
        default: null,
        ':hover': 'var(--surface-2)',
        '@supports (color: color-mix(in lab, red, red))': {
          default: null,
          ':hover': 'color-mix(in oklab, var(--surface-2) 80%, transparent)',
          ':is([aria-expanded="true"])':
            'color-mix(in oklab, var(--primary) 14%, var(--surface-2))',
          ':is([aria-expanded="true"]):hover':
            'color-mix(in oklab, var(--primary) 14%, var(--surface-2))',
        },
        ':is([aria-expanded="true"])': 'var(--primary)',
        ':is([aria-expanded="true"]):hover': 'var(--primary)',
      },
      backgroundImage: {
        default: null,
        ':hover': 'none',
        '@supports (color: color-mix(in lab, red, red))': {
          default: null,
          ':hover': 'none',
          ':is([aria-expanded="true"])': 'none',
          ':is([aria-expanded="true"]):hover': 'none',
        },
        ':is([aria-expanded="true"])': 'none',
        ':is([aria-expanded="true"]):hover': 'none',
      },
      backgroundPosition: {
        default: null,
        ':hover': 'initial',
        '@supports (color: color-mix(in lab, red, red))': {
          default: null,
          ':hover': 'initial',
          ':is([aria-expanded="true"])': 'initial',
          ':is([aria-expanded="true"]):hover': 'initial',
        },
        ':is([aria-expanded="true"])': 'initial',
        ':is([aria-expanded="true"]):hover': 'initial',
      },
      backgroundSize: {
        default: null,
        ':hover': 'auto',
        '@supports (color: color-mix(in lab, red, red))': {
          default: null,
          ':hover': 'auto',
          ':is([aria-expanded="true"])': 'auto',
          ':is([aria-expanded="true"]):hover': 'auto',
        },
        ':is([aria-expanded="true"])': 'auto',
        ':is([aria-expanded="true"]):hover': 'auto',
      },
      backgroundRepeat: {
        default: null,
        ':hover': 'repeat',
        '@supports (color: color-mix(in lab, red, red))': {
          default: null,
          ':hover': 'repeat',
          ':is([aria-expanded="true"])': 'repeat',
          ':is([aria-expanded="true"]):hover': 'repeat',
        },
        ':is([aria-expanded="true"])': 'repeat',
        ':is([aria-expanded="true"]):hover': 'repeat',
      },
      backgroundOrigin: {
        default: null,
        ':hover': 'padding-box',
        '@supports (color: color-mix(in lab, red, red))': {
          default: null,
          ':hover': 'padding-box',
          ':is([aria-expanded="true"])': 'padding-box',
          ':is([aria-expanded="true"]):hover': 'padding-box',
        },
        ':is([aria-expanded="true"])': 'padding-box',
        ':is([aria-expanded="true"]):hover': 'padding-box',
      },
      backgroundClip: {
        default: null,
        ':hover': 'border-box',
        '@supports (color: color-mix(in lab, red, red))': {
          default: null,
          ':hover': 'border-box',
          ':is([aria-expanded="true"])': 'border-box',
          ':is([aria-expanded="true"]):hover': 'border-box',
        },
        ':is([aria-expanded="true"])': 'border-box',
        ':is([aria-expanded="true"]):hover': 'border-box',
      },
      backgroundAttachment: {
        default: null,
        ':hover': 'scroll',
        '@supports (color: color-mix(in lab, red, red))': {
          default: null,
          ':hover': 'scroll',
          ':is([aria-expanded="true"])': 'scroll',
          ':is([aria-expanded="true"]):hover': 'scroll',
        },
        ':is([aria-expanded="true"])': 'scroll',
        ':is([aria-expanded="true"]):hover': 'scroll',
      },
      transform: {
        default: null,
        ':hover': 'translateY(-1px)',
        ':active': 'translateY(0)',
      },
      outline: {
        default: null,
        ':focus-visible': 'none',
      },
      boxShadow: {
        default: null,
        ':focus-visible': '0 0 0 2px var(--bg),\n    0 0 0 4px var(--primary)',
      },
    },
  },
})

// Resolve locally so the compiler can erase style composition.
export const site_header = stylex.props(styles.site_header).className!
export const site_header_inner = stylex.props(
  styles.site_header_inner,
).className!
export const logo_link = stylex.props(styles.logo_link).className!
export const avatar = stylex.props(styles.avatar).className!
export const logo_ring = stylex.props(styles.logo_ring).className!
export const logo_ring_span = stylex.props(styles.logo_ring_span).className!
export const logo_name = stylex.props(styles.logo_name).className!
export const logo_name_badged = stylex.props(
  styles.logo_name,
  styles.logo_name_badged,
).className!
export const logo_text = stylex.props(styles.logo_text).className!
export const logo_badge = stylex.props(styles.logo_badge).className!
export const header_right = stylex.props(styles.header_right).className!
export const header_icons = stylex.props(styles.header_icons).className!
export const header_sep = stylex.props(styles.header_sep).className!
export const nav_pills = stylex.props(styles.nav_pills).className!
export const nav_link = stylex.props(styles.nav_link).className!
export const nav_active_dot = stylex.props(styles.nav_active_dot).className!
export const nav_link_ext = stylex.props(styles.nav_link_ext).className!
export const icon_svg = stylex.props(styles.icon_svg).className!
export const icon_btn = stylex.props(styles.icon_btn).className!
