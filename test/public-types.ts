import { createElement, useRef, type ComponentRef } from 'react';
import { View } from 'react-native';

import type {
  LimitShiftOptions,
  Middleware,
  MiddlewareState,
  OffsetOptions,
  ShiftOptions,
  UseFloatingOptions,
  UseFloatingReturn,
} from '../packages/floating-ui/src';
import {
  arrow,
  autoPlacement,
  autoUpdate,
  computePosition,
  detectOverflow,
  flip,
  hide,
  inline,
  limitShift,
  offset,
  shift,
  size,
  useFloating,
} from '../packages/floating-ui/src';

type ViewInstance = ComponentRef<typeof View>;

declare const result: UseFloatingReturn;
const defaultOptions: UseFloatingOptions = {};
const defaultCall: Parameters<typeof useFloating> = [];
const nativeOptions: UseFloatingOptions = {
  open: true,
  whileElementsMounted: (reference, floating, update) =>
    autoUpdate(reference, floating, update, { animationFrame: true }),
  elements: { reference: null, floating: null },
  middleware: [offset(8), inline(), arrow({ element: null as never })],
};

// @ts-expect-error Interaction state is outside this positioning hook.
const onOpenChange: UseFloatingOptions = { onOpenChange() {} };
// @ts-expect-error RN has no CSS fixed containing block.
const strategy: UseFloatingOptions = { strategy: 'fixed' };
// @ts-expect-error Interaction context is outside the RN API.
void result.context;
// @ts-expect-error Native refs have no DOM reference.
void result.refs.domReference;

void defaultOptions;
void defaultCall;
void nativeOptions;
void onOpenChange;
void strategy;
void result.isPositioned;
// @ts-expect-error Animation sampling belongs to autoUpdate options.
const nativeAnimationFrame: UseFloatingOptions = { nativeAnimationFrame: true };
void nativeAnimationFrame;
// @ts-expect-error Native geometry does not use injected scroll props.
void result.scrollProps;
// @ts-expect-error Native geometry discovers the floating parent itself.
void result.refs.setOffsetParent;
// @ts-expect-error Native geometry observes scroll ancestors directly.
const sameScrollView: UseFloatingOptions = { sameScrollView: false };
void sameScrollView;
// @ts-expect-error Use refs.setReference as in react-dom.
void result.reference;
// @ts-expect-error Use refs.setFloating as in react-dom.
void result.floating;

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/react-dom/test/index.test-d.tsx#L5-L52 */
function App() {
  const arrowRef = useRef<ViewInstance>(null);
  const { refs, floatingStyles, update } = useFloating({
    open: true,
    placement: 'right',
    middleware: [
      offset(() => ({ mainAxis: 0 })),
      shift(),
      // eslint-disable-next-line react-hooks/refs -- arrow reads the ref during positioning.
      arrow({ element: arrowRef }),
      {
        name: 'test',
        async fn({ elements }) {
          // @ts-expect-error The platform does not expose a mutable DOM style object.
          elements.floating.style = '';
          return {};
        },
      },
      false,
      null,
      undefined,
    ],
    strategy: 'absolute',
    platform: { isRTL: () => true },
    elements: { floating: null, reference: null },
  });
  refs.setReference(null);
  refs.setReference({
    getBoundingClientRect: () => ({
      x: 0,
      y: 0,
      width: 0,
      height: 0,
      left: 0,
      top: 0,
      right: 0,
      bottom: 0,
    }),
  });
  refs.setFloating(null);
  update();
  // eslint-disable-next-line react-hooks/refs -- React attaches the ref at commit.
  return createElement(View, { ref: arrowRef, style: floatingStyles });
}
void App;

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/react-dom/test/index.test-d.tsx#L54-L89 */
function NarrowRefType(reference: ViewInstance, floating: ViewInstance) {
  const floating1 = useFloating();
  const floating2 = useFloating<ViewInstance>({ elements: { reference, floating } });
  // @ts-expect-error The default reference type may be a virtual element.
  floating1.refs.reference.current?.measure(() => {});
  floating2.refs.reference.current?.measure(() => {});
  createElement(View, { ref: floating1.refs.setReference });
  createElement(View, { ref: floating2.refs.setReference });
  createElement(View, { ref: floating2.refs.setFloating });
  // @ts-expect-error Use refs.setReference.
  createElement(View, { ref: floating2.reference });
}
void NarrowRefType;

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/core/test/index.test-d.ts */
const narrowSizeApply = (
  args: MiddlewareState & {
    availableWidth: number;
    availableHeight: number;
    custom: true;
  },
) => {
  void args.custom;
};
size({ apply: narrowSizeApply });

