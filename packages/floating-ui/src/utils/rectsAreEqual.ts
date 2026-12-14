/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/utils/rectsAreEqual.ts#L1-L7 */
import type {ClientRectObject} from '@floating-ui/core';

export function rectsAreEqual(a: ClientRectObject, b: ClientRectObject) {
  return (
    a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height
  );
}
