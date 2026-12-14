import type { Platform, Rect } from '@floating-ui/core';

import type { PositioningSpace } from '../nativeObserver';
import { isVirtualElement } from './unwrapElement';

// RN's positioning space is an axis-aligned affine map to window coordinates.
export function isPositioningSpace(value: unknown): value is PositioningSpace {
  if (!value || typeof value !== 'object' || isVirtualElement(value)) return false;
  const { x, y, scaleX = 1, scaleY = 1 } = value as PositioningSpace;
  return (
    Number.isFinite(x) &&
    Number.isFinite(y) &&
    Number.isFinite(scaleX) &&
    scaleX > 0 &&
    Number.isFinite(scaleY) &&
    scaleY > 0
  );
}

function requirePositioningSpace(value: unknown): PositioningSpace {
  if (isPositioningSpace(value)) return value;
  throw new Error(
    '@rnports/floating-ui expects an offset parent {x, y, scaleX?, scaleY?}. ' +
      'For a different coordinate space, override getElementRects and ' +
      'convertOffsetParentRelativeRectToViewportRelativeRect together and supply the matching overflow scale.',
  );
}

/**
 * The native origin already includes layout and ancestor scroll offsets.
 * @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/utils/getRectRelativeToOffsetParent.ts#L24-L69 Window to layout coordinates
 * @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/platform/convertOffsetParentRelativeRectToViewportRelativeRect.ts#L61-L68 Layout to window coordinates
 */
export async function convertRect(
  platform: Platform,
  rect: Rect,
  offsetParent: unknown,
  toWindow: boolean,
  getScale: NonNullable<Platform['getScale']>,
): Promise<Rect> {
  const { x, y } = requirePositioningSpace(offsetParent);
  const { x: scaleX, y: scaleY } = await (platform.getScale ?? getScale).call(
    platform,
    offsetParent,
  );
  if (
    ![rect.x, rect.y, rect.width, rect.height, scaleX, scaleY].every(Number.isFinite) ||
    scaleX <= 0 ||
    scaleY <= 0
  ) {
    throw new Error('Invalid rectangle or positioning space');
  }

  if (toWindow) {
    return {
      width: rect.width * scaleX,
      height: rect.height * scaleY,
      x: rect.x * scaleX + x,
      y: rect.y * scaleY + y,
    };
  }

  return {
    x: (rect.x - x) / scaleX,
    y: (rect.y - y) / scaleY,
    width: rect.width / scaleX,
    height: rect.height / scaleY,
  };
}
