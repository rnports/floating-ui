import { rectToClientRect } from '@floating-ui/core';
import { NativeModules } from 'react-native';
import { type MeasureOnSuccessCallback, type ViewStyle } from 'react-native';

import { arrow, computePosition, detectOverflow, type Platform } from '../packages/floating-ui/src';
import { computePositionWithGeometry } from '../packages/floating-ui/src/computePosition';

const reference = { tag: 2, measure: jest.fn() };
const floating = { tag: 4, measure: jest.fn() };
const geometry = {
  reference: { x: 120, y: 140, width: 40, height: 20 },
  floating: { width: 80, height: 30 },
  origin: { x: 20, y: 30 },
  isRTL: false,
};
const measure = jest.fn();
const getDimensions = jest.fn();
const getClippingGeometry = jest.fn();

beforeEach(() => {
  jest
    .spyOn(jest.requireActual('react-native'), 'findNodeHandle')
    .mockImplementation((view: unknown) => (view as { tag: number }).tag);
  NativeModules.RNPortsFloatingUIObserver = { measure, getDimensions, getClippingGeometry };
  measure.mockResolvedValue(geometry);
});

afterEach(() => {
  jest.restoreAllMocks();
  measure.mockReset();
  getDimensions.mockReset();
  getClippingGeometry.mockReset();
});

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/platform/getElementRects.ts#L9-L18 */
test('a custom offset parent supplies the same space for placement and overflow', async () => {
  const getOffsetParent = jest.fn(async () => ({ x: 90, y: 70 }));
  const platform: Partial<Platform> = {
    getOffsetParent,
    convertOffsetParentRelativeRectToViewportRelativeRect: ({ rect, offsetParent }) => ({
      ...rect,
      x: rect.x + offsetParent.x,
      y: rect.y + offsetParent.y,
    }),
  };
  const boundary = { x: 0, y: 0, width: 300, height: 400 };
  await expect(
    computePosition(reference, floating, {
      platform,
      middleware: [
        {
          name: 'overflow',
          async fn(state) {
            return { data: await detectOverflow(state, { boundary, rootBoundary: boundary }) };
          },
        },
      ],
    }),
  ).resolves.toMatchObject({
    x: 10,
    y: 90,
    middlewareData: { overflow: { top: -160, bottom: -210, left: -100, right: -120 } },
  });
  expect(getOffsetParent).toHaveBeenCalledWith(floating);
});

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/platform/convertOffsetParentRelativeRectToViewportRelativeRect.ts#L35-L68 */
test.each([false, true])(
  'the same two-axis scale is used for placement and overflow (getScale override: %s)',
  async (overrideScale) => {
    getDimensions.mockResolvedValue({ width: 20, height: 5 });
    const space = overrideScale ? { x: 100, y: 100 } : { x: 100, y: 100, scaleX: 2, scaleY: 4 };
    const boundary = { x: 0, y: 0, width: 200, height: 240 };
    await expect(
      computePosition(reference, floating, {
        platform: {
          getOffsetParent: () => space,
          ...(overrideScale && { getScale: async () => ({ x: 2, y: 4 }) }),
        },
        middleware: [
          {
            name: 'overflow',
            async fn(state) {
              const viewport = await state.platform
                .convertOffsetParentRelativeRectToViewportRelativeRect!({
                rect: state.rects.reference,
                offsetParent: space,
                strategy: state.strategy,
              });
              const dimensions = await state.platform.getDimensions(reference);
              return {
                data: {
                  viewport,
                  dimensions,
                  ...(await detectOverflow(state, { boundary, rootBoundary: boundary })),
                },
              };
            },
          },
        ],
      }),
    ).resolves.toMatchObject({
      x: -20,
      y: 15,
      middlewareData: {
        overflow: {
          viewport: geometry.reference,
          dimensions: { width: 20, height: 5 },
          top: -40,
          right: 10,
          bottom: 10,
          left: -30,
        },
      },
    });
  },
);

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/platform/getDimensions.ts#L5-L8 */
test.each([false, true])(
  'keeps layout dimensions separate from a scaled anchor rect (native dimensions: %s)',
  async (sampled) => {
    const dimensions = { width: 40, height: 20 };
    getDimensions.mockResolvedValue(dimensions);
    const sample = { ...geometry, reference: { ...geometry.reference, width: 80, height: 40 } };
    measure.mockResolvedValue(sample);
    await expect(
      computePositionWithGeometry(
        reference,
        floating,
        {
          middleware: [
            {
              name: 'dimensions',
              async fn(state) {
                return {
                  data: {
                    dimensions: await state.platform.getDimensions(state.elements.reference),
                    rect: state.rects.reference,
                  },
                };
              },
            },
          ],
        },
        sampled ? { ...sample, referenceDimensions: dimensions } : undefined,
      ),
    ).resolves.toMatchObject({
      middlewareData: {
        dimensions: {
          dimensions,
          rect: { x: 100, y: 110, width: 80, height: 40 },
        },
      },
    });
    expect(getDimensions).toHaveBeenCalledTimes(sampled ? 0 : 1);
  },
);

