import * as native from '../packages/floating-ui/src';
import { useFloating } from '../packages/floating-ui/src/useFloating';

test('native entry exposes the positioning hook, observer and middleware', () => {
  expect(native.useFloating).toBe(useFloating);
  expect(Object.keys(native).sort()).toEqual([
    'arrow',
    'autoPlacement',
    'autoUpdate',
    'computePosition',
    'detectOverflow',
    'flip',
    'hide',
    'inline',
    'limitShift',
    'offset',
    'shift',
    'size',
    'useFloating',
  ]);
});
