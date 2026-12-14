import { rectToClientRect } from '@floating-ui/core';
import {
  computePosition as computePositionWeb,
  detectOverflow as detectOverflowWeb,
  platform as platformWeb,
} from '@floating-ui/react-dom';
import { findNodeHandle, NativeModules } from 'react-native';

import * as native from '../packages/floating-ui/src';

jest
  .spyOn(jest.requireActual('react-native'), 'findNodeHandle')
  .mockImplementation((view: unknown) => (view as { tag: number }).tag);

const observer = {
  bindAncestorScroll: jest.fn(),
  bindAncestorResize: jest.fn(),
  bindLayoutShift: jest.fn(),
  bindElementResize: jest.fn(),
  bindAnimationFrame: jest.fn(),
  unbindGroup: jest.fn(),
  measure: jest.fn(),
  getDimensions: jest.fn(),
  getElementDimensions: jest.fn(),
  getClippingGeometry: jest.fn(),
  addListener: jest.fn(),
  removeListeners: jest.fn(),
};
const reference = { tag: 12, measure: jest.fn() };
const floating = { tag: 14, measure: jest.fn() };
const geometry = {
  reference: { x: 120, y: 140, width: 40, height: 20 },
  floating: { width: 80, height: 30 },
  origin: { x: 20, y: 30 },
  isRTL: false,
};

beforeEach(() => {
  jest.clearAllMocks();
  observer.getElementDimensions.mockReset();
  NativeModules.RNPortsFloatingUIObserver = observer;
  observer.measure.mockResolvedValue(geometry);
  observer.getDimensions.mockResolvedValue(geometry.floating);
  observer.getClippingGeometry.mockResolvedValue({
    viewport: { x: 0, y: 0, width: 300, height: 400 },
    ancestors: [],
  });
});

afterAll(() => jest.restoreAllMocks());

test('computePosition uses the window sample with no useFloating registration', async () => {
  await expect(
    native.computePosition(reference, floating, { middleware: [native.offset(8)] }),
  ).resolves.toMatchObject({ x: 80, y: 138, placement: 'bottom', strategy: 'absolute' });
  expect(observer.measure).toHaveBeenCalledWith(12, 14);
  expect(observer.bindAncestorScroll).not.toHaveBeenCalled();
});

test.each([true, false])(
  'arrow rejects a missing legacy host even if measure would call back: %s',
  async (callsBack) => {
    const missing = Object.assign(new Error('Arrow host is not attached'), {
      code: 'E_VIEW_NOT_FOUND',
    });
    observer.getElementDimensions.mockRejectedValueOnce(missing);
    const element = {
      tag: 16,
      measure: jest.fn((callback: () => void) => {
        if (callsBack) callback();
      }),
    };
    const result = native.computePosition(reference, floating, {
      middleware: [native.arrow({ element })],
    });
    const settled = result.then(
      () => 'resolved',
      (error) => error,
    );
    await expect(
      Promise.race([settled, new Promise((resolve) => setImmediate(() => resolve('pending')))]),
    ).resolves.toBe(missing);
    expect(element.measure).not.toHaveBeenCalled();
  },
);

test('arrow rejects a detached Fabric host', async () => {
  const element = {
    tag: 16,
    measure: jest.fn(),
    isConnected: false,
    offsetWidth: 0,
    offsetHeight: 0,
  };
  await expect(
    native.computePosition(reference, floating, { middleware: [native.arrow({ element })] }),
  ).rejects.toMatchObject({ code: 'E_VIEW_NOT_FOUND' });
  expect(observer.getElementDimensions).not.toHaveBeenCalled();
});

