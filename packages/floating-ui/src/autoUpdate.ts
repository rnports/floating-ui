import { rectToClientRect } from '@floating-ui/core';

import {
  createNativeObservation,
  createObservationSource,
  dispatchObservationUpdate,
  registerMountedCleanup,
  type GeometryUpdate,
} from './nativeObserver';
import type { FloatingElement, ReferenceType } from './types';
import { rectsAreEqual } from './utils/rectsAreEqual';
import { isVirtualElement, unwrapElement } from './utils/unwrapElement';

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/autoUpdate.ts#L9-L39 */
export interface AutoUpdateOptions {
  ancestorScroll?: boolean | undefined;
  ancestorResize?: boolean | undefined;
  elementResize?: boolean | undefined;
  layoutShift?: boolean | undefined;
  animationFrame?: boolean | undefined;
}

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/autoUpdate.ts#L230-L246 */
// RN only: native frame observers can read host views but cannot evaluate a JS virtual reference.
function observeVirtualReference(
  reference: ReferenceType,
  floating: FloatingElement | null,
  animationFrame: boolean,
  update: GeometryUpdate,
): (() => void) | undefined {
  if (!animationFrame || !isVirtualElement(reference)) return;
  const virtualReference = reference;
  function getBoundingClientRect() {
    // The getter can return the same object or use prototype getters.
    const { left: x, top: y, width, height } = virtualReference.getBoundingClientRect();
    return rectToClientRect({ x, y, width, height });
  }

  let frameId: number;
  let prevRefRect = getBoundingClientRect();
  const source = createObservationSource({ reference, floating }, update);

  function frameLoop() {
    if (!source.active) return;
    const nextRefRect = getBoundingClientRect();
    // The virtual getter can synchronously clean up this subscription.
    if (!source.active) return;
    if (!rectsAreEqual(prevRefRect, nextRefRect)) {
      dispatchObservationUpdate(source);
    }
    prevRefRect = nextRefRect;
    if (source.active) frameId = requestAnimationFrame(frameLoop);
  }
  try {
    frameLoop();
  } catch (error) {
    source.active = false;
    throw error;
  }

  return () => {
    source.active = false;
    cancelAnimationFrame(frameId);
  };
}

/**
 * Install observers, call update once, and return their cleanup. RN observes
 * host views natively and reads virtual references on animation frames in JS.
 * @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/autoUpdate.ts#L181-L228 Host observer branches
 * @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/autoUpdate.ts#L230-L263 Frame loop, initial update and cleanup
 */
export function autoUpdate(
  reference: ReferenceType,
  floating: FloatingElement | null,
  update: GeometryUpdate,
  options: AutoUpdateOptions = {},
): () => void {
  const {
    ancestorScroll = true,
    ancestorResize = true,
    elementResize = true,
    layoutShift = true,
    animationFrame = false,
  } = options;
  const referenceEl = unwrapElement(reference);
  const virtual = isVirtualElement(reference);
  let unbindNative: (() => void) | undefined;
  let unbindVirtualReference: (() => void) | undefined;
  const cleanup = () => {
    const native = unbindNative;
    const virtualReference = unbindVirtualReference;
    unbindNative = undefined;
    unbindVirtualReference = undefined;
    try {
      native?.();
    } finally {
      virtualReference?.();
    }
  };

  try {
    const watchAncestors = (ancestorScroll || ancestorResize) && (referenceEl || floating);
    const watchResize = elementResize && ((!animationFrame && referenceEl) || floating);
    // RN also observes the floating container's positioning space.
    const watchMove = layoutShift && (referenceEl || floating);
    const watchFrame = animationFrame && !virtual;
    // RN refs can precede native attachment. A JS frame loop can compare a
    // virtual rect but cannot detect when the native hosts become available.
    const watchAttachment =
      animationFrame &&
      virtual &&
      floating != null &&
      !watchAncestors &&
      !watchResize &&
      !watchMove;
    if (watchAncestors || watchResize || watchMove || watchFrame || watchAttachment) {
      const observation = createNativeObservation({ reference, floating }, update);
      unbindNative = observation.unbind;
      if (watchAncestors && ancestorScroll) observation.bindAncestorScroll();
      if (watchAncestors && ancestorResize) observation.bindAncestorResize();
      if (watchMove) observation.bindLayoutShift();
      if (watchResize) observation.bindElementResize(!animationFrame);
      if (watchAttachment) observation.bindHostAttachment();
      if (watchFrame) observation.bindAnimationFrame();
    }
    unbindVirtualReference = observeVirtualReference(reference, floating, animationFrame, update);
    update();
    registerMountedCleanup({ reference, floating }, cleanup);
    return cleanup;
  } catch (error) {
    try {
      cleanup();
    } catch {
      /* Preserve the install error. */
    }
    throw error;
  }
}
