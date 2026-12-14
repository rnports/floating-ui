import * as web from '@floating-ui/react-dom';
import { NativeModules } from 'react-native';

import * as native from '../packages/floating-ui/src';
import { allPlacements } from '../upstream/floating-ui/packages/dom/test/visual/utils/allPlacements';

const reference = { tag: 1, measure: jest.fn() };
const floating = { tag: 2, measure: jest.fn() };
const arrowElement = { measure: jest.fn(), offsetWidth: 15, offsetHeight: 15 };
const observer = { measure: jest.fn(), getDimensions: jest.fn(), getClippingGeometry: jest.fn() };
const viewport = { x: 0, y: 0, width: 300, height: 400 };
const origin = { x: 20, y: 30, scaleX: 2, scaleY: 4 };
const defaultRects = {
  reference: { x: 120, y: 180, width: 40, height: 20 },
  floating: { x: 0, y: 0, width: 80, height: 30 },
};

beforeEach(() => {
  jest
    .spyOn(jest.requireActual('react-native'), 'findNodeHandle')
    .mockImplementation((view: unknown) => (view as { tag: number }).tag);
  NativeModules.RNPortsFloatingUIObserver = observer;
});

afterEach(() => {
  jest.restoreAllMocks();
  observer.measure.mockReset();
});

async function position({
  placement = 'bottom',
  isRTL = false,
  rects = defaultRects,
  boundary = viewport,
  referenceBoundary = boundary,
  middleware,
  expectedMiddleware,
  arrowOffsetParent,
}: {
  placement?: native.Placement;
  isRTL?: boolean;
  rects?: native.ElementRects;
  boundary?: native.Rect;
  referenceBoundary?: native.Rect;
  middleware: native.Middleware[];
  expectedMiddleware: web.Middleware[];
  arrowOffsetParent?: HTMLElement;
}) {
  // Feed equivalent geometry to the RN bridge and official rectangle computation.
  // Core applies padding in window coordinates before dividing by scale.
  const toWindowRect = ({ x, y, width, height }: native.Rect) => ({
    x: origin.x + x * origin.scaleX,
    y: origin.y + y * origin.scaleY,
    width: width * origin.scaleX,
    height: height * origin.scaleY,
  });
  const clipping = (clip: native.Rect) => ({
    viewport: toWindowRect(viewport),
    ancestors: [toWindowRect(clip)],
  });
  observer.measure.mockResolvedValue({
    reference: toWindowRect(rects.reference),
    floating: rects.floating,
    origin,
    isRTL,
  });
  observer.getDimensions.mockResolvedValue(rects.floating);
  observer.getClippingGeometry.mockImplementation((_reference, _floating, element) =>
    Promise.resolve(clipping(element === 'reference' ? referenceBoundary : boundary)),
  );
  const actual = await native.computePosition(reference, floating, { placement, middleware });
  const webReference = {} as HTMLElement;
  const webFloating = {} as HTMLElement;
  const expected = await web.computePosition(webReference, webFloating, {
    placement,
    middleware: expectedMiddleware,
    platform: {
      getElementRects: () => rects,
      getClippingRect: ({ element }) =>
        toWindowRect(element === webReference ? referenceBoundary : boundary),
      getDimensions: (element) =>
        element === webFloating ? rects.floating : { width: 15, height: 15 },
      getOffsetParent: (element) =>
        element === webFloating ? webFloating : (arrowOffsetParent ?? webFloating),
      getDocumentElement: () => ({}) as HTMLElement,
      getClientRects: () => [],
      isElement: () => true,
      isRTL: () => isRTL,
      convertOffsetParentRelativeRectToViewportRelativeRect: ({ rect }) => toWindowRect(rect),
      getScale: () => ({ x: origin.scaleX, y: origin.scaleY }),
    },
  });
  expect(actual).toEqual(expected);
  return actual;
}

