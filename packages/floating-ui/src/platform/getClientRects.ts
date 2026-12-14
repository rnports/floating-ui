import type { Platform } from '@floating-ui/core';

import { isVirtualElement } from '../utils/unwrapElement';

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/platform/getClientRects.ts#L3-L5 */
// RN Text exposes aggregate geometry. Virtual references can supply fragments.
export const getClientRects: NonNullable<Platform['getClientRects']> = (element) =>
  isVirtualElement(element) ? Array.from(element.getClientRects?.() ?? []) : [];
