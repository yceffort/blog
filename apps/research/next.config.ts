import {stylexRules} from '@yceffort/shared/scripts/stylex'
import type {NextConfig} from 'next'

const nextConfig: NextConfig = {
  reactStrictMode: true,
  turbopack: {rules: stylexRules},
  cacheComponents: true,
  partialPrefetching: false,
  outputFileTracingIncludes: {
    '/api/og': ['../../packages/shared/src/og/fonts/*.otf'],
    '/og/home.png': ['../../packages/shared/src/og/fonts/*.otf'],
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
      {
        source: '/offline-:file(runtime.json|shell.html)',
        headers: [{key: 'Cache-Control', value: 'no-store'}],
      },
    ]
  },
  async rewrites() {
    return [
      {source: '/slides/:slug.md', destination: '/api/slides/:slug/raw'},
      {source: '/llms.txt', destination: '/api/llms'},
      {source: '/llms-full.txt', destination: '/api/llms-full'},
      // public/lab 아래 정적 데모를 디렉터리 경로로도 연다
      {source: '/lab/:dir', destination: '/lab/:dir/index.html'},
      // public/decks의 기존 정적 파일을 우선하고 새 덱은 공통 뷰어에서 연다.
      {source: '/decks/:slug', destination: '/decks/:slug/index.html'},
      {source: '/decks/:slug', destination: '/slides/:slug'},
      {source: '/decks/:slug/index.html', destination: '/slides/:slug'},
      {
        source: '/decks/:slug/presenter',
        destination: '/slides/:slug/presenter',
      },
    ]
  },
}

export default nextConfig