// @ts-expect-error RN positioning uses numeric translations.
const transform: UseFloatingOptions = { transform: false };
void transform;

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/test/index.test-d.ts */
function NativeComputePosition(reference: ViewInstance, floating: ViewInstance) {
  const boundary = { x: 0, y: 0, width: 100, height: 100 };
  // @ts-expect-error Both hosts are required.
  computePosition();
  // @ts-expect-error The floating host is required.
  computePosition(reference);
  void computePosition(reference, floating);
  const getBoundingClientRect = () => ({ ...boundary, top: 0, right: 100, bottom: 100, left: 0 });
  void computePosition({ getBoundingClientRect }, floating);
  void computePosition({ getBoundingClientRect, contextElement: reference }, floating);
  void computePosition(
    {
      // @ts-expect-error The returned rectangle must include dimensions and edges.
      getBoundingClientRect: () => ({ top: 0 }),
      // @ts-expect-error A virtual context element must be a native host.
      contextElement: '',
    },
    floating,
  );
  // @ts-expect-error RN uses its sampled positioning space.
  void computePosition(reference, floating, { strategy: 'fixed' });
  void computePosition(reference, floating, {
    placement: 'right',
    middleware: [
      shift({
        boundary: [boundary],
        limiter: limitShift({ offset: () => ({ mainAxis: 5, crossAxis: 5 }) }),
      }),
      flip({ boundary: 'clippingAncestors', padding: { top: 0 } }),
      autoPlacement(() => ({ boundary })),
      offset(() => ({ mainAxis: 5, crossAxis: 5 })),
      hide(),
      size({
        apply({ elements, availableWidth, availableHeight }) {
          void [availableWidth, availableHeight];
          elements.floating.measure(() => {});
          // @ts-expect-error Native hosts do not expose mutable CSS styles.
          elements.floating.style = '';
          // @ts-expect-error A virtual reference need not be a native host.
          elements.reference.measure(() => {});
        },
      }),
      arrow(() => ({ element: floating, padding: 5 })),
      inline(() => ({ padding: 5 })),
      null,
      undefined,
      false,
    ],
    platform: { getOffsetParent: (element) => Promise.resolve(element) },
  });
  // @ts-expect-error An arrow host is required.
  arrow();
  // @ts-expect-error An arrow host is not a string.
  arrow({ element: 'test' });
  // @ts-expect-error Offsets are numeric.
  offset(() => 'test');
  // @ts-expect-error RN middleware accepts window rectangles and clipping ancestors.
  shift({ boundary: 'invalid' });
  size({ rootBoundary: 'layoutViewport' });
  // @ts-expect-error The native window has no document boundary.
  size({ rootBoundary: 'document' });
  // @ts-expect-error The limiter requires a function and options.
  shift({ limiter: 'test' });
  // @ts-expect-error Overflow detection requires a middleware state.
  void detectOverflow();
  // @ts-expect-error A middleware must have a name.
  const middlewareWithoutName: Middleware = { fn: () => ({}) };
  const middleware: Middleware = {
    name: 'test',
    async fn(state) {
      // @ts-expect-error A virtual reference need not have host methods.
      state.elements.reference.measure(() => {});
      state.elements.floating.measure(() => {});
      await detectOverflow(state);
      await detectOverflow(state, {
        elementContext: 'reference',
        boundary: [boundary],
        rootBoundary: boundary,
        padding: { bottom: 5 },
        altBoundary: true,
      });
      return {};
    },
  };
  void computePosition(reference, floating, { middleware: [middlewareWithoutName, middleware] });
}
void NativeComputePosition;

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/core/src/middleware/offset.ts#L44 */
const derivedOffset: OffsetOptions = ({ elements }) => {
  elements.floating.measure(() => {});
  // @ts-expect-error A virtual reference need not be a native host.
  elements.reference.measure(() => {});
  return { alignmentAxis: null };
};
offset(derivedOffset);

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/core/src/middleware/shift.ts#L108-L151 */
const derivedLimitOffset: LimitShiftOptions = {
  offset: ({ elements }) => {
    elements.floating.measure(() => {});
    // @ts-expect-error Native hosts do not expose DOM style.
    return elements.floating.style.padding;
  },
};
limitShift(derivedLimitOffset);
limitShift(({ elements }) => {
  elements.floating.measure(() => {});
  // @ts-expect-error Native hosts do not expose DOM style.
  void elements.floating.style.padding;
  return derivedLimitOffset;
});

const customShift: ShiftOptions = {
  limiter: {
    fn: ({ x, y, elements }) => {
      elements.floating.measure(() => {});
      // @ts-expect-error A virtual reference need not be a native host.
      elements.reference.measure(() => {});
      return { x, y };
    },
  },
};
shift(customShift);
shift(() => customShift);
