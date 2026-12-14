import * as React from 'react';

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/core/src/middleware/size.ts#L116-L129 */
// RN only: enqueue a render alongside ordinary React updates from size.apply.
// This hook’s layout effect does not wait for a transition or suspended subtree.
export function useLayoutCommit() {
  const waiters = React.useRef<((mounted: boolean) => void)[]>([]);
  const [version, scheduleCommit] = React.useReducer((value: number) => value + 1, 0);
  const mounted = React.useRef(false);

  React.useLayoutEffect(() => {
    mounted.current = true;
    const pending = waiters.current;
    return () => {
      mounted.current = false;
      for (const finish of pending.splice(0)) finish(false);
    };
  }, []);

  React.useLayoutEffect(() => {
    for (const finish of waiters.current.splice(0)) finish(true);
  }, [version]);

  return React.useCallback(() => {
    return new Promise<void>((resolve, reject) => {
      const finish = (active: boolean) => {
        if (active) resolve();
        else reject(new Error('The floating hook unmounted before its layout was read'));
      };
      if (!mounted.current) {
        finish(false);
        return;
      }
      waiters.current.push(finish);
      scheduleCommit();
    });
  }, []);
}
