import type { NativeView, ReferenceType, VirtualElement } from '../types';

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/utils/unwrapElement.ts#L4-L6 */
export function isVirtualElement(element: unknown): element is VirtualElement {
  // RN host refs can also expose getBoundingClientRect. Only host refs provide measure.
  return (
    !!element &&
    typeof element === 'object' &&
    'getBoundingClientRect' in element &&
    typeof element.getBoundingClientRect === 'function' &&
    !('measure' in element && typeof element.measure === 'function')
  );
}

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/utils/unwrapElement.ts#L4 */
// Use the native context view for virtual anchors; otherwise use the host ref itself.
export function unwrapElement(element: ReferenceType): NativeView | undefined {
  return isVirtualElement(element) ? element.contextElement : element;
}