test.each([false, true])('arrow accepts zero layout width (Fabric offsets: %s)', async (fabric) => {
  if (!fabric) observer.getElementDimensions.mockResolvedValueOnce({ width: 0, height: 8 });
  const element = {
    tag: 16,
    measure: jest.fn((cb) => cb(0, 0, 0, 8)),
    ...(fabric && { offsetWidth: 0, offsetHeight: 8 }),
  };
  await expect(
    native.computePosition(reference, floating, { middleware: [native.arrow({ element })] }),
  ).resolves.toMatchObject({ middlewareData: { arrow: { x: 40 } } });
  if (fabric) expect(observer.getElementDimensions).not.toHaveBeenCalled();
  else expect(observer.getElementDimensions).toHaveBeenCalledWith(16);
  expect(element.measure).not.toHaveBeenCalled();
});

test('arrow rejects invalid native dimensions', async () => {
  observer.getElementDimensions.mockResolvedValueOnce({ width: NaN, height: 8 });
  const element = { tag: 16, measure: jest.fn() };
  await expect(
    native.computePosition(reference, floating, { middleware: [native.arrow({ element })] }),
  ).rejects.toThrow('received invalid dimensions');
});

test('arrow respects custom platform dimensions without reading the native host', async () => {
  const element = { measure: jest.fn() };
  const getDimensions = jest.fn((host: unknown) =>
    host === element ? { width: 16, height: 8 } : geometry.floating,
  );
  await expect(
    native.computePosition(reference, floating, {
      middleware: [native.arrow({ element })],
      platform: { getDimensions },
    }),
  ).resolves.toMatchObject({ middlewareData: { arrow: { x: 32 } } });
  expect(getDimensions).toHaveBeenCalledWith(element);
  expect(observer.getElementDimensions).not.toHaveBeenCalled();
});

test('computePosition rejects an unresolved host before calling native measure', async () => {
  await expect(native.computePosition({ measure: jest.fn() }, floating)).rejects.toThrow(
    'requires mounted host views',
  );
  expect(observer.measure).not.toHaveBeenCalled();
});

test('computePosition reports a development build that lacks standalone measure', async () => {
  NativeModules.RNPortsFloatingUIObserver = { ...observer, measure: undefined };
  await expect(native.computePosition(reference, floating)).rejects.toThrow(
    'requires rebuilding the app with the standalone measurement interface',
  );
});

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/index.ts#L15-L34 */
test('computePosition uses a complete custom platform without measuring hosts', async () => {
  const platform = {
    getElementRects: () => ({
      reference: { x: 10, y: 20, width: 40, height: 20 },
      floating: { x: 0, y: 0, width: 80, height: 30 },
    }),
    getDimensions: () => ({ width: 80, height: 30 }),
    getClippingRect: () => ({ x: 0, y: 0, width: 300, height: 400 }),
    isRTL: () => false,
  };
  observer.measure.mockRejectedValue(
    Object.assign(new Error('No native host'), { code: 'E_VIEW_NOT_FOUND' }),
  );
  const expected = await computePositionWeb({} as Element, {} as HTMLElement, {
    platform: { ...platformWeb, ...platform },
  });
  expect(expected).toMatchObject({ x: -10, y: 40 });
  await expect(native.computePosition(reference, floating, { platform })).resolves.toEqual(
    expected,
  );
  expect(observer.measure).not.toHaveBeenCalled();
  expect(findNodeHandle).not.toHaveBeenCalled();
});

