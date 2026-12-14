import type { Platform } from '@floating-ui/core';

import { convertRect } from '../utils/convertRect';
import type { GeometryReader } from '../utils/createGeometryReader';
import { getBoundingClientRect } from '../utils/getBoundingClientRect';
import { getScale } from './getScale';

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/platform/getElementRects.ts#L5-L26 */
// Reuse measured dimensions while preserving custom platform overrides.
export function createGetElementRects({
  geometry,
  getDimensions,
  getOffsetParent,
}: {
  geometry: GeometryReader;
  getDimensions: Platform['getDimensions'];
  getOffsetParent: NonNullable<Platform['getOffsetParent']>;
}): Platform['getElementRects'] {
  return async function getElementRects(this: Platform, { reference, floating }) {
    // The default dimensions are already part of this snapshot. An explicit
    // getDimensions call by middleware samples again after layout.
    const floatingDimensions =
      this.getDimensions === getDimensions
        ? await geometry.requireGeometry('floating')
        : await this.getDimensions(floating);
    const offsetParent = await (this.getOffsetParent ?? getOffsetParent).call(this, floating);
    return {
      reference: await convertRect(
        this,
        await getBoundingClientRect(reference, geometry),
        offsetParent,
        false,
        getScale,
      ),
      floating: {
        x: 0,
        y: 0,
        width: floatingDimensions.width,
        height: floatingDimensions.height,
      },
    };
  };
}
