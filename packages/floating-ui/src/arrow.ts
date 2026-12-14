import { arrow as arrowCore } from '@floating-ui/core';
import type * as React from 'react';

import { AuxiliaryHostNotFoundError } from './platform/getDimensions';
import type { ArrowOptions, Derivable, Middleware } from './types';

export type { ArrowOptions } from './types';

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/react-dom/src/arrow.ts#L28-L30 */
function isRef(value: unknown): value is React.RefObject<unknown> {
  return {}.hasOwnProperty.call(value, 'current');
}

/**
 * Provides data to position an inner element of the floating element so that it
 * appears centered to the reference element.
 * This wraps the core `arrow` middleware to allow React refs as the element.
 * The platform supplies layout dimensions for an RN arrow host or host ref.
 * @see https://floating-ui.com/docs/arrow
 * @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/react-dom/src/arrow.ts#L25-L54
 */
export const arrow = (options: ArrowOptions | Derivable<ArrowOptions>): Middleware => {
  return {
    name: 'arrow',
    options,
    async fn(state) {
      const { element, padding } = typeof options === 'function' ? options(state) : options;
      const host = element && isRef(element) ? element.current : element;
      if (host == null) return {};

      try {
        return await arrowCore({ element: host, padding }).fn(state);
      } catch (error) {
        // RN only: an auxiliary host can leave the native window before its
        // ref clears. The hook can still publish the position of its pair.
        if (error instanceof AuxiliaryHostNotFoundError) return {};
        throw error;
      }
    },
  };
};
