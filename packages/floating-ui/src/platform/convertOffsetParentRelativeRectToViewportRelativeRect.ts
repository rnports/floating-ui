import type { Platform } from '@floating-ui/core';

import { convertRect } from '../utils/convertRect';
import { getScale } from './getScale';

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/platform/convertOffsetParentRelativeRectToViewportRelativeRect.ts#L61-L68 */
// The sampled origin and scale already account for ancestor scroll and layout offsets.
export const convertOffsetParentRelativeRectToViewportRelativeRect: NonNullable<
  Platform['convertOffsetParentRelativeRectToViewportRelativeRect']
> = function (this: Platform, { rect, offsetParent }) {
  return convertRect(this, rect, offsetParent, true, getScale);
};
