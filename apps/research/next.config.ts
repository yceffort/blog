import type {NextConfig} from 'next'

const nextConfig: NextConfig = {
  reactStrictMode: true,
  cacheComponents: true,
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
      // public/decks 아래 HTML 덱. 목록과 marp 뷰어를 거치지 않고 주소로만 연다
      {source: '/decks/:slug', destination: '/decks/:slug/index.html'},
    ]
  },
}

export default nextConfig