type OffsetValue = Exclude<native.OffsetOptions, native.Derivable<unknown>>;
type ComparableOffset = OffsetValue | ((state: { rects: native.ElementRects }) => OffsetValue);

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/test/functional/offset.test.ts#L7-L33 */
/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/test/visual/spec/Offset.tsx#L8-L24 */
const offsetValues: [string, ComparableOffset][] = [
  ['0', 0],
  ['10', 10],
  ['-10', -10],
  ['cA: 10', { crossAxis: 10 }],
  ['mA: 5, cA: -10', { mainAxis: 5, crossAxis: -10 }],
  ['() => -f.height', ({ rects }) => -rects.floating.height],
  ['() => cA: -f.width/2', ({ rects }) => ({ crossAxis: -rects.floating.width / 2 })],
  ['aA: 5', { alignmentAxis: 5 }],
  ['aA: -10', { alignmentAxis: -10 }],
];

test.each(
  allPlacements.flatMap((placement) =>
    [false, true].flatMap((isRTL) =>
      offsetValues.map(([name, value]) => ({ placement, isRTL, name, value })),
    ),
  ),
)('offset $name for $placement (RTL=$isRTL)', async ({ placement, isRTL, value }) => {
  await position({
    placement,
    isRTL,
    middleware: [native.offset(value)],
    expectedMiddleware: [web.offset(value)],
  });
});

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/test/functional/arrow.test.ts#L7-L131 */
const arrowCases = allPlacements.flatMap((placement) =>
  [75, 150].flatMap((floatingSize) =>
    [25, 125].flatMap((referenceSize) =>
      [0, 20].flatMap((padding) => {
        const positions = placement.includes('-') ? ['center'] : ['center', 'start', 'end'];
        return positions.map((anchor) => ({
          placement,
          floatingSize,
          referenceSize,
          padding,
          anchor,
        }));
      }),
    ),
  ),
);

