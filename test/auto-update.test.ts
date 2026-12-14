import { rectToClientRect } from '@floating-ui/core';
import { DeviceEventEmitter, findNodeHandle, NativeModules } from 'react-native';

import { autoUpdate } from '../packages/floating-ui/src';

jest.spyOn(jest.requireActual('react-native'), 'findNodeHandle');
const reference = { tag: 12, measure: jest.fn() };
const floating = { tag: 14, measure: jest.fn() };
const observer = {
  bindAncestorScroll: jest.fn(),
  bindAncestorResize: jest.fn(),
  bindLayoutShift: jest.fn(),
  bindElementResize: jest.fn(),
  bindAnimationFrame: jest.fn(),
  unbindGroup: jest.fn(),
  addListener: jest.fn(),
  removeListeners: jest.fn(),
};
const bindings = {
  ancestorScroll: observer.bindAncestorScroll,
  ancestorResize: observer.bindAncestorResize,
  layoutShift: observer.bindLayoutShift,
  elementResize: observer.bindElementResize,
  animationFrame: observer.bindAnimationFrame,
};
const disabled = {
  ancestorScroll: false,
  ancestorResize: false,
  layoutShift: false,
  elementResize: false,
  animationFrame: false,
};
const emit = (id: string, extra = {}) =>
  DeviceEventEmitter.emit('RNPortsFloatingUIGeometry', { id, ...extra });

beforeEach(() => {
  jest.clearAllMocks();
  (findNodeHandle as jest.Mock).mockImplementation((view: { tag: number }) => view.tag);
  NativeModules.RNPortsFloatingUIObserver = observer;
});

test.each(Object.entries(bindings))(
  'binds %s independently and cleans up its own group',
  (option, bind) => {
    const update = jest.fn();
    const stop = autoUpdate(reference, floating, update, { ...disabled, [option]: true });
    const id = bind.mock.lastCall?.[0];
    expect(update.mock.calls).toEqual([[]]);
    expect(bind).toHaveBeenCalledWith(
      id,
      12,
      14,
      ...(option === 'elementResize' ? [[12, 14]] : []),
    );
    for (const other of Object.values(bindings))
      if (other !== bind) expect(other).not.toHaveBeenCalled();
    const geometry = { floating: { width: 50, height: 20 } };
    emit('different-id');
    emit(id, { geometry });
    emit(id);
    stop();
    stop();
    emit(id, { geometry });
    expect(update.mock.calls).toEqual([[], [geometry], []]);
    expect(observer.unbindGroup.mock.calls).toEqual([[id]]);
  },
);

test('two groups for the same pair can deliver and clean up independently', () => {
  const first = jest.fn();
  const second = jest.fn();
  const options = { ...disabled, ancestorScroll: true, ancestorResize: true };
  const stopFirst = autoUpdate(reference, floating, first, options);
  const stopSecond = autoUpdate(reference, floating, second, options);
  const [firstId, secondId] = observer.bindAncestorScroll.mock.calls.map(([id]) => id);
  expect(firstId).not.toBe(secondId);
  expect(observer.bindAncestorResize.mock.calls.map(([id]) => id)).toEqual([firstId, secondId]);
  emit(firstId);
  stopFirst();
  emit(firstId);
  emit(secondId);
  expect(first).toHaveBeenCalledTimes(2);
  expect(second).toHaveBeenCalledTimes(2);
  expect(observer.unbindGroup.mock.calls).toEqual([[firstId]]);
  stopSecond();
});

