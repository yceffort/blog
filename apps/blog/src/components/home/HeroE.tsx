import * as heroStyles from '@/components/home/hero.styles'

export default function Hero() {
  return (
    <section className={`home-hero ${heroStyles.home_hero}`}>
      <h1 className={`hero-title ${heroStyles.hero_title}`}>
        GRIND. LEARN, REPEAT.
      </h1>
      <p className={heroStyles.element_p}>
        {'A blog by '}
        <b
          style={{
            color: 'var(--ink)',
          }}
        >
          yceffort
        </b>
        {
          ', a frontend engineer taking software apart to see how it works: framework internals, performance, and lessons from production.'
        }
      </p>
    </section>
  )
}
