import type {
  AutoPlacementOptions as CoreAutoPlacementOptions,
  DetectOverflowOptions as CoreDetectOverflowOptions,
  FlipOptions as CoreFlipOptions,
  HideOptions as CoreHideOptions,
  ShiftOptions as CoreShiftOptions,
  LimitShiftOptions as CoreLimitShiftOptions,
  OffsetOptions as CoreOffsetOptions,
  Coords,
  SizeOptions as CoreSizeOptions,
  ComputePositionConfig as CoreComputePositionConfig,
  ComputePositionReturn,
  Middleware as CoreMiddleware,
  MiddlewareState as CoreMiddlewareState,
  ClientRectObject,
  Padding,
  Platform,
  Rect,
} from '@floating-ui/core';
import type * as React from 'react';
import type { HostInstance, ViewStyle } from 'react-native';

export type {
  AlignedPlacement,
  Alignment,
  Axis,
  ClientRectObject,
  ComputePositionReturn,
  Coords,
  Dimensions,
  ElementContext,
  ElementRects,
  InlineOptions,
  Length,
  MiddlewareData,
  MiddlewareReturn,
  Padding,
  Placement,
  Platform,
  Rect,
  Side,
  SideObject,
  Strategy,
} from '@floating-ui/core';

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/react-dom/src/types.ts#L73 */
// Host refs expose measure rather than HTMLElement methods and are resolved by the renderer’s tag.
// HostInstance is also available on the minimum supported RN 0.78.
export type NativeView = Pick<HostInstance, 'measure'>;
export type VirtualElement = {
  getBoundingClientRect(): ClientRectObject;
  getClientRects?(): ArrayLike<ClientRectObject>;
  contextElement?: NativeView | undefined;
};
export type ReferenceType = NativeView | VirtualElement;
export type ReferenceElement = ReferenceType;
export type FloatingElement = NativeView;

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/types.ts#L148-L168 */
export interface Elements {
  reference: ReferenceElement;
  floating: FloatingElement;
}

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/types.ts#L153-L157 */
// RN middleware receives a host ref or virtual reference, in place of DOM elements or Core's untyped values.
export type MiddlewareState = Omit<CoreMiddlewareState, 'elements'> & { elements: Elements };

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/types.ts#L158-L161 */
/** @deprecated use `MiddlewareState` instead. */
export type MiddlewareArguments = MiddlewareState;

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/types.ts#L163-L168 */
export type Middleware = Omit<CoreMiddleware, 'fn'> & {
  fn(state: MiddlewareState): ReturnType<CoreMiddleware['fn']>;
};

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/types.ts#L113-L119 */
// RN takes window-coordinate rectangles in place of DOM clipping elements.
export type Boundary = 'clippingAncestors' | Rect | Rect[];
export type RootBoundary = 'viewport' | 'layoutViewport' | Rect;
export type DetectOverflowOptions = Omit<CoreDetectOverflowOptions, 'boundary' | 'rootBoundary'> & {
  boundary?: Boundary | undefined;
  rootBoundary?: RootBoundary | undefined;
};

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/types.ts#L169-L205 */
export type AutoPlacementOptions = Omit<CoreAutoPlacementOptions, keyof DetectOverflowOptions> &
  DetectOverflowOptions;
export type FlipOptions = Omit<CoreFlipOptions, keyof DetectOverflowOptions> &
  DetectOverflowOptions;
export type HideOptions = Omit<CoreHideOptions, keyof DetectOverflowOptions> &
  DetectOverflowOptions;
export type ShiftOptions = Omit<CoreShiftOptions, keyof DetectOverflowOptions | 'limiter'> &
  DetectOverflowOptions & {
    limiter?: { fn: (state: MiddlewareState) => Coords; options?: unknown } | undefined;
  };
export type SizeOptions = Omit<CoreSizeOptions, keyof DetectOverflowOptions | 'apply'> &
  DetectOverflowOptions & {
    /** RN only. Set to false when apply does not need an extra React commit before Core rereads dimensions. Defaults to true. */
    waitForLayout?: boolean | undefined;
    // Preserve the upstream bivariance so callers can use a narrower apply callback.
    apply?:
      | {
          bivariance(
            state: MiddlewareState & { availableWidth: number; availableHeight: number },
          ): void | Promise<void>;
        }['bivariance']
      | undefined;
  };

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/types.ts#L37 */
export type Derivable<T> = (state: MiddlewareState) => T;

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/core/src/middleware/offset.ts#L44-L46 */
type OffsetValue = Exclude<CoreOffsetOptions, (...args: never[]) => unknown>;
export type OffsetOptions = OffsetValue | Derivable<OffsetValue>;

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/core/src/middleware/shift.ts#L105-L137 */
type LimitShiftOffset = Exclude<
  NonNullable<CoreLimitShiftOptions['offset']>,
  (...args: never[]) => unknown
>;
export type LimitShiftOptions = Omit<CoreLimitShiftOptions, 'offset'> & {
  offset?: LimitShiftOffset | Derivable<LimitShiftOffset> | undefined;
};

export interface ArrowOptions {
  element: React.RefObject<NativeView | null> | NativeView | null;
  padding?: Padding | undefined;
}
export type UseFloatingData = ComputePositionReturn & { isPositioned: boolean };

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/types.ts#L121-L133 */
export interface ComputePositionConfig extends Omit<
  CoreComputePositionConfig,
  'middleware' | 'strategy' | 'platform'
> {
  middleware?: Array<Middleware | null | undefined | false> | undefined;
  /** RN positions relative to its containing view. */
  strategy?: 'absolute' | undefined;
  /** Overrides parts of the sampled platform adapter. */
  platform?: Partial<Platform> | undefined;
}

export interface UseFloatingOptions<
  RT extends ReferenceType = ReferenceType,
> extends ComputePositionConfig {
  /** Invoked when both elements mount. Return a cleanup, e.g. from autoUpdate. */
  whileElementsMounted?:
    | ((reference: RT, floating: NativeView, update: () => void) => () => void)
    | undefined;
  elements?:
    | { reference?: RT | null | undefined; floating?: NativeView | null | undefined }
    | undefined;
  /** Synchronizes isPositioned while the elements are mounted. */
  open?: boolean | undefined;
}

export interface UseFloatingReturn<
  RT extends ReferenceType = ReferenceType,
> extends UseFloatingData {
  update: () => void;
  floatingStyles: ViewStyle;
  refs: {
    reference: React.RefObject<RT | null>;
    floating: React.RefObject<NativeView | null>;
    setReference: (node: RT | null) => void;
    setFloating: (node: NativeView | null) => void;
  };
  elements: { reference: RT | null; floating: NativeView | null };
}
