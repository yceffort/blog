import {existsSync, readFileSync, watch} from 'node:fs'
import {utimes} from 'node:fs/promises'
import {dirname, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

import {stylexRules} from '@yceffort/shared/scripts/stylex'
import frontMatter from 'front-matter'
import {sync as globSync} from 'glob'
import type {NextConfig} from 'next'

const blogRoot = dirname(fileURLToPath(import.meta.url))
const postsDir = resolve(blogRoot, 'posts')
const postsModule = resolve(blogRoot, 'src/utils/Post.ts')

const globalWithPostWatcher = globalThis as typeof globalThis & {
  __blogPostWatcher?: ReturnType<typeof watch>
}

let postRefreshTimer: ReturnType<typeof setTimeout> | undefined

function isPostFile(filename: Buffer | string | null): boolean {
  return /\.mdx?$/.test(filename?.toString() ?? '')
}

function refreshPostModule() {
  clearTimeout(postRefreshTimer)
  postRefreshTimer = setTimeout(async () => {
    try {
      const now = new Date()
      await utimes(postsModule, now, now)
    } catch {
      // Keep Next dev running even if the filesystem notification fails.
    }
  }, 80)
}

function watchPostsInDevelopment() {
  if (globalWithPostWatcher.__blogPostWatcher || !existsSync(postsDir)) {
    return
  }

  globalWithPostWatcher.__blogPostWatcher = watch(
    postsDir,
    {recursive: true},
    (_event, filename) => {
      if (isPostFile(filename)) {
        refreshPostModule()
      }
    },
  )
}

if (process.env.NODE_ENV === 'development') {
  watchPostsInDevelopment()
}

// proxy가 없는 글 URL을 404로 보내는 데 쓰는 공개 글 목록. getAllPosts와 같은 규칙으로 빌드마다 만든다.
// 번역 글은 `2026/09/slug.en`처럼 `.en`이 붙는다
function getPublishedPostSlugs(): string[] {
  return globSync('**/*.md*', {cwd: postsDir})
    .filter(
      (file) =>
        frontMatter<{published?: boolean}>(
          readFileSync(resolve(postsDir, file), 'utf8'),
        ).attributes.published,
    )
    .map((file) => file.replace(/\.mdx?$/, ''))
}

const config: NextConfig = {
  // Local bundle analysis gets its own build and browser source maps.
  ...(process.env.COLDPATH === '1'
    ? {distDir: '.next/coldpath', productionBrowserSourceMaps: true}
    : {}),
  reactStrictMode: true,
  turbopack: {rules: stylexRules},
  cacheComponents: true,
  partialPrefetching: false,
  env: {
    PUBLISHED_POSTS: JSON.stringify(getPublishedPostSlugs()),
  },
  images: {
    formats: ['image/avif', 'image/webp'],
    localPatterns: [
      // 코드 생성 썸네일은 쿼리 스트링(v, slug, dpl)을 허용해야 한다
      {pathname: '/api/og/art'},
      // 생성 썸네일은 파일 수정 시각(v)을 쿼리로 붙여 캐시를 깬다
      {pathname: '/thumbnails/**'},
      {pathname: '/**', search: ''},
    ],
  },
  // @yceffort/markdown-rs 는 import.meta.url 기준으로 wasm 을 읽으므로 번들에 넣지 않는다.
  serverExternalPackages: ['@yceffort/markdown-rs'],
  outputFileTracingIncludes: {
    '/*': [
      './posts/**/*',
      './public/charts/**/*.json',
      '../../packages/markdown-rs/pkg/**/*',
      '../../packages/shared/src/og/fonts/*.otf',
    ],
  },
  async headers() {
    return [
      {
        source: '/sw.js',
        headers: [
          {key: 'Service-Worker-Allowed', value: '/'},
          {key: 'Cache-Control', value: 'no-cache'},
        ],
      },
    ]
  },
  async rewrites() {
    return [
      {source: '/llms.txt', destination: '/api/llms'},
      {source: '/llms-full.txt', destination: '/api/llms-full'},
      {source: '/en/llms-full.txt', destination: '/api/llms-full/en'},
      {
        source: '/en/:year(\\d{4})/:slug*.md',
        destination: '/api/posts-raw/en/:year/:slug*',
      },
      {
        source: '/:year(\\d{4})/:slug*.md',
        destination: '/api/posts-raw/:year/:slug*',
      },
    ]
  },
  async redirects() {
    return [
      {
        source: '/index',
        destination: '/',
        permanent: true,
      },
      {
        source: '/ko',
        destination: '/',
        permanent: true,
      },
      {
        source: '/ko/:path*',
        destination: '/:path*',
        permanent: true,
      },
      {
        source: '/generate-screenshot',
        destination: '/2020/12/generate-serverless-thumbnail',
        permanent: true,
      },
      // 《남은 판단은 누가 배우는가》 6장 각주에 실린 초안 주소
      {
        source: '/2026/08/one-web-on-multiple-webviews',
        destination: '/2026/09/one-web-on-multiple-webviews',
        permanent: true,
      },
      {
        source: '/',
        has: [{type: 'query', key: 'page', value: '(?<no>\\d+)'}],
        destination: '/pages/:no',
        permanent: true,
      },
      // 이전 태그 상세 주소는 목록으로 보낸다
      ...['/tags/:path+', '/tag/:path*', '/category/:path*', '/categories'].map(
        (source) => ({
          source,
          destination: '/pages/1',
          permanent: true,
        }),
      ),
      {
        source: '/en/tags/:path+',
        destination: '/en/pages/1',
        permanent: true,
      },
    ]
  },
}

export default config
