import type { ArrowOptions, useFloating } from '@rnports/floating-ui';
import type { RefCallback, RefObject } from 'react';
import type { ViewInstance, ViewStyle } from 'react-native';

type Floating = ReturnType<typeof useFloating>;

// React Native Web forwards View refs as DOM elements and accepts the DOM
// positioning styles. RN's component declarations describe native views.
export function hostRef(ref: Floating['refs']['setReference'] | Floating['refs']['setFloating']) {
  return ref as unknown as RefCallback<ViewInstance>;
}

export function hostStyle(style: Floating['floatingStyles']) {
  return style as ViewStyle;
}

export function arrowElement(ref: RefObject<ViewInstance | null>) {
  return ref as unknown as ArrowOptions['element'];
}
