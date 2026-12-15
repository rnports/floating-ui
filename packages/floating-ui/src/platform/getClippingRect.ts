import { rectToClientRect, type Platform, type Rect } from '@floating-ui/core';
import { max, min } from '@floating-ui/utils';

import type { NativeView } from '../types';
import type { GeometryReader } from '../utils/createGeometryReader';

// RN boundaries are rectangles in window coordinates.
function isRect(value: unknown): value is Rect {
  if (!value || typeof value !== 'object') return false;
  const { x, y, width, height } = value as Rect;
  return [x, y, width, height].every(Number.isFinite) && width >= 0 && height >= 0;
}

/**
 * RN supplies the viewport and clipping ancestors as window-coordinate rects.
 * Explicit boundary rects override the native ancestors.
 * @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/platform/getClippingRect.ts#L157-L163 Boundary selection
 * @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/platform/getClippingRect.ts#L165-L192 Edge intersection
 */
export function createGetClippingRect({
  geometry,
  referenceEl,
  windowElement,
}: {
  geometry: GeometryReader;
  referenceEl: NativeView | undefined;
  windowElement: object;
}): Platform['getClippingRect'] {
  return async function getClippingRect({
    element,
    boundary = 'clippingAncestors',
    rootBoundary = 'viewport',
  }) {
    const useClippingAncestors = boundary === 'clippingAncestors';
    const isWindowElement = element === windowElement;
    const useViewport = rootBoundary === 'viewport' || rootBoundary === 'layoutViewport';
    const explicit: unknown[] = useClippingAncestors
      ? []
      : Array.isArray(boundary)
        ? boundary
        : [boundary];
    if (!explicit.every(isRect) || (!useViewport && !isRect(rootBoundary))) {
      throw new Error('@rnports/floating-ui clipping boundaries must be window-coordinate rects');
    }
    const kind = referenceEl && element === referenceEl ? 'reference' : 'floating';
    const elementClippingAncestors =
      useClippingAncestors && !isWindowElement
        ? await geometry.readClippingAncestors(kind)
        : explicit;
    const root = useViewport ? await geometry.readViewport(kind, rootBoundary) : rootBoundary;
    const clippingAncestors = [...elementClippingAncestors, root];

    const firstRect = rectToClientRect(clippingAncestors[0]);
    let top = firstRect.top;
    let right = firstRect.right;
    let bottom = firstRect.bottom;
    let left = firstRect.left;

    for (let i = 1; i < clippingAncestors.length; i++) {
      const rect = rectToClientRect(clippingAncestors[i]);
      top = max(rect.top, top);
      right = min(rect.right, right);
      bottom = min(rect.bottom, bottom);
      left = max(rect.left, left);
    }

    return {
      width: right - left,
      height: bottom - top,
      x: left,
      y: top,
    };
  };
}
