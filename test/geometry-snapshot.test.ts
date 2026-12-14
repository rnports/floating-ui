import { rectToClientRect } from '@floating-ui/core';
import { findNodeHandle, NativeModules } from 'react-native';

import { flip, hide, inline, size, type Middleware } from '../packages/floating-ui/src';
import { computePositionWithGeometry } from '../packages/floating-ui/src/computePosition';

jest.spyOn(jest.requireActual('react-native'), 'findNodeHandle');

const reference = { tag: 12, measure: jest.fn() };
const floating = { tag: 14, measure: jest.fn() };
const rects = {
  reference: { x: 120, y: 140, width: 40, height: 20 },
  floating: { width: 80, height: 30 },
  origin: { x: 20, y: 30 },
  isRTL: false,
};
const clipping = { viewport: { x: 0, y: 0, width: 260, height: 170 }, ancestors: [] };
const observer = {
  measure: jest.fn(),
  getClippingGeometry: jest.fn(),
  getDimensions: jest.fn(),
};

beforeEach(() => {
  jest.clearAllMocks();
  (findNodeHandle as jest.Mock).mockImplementation((view: { tag: number }) => view.tag);
  NativeModules.RNPortsFloatingUIObserver = observer;
  observer.measure.mockResolvedValue(rects);
  observer.getClippingGeometry.mockResolvedValue(clipping);
  observer.getDimensions.mockResolvedValue(rects.floating);
});

const compute = (geometry?: Parameters<typeof computePositionWithGeometry>[3]) =>
  computePositionWithGeometry(reference, floating, { middleware: [flip()] }, geometry);

test('missing, partial and complete event snapshots yield identical placement', async () => {
  const expected = await compute();
  expect(expected).toMatchObject({ placement: 'top', x: 80, y: 80 });
  expect(observer.measure).toHaveBeenCalledTimes(1);
  expect(observer.getClippingGeometry).toHaveBeenCalledTimes(1);

  await expect(compute(rects)).resolves.toEqual(expected);
  expect(observer.measure).toHaveBeenCalledTimes(1);
  expect(observer.getClippingGeometry).toHaveBeenCalledTimes(2);

  await expect(compute({ floatingClipping: clipping })).resolves.toEqual(expected);
  expect(observer.measure).toHaveBeenCalledTimes(2);
  expect(observer.getClippingGeometry).toHaveBeenCalledTimes(2);

  await expect(compute({ ...rects, floatingClipping: clipping })).resolves.toEqual(expected);
  expect(observer.measure).toHaveBeenCalledTimes(2);
  expect(observer.getClippingGeometry).toHaveBeenCalledTimes(2);
});

test('a viewport-only snapshot fetches clipping ancestors when middleware needs them', async () => {
  const ancestor = { x: 0, y: 0, width: 260, height: 170 };
  const viewport = { ...clipping.viewport, height: 400 };
  observer.getClippingGeometry.mockResolvedValue({
    viewport,
    ancestors: [ancestor],
    includesAncestors: true,
  });

  await expect(
    compute({ ...rects, floatingClipping: { viewport, ancestors: [], includesAncestors: false } }),
  ).resolves.toMatchObject({ placement: 'top', x: 80, y: 80 });
  expect(observer.getClippingGeometry).toHaveBeenCalledWith(12, 14, 'floating', true);
  expect(observer.measure).not.toHaveBeenCalled();
});

test.each([true, false])(
  'keeps the first viewport when fetching clipping ancestors (snapshot=%s)',
  async (fromSnapshot) => {
    const viewportOnly = { ...clipping, includesAncestors: false };
    observer.getClippingGeometry.mockImplementation((_ref, _floating, _kind, ancestors) =>
      Promise.resolve(
        ancestors
          ? {
              viewport: { ...clipping.viewport, height: 300 },
              ancestors: [],
              includesAncestors: true,
            }
          : viewportOnly,
      ),
    );
    const middleware: Middleware[] = [
      {
        name: 'overflow',
        async fn(state) {
          const before = await state.platform.detectOverflow(state, { boundary: [] });
          const after = await state.platform.detectOverflow(state);
          const repeated = await state.platform.detectOverflow(state, { boundary: [] });
          const combined = await state.platform.detectOverflow(state);
          return {
            data: {
              before: before.bottom,
              after: after.bottom,
              repeated: repeated.bottom,
              combined: combined.bottom,
            },
          };
        },
      },
    ];
    await expect(
      computePositionWithGeometry(
        reference,
        floating,
        { middleware },
        { ...rects, ...(fromSnapshot && { floatingClipping: viewportOnly }) },
      ),
    ).resolves.toMatchObject({
      middlewareData: { overflow: { before: 20, after: 20, repeated: 20, combined: 20 } },
    });
    expect(observer.getClippingGeometry.mock.calls).toEqual([
      ...(!fromSnapshot ? [[12, 14, 'floating', false]] : []),
      [12, 14, 'floating', true],
    ]);
  },
);