test.each(arrowCases)(
  'arrow at $anchor, $placement, $floatingSize/$referenceSize with $padding padding',
  async ({ placement, floatingSize, referenceSize, padding, anchor }) => {
    const isVertical = placement.startsWith('top') || placement.startsWith('bottom');
    const crossAxis = isVertical ? 'x' : 'y';
    const boundarySize = isVertical ? viewport.width : viewport.height;
    const referenceRect = { x: 120, y: 140, width: referenceSize, height: referenceSize };
    referenceRect[crossAxis] =
      anchor === 'center'
        ? (boundarySize - referenceSize) / 2
        : anchor === 'start'
          ? -referenceSize / 2
          : boundarySize - referenceSize / 2;
    await position({
      placement,
      rects: {
        reference: referenceRect,
        floating: { x: 0, y: 0, width: floatingSize, height: floatingSize },
      },
      middleware: [
        native.shift({ padding: 10 }),
        native.arrow({ element: { current: arrowElement }, padding }),
      ],
      expectedMiddleware: [
        web.shift({ padding: 10 }),
        web.arrow({ element: {} as HTMLElement, padding }),
      ],
    });
  },
);

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/test/functional/arrow.test.ts#L133-L147 */
test.each(['bottom', 'right'] as const)(
  'arrow uses the nested offset parent client size at %s',
  async (placement) => {
    // 5-point borders leave 50 x 20 usable inside the independent arrow wrapper.
    const wrapper = { clientWidth: 50, clientHeight: 20 };
    const element = { ...arrowElement, offsetParent: wrapper };
    const webArrow = {} as HTMLElement;
    const result = await position({
      placement,
      arrowOffsetParent: wrapper as HTMLElement,
      middleware: [native.arrow({ element })],
      expectedMiddleware: [web.arrow({ element: webArrow })],
    });
    expect(result.middlewareData.arrow).toEqual(
      placement === 'bottom' ? { x: 17.5, centerOffset: 0 } : { y: 2.5, centerOffset: 0 },
    );
  },
);

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/test/functional/arrow.test.ts#L100-L131 */
test.each([
  {
    placement: 'bottom' as const,
    padding: 200,
    gap: 0,
    floatingWidth: 80,
    referenceWidth: 40,
    referenceX: 120,
  },
  {
    placement: 'bottom-start' as const,
    padding: 20,
    gap: 20,
    floatingWidth: 150,
    referenceWidth: 25,
    referenceX: 5,
  },
])(
  'arrow padding and internal shift for $placement',
  async ({ placement, padding, gap, floatingWidth, referenceWidth, referenceX }) => {
    const rects = {
      reference: { x: referenceX, y: 140, width: referenceWidth, height: 20 },
      floating: { ...defaultRects.floating, width: floatingWidth },
    };
    const result = await position({
      placement,
      rects,
      middleware: [
        native.offset(gap),
        native.shift({ padding: 10 }),
        native.arrow({ element: arrowElement, padding }),
      ],
      expectedMiddleware: [
        web.offset(gap),
        web.shift({ padding: 10 }),
        web.arrow({ element: {} as HTMLElement, padding }),
      ],
    });
    expect(result.y).toBe(160 + gap);
    if (placement === 'bottom') {
      expect(result.middlewareData.arrow?.centerOffset).toBe(0);
    } else {
      expect(result.middlewareData.arrow).toMatchObject({
        x: 20,
        alignmentOffset: -15,
        centerOffset: -15,
      });
    }
  },
);

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/test/functional/decimal-size.test.ts#L5-L16 */
test.each([0, 0.25, 0.5, 0.75])(
  'arrow stays centered with fractional dimensions .%s',
  async (decimalSize) => {
    const width = 80 + decimalSize;
    const result = await position({
      rects: { ...defaultRects, floating: { ...defaultRects.floating, width } },
      middleware: [native.arrow({ element: arrowElement })],
      expectedMiddleware: [web.arrow({ element: {} as HTMLElement })],
    });
    expect(result.middlewareData.arrow).toEqual({ x: (width - 15) / 2, centerOffset: 0 });
  },
);

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/test/functional/flip.test.ts#L6-L202 */
const flipCases: [
  string,
  native.Rect,
  Omit<native.FlipOptions, 'boundary'>,
  native.Placement,
  native.Placement,
][] = [
  [
    'mainAxis false',
    { x: 120, y: 380, width: 40, height: 20 },
    { mainAxis: false },
    'bottom',
    'bottom',
  ],
  ['mainAxis true', { x: 120, y: 380, width: 40, height: 20 }, { mainAxis: true }, 'bottom', 'top'],
  [
    'crossAxis false',
    { x: 280, y: 180, width: 20, height: 20 },
    { crossAxis: false, fallbackPlacements: allPlacements },
    'bottom',
    'bottom',
  ],
  [
    'crossAxis true',
    { x: 280, y: 180, width: 20, height: 20 },
    { crossAxis: true, fallbackPlacements: allPlacements },
    'bottom',
    'top-end',
  ],
  [
    'empty fallbackPlacements',
    { x: 120, y: 380, width: 40, height: 20 },
    { fallbackPlacements: [] },
    'bottom',
    'bottom',
  ],
  [
    'alignment only',
    { x: 95, y: 395, width: 40, height: 10 },
    { crossAxis: 'alignment', fallbackAxisSideDirection: 'end' },
    'left',
    'left',
  ],
];

test.each(flipCases)(
  'flip %s',
  async (_name, referenceRect, options, placement, expectedPlacement) => {
    const result = await position({
      placement,
      rects: { ...defaultRects, reference: referenceRect },
      middleware: [native.flip(options)],
      expectedMiddleware: [web.flip(options)],
    });
    expect(result.placement).toBe(expectedPlacement);
  },
);

