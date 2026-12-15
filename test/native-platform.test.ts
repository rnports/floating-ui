import { computePosition, hide, inline, rectToClientRect, shift, size } from '@floating-ui/core';
import type { ViewInstance } from 'react-native';

import type { InlineOptions, Placement, Rect } from '../packages/floating-ui/src';
import { createPlatform as createNativePlatform } from '../packages/floating-ui/src/platform';

const clipping = { viewport: { x: 0, y: 0, width: 300, height: 400 }, ancestors: [] };

const geometry = {
  reference: { x: 120, y: 140, width: 40, height: 20 },
  floating: { width: 80, height: 30 },
  origin: { x: 20, y: 30 },
  isRTL: true,
};

function createPlatform(
  options: Omit<
    Parameters<typeof createNativePlatform>[0],
    'measureDimensions' | 'getClippingGeometry'
  > &
    Partial<Pick<Parameters<typeof createNativePlatform>[0], 'getClippingGeometry'>>,
) {
  return createNativePlatform({
    getClippingGeometry: jest.fn().mockRejectedValue(new Error('Unexpected clipping read')),
    ...options,
    measureDimensions: async (element) => {
      const { width, height } = element === 'reference' ? geometry.reference : geometry.floating;
      return { width, height };
    },
  });
}

test.each([
  { boundary: 'document' },
  { boundary: [{ x: 0, y: 0, width: Infinity, height: 10 }] },
  { rootBoundary: { x: 0, y: 0, width: 10, height: -1 } },
])('rejects invalid RN clipping boundaries: %j', async (options) => {
  const reference = {} as ViewInstance;
  const floating = {} as ViewInstance;
  const getClippingGeometry = jest.fn();
  const platform = createPlatform({ geometry, reference, floating, getClippingGeometry });
  await expect(
    platform.getClippingRect({ element: floating, strategy: 'absolute', ...options } as Parameters<
      typeof platform.getClippingRect
    >[0]),
  ).rejects.toThrow('clipping boundaries must be window-coordinate rects');
  expect(getClippingGeometry).not.toHaveBeenCalled();
});

test('converts native window geometry into the floating parent coordinate space', async () => {
  const reference = {} as ViewInstance;
  const floating = {} as ViewInstance;
  const platform = createPlatform({
    geometry,
    reference,
    floating,
    getClippingGeometry: jest.fn(),
  });
  const result = await computePosition(reference, floating, {
    platform,
    placement: 'bottom-start',
  });
  expect([result.x, result.y]).toEqual([60, 130]);
});

test('uses native geometry for reference and floating dimensions', async () => {
  const reference = {} as ViewInstance;
  const floating = {} as ViewInstance;
  const platform = createPlatform({
    geometry,
    reference,
    floating,
    getClippingGeometry: jest.fn(),
  });
  expect(await platform.getDimensions!(reference)).toEqual({ width: 40, height: 20 });
  expect(await platform.getDimensions!(floating)).toEqual({ width: 80, height: 30 });
});

test('uses cached clipping and requests missing clipping for the correct element', async () => {
  const reference = {} as ViewInstance;
  const floating = {} as ViewInstance;
  const getClippingGeometry = jest.fn().mockResolvedValue(clipping);
  const platform = createPlatform({
    geometry: {
      ...geometry,
      referenceClipping: { ...clipping, ancestors: [{ x: 20, y: 30, width: 100, height: 100 }] },
    },
    reference,
    floating,
    getClippingGeometry,
  });
  expect(await platform.getClippingRect!({ element: reference } as never)).toEqual({
    x: 20,
    y: 30,
    width: 100,
    height: 100,
  });
  expect(await platform.getClippingRect!({ element: floating } as never)).toEqual({
    x: 0,
    y: 0,
    width: 300,
    height: 400,
  });
  expect(getClippingGeometry).toHaveBeenCalledWith('floating', true);
});

test('preserves negative clipping extents when an ancestor is outside the viewport', async () => {
  const reference = {} as ViewInstance;
  const floating = {} as ViewInstance;
  const platform = createPlatform({
    geometry: {
      ...geometry,
      floatingClipping: { ...clipping, ancestors: [{ x: 500, y: 120, width: 200, height: 200 }] },
    },
    reference,
    floating,
  });
  await expect(
    platform.getClippingRect({
      element: floating,
      boundary: 'clippingAncestors',
      rootBoundary: 'viewport',
      strategy: 'absolute',
    }),
  ).resolves.toEqual({ x: 500, y: 120, width: -200, height: 200 });
});

