import type { Metadata } from 'expo-router/server';

export const github = 'https://github.com/rnports/floating-ui';

export const sitePaths = { docs: '/', demos: '/demos', keyboard: '/keyboard' } as const;
export type Page = keyof typeof sitePaths;

export function siteMetadata(page: Page): Metadata {
  if (page === 'keyboard') {
    return {
      title: 'Keyboard | @rnports/floating-ui',
      description: 'Open the on-screen keyboard to see how the popover moves out of its way.',
    };
  }
  return page === 'docs'
    ? {
        title: 'Floating UI for React Native | @rnports/floating-ui',
        description:
          'Installation, API reference, and interactive demos for positioning floating elements in React Native.',
      }
    : {
        title: 'Interactive Demos | @rnports/floating-ui',
        description:
          'Pick a placement or scroll a demo to see how popovers follow their anchors and stay within bounds.',
      };
}
