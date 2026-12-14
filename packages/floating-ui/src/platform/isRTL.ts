import type { GeometryReader } from '../utils/createGeometryReader';

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/platform/isRTL.ts#L3 */
// Read the native floating view's effective direction in place of getComputedStyle(element).direction.
export function createIsRTL(geometry: GeometryReader) {
  return async function isRTL() {
    return (await geometry.read('isRTL')) ?? false;
  };
}