test('hide and flip use the same window viewport for both host roles', async () => {
  observer.getClippingGeometry
    .mockResolvedValueOnce(clipping)
    .mockResolvedValue({ viewport: { ...clipping.viewport, height: 300 }, ancestors: [] });
  await expect(
    computePositionWithGeometry(
      reference,
      floating,
      { middleware: [hide(), flip({ boundary: [] })] },
      rects,
    ),
  ).resolves.toMatchObject({ placement: 'top' });
  expect(observer.getClippingGeometry.mock.calls).toEqual([[12, 14, 'reference', true]]);
});

test('inline fragment selection and flip reuse the same event snapshot', async () => {
  const virtual = {
    contextElement: reference,
    getBoundingClientRect: () => rectToClientRect(rects.reference),
    getClientRects: () => [
      rectToClientRect({ ...rects.reference, height: 10 }),
      rectToClientRect({ ...rects.reference, x: 130, y: 150, width: 30, height: 10 }),
    ],
  };
  await expect(
    computePositionWithGeometry(
      virtual,
      floating,
      { middleware: [inline({ x: 135, y: 155 }), flip()] },
      { ...rects, floatingClipping: clipping },
    ),
  ).resolves.toMatchObject({ placement: 'top', x: 80, y: 80 });
  expect(observer.measure).not.toHaveBeenCalled();
  expect(observer.getClippingGeometry).not.toHaveBeenCalled();
});

test('a Core rect reset invalidates native fields with a custom getElementRects', async () => {
  const origin = { x: 0, y: 0 };
  observer.measure.mockResolvedValue({ ...rects, origin });
  const viewportAfterReset = { ...clipping.viewport, height: 300 };
  observer.getClippingGeometry.mockResolvedValue({ viewport: viewportAfterReset, ancestors: [] });
  const getElementRects = jest
    .fn()
    .mockResolvedValue({ reference: rects.reference, floating: { ...rects.floating, x: 0, y: 0 } });
  const overflow = jest.fn();
  const middleware: Middleware[] = [
    {
      name: 'reset',
      async fn(state) {
        overflow((await state.platform.detectOverflow(state)).bottom);
        return state.middlewareData.reset?.done
          ? {}
          : { data: { done: true }, reset: { rects: true } };
      },
    },
  ];
  await computePositionWithGeometry(
    reference,
    floating,
    { middleware, platform: { getElementRects } },
    { ...rects, origin, floatingClipping: clipping },
  );
  expect(getElementRects).toHaveBeenCalledTimes(2);
  expect(overflow.mock.calls).toEqual([[20], [-110]]);
  expect(observer.getClippingGeometry).toHaveBeenCalledTimes(1);
});

test('size rereads layout dimensions and resets without using the event snapshot', async () => {
  observer.getDimensions.mockResolvedValue({ width: 120, height: 30 });
  observer.measure.mockResolvedValue({ ...rects, floating: { width: 120, height: 30 } });
  const apply = jest.fn();
  await expect(
    computePositionWithGeometry(
      reference,
      floating,
      { middleware: [size({ apply })] },
      { ...rects, floatingClipping: clipping },
    ),
  ).resolves.toMatchObject({ x: 60 });
  expect(observer.getDimensions).toHaveBeenCalledWith(12, 14, 'floating');
  expect(observer.measure).toHaveBeenCalledTimes(1);
  expect(apply).toHaveBeenCalledTimes(2);
});

test('a complete event snapshot positions and clips without any bridge call', async () => {
  const convertRect = jest.fn();
  const intersectRects = jest.fn();
  NativeModules.RNPortsFloatingUIObserver = { ...observer, convertRect, intersectRects };
  const result = await compute({
    ...rects,
    floatingClipping: {
      viewport: { ...clipping.viewport, height: 400 },
      ancestors: [clipping.viewport],
    },
  });
  expect(result).toMatchObject({ placement: 'top', x: 80, y: 80 });
  expect(convertRect).not.toHaveBeenCalled();
  expect(intersectRects).not.toHaveBeenCalled();
  expect(observer.measure).not.toHaveBeenCalled();
  expect(observer.getClippingGeometry).not.toHaveBeenCalled();
  expect(observer.getDimensions).not.toHaveBeenCalled();
});

test('reads virtual DOMRect getters in JS', async () => {
  const rect = rects.reference;
  const virtual = {
    getBoundingClientRect: () =>
      Object.create({
        get x() {
          return rect.x;
        },
        get y() {
          return rect.y;
        },
        get width() {
          return rect.width;
        },
        get height() {
          return rect.height;
        },
      }),
  };
  NativeModules.RNPortsFloatingUIObserver = observer;
  await expect(computePositionWithGeometry(virtual, floating, {}, rects)).resolves.toMatchObject({
    placement: 'bottom',
    x: 80,
    y: 130,
  });
  expect(observer.measure).not.toHaveBeenCalled();
});
