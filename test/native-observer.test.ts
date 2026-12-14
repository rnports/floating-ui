import { DeviceEventEmitter, NativeModules } from 'react-native';

import { autoUpdate, computePosition } from '../packages/floating-ui/src';

jest.spyOn(jest.requireActual('react-native'), 'findNodeHandle').mockReturnValue(12);
const reference = { measure: jest.fn() };
const floating = { measure: jest.fn() };

beforeEach(() => {
  NativeModules.RNPortsFloatingUIObserver = undefined;
});

test('explains when the module is absent from the app build', async () => {
  await expect(computePosition(reference, floating)).rejects.toThrow(
    'development build containing RNPortsFloatingUIObserver',
  );
  expect(() => autoUpdate(reference, floating, jest.fn())).toThrow(
    'development build containing RNPortsFloatingUIObserver',
  );
});

test('requires a rebuilt observer before binding a group', () => {
  const observer = { bindAncestorScroll: jest.fn(), addListener: jest.fn() };
  NativeModules.RNPortsFloatingUIObserver = observer;
  expect(() => autoUpdate(reference, floating, jest.fn())).toThrow(
    'rebuilding the app with grouped event subscriptions',
  );
  expect(observer.bindAncestorScroll).not.toHaveBeenCalled();
  expect(observer.addListener).not.toHaveBeenCalled();
});

test('keeps valid partial snapshot fields and treats invalid geometry as a cache miss', () => {
  const observer = {
    bindElementResize: jest.fn(),
    unbindGroup: jest.fn(),
    addListener: jest.fn(),
    removeListeners: jest.fn(),
  };
  NativeModules.RNPortsFloatingUIObserver = observer;
  const update = jest.fn();
  const stop = autoUpdate(reference, floating, update, {
    ancestorResize: false,
    ancestorScroll: false,
    layoutShift: false,
  });
  const id = observer.bindElementResize.mock.lastCall![0];
  const floatingRect = { width: 200, height: 45 };
  DeviceEventEmitter.emit('RNPortsFloatingUIGeometry', {
    id,
    geometry: { origin: { x: 0, y: 0, scaleX: -1 }, floating: floatingRect },
  });
  DeviceEventEmitter.emit('RNPortsFloatingUIGeometry', {
    id,
    geometry: { origin: { x: NaN, y: 0 } },
  });
  expect(update.mock.calls).toEqual([[], [{ floating: floatingRect }], []]);
  stop();
});
