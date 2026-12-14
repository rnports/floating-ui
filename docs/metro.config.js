import path from 'node:path';

import { getDefaultConfig } from 'expo/metro-config';

const config = getDefaultConfig(import.meta.dirname);
const libraryRoot = path.resolve(import.meta.dirname, '../packages/floating-ui');

// Use workspace source so demos pick up library edits without a build step.
config.resolver.resolveRequest = (context, moduleName, platform) =>
  context.resolveRequest(
    context,
    moduleName === '@rnports/floating-ui'
      ? path.join(libraryRoot, 'src/index')
      : moduleName,
    platform,
  );

export default config;