test('computePosition still measures once when a custom platform relies on native rectangles', async () => {
  await expect(
    native.computePosition(reference, floating, {
      platform: { isRTL: () => true },
      placement: 'bottom-start',
    }),
  ).resolves.toMatchObject({ x: 60, y: 130 });
  expect(observer.measure).toHaveBeenCalledTimes(1);
});

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/platform/getElementRects.ts#L5-L26 */
test.each(['reset', 'inline', 'dimensions'] as const)(
  'uses only the required platform reads for %s',
  async (scenario) => {
    let x = 120;
    const virtual = {
      getBoundingClientRect: () => rectToClientRect({ ...geometry.reference, x }),
      getClientRects: () => [
        rectToClientRect({ x: 120, y: 140, width: 60, height: 20 }),
        rectToClientRect({ x: 120, y: 160, width: 40, height: 20 }),
      ],
    };
    const platform = {
      isRTL: () => false,
      getOffsetParent: () => ({ x: 0, y: 0 }),
      getDimensions: () => ({ x: 9, y: 11, ...geometry.floating }),
    };
    observer.measure.mockRejectedValue(new Error('No native host'));
    const result = await native.computePosition(virtual, floating, {
      platform,
      middleware: [
        ...(scenario === 'inline' ? [native.inline()] : []),
        {
          name: 'rects',
          fn({ rects }) {
            if (scenario === 'reset' && x === 120) {
              x += 30;
              return { reset: { rects: true } };
            }
            return { data: rects.floating };
          },
        },
      ],
    });
    expect(result).toMatchObject({
      x: scenario === 'reset' ? 130 : 100,
      y: scenario === 'inline' ? 180 : 160,
    });
    if (scenario === 'dimensions') {
      expect(result.middlewareData.rects).toEqual({ x: 0, y: 0, width: 80, height: 30 });
    }
    expect(observer.measure).not.toHaveBeenCalled();
  },
);

test('computePosition honors a rectangle reset after a standalone size middleware applies layout', async () => {
  const clipping = { viewport: { x: 0, y: 0, width: 300, height: 400 }, ancestors: [] };
  const before = { ...geometry, floatingClipping: clipping };
  const after = { ...before, floating: { ...geometry.floating, width: 100 } };
  observer.measure.mockResolvedValue(before);
  observer.getClippingGeometry.mockResolvedValue(clipping);
  const apply = jest.fn(() => {
    observer.measure.mockResolvedValue(after);
    observer.getDimensions.mockResolvedValue(after.floating);
  });

  await expect(
    native.computePosition(reference, floating, { middleware: [native.size({ apply })] }),
  ).resolves.toMatchObject({ x: 70, y: 130 });
  expect(apply).toHaveBeenCalledTimes(2);
});

test('context-less virtual references use the floating window and their current JS coordinates', async () => {
  const virtualReference = {
    getBoundingClientRect: () => ({
      x: 50,
      y: 60,
      width: 0,
      height: 0,
      top: 60,
      bottom: 60,
      left: 50,
      right: 50,
    }),
  };
  await expect(native.computePosition(virtualReference, floating)).resolves.toMatchObject({
    x: -10,
    y: 30,
  });
  expect(observer.measure).toHaveBeenCalledWith(0, 14);
  expect(findNodeHandle).not.toHaveBeenCalledWith(virtualReference);
});

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/middleware.ts#L42-L45 */
test('public detectOverflow uses Core even when the platform overrides middleware overflow', async () => {
  const overrideResult = { top: 99, right: 99, bottom: 99, left: 99 };
  const detectOverflow = jest.fn(async () => overrideResult);
  const boundary = { x: 0, y: 0, width: 300, height: 400 };
  const { middlewareData } = await native.computePosition(reference, floating, {
    platform: { detectOverflow },
    middleware: [
      {
        name: 'overflow',
        async fn(state) {
          const options = { boundary, rootBoundary: boundary };
          // The fixture compares the same geometry through the native and DOM type boundaries.
          const webState = state as unknown as Parameters<typeof detectOverflowWeb>[0];
          const webResult = await detectOverflowWeb(webState, options);
          return {
            data: {
              actual: await native.detectOverflow(state, options),
              expected: webResult,
              override: await state.platform.detectOverflow(state, options),
            },
          };
        },
      },
    ],
  });
  expect(middlewareData.overflow).toEqual({
    actual: { top: -160, right: -120, bottom: -210, left: -100 },
    expected: { top: -160, right: -120, bottom: -210, left: -100 },
    override: overrideResult,
  });
  expect(detectOverflow).toHaveBeenCalledTimes(1);
});

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/autoUpdate.ts#L237-L263 */
/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/test/functional/placement.test.ts */
test.each([
  ['top-start', [100, 80], [60, 80]],
  ['top', [80, 80], [80, 80]],
  ['top-end', [60, 80], [100, 80]],
  ['right-start', [140, 110], [140, 110]],
  ['right', [140, 105], [140, 105]],
  ['right-end', [140, 100], [140, 100]],
  ['bottom-end', [60, 130], [100, 130]],
  ['bottom', [80, 130], [80, 130]],
  ['bottom-start', [100, 130], [60, 130]],
  ['left-end', [20, 100], [20, 100]],
  ['left', [20, 105], [20, 105]],
  ['left-start', [20, 110], [20, 110]],
] as const)(
  'positions %s in both directions using the floating view direction',
  async (placement, ltr, rtl) => {
    for (const [isRTL, [x, y]] of [
      [false, ltr],
      [true, rtl],
    ] as const) {
      observer.measure.mockResolvedValue({ ...geometry, isRTL });
      await expect(
        native.computePosition(reference, floating, { placement }),
      ).resolves.toMatchObject({ placement, x, y });
    }
    // The upstream LTR scenario grows the floating box to 200 by 200.
    observer.measure.mockResolvedValue({ ...geometry, floating: { width: 200, height: 200 } });
    const resized = {
      'top-start': [100, -90],
      top: [20, -90],
      'top-end': [-60, -90],
      'right-start': [140, 110],
      right: [140, 20],
      'right-end': [140, -70],
      'bottom-end': [-60, 130],
      bottom: [20, 130],
      'bottom-start': [100, 130],
      'left-end': [-100, -70],
      left: [-100, 20],
      'left-start': [-100, 110],
    };
    const [x, y] = resized[placement];
    await expect(native.computePosition(reference, floating, { placement })).resolves.toMatchObject(
      { placement, x, y },
    );
  },
);