test.each(['bestFit', 'initialPlacement'] as const)(
  'flip uses %s when neither placement fits',
  async (fallbackStrategy) => {
    const result = await position({
      placement: 'bottom',
      boundary: { x: 0, y: 150, width: 300, height: 72 },
      rects: { ...defaultRects, floating: { ...defaultRects.floating, height: 40 } },
      middleware: [native.flip({ fallbackStrategy })],
      expectedMiddleware: [web.flip({ fallbackStrategy })],
    });
    expect(result.placement).toBe(fallbackStrategy === 'bestFit' ? 'top' : 'bottom');
  },
);

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/test/functional/flip.test.ts#L65-L139 */
test.each([
  ['top-start', 120, 150],
  ['top', 100, 150],
  ['top-end', 80, 150],
  ['right-start', 160, 180],
  ['right', 160, 175],
  ['right-end', 160, 170],
  ['bottom-end', 80, 200],
  ['bottom', 100, 200],
  ['bottom-start', 120, 200],
  ['left-end', 40, 170],
  ['left', 40, 175],
  ['left-start', 40, 180],
] as const)('flip tries %s from the explicit fallback list', async (placement, x, y) => {
  const options = { fallbackPlacements: allPlacements };
  const result = await position({
    placement: 'top-start',
    boundary: { x, y, width: 80, height: 30 },
    middleware: [native.flip(options)],
    expectedMiddleware: [web.flip(options)],
  });
  expect(result).toMatchObject({ placement, x, y });
});

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/test/functional/flip.test.ts#L163-L173 */
test('flip falls back to the main axis before shift resolves cross-axis overflow', async () => {
  const reference = { x: 285, y: 0, width: 15, height: 10 };
  const options = { fallbackPlacements: ['bottom'] as native.Placement[] };
  const result = await position({
    placement: 'right',
    rects: { ...defaultRects, reference },
    middleware: [native.flip(options), native.shift()],
    expectedMiddleware: [web.flip(options), web.shift()],
  });
  expect(result).toMatchObject({ placement: 'bottom', x: 220, y: 10 });
});

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/test/functional/autoPlacement.test.ts#L6-L130 */
test.each(allPlacements)(
  'autoPlacement selects %s when it has the most space',
  async (placement) => {
    const side = placement.split('-')[0];
    const alignment: native.Alignment | null = placement.endsWith('-start')
      ? 'start'
      : placement.endsWith('-end')
        ? 'end'
        : null;
    const reference = { x: 135, y: 185, width: 30, height: 30 };
    // Force an unambiguous side using an anchor near the opposite edge.
    if (side === 'top') reference.y = 370;
    if (side === 'bottom') reference.y = 0;
    if (side === 'left') reference.x = 270;
    if (side === 'right') reference.x = 0;
    const boundary =
      side === 'left' || side === 'right' ? { x: 0, y: 100, width: 300, height: 200 } : viewport;
    const options = { alignment };
    const result = await position({
      rects: { ...defaultRects, reference },
      boundary,
      middleware: [native.autoPlacement(options)],
      expectedMiddleware: [web.autoPlacement(options)],
    });
    expect(result.placement).toBe(placement);
  },
);

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/test/functional/autoPlacement.test.ts#L132-L231 */
test.each([
  { allowedPlacements: ['top', 'bottom'], x: 135, y: 30, crossAxis: false, placement: 'bottom' },
  { allowedPlacements: ['top', 'bottom'], x: 135, y: 330, crossAxis: false, placement: 'top' },
  { allowedPlacements: ['left', 'right'], x: 30, y: 185, crossAxis: false, placement: 'right' },
  { allowedPlacements: ['left', 'right'], x: 255, y: 185, crossAxis: false, placement: 'left' },
  {
    allowedPlacements: ['top-start', 'top-end', 'bottom-start', 'bottom-end'],
    x: 40,
    y: 330,
    crossAxis: true,
    placement: 'top-start',
  },
  {
    allowedPlacements: ['top-start', 'top-end', 'bottom-start', 'bottom-end'],
    x: 230,
    y: 330,
    crossAxis: true,
    placement: 'top-end',
  },
  {
    allowedPlacements: ['top-start', 'top-end', 'bottom-start', 'bottom-end'],
    x: 40,
    y: 30,
    crossAxis: true,
    placement: 'bottom-start',
  },
  {
    allowedPlacements: ['top-start', 'top-end', 'bottom-start', 'bottom-end'],
    x: 230,
    y: 30,
    crossAxis: true,
    placement: 'bottom-end',
  },
] satisfies {
  allowedPlacements: native.Placement[];
  x: number;
  y: number;
  crossAxis: boolean;
  placement: native.Placement;
}[])(
  'autoPlacement picks $placement from $allowedPlacements',
  async ({ allowedPlacements, x, y, crossAxis, placement }) => {
    const options = { allowedPlacements, crossAxis };
    const result = await position({
      rects: { ...defaultRects, reference: { x, y, width: 30, height: 30 } },
      middleware: [native.autoPlacement(options)],
      expectedMiddleware: [web.autoPlacement(options)],
    });
    expect(result.placement).toBe(placement);
  },
);

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/test/functional/shift.test.ts#L118-L150 */
/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/test/visual/spec/Shift.tsx#L17-L31 */
const limitShiftOffsets: [string, native.LimitShiftOptions['offset']][] = [
  ['0', 0],
  ['50', 50],
  ['-50', -50],
  ['mA: 50', { mainAxis: 50 }],
  ['cA: 50', { crossAxis: 50 }],
  ['fn => r.width/2', ({ rects }) => rects.reference.width / 2],
  ['fn => cA: f.width/2', ({ rects }) => ({ crossAxis: rects.reference.width })],
];