test.each([
  ['viewport', 180],
  ['layoutViewport', 320],
] as const)('shifts against %s while still clipping to ancestors', async (rootBoundary, expectedY) => {
  const reference = {} as ViewInstance;
  const floating = {} as ViewInstance;
  const getClippingGeometry = jest.fn();
  const platform = createPlatform({
    geometry: {
      ...geometry,
      reference: { ...geometry.reference, y: 360 },
      floatingClipping: {
        viewport: { x: 0, y: 0, width: 300, height: 240 },
        layoutViewport: { x: 0, y: 0, width: 300, height: 400 },
        ancestors: [{ x: 0, y: 0, width: 300, height: 380 }],
      },
    },
    reference,
    floating,
    getClippingGeometry,
  });
  const result = await computePosition(reference, floating, {
    platform,
    placement: 'bottom',
    middleware: [shift({ rootBoundary, crossAxis: true })],
  });
  expect(result.y).toBe(expectedY);
  expect(getClippingGeometry).not.toHaveBeenCalled();
});

test('reads both viewport boundaries with one window measurement', async () => {
  const reference = {} as ViewInstance;
  const floating = {} as ViewInstance;
  const viewport = { x: 0, y: 20, width: 300, height: 220 };
  const layoutViewport = { ...viewport, height: 380 };
  const getClippingGeometry = jest.fn().mockResolvedValue({ viewport, layoutViewport, ancestors: [] });
  const platform = createPlatform({ geometry, reference, floating, getClippingGeometry });
  const options = { element: floating, boundary: [], strategy: 'absolute' as const };
  await expect(platform.getClippingRect({ ...options, rootBoundary: 'viewport' })).resolves.toEqual(viewport);
  await expect(platform.getClippingRect({ ...options, rootBoundary: 'layoutViewport' })).resolves.toEqual(layoutViewport);
  expect(getClippingGeometry).toHaveBeenCalledTimes(1);
  expect(getClippingGeometry).toHaveBeenCalledWith('floating', false);
});

test('reports an outdated native build when the layout viewport is requested', async () => {
  const reference = {} as ViewInstance;
  const floating = {} as ViewInstance;
  const platform = createPlatform({
    geometry: { ...geometry, floatingClipping: clipping },
    reference,
    floating,
  });
  await expect(platform.getClippingRect({
    element: floating, boundary: 'clippingAncestors', rootBoundary: 'layoutViewport', strategy: 'absolute',
  })).rejects.toThrow('layoutViewport requires rebuilding the native app');
});

test('viewport-only clipping leaves ancestor clipping lazy', async () => {
  const reference = {} as ViewInstance;
  const floating = {} as ViewInstance;
  const getClippingGeometry = jest.fn().mockResolvedValue(clipping);
  const platform = createPlatform({ geometry, reference, floating, getClippingGeometry });
  const apply = jest.fn();

  await computePosition(reference, floating, {
    platform,
    middleware: [shift({ boundary: { x: 0, y: 0, width: 300, height: 180 } }), size({ apply })],
  });

  expect(apply).toHaveBeenCalledWith(expect.objectContaining({ availableHeight: 240 }));
  expect(getClippingGeometry.mock.calls).toEqual([
    ['floating', false],
    ['floating', true],
  ]);
});

test('aligns the floating top center with the anchor under parent scaling', async () => {
  const reference = {} as ViewInstance;
  const floating = {} as ViewInstance;
  const platform = createPlatform({
    geometry: { ...geometry, origin: { x: 40, y: 120, scaleX: 0.8, scaleY: 0.5 } },
    reference,
    floating,
    getClippingGeometry: jest.fn(),
  });
  const { x, y } = await computePosition(reference, floating, { platform, placement: 'bottom' });
  expect(40 + (x + 40) * 0.8).toBeCloseTo(140);
  expect(120 + y * 0.5).toBeCloseTo(160);
});

