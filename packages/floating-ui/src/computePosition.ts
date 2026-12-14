import { computePosition as computePositionCore } from '@floating-ui/core';

import {
  isViewNotFound,
  measureNativeClipping,
  measureNativeDimensions,
  measureNativeElementDimensions,
  measureNativeGeometry,
  type GeometrySnapshot,
  type NativeGeometry,
} from './nativeObserver';
import { assertCurrentRequest, createPlatform, type LayoutCommit } from './platform';
import type { ComputePositionConfig, FloatingElement, Middleware, ReferenceElement } from './types';

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/index.ts#L15-L34 */
export function computePosition(
  reference: ReferenceElement,
  floating: FloatingElement,
  options?: Partial<ComputePositionConfig>,
) {
  return computePositionWithGeometry(reference, floating, options);
}

type InitialGeometryRetry = {
  signal: AbortSignal;
  canRetry: () => boolean;
  onRetry: () => void;
  isInvalidated: () => boolean;
};
const attachmentRetryLimit = 3;
const attachmentRetryDelay = 32;

// RN adapts the one-shot mount update in React DOM. Fabric can commit refs
// before attaching native hosts, so retry the geometry read within this mount.
// @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/react-dom/src/useFloating.ts#L134-L140
async function readInitialGeometry(
  read: () => Promise<NativeGeometry>,
  { signal, canRetry, onRetry, isInvalidated }: InitialGeometryRetry,
) {
  for (let retries = 0; ; retries++) {
    let error: unknown;
    try {
      const geometry = await read();
      if (!isInvalidated()) return geometry;
      error = new Error('The initial floating geometry was invalidated');
    } catch (cause) {
      if (!isViewNotFound(cause)) throw cause;
      error = cause;
    }
    if (retries === attachmentRetryLimit || signal.aborted || !canRetry()) throw error;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(finish, attachmentRetryDelay);
      function finish() {
        clearTimeout(timer);
        signal.removeEventListener('abort', finish);
        resolve();
      }
      signal.addEventListener('abort', finish);
    });
    if (signal.aborted || !canRetry()) throw error;
    onRetry();
  }
}

// RN only: the hook may seed this computation with optional event geometry.
export async function computePositionWithGeometry(
  reference: ReferenceElement,
  floating: FloatingElement,
  options?: Partial<ComputePositionConfig>,
  geometry?: GeometrySnapshot,
  layout?: LayoutCommit,
  initialGeometryRetry?: InitialGeometryRetry,
) {
  const readGeometry = () => measureNativeGeometry(reference, floating);
  const platform = createPlatform({
    reference,
    floating,
    geometry,
    // Core awaits isRTL before reading rects and can request them again on reset.
    // @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/core/src/computePosition.ts#L32-L37
    // @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/core/src/computePosition.ts#L78-L96
    refreshGeometry: () => {
      assertCurrentRequest(layout);
      const retry = initialGeometryRetry;
      initialGeometryRetry = undefined;
      return retry ? readInitialGeometry(readGeometry, retry) : readGeometry();
    },
    measureDimensions: (element) => {
      // Core rereads dimensions after size.apply resolves, even if the hook
      // stopped waiting for a layout commit because its host pair was invalidated.
      // @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/core/src/middleware/size.ts#L116-L124
      assertCurrentRequest(layout);
      return measureNativeDimensions(reference, floating, element);
    },
    measureAuxiliaryDimensions: (view) => {
      // Async middleware can resume after the observed pair has been replaced.
      assertCurrentRequest(layout);
      return measureNativeElementDimensions(view);
    },
    layout,
    // Middleware can request clipping after its own async work has resumed.
    getClippingGeometry: (element, ancestors) => {
      assertCurrentRequest(layout);
      return measureNativeClipping(reference, floating, element, ancestors);
    },
    platform: options?.platform,
  });
  // Core awaits geometry and can reenter middleware after a reset. The hook
  // checks request validity at the same boundary where Core invokes fn.
  // @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/core/src/computePosition.ts#L35-L68
  const middleware = layout
    ? options?.middleware?.map((entry) => {
        if (!entry) return entry;
        const { fn } = entry;
        return {
          ...entry,
          fn(state: Parameters<Middleware['fn']>[0]) {
            assertCurrentRequest(layout);
            return fn(state);
          },
        };
      })
    : options?.middleware;
  return computePositionCore(reference, floating, { ...options, middleware, platform });
}
