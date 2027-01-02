const rsOptions = {
  dev: false,
  runtimeInjection: false,
  treeshakeCompensation: true,
  unstable_moduleResolution: {type: 'commonJS'},
  styleResolution: 'application-order',
}

export const stylexRules = {
  '*.{js,jsx,ts,tsx}': {
    condition: {content: /@stylexjs\/stylex/},
    loaders: [
      {loader: '@stylexswc/turbopack-plugin/loader', options: {rsOptions}},
    ],
  },
}

export const stylexPostcss = {
  include: [
    'src/**/*.{js,jsx,ts,tsx}',
    '../../packages/shared/src/**/*.{js,jsx,ts,tsx}',
  ],
  rsOptions,
  // Preserve the layer order declared in browser.css.
  useCSSLayers: false,
}
