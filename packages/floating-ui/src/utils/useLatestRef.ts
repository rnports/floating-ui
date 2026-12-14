import { useInsertionEffect, useRef } from 'react';

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/react-dom/src/utils/useLatestRef.ts#L4-L10 */
// RN only: publish committed options before a child's layout effect can request geometry.
export function useLatestRef<T>(value: T) {
  const ref = useRef(value);
  useInsertionEffect(() => {
    ref.current = value;
  });
  return ref;
}