test('separately loaded copies route and unbind their groups independently', () => {
  const reactNative = jest.requireActual('react-native');
  let firstAutoUpdate: typeof autoUpdate;
  let secondAutoUpdate: typeof autoUpdate;
  jest.doMock('react-native', () => reactNative);
  try {
    jest.isolateModules(() => {
      firstAutoUpdate = jest.requireActual('../packages/floating-ui/src/autoUpdate').autoUpdate;
    });
    jest.isolateModules(() => {
      secondAutoUpdate = jest.requireActual('../packages/floating-ui/src/autoUpdate').autoUpdate;
    });
  } finally {
    jest.dontMock('react-native');
  }
  expect(firstAutoUpdate!).not.toBe(secondAutoUpdate!);
  const first = jest.fn();
  const second = jest.fn();
  const options = { ...disabled, ancestorScroll: true };
  const stopFirst = firstAutoUpdate!(reference, floating, first, options);
  const secondReference = { ...reference, tag: 22 };
  const secondFloating = { ...floating, tag: 24 };
  const stopSecond = secondAutoUpdate!(secondReference, secondFloating, second, options);
  try {
    const [firstId, secondId] = observer.bindAncestorScroll.mock.calls.map(([id]) => id);
    const geometry = { floating: { width: 50, height: 20 } };
    emit(firstId, { geometry });
    expect(first.mock.calls).toEqual([[], [geometry]]);
    expect(second.mock.calls).toEqual([[]]);
    stopFirst();
    expect(observer.unbindGroup.mock.calls).toEqual([[firstId]]);
    emit(firstId, { geometry });
    emit(secondId, { geometry });
    expect(first).toHaveBeenCalledTimes(2);
    expect(second.mock.calls).toEqual([[], [geometry]]);
  } finally {
    try {
      stopFirst();
    } finally {
      stopSecond();
    }
  }
});

test('shares one native listener and removes it after the last group stops', () => {
  const options = { ...disabled, ancestorScroll: true };
  const stopFirst = autoUpdate(reference, floating, jest.fn(), options);
  const stopSecond = autoUpdate(reference, floating, jest.fn(), options);
  stopFirst();
  expect(observer.removeListeners).not.toHaveBeenCalled();
  stopSecond();
  expect(observer.addListener).toHaveBeenCalledTimes(1);
  expect(observer.removeListeners.mock.calls).toEqual([[1]]);

  const update = jest.fn();
  const stopThird = autoUpdate(reference, floating, update, options);
  emit(observer.bindAncestorScroll.mock.lastCall![0]);
  stopThird();
  expect(update).toHaveBeenCalledTimes(2);
  expect(observer.addListener).toHaveBeenCalledTimes(2);
  expect(observer.removeListeners.mock.calls).toEqual([[1], [1]]);
});

test('always updates once even with all sources disabled', () => {
  NativeModules.RNPortsFloatingUIObserver = undefined;
  const update = jest.fn();
  autoUpdate(reference, floating, update, disabled)();
  expect(update.mock.calls).toEqual([[]]);
  expect(findNodeHandle).not.toHaveBeenCalled();
});

test('frame mode excludes reference from resize targets and keeps the floating role', () => {
  const stop = autoUpdate(reference, floating, jest.fn(), { animationFrame: true });
  expect(observer.bindElementResize).toHaveBeenCalledWith(expect.any(String), 12, 14, [14]);
  expect(observer.bindAnimationFrame).toHaveBeenCalledWith(expect.any(String), 12, 14);
  stop();
  autoUpdate(reference, reference, jest.fn(), { animationFrame: true })();
  expect(observer.bindElementResize).toHaveBeenLastCalledWith(expect.any(String), 12, 12, [12]);
  autoUpdate(reference, null, jest.fn(), { animationFrame: true })();
  expect(observer.bindElementResize).toHaveBeenCalledTimes(2);
});

test('layoutShift watches the floating positioning space without a reference host', () => {
  const virtual = {
    getBoundingClientRect: () => rectToClientRect({ x: 20, y: 0, width: 0, height: 0 }),
  };
  const update = jest.fn();
  const stop = autoUpdate(virtual, floating, update, { ...disabled, layoutShift: true });
  expect(observer.bindLayoutShift).toHaveBeenCalledWith(expect.any(String), 0, 14);
  const [id] = observer.bindLayoutShift.mock.lastCall!;
  emit(id, { geometry: { origin: { x: 30, y: 0 } } });
  expect(update.mock.calls).toEqual([[], [{ origin: { x: 30, y: 0 } }]]);
  stop();
});

