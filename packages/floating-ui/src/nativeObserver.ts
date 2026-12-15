import type { Dimensions, Rect } from '@floating-ui/core';
import { findNodeHandle, NativeEventEmitter, NativeModules } from 'react-native';

import type { NativeView, ReferenceType } from './types';
import { unwrapElement } from './utils/unwrapElement';

// Native snapshots provide window-coordinate inputs for JS clipping.
export interface NativeClipping {
  viewport: Rect;
  layoutViewport?: Rect;
  ancestors: Rect[];
  includesAncestors?: boolean;
}

export interface NativeGeometry {
  reference: Rect;
  referenceDimensions?: Dimensions;
  floating: Dimensions;
  origin: { x: number; y: number; scaleX?: number; scaleY?: number };
  referenceClipping?: NativeClipping;
  floatingClipping?: NativeClipping;
  isRTL: boolean;
}

export type PositioningSpace = NativeGeometry['origin'];
export type GeometrySnapshot = Partial<NativeGeometry>;
// A detached notification carries no geometry. An omitted sample requests a read.
type GeometryNotification = GeometrySnapshot & { detached?: true };
export type GeometryUpdate = (geometry?: GeometryNotification) => void;
export type ElementKind = 'reference' | 'floating';
type NativePair = [referenceTag: number, floatingTag: number];

interface RNPortsFloatingUIObserver {
  bindAncestorScroll(id: string, ...pair: NativePair): void;
  bindAncestorResize(id: string, ...pair: NativePair): void;
  bindElementResize(id: string, ...args: [...NativePair, targets: number[]]): void;
  bindLayoutShift(id: string, ...pair: NativePair): void;
  bindAnimationFrame(id: string, ...pair: NativePair): void;
  unbindGroup(id: string): void;
  measure(...pair: NativePair): Promise<GeometrySnapshot>;
  getDimensions(...args: [...NativePair, element: ElementKind]): Promise<Dimensions>;
  getElementDimensions(tag: number): Promise<Dimensions>;
  getClippingGeometry(
    ...args: [...NativePair, element: ElementKind, ancestors: boolean]
  ): Promise<NativeClipping>;
  addListener(event: string): void;
  removeListeners(count: number): void;
}

function getNativeObserver(): RNPortsFloatingUIObserver {
  const observer = NativeModules.RNPortsFloatingUIObserver as RNPortsFloatingUIObserver | undefined;
  if (!observer)
    throw new Error(
      '@rnports/floating-ui requires a development build containing RNPortsFloatingUIObserver',
    );
  return observer;
}

// A zero tag represents a missing role or a virtual reference without a host.
export function getNativePair(reference: ReferenceType, floating: NativeView | null): NativePair {
  const host = unwrapElement(reference);
  const tag = (view: NativeView | null | undefined) => {
    if (!view) return 0;
    const id = findNodeHandle(view as Parameters<typeof findNodeHandle>[0]);
    if (!id)
      throw new Error('@rnports/floating-ui requires mounted host views with collapsable={false}');
    return id;
  };
  return [tag(host), tag(floating)];
}

// RN native modules use this code when the host has no resolvable window yet.
export function isViewNotFound(error: unknown) {
  return (
    !!error && typeof error === 'object' && 'code' in error && error.code === 'E_VIEW_NOT_FOUND'
  );
}

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/platform/getElementRects.ts#L5-L26 */
// Read the positioning space and initial layout independently of any observer.
export async function measureNativeGeometry(
  reference: ReferenceType,
  floating: NativeView,
): Promise<NativeGeometry> {
  const pair = getNativePair(reference, floating);
  const observer = getNativeObserver();
  if (typeof observer.measure !== 'function') {
    throw new Error(
      '@rnports/floating-ui requires rebuilding the app with the standalone measurement interface',
    );
  }
  const sample = readGeometry(await observer.measure(...pair));
  if (!sample.reference || !sample.floating || !sample.origin || sample.isRTL === undefined) {
    throw new Error('@rnports/floating-ui received invalid geometry');
  }
  return {
    ...sample,
    reference: sample.reference,
    floating: sample.floating,
    origin: sample.origin,
    isRTL: sample.isRTL,
  };
}

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/platform/getDimensions.ts#L5-L8 */
export async function measureNativeDimensions(
  reference: ReferenceType,
  floating: NativeView,
  element: ElementKind,
) {
  const dimensions = await getNativeObserver().getDimensions(
    ...getNativePair(reference, floating),
    element,
  );
  if (!validDimensions(dimensions))
    throw new Error('@rnports/floating-ui received invalid dimensions');
  return dimensions;
}

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/platform/getDimensions.ts#L5-L8 */
// Paper hosts lack offsetWidth/offsetHeight, and their measure callback may
// never run for a missing view. Resolve the registered host on the UI thread.
export async function measureNativeElementDimensions(view: NativeView) {
  const tag = findNodeHandle(view as Parameters<typeof findNodeHandle>[0]);
  if (!tag)
    throw Object.assign(new Error('The measured host is not mounted'), {
      code: 'E_VIEW_NOT_FOUND',
    });
  const observer = getNativeObserver();
  if (typeof observer.getElementDimensions !== 'function') {
    throw new Error(
      '@rnports/floating-ui requires rebuilding the app to measure hosts without layout offsets',
    );
  }
  const dimensions = await observer.getElementDimensions(tag);
  if (!validDimensions(dimensions))
    throw new Error('@rnports/floating-ui received invalid dimensions');
  return dimensions;
}

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/platform/getClippingRect.ts#L143-L164 */
export async function measureNativeClipping(
  reference: ReferenceType,
  floating: NativeView,
  element: ElementKind,
  ancestors: boolean,
) {
  const clipping = await getNativeObserver().getClippingGeometry(
    ...getNativePair(reference, floating),
    element,
    ancestors,
  );
  if (!validClipping(clipping))
    throw new Error('@rnports/floating-ui received invalid clipping geometry');
  return clipping;
}

