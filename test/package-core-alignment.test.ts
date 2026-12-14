import {
  computePosition as publishedComputePosition,
  detectOverflow as publishedDetectOverflow,
  shift as publishedShift,
} from '@floating-ui/core';
import { NativeModules } from 'react-native';

import { computePosition, detectOverflow, shift, type MiddlewareState } from '../packages/floating-ui/src';

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/core/src/detectOverflow.ts#L85-L116 */
test.each([
  { elementContext: 'floating', width: 20, height: 10 },
  { elementContext: 'reference', width: 0, height: 10 },
  { elementContext: 'reference', width: 20, height: 0 },
  { elementContext: 'reference', width: 0, height: 0 },
] as const)(
  'matches the published Core scale fallback for $elementContext ($width × $height)',
  async ({ elementContext, width, height }) => {
    const floating = { measure: jest.fn() };
    const reference = { measure: jest.fn() };
    const rect = { x: 20, y: 20, width, height };
    const windowOffsetParent = {};
    const state: MiddlewareState = {
      x: 20,
      y: 20,
      placement: 'bottom',
      initialPlacement: 'bottom',
      strategy: 'absolute',
      middlewareData: {},
      elements: { reference, floating },
      rects: { reference: rect, floating: rect },
      platform: {
        detectOverflow: publishedDetectOverflow,
        getElementRects: () => ({ reference: rect, floating: rect }),
        getOffsetParent: () => windowOffsetParent,
        getDimensions: () => ({ width, height }),
        getClippingRect: () => ({
          x: 0,
          y: 0,
          width: 2 * rect.x + 2 * width - 20,
          height: 2 * rect.y + 2 * height - 10,
        }),
        isElement: (element) => element !== windowOffsetParent,
        convertOffsetParentRelativeRectToViewportRelativeRect: ({ rect: local }) => ({
          x: 2 * local.x,
          y: 2 * local.y,
          width: 2 * local.width,
          height: 2 * local.height,
        }),
      },
    };
    const options = { elementContext };
    const expected = await publishedDetectOverflow(state, options);
    // The npm 1.8.0 build uses unit scale for non-element parents.
    expect(expected).toMatchObject({ right: 20, bottom: 10 });
    await expect(detectOverflow(state, options)).resolves.toEqual(expected);
  },
);

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/core/src/computePosition.ts#L32-L34 */
test('built-in shift uses the published Core overflow scale for a non-element offset parent', async () => {
  const reference = { measure: jest.fn() };
  const floating = { measure: jest.fn() };
  const rect = { x: 20, y: 20, width: 20, height: 10 };
  const boundary = { x: 0, y: 0, width: 60, height: 100 };
  const previousObserver = NativeModules.RNPortsFloatingUIObserver;
  const findNodeHandle = jest
    .spyOn(jest.requireActual('react-native'), 'findNodeHandle')
    .mockReturnValue(1);
  NativeModules.RNPortsFloatingUIObserver = {
    measure: jest.fn().mockResolvedValue({
      reference: rect,
      floating: { width: 20, height: 10 },
      origin: { x: 0, y: 0 },
      isRTL: false,
    }),
  };
  try {
    const platform: MiddlewareState['platform'] = {
      detectOverflow: publishedDetectOverflow,
      getOffsetParent: () => null,
      getElementRects: () => ({ reference: rect, floating: { x: 0, y: 0, width: 20, height: 10 } }),
      getClippingRect: () => boundary,
      getDimensions: () => ({ width: 20, height: 10 }),
      convertOffsetParentRelativeRectToViewportRelativeRect: ({ rect }) => ({
        x: 2 * rect.x,
        y: 2 * rect.y,
        width: 2 * rect.width,
        height: 2 * rect.height,
      }),
    };
    const expected = await publishedComputePosition(reference, floating, {
      middleware: [publishedShift()],
      platform,
    });
    expect(expected).toMatchObject({ x: 0, y: 30, middlewareData: { shift: { x: -20, y: 0 } } });
    await expect(
      computePosition(reference, floating, {
        middleware: [shift({ boundary, rootBoundary: boundary })],
        platform: {
          getOffsetParent: platform.getOffsetParent,
          getElementRects: platform.getElementRects,
          convertOffsetParentRelativeRectToViewportRelativeRect:
            platform.convertOffsetParentRelativeRectToViewportRelativeRect,
        },
      }),
    ).resolves.toEqual(expected);
  } finally {
    NativeModules.RNPortsFloatingUIObserver = previousObserver;
    findNodeHandle.mockRestore();
  }
});
