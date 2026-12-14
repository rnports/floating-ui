import { defineConfig } from 'tsdown';

export default defineConfig({
  entry: {
    'index.web': './src/index.web.ts',
    index: './src/index.ts',
  },
  format: 'esm',
  platform: 'neutral',
  dts: true,
  deps: {
    neverBundle: true,
  },
});
