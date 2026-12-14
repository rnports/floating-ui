import type { Platform } from '@floating-ui/core';

import { isPositioningSpace } from '../utils/convertRect';

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/platform/getScale.ts#L9 */
// Each sampled or custom origin carries its own scale, in place of CSS dimensions.
export const getScale: NonNullable<Platform['getScale']> = (offsetParent: unknown) => {
  const space = isPositioningSpace(offsetParent) ? offsetParent : undefined;
  return { x: space?.scaleX ?? 1, y: space?.scaleY ?? 1 };
};
