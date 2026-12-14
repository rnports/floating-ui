import { createRequire } from 'node:module';

const requireFromDocs = createRequire(new URL('./docs/package.json', import.meta.url));

export default {
  preset: 'jest-expo',
  // Use Reanimated’s JavaScript resolver for the demo’s Animated.View in Jest.
  resolver: 'react-native-reanimated/jest/resolver',
  rootDir: '.',
  testMatch: ['<rootDir>/test/**/*.test.ts?(x)'],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/docs/src/$1',
    '^@rnports/floating-ui$': '<rootDir>/packages/floating-ui/src/index.ts',
    '^expo-router$': requireFromDocs.resolve('expo-router'),
    '^expo-status-bar$': requireFromDocs.resolve('expo-status-bar'),
    '^react-native-teleport$': requireFromDocs.resolve('react-native-teleport'),
    '^react-native-teleport/jest$': requireFromDocs.resolve('react-native-teleport/jest'),
  },
  collectCoverageFrom: [
    '<rootDir>/packages/floating-ui/src/autoUpdate.ts',
    '<rootDir>/packages/floating-ui/src/nativeObserver.ts',
    '<rootDir>/packages/floating-ui/src/platform.ts',
    '<rootDir>/packages/floating-ui/src/platform/*.ts',
    '<rootDir>/packages/floating-ui/src/utils/{convertRect,createGeometryReader,getBoundingClientRect}.ts',
    '<rootDir>/packages/floating-ui/src/useFloating.ts',
  ],
  coverageDirectory: '<rootDir>/coverage',
  coverageProvider: 'v8',
  coverageReporters: ['text', 'json-summary'],
  watchman: false,
};