test.each([
  [{ rootBoundary: { x: 0, y: 0, width: 300, height: 180 } }, 150],
  [
    {
      boundary: { x: 0, y: 0, width: 300, height: 175 },
      rootBoundary: { x: 0, y: 0, width: 300, height: 180 },
    },
    145,
  ],
  [
    {
      boundary: Object.freeze([
        { x: 0, y: 0, width: 300, height: 175 },
        { x: 0, y: 0, width: 300, height: 170 },
      ]),
      rootBoundary: { x: 0, y: 0, width: 300, height: 180 },
    },
    140,
  ],
])('honors custom clipping rectangles %j', async (options, expectedY) => {
  const reference = {} as ViewInstance;
  const floating = {} as ViewInstance;
  const platform = createPlatform({
    geometry: { ...geometry, origin: { x: 0, y: 0 } },
    reference,
    floating,
    getClippingGeometry: jest.fn().mockResolvedValue(clipping),
  });
  const { y } = await computePosition(reference, floating, {
    platform,
    middleware: [shift({ crossAxis: true, ...options })],
  });
  expect(y).toBe(expectedY);
});

test.each([
  { boundary: 'clippingAncestors', rootBoundary: 'viewport' as const, height: 400, query: true },
  {
    boundary: { x: 0, y: 0, width: 300, height: 600 },
    rootBoundary: 'viewport' as const,
    height: 500,
    query: true,
  },
  {
    boundary: 'clippingAncestors',
    rootBoundary: { x: 0, y: 0, width: 300, height: 600 },
    height: 400,
    query: true,
  },
  {
    boundary: { x: 0, y: 0, width: 300, height: 600 },
    rootBoundary: { x: 0, y: 0, width: 300, height: 650 },
    height: 600,
    query: false,
  },
])(
  'selects ancestor and root clipping independently ($height)',
  async ({ boundary, rootBoundary, height, query }) => {
    const reference = {} as ViewInstance;
    const floating = {} as ViewInstance;
    const getClippingGeometry = jest.fn().mockResolvedValue({
      viewport: { x: 0, y: 0, width: 300, height: 500 },
      ancestors: [{ x: 0, y: 0, width: 300, height: 400 }],
    });
    const platform = createPlatform({ geometry, reference, floating, getClippingGeometry });
    expect(
      await platform.getClippingRect({
        element: floating,
        boundary,
        rootBoundary,
        strategy: 'absolute',
      }),
    ).toEqual({ x: 0, y: 0, width: 300, height });
    expect(getClippingGeometry).toHaveBeenCalledTimes(Number(query));
  },
);

test('getElementRects reads virtual rectangles in the sampled offset parent space', async () => {
  const floating = {} as ViewInstance;
  const reference = {
    getBoundingClientRect: () => ({
      x: 80,
      y: 120,
      width: 0,
      height: 0,
      left: 80,
      top: 120,
      right: 80,
      bottom: 120,
    }),
  };
  const scaled = { ...geometry, origin: { ...geometry.origin, scaleX: 2, scaleY: 3 } };
  const platform = createPlatform({
    geometry: scaled,
    reference,
    floating,
    getClippingGeometry: jest.fn(),
  });
  const rects = await platform.getElementRects({ reference, floating, strategy: 'absolute' });
  expect(rects.reference).toEqual({
    x: (80 - scaled.origin.x) / scaled.origin.scaleX,
    y: (120 - scaled.origin.y) / scaled.origin.scaleY,
    width: 0,
    height: 0,
  });
});

test.each([false, true])(
  'virtual reference clipping uses the window unless a context view is present (%s)',
  async (withContext) => {
    const floating = {} as ViewInstance;
    const reference = {
      contextElement: withContext ? ({} as ViewInstance) : undefined,
      getBoundingClientRect: () => ({
        ...geometry.reference,
        top: 140,
        bottom: 160,
        left: 120,
        right: 160,
      }),
    };
    const ancestor = { x: 0, y: 0, width: 100, height: 400 };
    const platform = createPlatform({
      geometry,
      reference,
      floating,
      getClippingGeometry: jest.fn().mockResolvedValue({ ...clipping, ancestors: [ancestor] }),
    });
    const result = await computePosition(reference, floating, { platform, middleware: [hide()] });
    expect(result.middlewareData.hide?.referenceHidden).toBe(withContext);
  },
);