test('uses a JS frame loop for a virtual anchor while observing its context element', () => {
  let x = 20;
  const update = jest.fn();
  jest.useFakeTimers();
  try {
    const stop = autoUpdate(
      {
        contextElement: reference,
        getBoundingClientRect: () => rectToClientRect({ x, y: 0, width: 0, height: 0 }),
      },
      floating,
      update,
      { animationFrame: true },
    );
    expect(observer.bindAnimationFrame).not.toHaveBeenCalled();
    expect(observer.bindAncestorScroll).toHaveBeenCalledWith(expect.any(String), 12, 14);
    jest.advanceTimersToNextFrame();
    expect(update).toHaveBeenCalledTimes(1);
    x += 10;
    jest.advanceTimersToNextFrame();
    expect(update).toHaveBeenCalledTimes(2);
    stop();
    x += 10;
    jest.advanceTimersToNextFrame();
    expect(update).toHaveBeenCalledTimes(2);
  } finally {
    jest.useRealTimers();
  }
});

test.each(['before the frame', 'during the rect read'] as const)(
  'virtual frames stop notifying when cleanup runs %s',
  (when) => {
    const raf = jest.spyOn(globalThis, 'requestAnimationFrame').mockReturnValue(1);
    const cancel = jest.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation(() => {});
    const update = jest.fn();
    let stop: (() => void) | undefined;
    const getBoundingClientRect = jest.fn(() => {
      const x = stop ? 30 : 20;
      if (when === 'during the rect read') stop?.();
      return rectToClientRect({ x, y: 0, width: 0, height: 0 });
    });
    try {
      stop = autoUpdate({ getBoundingClientRect }, floating, update, {
        ...disabled,
        animationFrame: true,
      });
      const [id] = observer.bindElementResize.mock.lastCall!;
      const [frame] = raf.mock.lastCall!;
      if (when === 'before the frame') stop();
      frame(16);
      emit(id);
      expect(getBoundingClientRect).toHaveBeenCalledTimes(when === 'before the frame' ? 2 : 3);
      expect(update.mock.calls).toEqual([[]]);
      expect(raf).toHaveBeenCalledTimes(1);
      expect(cancel.mock.calls).toEqual([[1]]);
      expect(observer.unbindGroup.mock.calls).toEqual([[id]]);
    } finally {
      stop?.();
      cancel.mockRestore();
      raf.mockRestore();
    }
  },
);

test('cleans up installed sources when the initial callback throws', () => {
  const error = new Error('initial callback failed');
  expect(() =>
    autoUpdate(
      reference,
      floating,
      () => {
        throw error;
      },
      { animationFrame: true },
    ),
  ).toThrow(error);
  const [id] = observer.bindAncestorScroll.mock.lastCall!;
  for (const bind of Object.values(bindings)) expect(bind.mock.calls[0]?.[0]).toBe(id);
  expect(observer.unbindGroup.mock.calls).toEqual([[id]]);
  expect(observer.removeListeners.mock.calls).toEqual([[1]]);
});

test('rolls back the group when a later binding throws', () => {
  const error = new Error('binding failed');
  observer.bindAncestorResize.mockImplementationOnce(() => {
    throw error;
  });
  const update = jest.fn();
  expect(() => autoUpdate(reference, floating, update)).toThrow(error);
  const [id] = observer.bindAncestorScroll.mock.lastCall!;
  expect(observer.bindAncestorResize.mock.calls[0]?.[0]).toBe(id);
  expect(observer.unbindGroup.mock.calls).toEqual([[id]]);
  expect(observer.removeListeners.mock.calls).toEqual([[1]]);
  emit(id);
  expect(update).not.toHaveBeenCalled();
});
