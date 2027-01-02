import {stylexRules} from '@yceffort/shared/scripts/stylex'
import type {NextConfig} from 'next'

const nextConfig: NextConfig = {
  reactStrictMode: true,
  turbopack: {rules: stylexRules},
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
    ]
  },
}

export default nextConfig