async function positionInline(
  rects: Rect[],
  placement: Placement,
  options: InlineOptions = {},
  isRTL = false,
) {
  const floating = {} as ViewInstance;
  const clientRects = rects.map(rectToClientRect);
  const getClientRects = () => clientRects;
  const left = Math.min(...rects.map((rect) => rect.x));
  const top = Math.min(...rects.map((rect) => rect.y));
  const right = Math.max(...rects.map((rect) => rect.x + rect.width));
  const bottom = Math.max(...rects.map((rect) => rect.y + rect.height));
  const reference = {
    getClientRects,
    getBoundingClientRect: () =>
      rectToClientRect({ x: left, y: top, width: right - left, height: bottom - top }),
  };
  const platform = createPlatform({ geometry: { ...geometry, isRTL }, reference, floating });
  expect(platform.getClientRects!(reference)).toEqual(clientRects);
  return computePosition(reference, floating, {
    platform,
    middleware: [inline(options)],
    placement,
  });
}

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/test/functional/inline.test.ts#L8-L85 */
/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/test/functional/inline.test.ts#L203-L225 */
test.each([
  ['bottom', 'top', false, 130, 120],
  ['top', 'top', false, 130, 80],
  ['bottom', 'bottom', false, 45, 130],
  ['top', 'bottom', false, 45, 90],
  ['left', 'top', false, 60, 100],
  ['left', 'bottom', false, -20, 110],
  ['right', 'bottom', false, 110, 110],
  ['bottom', 'top', true, 50, 120],
  ['bottom', 'bottom', true, 125, 130],
] as const)(
  'inline %s selects the %s disjoined fragment (RTL=%s)',
  async (placement, line, isRTL, x, y) => {
    const first = { x: isRTL ? 80 : 160, y: 140, width: 60, height: 10 };
    const last = { x: isRTL ? 160 : 80, y: 150, width: 50, height: 10 };
    // RTL mirrors which physical fragment is on each line. Supply the pointer in window coordinates.
    const picked = line === 'top' ? first : last;
    const options = { x: picked.x + 2, y: picked.y + 2 };
    await expect(positionInline([first, last], placement, options, isRTL)).resolves.toMatchObject({
      x,
      y,
    });
  },
);

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/test/functional/inline.test.ts#L87-L174 */
test.each([
  ['top', 95, 80],
  ['bottom', 50, 130],
  ['left', -20, 110],
  ['right', 190, 100],
] as const)(
  'inline chooses connected fragments for %s without pointer coordinates',
  async (placement, x, y) => {
    const first = { x: 100, y: 140, width: 110, height: 10 };
    const last = { x: 80, y: 150, width: 60, height: 10 };
    await expect(positionInline([first, last], placement)).resolves.toMatchObject({ x, y });
  },
);

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/test/functional/inline.test.ts#L164-L174 */
test('inline centers along the full side across aligned fragments', async () => {
  const rects = [
    { x: 80, y: 140, width: 110, height: 10 },
    { x: 80, y: 150, width: 70, height: 10 },
    { x: 100, y: 160, width: 80, height: 10 },
  ];
  await expect(positionInline(rects, 'left')).resolves.toMatchObject({ x: -20, y: 105 });
});

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/test/unit/getClientRects.test.ts#L4-L19 */
test('returns no fragments for a virtual reference without getClientRects', () => {
  const reference = { getBoundingClientRect: jest.fn() };
  const floating = {} as ViewInstance;
  const platform = createPlatform({ geometry, reference, floating });
  expect(platform.getClientRects!(reference)).toEqual([]);
});

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/platform/convertOffsetParentRelativeRectToViewportRelativeRect.ts#L35-L68 */
test.each([
  [0.5, 0.5],
  [1, 1],
  [2, 0.75],
])(
  'converts an origin that already includes the scaled border and scroll (%s, %s)',
  async (scaleX, scaleY) => {
    const reference = {} as ViewInstance;
    const floating = {} as ViewInstance;
    // UIKit/Android fold the border and scroll displacement into the sampled origin.
    const origin = { x: 50 + 15 * scaleX, y: 80 + 5 * scaleY, scaleX, scaleY };
    const platform = createPlatform({ geometry: { ...geometry, origin }, reference, floating });
    const rect = { x: 30, y: 40, width: 60, height: 70 };
    expect(
      await platform.convertOffsetParentRelativeRectToViewportRelativeRect!({
        rect,
        offsetParent: origin,
        elements: { reference, floating },
        strategy: 'absolute',
      }),
    ).toEqual({
      x: 50 + 45 * scaleX,
      y: 80 + 45 * scaleY,
      width: 60 * scaleX,
      height: 70 * scaleY,
    });
  },
);
