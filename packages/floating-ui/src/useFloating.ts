import * as React from 'react';

import { computePositionWithGeometry } from './computePosition';
import {
  getObservationUpdate,
  isViewNotFound,
  nextPositionOrder,
  withMountedUpdate,
  type GeometryUpdate,
} from './nativeObserver';
import type {
  ComputePositionConfig,
  NativeView,
  ReferenceType,
  UseFloatingData,
  UseFloatingOptions,
  UseFloatingReturn,
} from './types';
import { deepEqual } from './utils/deepEqual';
import { roundByDPR } from './utils/roundByDPR';
import { useLatestRef } from './utils/useLatestRef';
import { useLayoutCommit } from './utils/useLayoutCommit';

/**
 * Provides data to position a floating element.
 * @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/react-dom/src/useFloating.ts#L22
 */
export function useFloating<RT extends ReferenceType = ReferenceType>(
  options: UseFloatingOptions<RT> = {},
): UseFloatingReturn<RT> {
  const {
    placement = 'bottom',
    strategy = 'absolute',
    middleware = [],
    platform,
    elements: { reference: externalReference, floating: externalFloating } = {},
    whileElementsMounted,
    open,
  } = options;

  const [data, setData] = React.useState<UseFloatingData>({
    x: 0,
    y: 0,
    strategy,
    placement,
    middlewareData: {},
    isPositioned: false,
  });

  const [latestMiddleware, setLatestMiddleware] = React.useState(middleware);

  if (!deepEqual(latestMiddleware, middleware)) {
    setLatestMiddleware(middleware);
  }

  const [_reference, _setReference] = React.useState<RT | null>(null);
  const [_floating, _setFloating] = React.useState<NativeView | null>(null);
  // RN only: invalidate pending bridge replies on host changes and native detachment.
  const invalidatedAt = React.useRef(0);

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/react-dom/src/useFloating.ts#L52-L57 */
  // Store the host or virtual reference; identical references do not schedule another render.
  const setReference = React.useCallback((node: RT | null) => {
    if (node !== referenceRef.current) {
      referenceRef.current = node;
      _setReference(node);
    }
  }, []);

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/react-dom/src/useFloating.ts#L59-L64 */
  // Store the floating host ref; identical references do not schedule another render.
  const setFloating = React.useCallback((node: NativeView | null) => {
    if (node !== floatingRef.current) {
      floatingRef.current = node;
      _setFloating(node);
    }
  }, []);

  const referenceEl = externalReference || _reference;
  const floatingEl = externalFloating || _floating;

  const referenceRef = React.useRef<RT | null>(null);
  const floatingRef = React.useRef<NativeView | null>(null);
  const dataRef = React.useRef(data);
  // null before the first layout effect, false after its cleanup.
  const isMountedRef = React.useRef<boolean | null>(null);
  const committedPair = React.useRef<{ reference: RT; floating: NativeView } | null>(null);
  const pendingUpdate = React.useRef<{
    reference: RT;
    floating: NativeView;
    config: ComputePositionConfig;
  } | null>(null);

  const hasWhileElementsMounted = whileElementsMounted != null;
  const whileElementsMountedRef = useLatestRef(whileElementsMounted);
  const platformRef = useLatestRef(platform);
  const openRef = useLatestRef(open);
  const waitForLayout = useLayoutCommit();
  // The highest request order accepted so far, regardless of completion order.
  const latestAcceptedOrder = React.useRef(0);
  const latestObservedUpdate = React.useRef(0);

  // RN only: window detachment can invalidate a position before the React ref changes.
  const clearPositioned = React.useCallback(() => {
    if (dataRef.current.isPositioned) {
      dataRef.current = { ...dataRef.current, isPositioned: false };
      setData(dataRef.current);
    }
  }, []);

  // RN uses the same compute-and-publish path with async host reads and request ordering.
  // @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/react-dom/src/useFloating.ts#L80-L113
  const compute = React.useCallback(
    (
      observed?: ReturnType<typeof getObservationUpdate>,
      mountedObservation?: { active: boolean },
      requestedConfig?: ComputePositionConfig,
      mountSignal?: AbortSignal,
    ) => {
      if (observed === null || isMountedRef.current === false) return;
      const reference = referenceRef.current;
      const floating = floatingRef.current;
      if (!reference || !floating) {
        return;
      }

      const config: ComputePositionConfig = requestedConfig ?? {
        placement,
        strategy,
        middleware: latestMiddleware,
        ...(platformRef.current && { platform: platformRef.current }),
      };

      const committed = committedPair.current;
      if (committed?.reference !== reference || committed.floating !== floating) {
        // RN only: child layout effects can set both refs before their state is
        // committed, including on reopen. Wait for the matching bridge host pair.
        if (!observed) pendingUpdate.current = { reference, floating, config };
        return;
      }

      let order = observed?.order ?? nextPositionOrder();
      const source = observed?.source;
      if (source) {
        if (
          !source.active ||
          source.reference !== reference ||
          source.floating !== floating ||
          order <= invalidatedAt.current ||
          order < latestAcceptedOrder.current ||
          order < source.latestAcceptedOrder
        )
          return;
        source.latestAcceptedOrder = order;
      }

      const geometry = observed?.geometry;
      if (geometry?.detached) {
        invalidatedAt.current = order;
        clearPositioned();
        return;
      }

      let retriedMount = false;
      const hasCurrentHosts = () =>
        isMountedRef.current === true &&
        referenceRef.current === reference &&
        floatingRef.current === floating;
      const isInvalidated = () => order <= invalidatedAt.current;
      const isCurrentPair = () =>
        hasCurrentHosts() &&
        !isInvalidated() &&
        (!retriedMount || (!mountSignal?.aborted && order >= latestAcceptedOrder.current));

      // An observation may carry a sample or require an async bridge read.
      // Keep the newer committed result when either update came from an event.
      const canCommit = () =>
        isCurrentPair() &&
        order >= latestObservedUpdate.current &&
        (!observed || order >= latestAcceptedOrder.current);

      const initialGeometryRetry = mountSignal && {
        signal: mountSignal,
        // A newer position only makes this retry redundant while it is valid.
        canRetry: () =>
          hasCurrentHosts() &&
          latestAcceptedOrder.current <= Math.max(order, invalidatedAt.current),
        isInvalidated,
        onRetry: () => {
          retriedMount = true;
          // A missing-view reply invalidates earlier samples, even when the same
          // mounted effect can still read a fresh sample as the host attaches.
          if (isInvalidated()) order = nextPositionOrder();
        },
      };
      computePositionWithGeometry(
        reference,
        floating,
        config,
        geometry,
        { canCommit, waitForLayout },
        initialGeometryRetry,
      ).then(
        (data) => {
          if (!canCommit()) return;
          latestAcceptedOrder.current = Math.max(order, latestAcceptedOrder.current);
          if (observed) latestObservedUpdate.current = order;

          const fullData = {
            ...data,
            // The floating element's position may be recomputed while it's closed
            // but still mounted (such as when transitioning out). To ensure
            // `isPositioned` will be `false` initially on the next open, avoid
            // setting it to `true` when `open === false` (must be specified).
            isPositioned: openRef.current !== false,
          };
          if (!deepEqual(dataRef.current, fullData)) {
            dataRef.current = fullData;
            // RN commits with its own renderer.
            setData(fullData);
          }
        },
        (error: unknown) => {
          if (!canCommit()) return;

          // An attached React ref can temporarily lack a native window during reparenting.
          if (isViewNotFound(error)) {
            // A newer notification can already be computing for this source.
            // Retired sources can also still have a bridge read in flight.
            if (
              !mountSignal?.aborted &&
              source?.active !== false &&
              mountedObservation?.active !== false &&
              order >= latestAcceptedOrder.current &&
              order >= (source?.latestAcceptedOrder ?? 0)
            ) {
              invalidatedAt.current = order;
              clearPositioned();
            }
            return;
          }

          console.error(error);
        },
      );
    },
    [latestMiddleware, placement, strategy, platformRef, openRef, waitForLayout, clearPositioned],
  );

  // Public update entry. Native observers can also pass a snapshot to compute.
  const update = React.useCallback<GeometryUpdate>(
    (geometry) => {
      compute(getObservationUpdate(geometry, update));
    },
    [compute],
  );

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/react-dom/src/useFloating.ts#L115-L128 */
  React.useLayoutEffect(() => {
    if (open === false && dataRef.current.isPositioned) {
      dataRef.current = { ...dataRef.current, isPositioned: false };
      setData((data) => ({ ...data, isPositioned: false }));
    }
  }, [open]);

  // Keep the pending request across Strict Mode's layout-effect replay, but
  // release the captured pair when the hook is actually removed.
  React.useInsertionEffect(
    () => () => {
      pendingUpdate.current = null;
    },
    [],
  );

  React.useLayoutEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // RN only: invalidate bridge replies when the committed pair changes. A ref
  // can briefly clear and reattach to the same host in one React commit.
  React.useLayoutEffect(
    () => () => {
      invalidatedAt.current = nextPositionOrder();
    },
    [referenceEl, floatingEl],
  );

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/react-dom/src/useFloating.ts#L130-L147 */
  React.useLayoutEffect(() => {
    const pending = pendingUpdate.current;
    const requested =
      pending?.reference === referenceEl && pending.floating === floatingEl ? pending : null;
    // An earlier commit can still see the previous elements while its child
    // has already set the refs for the next commit.
    if (
      requested ||
      (pending &&
        (pending.reference !== referenceRef.current || pending.floating !== floatingRef.current))
    ) {
      pendingUpdate.current = null;
    }

    referenceRef.current = referenceEl;
    floatingRef.current = floatingEl;
    committedPair.current =
      referenceEl && floatingEl ? { reference: referenceEl, floating: floatingEl } : null;

    if (!referenceEl || !floatingEl) {
      // A removed host must acquire a fresh position when it mounts again.
      clearPositioned();
      return;
    }

    const install = whileElementsMountedRef.current;
    if (install) {
      // RN notifications can carry data for the subscribed pair. Reject them
      // after a ref changes or the installed updater has been cleaned up.
      const observation = { reference: referenceEl, floating: floatingEl, active: true };
      let installedUpdate = false;
      const updateMounted: GeometryUpdate = (geometry) => {
        if (
          observation.active &&
          referenceRef.current === referenceEl &&
          floatingRef.current === floatingEl
        ) {
          const observed = getObservationUpdate(geometry, updateMounted);
          if (observed === null) return;
          installedUpdate = true;
          compute(observed, observation);
        }
      };
      const cleanup = withMountedUpdate(observation, updateMounted, () =>
        install(referenceEl, floatingEl, updateMounted),
      );
      if (!installedUpdate && requested) {
        compute(undefined, undefined, requested.config);
      }
      return () => {
        observation.active = false;
        cleanup?.();
      };
    }

    const mount = new AbortController();
    compute(undefined, undefined, undefined, mount.signal);
    return () => mount.abort();
  }, [
    referenceEl,
    floatingEl,
    compute,
    whileElementsMountedRef,
    hasWhileElementsMounted,
    clearPositioned,
  ]);

  const refs = React.useMemo(
    () => ({
      reference: referenceRef,
      floating: floatingRef,
      setReference,
      setFloating,
    }),
    [setReference, setFloating],
  );

  const elements = React.useMemo(
    () => ({ reference: referenceEl, floating: floatingEl }),
    [referenceEl, floatingEl],
  );

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/react-dom/src/useFloating.ts#L164-L183 Initial styles and translate branch */
  const floatingStyles = React.useMemo(() => {
    const initialStyles = {
      position: strategy,
      left: 0,
      top: 0,
    };

    if (!elements.floating) {
      return initialStyles;
    }

    // RN uses dp and numeric transform entries.
    // Translations preserve the measured Yoga layout origin across samples.
    const x = roundByDPR(data.x);
    const y = roundByDPR(data.y);

    return {
      ...initialStyles,
      transform: [{ translateX: x }, { translateY: y }],
    };
  }, [strategy, elements.floating, data.x, data.y]);

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/react-dom/src/useFloating.ts#L193-L202 */
  return React.useMemo(
    () => ({
      ...data,
      update,
      refs,
      elements,
      floatingStyles,
    }),
    [data, update, refs, elements, floatingStyles],
  );
}