type ObservedElements = { reference: ReferenceType; floating: NativeView | null };
type ObservationSource = ObservedElements & {
  active: boolean;
  update: GeometryUpdate;
  mountedUpdate: GeometryUpdate | undefined;
  latestAcceptedOrder: number;
};
type ObservationUpdate = {
  source: ObservationSource;
  geometry: GeometryNotification | undefined;
  order: number;
};
const notifications = new WeakMap<GeometryNotification, ObservationUpdate>();
let installing:
  | (ObservedElements & { update: GeometryUpdate; cleanups: (() => void)[] })
  | undefined;
let dispatching: ObservationUpdate | undefined;
let positionOrder = 0;

// Stamp notifications at dispatch so a delayed wrapper cannot make an old sample newer.
export function nextPositionOrder() {
  return ++positionOrder;
}

// RN only: associate synchronous autoUpdate wrappers with this mount. If the
// installer throws, React never receives its cleanup, so roll back our observers.
export function withMountedUpdate<T>(
  mount: ObservedElements & { active: boolean },
  update: GeometryUpdate,
  install: () => T,
): T {
  const previous = installing;
  const cleanups: (() => void)[] = [];
  installing = { reference: mount.reference, floating: mount.floating, update, cleanups };
  try {
    return install();
  } catch (error) {
    mount.active = false;
    for (const cleanup of cleanups) {
      try {
        cleanup();
      } catch {
        /* Preserve the install error and clean up the remaining observers. */
      }
    }
    throw error;
  } finally {
    installing = previous;
  }
}

function getInstallingMount({ reference, floating }: ObservedElements) {
  if (installing?.reference === reference && installing.floating === floating) return installing;
}

// Keep rollback scoped to autoUpdate calls for the pair being installed.
export function registerMountedCleanup(elements: ObservedElements, cleanup: () => void) {
  getInstallingMount(elements)?.cleanups.push(cleanup);
}

// Used by both native subscriptions and virtual frames to identify their owning updater.
export function createObservationSource(
  elements: ObservedElements,
  update: GeometryUpdate,
): ObservationSource {
  return {
    ...elements,
    active: true,
    update,
    mountedUpdate: getInstallingMount(elements)?.update,
    latestAcceptedOrder: 0,
  };
}

// RN only: preserve the sample across synchronous no-argument callbacks and
// associate explicitly forwarded samples with their original subscription.
export function dispatchObservationUpdate(
  source: ObservationSource,
  geometry?: GeometryNotification,
) {
  const previous = dispatching;
  const notification = { source, geometry, order: nextPositionOrder() };
  if (geometry) notifications.set(geometry, notification);
  dispatching = notification;
  try {
    if (geometry) source.update(geometry);
    else source.update();
  } finally {
    dispatching = previous;
  }
}

export function getObservationUpdate(
  geometry: GeometryNotification | undefined,
  update: GeometryUpdate,
): ObservationUpdate | null | undefined {
  const accepts = (source: ObservationSource) =>
    source.update === update || source.mountedUpdate === update;
  if (geometry !== undefined) {
    // Other arguments, such as RN onLayout events, still request a fresh read.
    const notification = notifications.get(geometry);
    if (notification) return accepts(notification.source) ? notification : null;
    return;
  }
  const dispatch = dispatching;
  if (dispatch && accepts(dispatch.source)) return dispatch;
}