test('requires matching rect conversions for an opaque offset parent', async () => {
  const space = {};
  const getOffsetParent = () => space;
  await expect(
    computePosition(reference, floating, { platform: { getOffsetParent } }),
  ).rejects.toThrow(
    'override getElementRects and convertOffsetParentRelativeRectToViewportRelativeRect together',
  );

  await expect(
    computePosition(reference, floating, {
      platform: {
        getOffsetParent,
        getElementRects: () => ({
          reference: geometry.reference,
          floating: { ...geometry.floating, x: 0, y: 0 },
        }),
        convertOffsetParentRelativeRectToViewportRelativeRect: ({ rect }) => rect,
      },
      middleware: [
        {
          name: 'overflow',
          async fn(state) {
            const boundary = { x: 0, y: 0, width: 300, height: 400 };
            return { data: await detectOverflow(state, { boundary, rootBoundary: boundary }) };
          },
        },
      ],
    }),
  ).resolves.toMatchObject({ x: 100, y: 160, middlewareData: { overflow: { left: -100 } } });
});

test('a virtual reference with x and y properties still clips against its context element', async () => {
  const viewport = { x: 0, y: 0, width: 300, height: 400 };
  getClippingGeometry.mockResolvedValue({ viewport, ancestors: [{ ...viewport, x: 110 }] });
  const virtual = {
    x: 120,
    y: 140,
    contextElement: reference,
    getBoundingClientRect: () => rectToClientRect(geometry.reference),
  };
  await expect(
    computePosition(virtual, floating, {
      middleware: [
        {
          name: 'overflow',
          async fn(state) {
            return { data: await detectOverflow(state, { altBoundary: true }) };
          },
        },
      ],
    }),
  ).resolves.toMatchObject({ middlewareData: { overflow: { left: 10 } } });
});

const plainArrow = {
  measure: jest.fn(),
  offsetWidth: 10,
  offsetHeight: 10,
};
const arrowGeometry = {
  ...geometry,
  reference: { x: 0, y: 10, width: 100, height: 10 },
  floating: { width: 100, height: 30 },
  origin: { x: 0, y: 0 },
};

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/platform/getOffsetParent.ts#L69-L89 */
test('an absolute arrow uses the static transformed containing block skipped by Fabric offsetParent', async () => {
  measure.mockResolvedValue(arrowGeometry);
  const positioned = { ...floating, clientWidth: 140 };
  const transformed = {
    clientWidth: 100,
    parentElement: positioned,
    __internalInstanceHandle: {
      stateNode: {
        canonical: {
          currentProps: {
            style: [{ position: 'static' }, { transform: [{ scale: 2 }] }],
          },
        },
      },
    },
  };
  const element = {
    ...plainArrow,
    __internalInstanceHandle: {
      stateNode: { canonical: { currentProps: { style: { position: 'absolute' } } } },
    },
    offsetParent: positioned,
    parentElement: { parentElement: transformed },
  };
  await expect(
    computePosition(reference, positioned, { middleware: [arrow({ element })] }),
  ).resolves.toMatchObject({ middlewareData: { arrow: { x: 45, centerOffset: 0 } } });
});

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/test/functional/arrow.test.ts#L133-L147 */
test('arrow centering uses the containing block inside its borders and ignores visual scaling', async () => {
  measure.mockResolvedValue(arrowGeometry);
  const wrapper = { clientWidth: 50, clientHeight: 20, offsetWidth: 60, offsetHeight: 30 };
  const element = {
    offsetParent: wrapper,
    offsetWidth: 15,
    offsetHeight: 10,
    measure(callback: MeasureOnSuccessCallback) {
      callback(0, 0, 30, 40, 0, 0);
    },
  };
  await expect(
    computePosition(reference, floating, { middleware: [arrow({ element })] }),
  ).resolves.toMatchObject({ middlewareData: { arrow: { x: 17.5, centerOffset: 0 } } });
  await expect(
    computePosition(reference, floating, { placement: 'right', middleware: [arrow({ element })] }),
  ).resolves.toMatchObject({ middlewareData: { arrow: { y: 5, centerOffset: 0 } } });
});

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/platform/getOffsetParent.ts#L69-L89 */
test.each([
  { name: 'filter', style: { filter: [{ brightness: 2 }] }, x: 45 },
  { name: 'filter none', style: { filter: 'none' }, x: 65 },
  { name: 'empty filter', style: { filter: [] }, x: 65 },
  {
    name: 'filter on display contents',
    style: { display: 'contents', filter: [{ brightness: 2 }] },
    x: 65,
  },
] satisfies { name: string; style: ViewStyle; x: number }[])(
  'an absolute arrow chooses the correct padding box for $name',
  async ({ style, x }) => {
    measure.mockResolvedValue(arrowGeometry);
    const positioned = { ...floating, clientWidth: 140 };
    const parent = {
      clientWidth: 100,
      parentElement: positioned,
      __internalInstanceHandle: {
        stateNode: { canonical: { currentProps: { style: { position: 'static', ...style } } } },
      },
    };
    const element = {
      ...plainArrow,
      __internalInstanceHandle: {
        stateNode: { canonical: { currentProps: { style: { position: 'absolute' } } } },
      },
      offsetParent: positioned,
      parentElement: parent,
    };
    await expect(
      computePosition(reference, positioned, { middleware: [arrow({ element })] }),
    ).resolves.toMatchObject({ middlewareData: { arrow: { x, centerOffset: 0 } } });
  },
);
