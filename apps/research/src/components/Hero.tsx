import * as heroStyles from '@/components/hero.styles'

export default function Hero() {
  return (
    <section className={`home-hero ${heroStyles.home_hero}`}>
      <h1 className={`hero-title ${heroStyles.hero_title}`}>
        SLOW. DEEP, SHARE.
      </h1>
      <p className={heroStyles.hero_sub_p}>
        Slides and long-form research notes by{' '}
        <b style={{color: 'var(--ink)'}}>yceffort</b>: deep dives into the
        frontend stack, presented one slide at a time.
      </p>
    </section>
  )
}