type GeometryEvent = {
  id: string;
  detached?: boolean;
  geometry?: GeometrySnapshot;
};
const geometryListeners = new Map<string, (event: GeometryEvent) => void>();
let geometrySubscription: ReturnType<NativeEventEmitter['addListener']> | undefined;
// Separate JS copies share the native subscription table in this runtime.
const subscriptionKey = Symbol.for('@rnports/floating-ui/subscription-id');
const subscriptionRuntime = globalThis as typeof globalThis & {
  [subscriptionKey]?: { next: number };
};

// The RN bridge delivers autoUpdate's host observer callbacks over one event
// channel and routes them by group ID. DOM listeners call update directly.
// @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/autoUpdate.ts#L189-L228
export function createNativeObservation(elements: ObservedElements, update: GeometryUpdate) {
  const pair = getNativePair(elements.reference, elements.floating);
  const [referenceTag, floatingTag] = pair;
  const observer = getNativeObserver();
  if (typeof observer.unbindGroup !== 'function') {
    throw new Error(
      '@rnports/floating-ui requires rebuilding the app with grouped event subscriptions',
    );
  }
  const ids = (subscriptionRuntime[subscriptionKey] ??= { next: 0 });
  const id = String(++ids.next);
  const source = createObservationSource(elements, update);
  geometrySubscription ??= new NativeEventEmitter(observer).addListener(
    'RNPortsFloatingUIGeometry',
    (payload) => {
      const event = payload as GeometryEvent;
      geometryListeners.get(event.id)?.(event);
    },
  );
  geometryListeners.set(id, (event) => {
    const geometry = event.detached
      ? ({ detached: true } as const)
      : event.geometry && readGeometry(event.geometry);
    dispatchObservationUpdate(
      source,
      geometry && Object.keys(geometry).length ? geometry : undefined,
    );
  });
  return {
    bindAncestorScroll: () => observer.bindAncestorScroll(id, ...pair),
    bindAncestorResize: () => observer.bindAncestorResize(id, ...pair),
    bindLayoutShift: () => observer.bindLayoutShift(id, ...pair),
    bindElementResize(watchReference: boolean) {
      const targets = [
        ...new Set([watchReference ? referenceTag : 0, floatingTag].filter(Boolean)),
      ];
      observer.bindElementResize(id, ...pair, targets);
    },
    // Empty resize targets keep native attachment recovery without observing sizes.
    bindHostAttachment: () => observer.bindElementResize(id, ...pair, []),
    bindAnimationFrame: () => observer.bindAnimationFrame(id, ...pair),
    unbind() {
      if (!source.active) return;
      source.active = false;
      geometryListeners.delete(id);
      try {
        if (geometryListeners.size === 0) {
          geometrySubscription?.remove();
          geometrySubscription = undefined;
        }
      } finally {
        observer.unbindGroup(id);
      }
    },
  };
}

// Reject invalid fields individually so valid partial snapshots remain usable.
function readGeometry(value: GeometrySnapshot): GeometrySnapshot {
  const {
    reference,
    referenceDimensions,
    floating,
    origin,
    referenceClipping,
    floatingClipping,
    isRTL,
  } = value;
  const validScale = (scale: number | undefined) =>
    scale === undefined || (Number.isFinite(scale) && scale > 0);
  return {
    ...(validRect(reference) && { reference }),
    ...(validDimensions(referenceDimensions) && { referenceDimensions }),
    ...(validDimensions(floating) && { floating }),
    ...(origin &&
      Number.isFinite(origin.x) &&
      Number.isFinite(origin.y) &&
      validScale(origin.scaleX) &&
      validScale(origin.scaleY) && { origin }),
    ...(validClipping(referenceClipping) && { referenceClipping }),
    ...(validClipping(floatingClipping) && { floatingClipping }),
    ...(typeof isRTL === 'boolean' && { isRTL }),
  };
}

function validDimensions(value?: Dimensions): boolean {
  return (
    !!value &&
    Number.isFinite(value.width) &&
    value.width >= 0 &&
    Number.isFinite(value.height) &&
    value.height >= 0
  );
}

function validRect(value?: Rect): boolean {
  return (
    !!value &&
    [value.x, value.y, value.width, value.height].every(Number.isFinite) &&
    value.width >= 0 &&
    value.height >= 0
  );
}

function validClipping(value?: NativeClipping): boolean {
  return (
    !!value &&
    validRect(value.viewport) &&
    (value.layoutViewport === undefined || validRect(value.layoutViewport)) &&
    Array.isArray(value.ancestors) &&
    value.ancestors.every((rect) => validRect(rect)) &&
    (value.includesAncestors === undefined || typeof value.includesAncestors === 'boolean')
  );
}