test('rejects a native sample without the floating view direction', async () => {
  observer.measure.mockResolvedValue({ ...geometry, isRTL: undefined });
  await expect(
    native.computePosition(reference, floating, { placement: 'bottom-start' }),
  ).rejects.toThrow('received invalid geometry');
});

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/test/functional/hide.test.ts#L79-L129 */
/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/test/functional/size.test.ts#L148-L160 */
test.each([false, true])(
  'flip and size fit the floating clipping boundary (clips=%s)',
  async (clips) => {
    const viewport = { x: 20, y: 30, width: 170, height: 160 };
    const floatingClipping = {
      viewport,
      ancestors: clips ? [{ ...viewport, y: 90, height: 100 }] : [],
    };
    const referenceClipping = { viewport, ancestors: [] };
    const before = {
      ...geometry,
      floatingClipping,
      referenceClipping,
      floating: { width: 160, height: 80 },
    };
    observer.measure.mockResolvedValue(before);
    observer.getClippingGeometry.mockImplementation((_ref, _float, element) =>
      Promise.resolve(element === 'reference' ? referenceClipping : floatingClipping),
    );
    const apply = jest.fn(({ availableWidth, availableHeight }) => {
      const floating = {
        width: Math.min(160, availableWidth),
        height: Math.min(80, availableHeight),
      };
      observer.measure.mockResolvedValue({ ...before, floating });
      observer.getDimensions.mockResolvedValue(floating);
    });

    const result = await native.computePosition(reference, floating, {
      middleware: [
        native.hide(),
        native.hide({ strategy: 'escaped' }),
        native.flip(),
        native.shift(),
        native.size({ apply }),
      ],
    });
    expect(result).toMatchObject({
      x: 10,
      y: clips ? 60 : 30,
      placement: 'top',
      middlewareData: { hide: { referenceHidden: false, escaped: false } },
    });
    expect(apply.mock.lastCall?.[0]).toMatchObject({
      availableWidth: 170,
      availableHeight: clips ? 50 : 110,
    });
    expect(apply).toHaveBeenCalledTimes(clips ? 2 : 1);
  },
);
