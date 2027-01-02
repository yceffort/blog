import {fileURLToPath} from 'node:url'

import {stylexPostcss} from '@yceffort/shared/scripts/stylex'

export default {
  plugins: {
    [fileURLToPath(new URL('./scripts/postcss-imports.cjs', import.meta.url))]:
      {},
    '@stylexswc/postcss-plugin': stylexPostcss,
    [fileURLToPath(new URL('./scripts/postcss-optimize.cjs', import.meta.url))]:
      {},
  },
}
