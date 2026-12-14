import type { Rect } from '@floating-ui/core';

import type { GeometryReader } from './createGeometryReader';
import { isVirtualElement } from './unwrapElement';

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/utils/getBoundingClientRect.ts#L16 */
// Use the sampled RN host rect or evaluate the JS virtual reference, as the DOM adapter does.
export async function getBoundingClientRect(
  element: unknown,
  geometry: GeometryReader,
): Promise<Rect> {
  if (isVirtualElement(element)) {
    geometry.assertCurrentRequest?.();
    return element.getBoundingClientRect();
  }
  return geometry.requireGeometry('reference');
}
