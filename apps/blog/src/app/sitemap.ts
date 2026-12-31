import type {MetadataRoute} from 'next'

import {getAllPosts} from '@/utils/Post'
import {toInstant} from '@/utils/postDate'
import {getAllSeries} from '@/utils/Series'

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [posts, enPosts, series, enSeries] = await Promise.all([
    getAllPosts(),
    getAllPosts('en'),
    getAllSeries(),
    getAllSeries('en'),
  ])

  const enSlugs = new Set(enPosts.map((p) => p.fields.slug))

  return [
    {
      url: 'https://yceffort.kr',
      lastModified: new Date(),
    },
    ...['about', 'resume', 'tags'].flatMap((page) =>
      ['', '/en'].map((prefix) => ({
        url: `https://yceffort.kr${prefix}/${page}`,
        lastModified: new Date(),
        alternates: {
          languages: {
            ko: `https://yceffort.kr/${page}`,
            en: `https://yceffort.kr/en/${page}`,
          },
        },
      })),
    ),
    {
      url: 'https://yceffort.kr/archive',
      lastModified: new Date(),
    },
    ...posts.map((post) => ({
      url: `https://yceffort.kr/${post.fields.slug}`,
      lastModified: toInstant(
        post.frontMatter.updated ?? post.frontMatter.date,
      ),
      ...(enSlugs.has(post.fields.slug) && {
        alternates: {
          languages: {
            ko: `https://yceffort.kr/${post.fields.slug}`,
            en: `https://yceffort.kr/en/${post.fields.slug}`,
          },
        },
      }),
    })),
    ...enPosts.map((post) => ({
      url: `https://yceffort.kr/en/${post.fields.slug}`,
      lastModified: toInstant(
        post.frontMatter.updated ?? post.frontMatter.date,
      ),
      alternates: {
        languages: {
          ko: `https://yceffort.kr/${post.fields.slug}`,
          en: `https://yceffort.kr/en/${post.fields.slug}`,
        },
      },
    })),
    {
      url: 'https://yceffort.kr/series',
      lastModified: new Date(),
    },
    ...series.map((s) => ({
      url: `https://yceffort.kr/series/${s.slug}`,
      lastModified: new Date(),
    })),
    {
      url: 'https://yceffort.kr/en/series',
      lastModified: new Date(),
    },
    ...enSeries.map((s) => ({
      url: `https://yceffort.kr/en/series/${s.slug}`,
      lastModified: new Date(),
    })),
  ]
}
