import {
  detectOverflow as detectOverflowCore,
  offset as baseOffset,
  shift as baseShift,
  limitShift as baseLimitShift,
  flip as baseFlip,
  size as baseSize,
  autoPlacement as baseAutoPlacement,
  hide as baseHide,
  inline as baseInline,
  type Coords,
  type InlineOptions,
  type SideObject,
} from '@floating-ui/core';
import type * as React from 'react';

import { arrow as baseArrow, type ArrowOptions } from './arrow';
import { layoutCommit, type PositioningPlatform } from './platform';
import type {
  AutoPlacementOptions,
  Derivable,
  DetectOverflowOptions,
  FlipOptions,
  HideOptions,
  LimitShiftOptions,
  Middleware,
  MiddlewareState,
  OffsetOptions,
  ShiftOptions,
  SizeOptions,
} from './types';

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/middleware.ts#L42-L45 */
export const detectOverflow: (
  state: MiddlewareState,
  options?: DetectOverflowOptions | Derivable<DetectOverflowOptions>,
) => Promise<SideObject> = detectOverflowCore;

/**
 * Modifies the placement by translating the floating element along the
 * specified axes.
 * A number (shorthand for `mainAxis` or distance), or an axes configuration
 * object may be passed.
 * @see https://floating-ui.com/docs/offset
 * @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/react-dom/src/reactiveMiddleware.ts#L33-L43
 */
export const offset = (options?: OffsetOptions, deps?: React.DependencyList): Middleware => {
  const result = baseOffset(options);
  return {
    name: result.name,
    fn: result.fn,
    options: [options, deps],
  };
};

/**
 * Optimizes the visibility of the floating element by shifting it in order to
 * keep it in view when it will overflow the clipping boundary.
 * @see https://floating-ui.com/docs/shift
 * @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/react-dom/src/reactiveMiddleware.ts#L50-L60
 */
export const shift = (
  options?: ShiftOptions | Derivable<ShiftOptions>,
  deps?: React.DependencyList,
): Middleware => {
  const result = baseShift(options);
  return {
    name: result.name,
    fn: result.fn,
    options: [options, deps],
  };
};

/**
 * Built-in `limiter` that will stop `shift()` at a certain point.
 * @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/react-dom/src/reactiveMiddleware.ts#L65-L77
 */
export const limitShift = (
  options?: LimitShiftOptions | Derivable<LimitShiftOptions>,
  deps?: React.DependencyList,
): {
  fn: (state: MiddlewareState) => Coords;
  options: any;
} => {
  const result = baseLimitShift(options);
  return {
    fn: result.fn,
    options: [options, deps],
  };
};

/**
 * Optimizes the visibility of the floating element by flipping the `placement`
 * in order to keep it in view when the preferred placement(s) will overflow the
 * clipping boundary. Alternative to `autoPlacement`.
 * @see https://floating-ui.com/docs/flip
 * @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/react-dom/src/reactiveMiddleware.ts#L85-L95
 */
export const flip = (
  options?: FlipOptions | Derivable<FlipOptions>,
  deps?: React.DependencyList,
): Middleware => {
  const result = baseFlip(options);
  return {
    name: result.name,
    fn: result.fn,
    options: [options, deps],
  };
};

/**
 * Provides data that allows you to change the size of the floating element —
 * for instance, prevent it from overflowing the clipping boundary or match the
 * width of the reference element.
 * @see https://floating-ui.com/docs/size
 * @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/react-dom/src/reactiveMiddleware.ts#L103-L113
 */
export const size = (
  options?: SizeOptions | Derivable<SizeOptions>,
  deps?: React.DependencyList,
): Middleware => {
  const result = baseSize((state) => {
    const resolved = typeof options === 'function' ? options(state) : options;
    const layout = (state.platform as PositioningPlatform)[layoutCommit];
    const apply = resolved?.apply;
    if (!apply || !layout) return resolved ?? {};
    // RN only: guard size side effects with the same ordering as coordinates,
    // then allow ordinary React layout updates to commit before the default read.
    // @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/core/src/middleware/size.ts#L116-L129
    return {
      ...resolved,
      apply(args) {
        if (!layout.canCommit()) return;
        const applied = apply(args);
        const waitForLayout = layout.waitForLayout;
        if (resolved.waitForLayout === false || !waitForLayout) return applied;
        const wait = () => {
          if (layout.canCommit()) return waitForLayout();
        };
        return applied === undefined ? wait() : Promise.resolve(applied).then(wait);
      },
    };
  });
  return {
    name: result.name,
    fn: result.fn,
    options: [options, deps],
  };
};

/**
 * Optimizes the visibility of the floating element by choosing the placement
 * that has the most space available automatically, without needing to specify a
 * preferred placement. Alternative to `flip`.
 * @see https://floating-ui.com/docs/autoPlacement
 * @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/react-dom/src/reactiveMiddleware.ts#L121-L131
 */
export const autoPlacement = (
  options?: AutoPlacementOptions | Derivable<AutoPlacementOptions>,
  deps?: React.DependencyList,
): Middleware => {
  const result = baseAutoPlacement(options);
  return {
    name: result.name,
    fn: result.fn,
    options: [options, deps],
  };
};

/**
 * Provides data to hide the floating element in applicable situations, such as
 * when it is not in the same clipping context as the reference element.
 * @see https://floating-ui.com/docs/hide
 * @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/react-dom/src/reactiveMiddleware.ts#L138-L148
 */
export const hide = (
  options?: HideOptions | Derivable<HideOptions>,
  deps?: React.DependencyList,
): Middleware => {
  const result = baseHide(options);
  return {
    name: result.name,
    fn: result.fn,
    options: [options, deps],
  };
};

/**
 * Provides improved positioning for inline reference elements that can span
 * over multiple lines, such as hyperlinks or range selections.
 * @see https://floating-ui.com/docs/inline
 * @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/react-dom/src/reactiveMiddleware.ts#L155-L165
 */
export const inline = (
  options?: InlineOptions | Derivable<InlineOptions>,
  deps?: React.DependencyList,
): Middleware => {
  const result = baseInline(options);
  return {
    name: result.name,
    fn: result.fn,
    options: [options, deps],
  };
};

/**
 * Provides data to position an inner element of the floating element so that it
 * appears centered to the reference element.
 * This wraps the core `arrow` middleware to allow React refs as the element.
 * @see https://floating-ui.com/docs/arrow
 * @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/react-dom/src/reactiveMiddleware.ts#L173-L183
 */
export const arrow = (
  options: ArrowOptions | Derivable<ArrowOptions>,
  deps?: React.DependencyList,
): Middleware => {
  const result = baseArrow(options);
  return {
    name: result.name,
    fn: result.fn,
    options: [options, deps],
  };
};