test.each(
  (['top', 'bottom'] as const).flatMap((placement) =>
    limitShiftOffsets.map(([name, offset]) => ({ name, offset, placement })),
  ),
)('limitShift.offset $name at $placement', async ({ offset, placement }) => {
  const reference = { x: 285, y: placement === 'top' ? 5 : 370, width: 40, height: 20 };
  await position({
    placement,
    rects: { ...defaultRects, reference },
    middleware: [native.shift({ crossAxis: true, limiter: native.limitShift({ offset }) })],
    expectedMiddleware: [web.shift({ crossAxis: true, limiter: web.limitShift({ offset }) })],
  });
});

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/test/functional/shift.test.ts#L6-L48 */
test.each(
  [false, true].flatMap((mainAxis) => [false, true].map((crossAxis) => ({ mainAxis, crossAxis }))),
)('shift mainAxis=$mainAxis crossAxis=$crossAxis', async ({ mainAxis, crossAxis }) => {
  const reference = { x: 285, y: 370, width: 40, height: 20 };
  const result = await position({
    rects: { ...defaultRects, reference },
    middleware: [native.shift({ mainAxis, crossAxis })],
    expectedMiddleware: [web.shift({ mainAxis, crossAxis })],
  });
  expect(result).toMatchObject({ x: mainAxis ? 220 : 265, y: crossAxis ? 370 : 390 });
});

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/test/functional/shift.test.ts#L50-L116 */
/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/test/functional/shift.test.ts#L151-L181 */
test.each([
  {
    placement: 'bottom',
    referenceX: -60,
    referenceY: 380,
    mainAxis: true,
    crossAxis: true,
    x: -20,
    y: 370,
  },
  {
    placement: 'bottom',
    referenceX: 320,
    referenceY: 380,
    mainAxis: true,
    crossAxis: true,
    x: 240,
    y: 370,
  },
  {
    placement: 'bottom',
    referenceX: 320,
    referenceY: 380,
    mainAxis: false,
    crossAxis: true,
    x: 220,
    y: 370,
  },
  {
    placement: 'bottom',
    referenceX: 320,
    referenceY: 380,
    mainAxis: true,
    crossAxis: false,
    x: 240,
    y: 370,
  },
  {
    placement: 'top',
    referenceX: 320,
    referenceY: 10,
    mainAxis: true,
    crossAxis: true,
    x: 240,
    y: 0,
  },
  {
    placement: 'top',
    referenceX: 120,
    referenceY: 180,
    mainAxis: true,
    crossAxis: true,
    x: 100,
    y: 140,
  },
  {
    placement: 'bottom',
    referenceX: 120,
    referenceY: 180,
    mainAxis: true,
    crossAxis: true,
    x: 100,
    y: 210,
  },
] satisfies {
  placement: native.Placement;
  referenceX: number;
  referenceY: number;
  mainAxis: boolean;
  crossAxis: boolean;
  x: number;
  y: number;
}[])(
  'shift respects offset and limitShift at $referenceX,$referenceY ($placement) ($mainAxis/$crossAxis)',
  async ({ placement, referenceX, referenceY, mainAxis, crossAxis, x, y }) => {
    const reference = { x: referenceX, y: referenceY, width: 40, height: 20 };
    const result = await position({
      placement,
      rects: { ...defaultRects, reference },
      middleware: [
        native.offset(10),
        native.shift({ crossAxis: true, limiter: native.limitShift({ mainAxis, crossAxis }) }),
      ],
      expectedMiddleware: [
        web.offset(10),
        web.shift({ crossAxis: true, limiter: web.limitShift({ mainAxis, crossAxis }) }),
      ],
    });
    expect(result).toMatchObject({ x, y });
  },
);

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/test/functional/size.test.ts#L8-L31 */
test.each(
  allPlacements.flatMap((placement) => [false, true].map((isRTL) => ({ placement, isRTL }))),
)('size availability for $placement (RTL=$isRTL)', async ({ placement, isRTL }) => {
  const available = jest.fn();
  const expectedAvailable = jest.fn();
  await position({
    placement,
    isRTL,
    rects: { ...defaultRects, floating: { x: 0, y: 0, width: 400, height: 300 } },
    middleware: [
      native.size({
        padding: 10,
        apply({ availableWidth, availableHeight }) {
          available(availableWidth, availableHeight);
        },
      }),
    ],
    expectedMiddleware: [
      web.size({
        padding: 10,
        apply({ availableWidth, availableHeight }) {
          expectedAvailable(availableWidth, availableHeight);
        },
      }),
    ],
  });
  expect(available).toHaveBeenCalled();
  expect(available.mock.lastCall).toEqual(expectedAvailable.mock.lastCall);
});

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/test/functional/size.test.ts#L33-L270 */
test.each([
  { placement: 'bottom', width: 150, height: 250, shiftOrder: 'none', crossAxis: false },
  { placement: 'bottom', width: 250, height: 250, shiftOrder: 'none', crossAxis: false },
  { placement: 'top', width: 150, height: 250, shiftOrder: 'none', crossAxis: false },
  { placement: 'top', width: 250, height: 250, shiftOrder: 'none', crossAxis: false },
  { placement: 'right', width: 250, height: 150, shiftOrder: 'none', crossAxis: false },
  { placement: 'right', width: 250, height: 250, shiftOrder: 'none', crossAxis: false },
  { placement: 'left', width: 250, height: 150, shiftOrder: 'none', crossAxis: false },
  { placement: 'left', width: 250, height: 250, shiftOrder: 'none', crossAxis: false },
  { placement: 'bottom', width: 150, height: 170, shiftOrder: 'before', crossAxis: true },
  { placement: 'bottom', width: 150, height: 300, shiftOrder: 'before', crossAxis: true },
  { placement: 'bottom', width: 150, height: 250, shiftOrder: 'before', crossAxis: false },
  { placement: 'bottom-start', width: 250, height: 150, shiftOrder: 'before', crossAxis: false },
  { placement: 'right-start', width: 250, height: 150, shiftOrder: 'after', crossAxis: false },
] satisfies {
  placement: native.Placement;
  width: number;
  height: number;
  shiftOrder: string;
  crossAxis: boolean;
}[])(
  'size for $placement with boundary $width x $height and shift $shiftOrder (crossAxis=$crossAxis)',
  async ({ placement, width, height, shiftOrder, crossAxis }) => {
    const boundary = { x: 0, y: 0, width, height };
    const floating = { x: 0, y: 0, width: 400, height: 300 };
    const reference = { x: width / 2 - 10, y: height / 2 - 10, width: 20, height: 20 };
    const available = jest.fn();
    const expectedAvailable = jest.fn();
    const apply =
      (check: typeof available) =>
      ({ availableWidth, availableHeight }: { availableWidth: number; availableHeight: number }) =>
        check(availableWidth, availableHeight);
    const arrange = <T>(size: T, shift: T): T[] =>
      shiftOrder === 'before' ? [shift, size] : shiftOrder === 'after' ? [size, shift] : [size];
    await position({
      placement,
      boundary,
      rects: { reference, floating },
      middleware: arrange(native.size({ apply: apply(available) }), native.shift({ crossAxis })),
      expectedMiddleware: arrange(
        web.size({ apply: apply(expectedAvailable) }),
        web.shift({ crossAxis }),
      ),
    });
    expect(available.mock.calls).toEqual(expectedAvailable.mock.calls);
    const [availableWidth, availableHeight] = available.mock.lastCall!;
    expect(availableWidth).toBeGreaterThan(0);
    expect(availableHeight).toBeGreaterThan(0);
    if (shiftOrder === 'before') expect(availableWidth).toBe(width);
    if (shiftOrder === 'before' && crossAxis) expect(availableHeight).toBe(height);
  },
);

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/test/functional/hide.test.ts#L6-L45 */
test.each([
  { referenceX: 120, hidden: false, escaped: false },
  { referenceX: 120, hidden: false, escaped: true },
  { referenceX: -45, hidden: true, escaped: false },
  { referenceX: -65, hidden: true, escaped: true },
])(
  'hide at $referenceX (hidden=$hidden escaped=$escaped)',
  async ({ referenceX, hidden, escaped }) => {
    const rects = { ...defaultRects, reference: { ...defaultRects.reference, x: referenceX } };
    const height = escaped && !hidden ? 200 : viewport.height;
    const referenceBoundary = { ...viewport, height };
    const result = await position({
      rects,
      referenceBoundary,
      middleware: [native.hide(), native.hide({ strategy: 'escaped' })],
      expectedMiddleware: [web.hide(), web.hide({ strategy: 'escaped' })],
    });
    expect(result.middlewareData.hide).toMatchObject({ referenceHidden: hidden, escaped });
  },
);

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/test/functional/viewport-boundary.test.ts#L43-L58 */
test.each([
  { x: 0, placement: 'bottom-end', expectedX: 0 },
  { x: 290, placement: 'bottom-start', expectedX: 220 },
] as const)(
  'shift keeps the RTL floating element at the window edge $expectedX',
  async ({ x, placement, expectedX }) => {
    const rects = { ...defaultRects, reference: { ...defaultRects.reference, x, width: 10 } };
    const result = await position({
      placement,
      isRTL: true,
      rects,
      middleware: [native.shift()],
      expectedMiddleware: [web.shift()],
    });
    expect(result).toMatchObject({ x: expectedX, y: 200, placement });
  },
);

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/test/functional/size.test.ts#L195-L250 */
test.each([
  { placement: 'right-start', y: 10, availableHeight: 140 },
  { placement: 'right-end', y: 10, availableHeight: 30 },
  { placement: 'left-start', y: 120, availableHeight: 30 },
  { placement: 'left-end', y: 120, availableHeight: 140 },
] as const)(
  'size before shift retains the $placement alignment constraint',
  async ({ placement, y, availableHeight }) => {
    const boundary = { x: 0, y: 0, width: 300, height: 150 };
    const reference = { x: 140, y, width: 20, height: 20 };
    const floating = { x: 0, y: 0, width: 80, height: 250 };
    const apply = jest.fn();
    const expectedApply = jest.fn();
    const options = { crossAxis: 'alignment', flipAlignment: false } as const;
    const result = await position({
      placement,
      boundary,
      rects: { reference, floating },
      middleware: [native.flip(options), native.size({ apply }), native.shift()],
      expectedMiddleware: [web.flip(options), web.size({ apply: expectedApply }), web.shift()],
    });
    expect(result.placement).toBe(placement);
    expect(apply.mock.lastCall?.[0].availableHeight).toBe(availableHeight);
    expect(expectedApply.mock.lastCall?.[0].availableHeight).toBe(availableHeight);
  },
);
