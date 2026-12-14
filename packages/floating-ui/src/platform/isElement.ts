import type { NativeView } from '../types';
import { isPositioningSpace } from '../utils/convertRect';

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/platform/isElement.ts#L1 */
// Recognize the sampled hosts, positioning-space token, and arrow offset parents.
export function createIsElement(
  referenceEl: NativeView | undefined,
  floating: NativeView,
  arrowOffsetParents: WeakSet<object>,
) {
  return function isElement(element: unknown) {
    return (
      element != null &&
      (element === referenceEl ||
        element === floating ||
        isPositioningSpace(element) ||
        arrowOffsetParents.has(element as object))
    );
  };
}
