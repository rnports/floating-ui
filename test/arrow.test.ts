import { computePosition } from '@floating-ui/core';
import type { ViewInstance } from 'react-native';

import { createPlatform } from '../packages/floating-ui/src/platform';
import { arrow } from '../packages/floating-ui/src/reactiveMiddleware';

const geometry = {
  reference: { x: 120, y: 140, width: 40, height: 20 },
  floating: { width: 80, height: 30 },
  origin: { x: 20, y: 30 },
  isRTL: false,
};
const arrowView = { offsetWidth: 12, offsetHeight: 12 };

async function position(middleware: ReturnType<typeof arrow>) {
  const reference = {} as ViewInstance;
  const floating = {} as ViewInstance;
  return computePosition(reference, floating, {
    placement: 'bottom',
    middleware: [middleware],
    platform: createPlatform({
      geometry,
      reference,
      floating,
      getClippingGeometry: jest.fn(),
      measureDimensions: async () => geometry.floating,
    }),
  });
}

test('accepts a direct native arrow view', async () => {
  const result = await position(arrow({ element: arrowView as never }));
  expect(result.middlewareData.arrow?.x).toBe(34);
});

test('resolves derivable arrow options for each positioning pass', async () => {
  const derive = jest.fn(() => ({ element: arrowView as never, padding: 2 }));
  const result = await position(arrow(derive));
  expect(derive).toHaveBeenCalledTimes(1);
  expect(result.middlewareData.arrow?.x).toBe(34);
});

test('waits for an arrow ref to mount instead of measuring a missing view', async () => {
  const result = await position(arrow({ element: { current: null } as never }));
  expect(result.middlewareData.arrow?.x).toBeUndefined();
});

test('accepts the RN middleware dependency argument', () => {
  const options = { element: arrowView as never };
  expect(arrow(options, [1]).options).toEqual([options, [1]]);
});
