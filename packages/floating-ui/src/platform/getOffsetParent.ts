import type { Platform } from '@floating-ui/core';

import type { NativeView } from '../types';
import type { GeometryReader } from '../utils/createGeometryReader';
import { getArrowOffsetParent } from '../utils/getArrowOffsetParent';

/**
 * @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/core/src/detectOverflow.ts#L85-L98 Floating host positioning space and scale
 * @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/core/src/middleware/arrow.ts#L64-L70 Arrow host padding box
 */
export function createGetOffsetParent(
  geometry: GeometryReader,
  floating: NativeView,
  arrowOffsetParents: WeakSet<object>,
): NonNullable<Platform['getOffsetParent']> {
  return async function getOffsetParent(element) {
    // The snapshot captures the floating view's committed Yoga placement.
    if (element === floating) return geometry.read('origin');
    // Core's arrow reads the parent's padding box via clientWidth/clientHeight.
    const offsetParent = getArrowOffsetParent(element);
    if (offsetParent) arrowOffsetParents.add(offsetParent);
    return offsetParent;
  };
}
