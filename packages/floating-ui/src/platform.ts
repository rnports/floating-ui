import { detectOverflow, type Dimensions, type Platform } from '@floating-ui/core';

import {
  measureNativeElementDimensions,
  type ElementKind,
  type GeometrySnapshot,
  type NativeClipping,
  type NativeGeometry,
} from './nativeObserver';
import { convertOffsetParentRelativeRectToViewportRelativeRect } from './platform/convertOffsetParentRelativeRectToViewportRelativeRect';
import { getClientRects } from './platform/getClientRects';
import { createGetClippingRect } from './platform/getClippingRect';
import { createGetDimensions } from './platform/getDimensions';
import { createGetDocumentElement } from './platform/getDocumentElement';
import { createGetElementRects } from './platform/getElementRects';
import { createGetOffsetParent } from './platform/getOffsetParent';
import { getScale } from './platform/getScale';
import { createIsElement } from './platform/isElement';
import { createIsRTL } from './platform/isRTL';
import type { NativeView, ReferenceType } from './types';
import { createGeometryReader } from './utils/createGeometryReader';
import { unwrapElement } from './utils/unwrapElement';

export const layoutCommit = Symbol('layoutCommit');
export type LayoutCommit = {
  canCommit: () => boolean;
  waitForLayout?: (() => Promise<void>) | undefined;
};
export type PositioningPlatform = Platform & { [layoutCommit]?: LayoutCommit | undefined };

// The hook supplies the validity check for its own requests. Standalone
// computePosition has no React lifetime or observation order to check.
export function assertCurrentRequest(layout?: LayoutCommit) {
  if (layout && !layout.canCommit())
    throw new Error('The floating position request is no longer current');
}

// Core and the RN adapter can call another platform method after an await.
// Guard callback entry without changing its return type or its receiver.
// @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/core/src/detectOverflow.ts#L67-L98
function guardPlatformOverrides(
  platform: Partial<Platform>,
  layout: LayoutCommit,
  getDimensions: Platform['getDimensions'] | undefined,
): Partial<Platform> {
  // Keep enumerable metadata and the hook's existing support for prototype dimensions.
  const overrides: Partial<Platform> & Record<string, unknown> = { ...platform };
  if (getDimensions) overrides.getDimensions = getDimensions;
  for (const [key, method] of Object.entries(overrides)) {
    if (typeof method !== 'function' || key === 'getElementRects') continue;
    overrides[key] = function (this: Platform, ...args: unknown[]) {
      assertCurrentRequest(layout);
      return Reflect.apply(method, this, args);
    };
  }
  return overrides;
}

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/index.ts#L18-L33 */
// Each computation has its own geometry snapshot and query cache.
export function createPlatform({
  geometry: initialGeometry,
  reference,
  floating,
  getClippingGeometry,
  measureDimensions,
  measureAuxiliaryDimensions = measureNativeElementDimensions,
  refreshGeometry,
  platform,
  layout,
}: {
  reference: ReferenceType;
  floating: NativeView;
  geometry?: GeometrySnapshot | undefined;
  getClippingGeometry: (element: ElementKind, ancestors: boolean) => Promise<NativeClipping>;
  measureDimensions: (element: ElementKind) => Promise<Dimensions>;
  measureAuxiliaryDimensions?: (view: NativeView) => Promise<Dimensions>;
  refreshGeometry?: () => Promise<NativeGeometry>;
  platform?: Partial<Platform> | undefined;
  layout?: LayoutCommit | undefined;
}): PositioningPlatform {
  const geometry = createGeometryReader(
    getClippingGeometry,
    initialGeometry,
    refreshGeometry,
    layout ? () => assertCurrentRequest(layout) : undefined,
  );
  const referenceEl = unwrapElement(reference);
  const windowElement = {};
  const arrowOffsetParents = new WeakSet<object>();
  const getOffsetParent = createGetOffsetParent(geometry, floating, arrowOffsetParents);
  const getDimensions = createGetDimensions({
    geometry,
    reference,
    floating,
    measureDimensions,
    getOffsetParent,
    measureAuxiliaryDimensions,
    allowMissingAuxiliaryHost: layout != null,
  });

  const customGetDimensions = platform?.getDimensions;
  const getElementRects =
    platform?.getElementRects ??
    createGetElementRects({ geometry, getDimensions, getOffsetParent });
  let elementRectsRead = false;

  return {
    convertOffsetParentRelativeRectToViewportRelativeRect,
    getDocumentElement: createGetDocumentElement(windowElement),
    getClippingRect: createGetClippingRect({ geometry, referenceEl, windowElement }),
    getOffsetParent,
    getClientRects: layout
      ? (element) => {
          assertCurrentRequest(layout);
          return getClientRects(element);
        }
      : getClientRects,
    getDimensions,
    getScale,
    isElement: createIsElement(referenceEl, floating, arrowOffsetParents),
    isRTL: createIsRTL(geometry),
    detectOverflow,
    ...(layout && platform
      ? guardPlatformOverrides(platform, layout, customGetDimensions)
      : platform),
    // Core size reads dimensions after apply. A custom reader owns its layout timing.
    // @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/core/src/middleware/size.ts#L116-L124
    [layoutCommit]: layout && (customGetDimensions ? { canCommit: layout.canCommit } : layout),
    getElementRects(args) {
      // Core can start this read after awaiting isRTL or a middleware reset.
      // @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/core/src/computePosition.ts#L86-L90
      assertCurrentRequest(layout);
      // Core remeasures the original pair for reset.rects === true. Calls
      // with a synthetic reference (e.g. inline) use the current snapshot.
      if (args.reference === reference && args.floating === floating) {
        if (elementRectsRead) geometry.reset();
        elementRectsRead = true;
      }
      return getElementRects.call(this, args);
    },
  };
}
