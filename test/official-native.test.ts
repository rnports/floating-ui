import { rectToClientRect } from '@floating-ui/core';
import { act, render, renderHook, waitFor } from '@testing-library/react-native';
import {
  createElement,
  StrictMode,
  startTransition,
  Suspense,
  use,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useState,
  type Ref,
} from 'react';
import { DeviceEventEmitter, NativeModules } from 'react-native';

import {
  arrow,
  autoUpdate,
  flip,
  offset,
  shift,
  size,
  useFloating,
  type UseFloatingOptions,
} from '../packages/floating-ui/src';
import type { GeometryUpdate } from '../packages/floating-ui/src/nativeObserver';

const reference = { tag: 12, measure: jest.fn() };
const floating = { tag: 14, measure: jest.fn() };
const elements = { reference, floating };
const geometry = {
  reference: { x: 120, y: 140, width: 40, height: 20 },
  floating: { width: 80, height: 30 },
  origin: { x: 20, y: 30 },
  isRTL: false,
};
const clipping = { viewport: { x: 0, y: 0, width: 300, height: 400 }, ancestors: [] };
const observer = {
  bindAncestorScroll: jest.fn(),
  bindAncestorResize: jest.fn(),
  bindLayoutShift: jest.fn(),
  bindElementResize: jest.fn(),
  bindAnimationFrame: jest.fn(),
  unbindGroup: jest.fn(),
  addListener: jest.fn(),
  removeListeners: jest.fn(),
  measure: jest.fn(),
  getClippingGeometry: jest.fn(),
  getDimensions: jest.fn(),
  getElementDimensions: jest.fn(),
};
const resizeId = () => observer.bindElementResize.mock.lastCall![0];
const emit = (id: string, sample?: object) =>
  DeviceEventEmitter.emit('RNPortsFloatingUIGeometry', { id, geometry: sample });

beforeEach(() => {
  jest.resetAllMocks();
  jest
    .spyOn(jest.requireActual('react-native'), 'findNodeHandle')
    .mockImplementation((view: unknown) => (view as { tag: number }).tag);
  NativeModules.RNPortsFloatingUIObserver = observer;
  observer.measure.mockResolvedValue(geometry);
  observer.getClippingGeometry.mockResolvedValue(clipping);
  observer.getDimensions.mockResolvedValue(geometry.floating);
});
afterEach(() => jest.restoreAllMocks());

function deferredGeometry() {
  let resolve!: (sample: typeof geometry) => void;
  const promise = new Promise<typeof geometry>((callback) => {
    resolve = callback;
  });
  return { promise, resolve };
}

test('initial and manual updates read the bridge while events can supply geometry', async () => {
  const { result } = await renderHook(() =>
    useFloating({ elements, whileElementsMounted: autoUpdate }),
  );
  expect(result.current).toMatchObject({ x: 80, y: 130, isPositioned: true });
  expect(observer.measure.mock.calls).toEqual([[12, 14]]);
  await act(async () =>
    emit(resizeId(), { ...geometry, reference: { ...geometry.reference, x: 153 } }),
  );
  expect(result.current.x).toBe(113);
  expect(observer.measure).toHaveBeenCalledTimes(1);
  observer.measure.mockResolvedValue({ ...geometry, reference: { ...geometry.reference, x: 173 } });
  await act(async () => {
    result.current.update();
  });
  expect(result.current.x).toBe(133);
  expect(observer.measure.mock.calls).toEqual([
    [12, 14],
    [12, 14],
  ]);
});

test('a detached arrow clears only arrow data and can be measured again', async () => {
  const element = { tag: 16, measure: jest.fn() };
  const middleware = [arrow({ element })];
  observer.getElementDimensions.mockResolvedValue({ width: 16, height: 8 });
  const { result } = await renderHook(() => useFloating({ elements, middleware }));
  expect(result.current.middlewareData.arrow?.x).toBe(32);

  observer.getElementDimensions.mockRejectedValueOnce(
    Object.assign(new Error('detached'), { code: 'E_VIEW_NOT_FOUND' }),
  );
  observer.measure.mockResolvedValue({ ...geometry, reference: { ...geometry.reference, x: 150 } });
  await act(async () => {
    result.current.update();
  });
  expect(result.current).toMatchObject({ x: 110, isPositioned: true });
  expect(result.current.middlewareData.arrow).toEqual({});

  await act(async () => {
    result.current.update();
  });
  expect(result.current.middlewareData.arrow?.x).toBe(32);
});

test('a Fabric arrow distinguishes a detached host from a connected zero-sized host', async () => {
  let isConnected = true;
  let width = 16;
  let height = 8;
  const element = {
    tag: 16,
    measure: jest.fn(),
    get isConnected() {
      return isConnected;
    },
    get offsetWidth() {
      return isConnected ? width : 0;
    },
    get offsetHeight() {
      return isConnected ? height : 0;
    },
  };
  const middleware = [arrow({ element })];
  const { result } = await renderHook(() => useFloating({ elements, middleware }));
  expect(result.current.middlewareData.arrow?.x).toBe(32);

  isConnected = false;
  observer.measure.mockResolvedValue({ ...geometry, reference: { ...geometry.reference, x: 150 } });
  await act(async () => {
    result.current.update();
  });
  expect(result.current).toMatchObject({ x: 110, isPositioned: true });
  expect(result.current.middlewareData.arrow).toEqual({});

  isConnected = true;
  width = height = 0;
  await act(async () => {
    result.current.update();
  });
  expect(result.current.middlewareData.arrow?.x).toBe(40);
  expect(observer.getElementDimensions).not.toHaveBeenCalled();
});

test('a custom platform can still report that the positioning pair detached', async () => {
  const element = { tag: 16, measure: jest.fn() };
  let attached = true;
  const platform = {
    getDimensions(host: unknown) {
      if (!attached && host === element)
        throw Object.assign(new Error('pair detached'), { code: 'E_VIEW_NOT_FOUND' });
      return { width: 16, height: 8 };
    },
  };
  const { result } = await renderHook(() =>
    useFloating({ elements, platform, middleware: [arrow({ element })] }),
  );
  expect(result.current.isPositioned).toBe(true);
  attached = false;
  await act(async () => {
    result.current.update();
  });
  expect(result.current.isPositioned).toBe(false);
});

test('a newer native snapshot stays positioned when an older read completes', async () => {
  const { result } = await renderHook(() =>
    useFloating({ elements, whileElementsMounted: autoUpdate }),
  );
  const old = deferredGeometry();
  observer.measure.mockReturnValueOnce(old.promise);
  await act(async () => {
    result.current.update();
  });
  const snapshot = { ...geometry, reference: { ...geometry.reference, x: 173 } };
  await act(async () => emit(resizeId(), snapshot));
  expect(result.current.x).toBe(133);
  await act(async () => old.resolve(geometry));
  expect(result.current.x).toBe(133);
  expect(observer.measure).toHaveBeenCalledTimes(2);
});

const wrappedAutoUpdate: NonNullable<UseFloatingOptions['whileElementsMounted']> = (
  reference,
  floating,
  update,
) => autoUpdate(reference, floating, (...args) => (update as GeometryUpdate)(...args));

test.each([
  { mode: 'direct', whileElementsMounted: autoUpdate, snapshot: 'missing', sample: undefined },
  {
    mode: 'direct',
    whileElementsMounted: autoUpdate,
    snapshot: 'invalid',
    sample: { origin: { x: NaN, y: 0 } },
  },
  {
    mode: 'wrapped',
    whileElementsMounted: wrappedAutoUpdate,
    snapshot: 'missing',
    sample: undefined,
  },
  {
    mode: 'wrapped',
    whileElementsMounted: wrappedAutoUpdate,
    snapshot: 'invalid',
    sample: { origin: { x: NaN, y: 0 } },
  },
])(
  '$mode autoUpdate retains event ordering with a $snapshot snapshot',
  async ({ whileElementsMounted, sample }) => {
    const { result } = await renderHook(() => useFloating({ elements, whileElementsMounted }));
    const old = deferredGeometry();
    observer.measure.mockReturnValueOnce(old.promise);
    await act(async () => emit(resizeId(), sample));

    observer.measure.mockResolvedValueOnce({
      ...geometry,
      reference: { ...geometry.reference, x: 190 },
    });
    await act(async () => emit(resizeId(), sample));
    expect(result.current.x).toBe(150);
    await act(async () => old.resolve(geometry));
    expect(result.current.x).toBe(150);
    expect(observer.measure).toHaveBeenCalledTimes(3);
  },
);

test('a synchronous no-argument wrapper keeps native snapshots and event ordering', async () => {
  let release!: () => void;
  const pause = new Promise<void>((resolve) => {
    release = resolve;
  });
  const install: NonNullable<UseFloatingOptions['whileElementsMounted']> = (anchor, host, update) =>
    autoUpdate(anchor, host, () => update());
  const { result } = await renderHook(() =>
    useFloating({
      elements,
      whileElementsMounted: install,
      middleware: [
        {
          name: 'pause',
          async fn({ x }) {
            if (x === 90) await pause;
            return {};
          },
        },
      ],
    }),
  );
  await act(async () =>
    emit(resizeId(), { ...geometry, reference: { ...geometry.reference, x: 130 } }),
  );
  await act(async () =>
    emit(resizeId(), { ...geometry, reference: { ...geometry.reference, x: 190 } }),
  );
  expect(result.current.x).toBe(150);
  await act(async () => release());
  expect(result.current.x).toBe(150);
  expect(observer.measure).toHaveBeenCalledTimes(1);
  await act(async () =>
    DeviceEventEmitter.emit('RNPortsFloatingUIGeometry', { id: resizeId(), detached: true }),
  );
  expect(result.current.isPositioned).toBe(false);
});

test('a failed mount callback rolls back all observers and keeps the original error', async () => {
  jest.useFakeTimers();
  const cleanup: (() => void)[] = [];
  const measurement = deferredGeometry();
  observer.measure.mockReturnValue(measurement.promise);
  try {
    const virtual = { getBoundingClientRect: jest.fn(() => rectToClientRect(geometry.reference)) };
    const onUpdate = jest.fn();
    const error = new Error('mount failed');
    const cleanupError = new Error('unbind failed');
    observer.unbindGroup.mockImplementationOnce(() => {
      throw cleanupError;
    });
    const install: NonNullable<UseFloatingOptions['whileElementsMounted']> = (
      anchor,
      host,
      update,
    ) => {
      cleanup.push(
        autoUpdate(
          anchor,
          host,
          () => {
            onUpdate();
            update();
          },
          { animationFrame: true },
        ),
      );
      cleanup.push(autoUpdate(anchor, host, update));
      throw error;
    };

    await expect(
      renderHook(() =>
        useFloating({
          elements: { reference: virtual, floating },
          whileElementsMounted: install,
        }),
      ),
    ).rejects.toBe(error);
    const ids = observer.bindElementResize.mock.calls.map(([id]) => id);
    expect(ids).toHaveLength(2);
    expect(observer.unbindGroup.mock.calls.map(([id]) => id).sort()).toEqual(ids.sort());
    expect(observer.removeListeners).toHaveBeenCalledTimes(1);
    onUpdate.mockClear();
    virtual.getBoundingClientRect.mockClear();
    for (const id of ids) emit(id);
    await act(async () => jest.advanceTimersToNextFrame());
    expect(onUpdate).not.toHaveBeenCalled();
    expect(virtual.getBoundingClientRect).not.toHaveBeenCalled();
  } finally {
    for (const stop of cleanup) {
      try {
        stop();
      } catch {
        /* The first native unbind is mocked to fail. */
      }
    }
    await act(async () => measurement.resolve(geometry));
    jest.useRealTimers();
  }
  expect(observer.unbindGroup).toHaveBeenCalledTimes(2);
});

test('a late virtual reference frame cannot replace a newer committed position', async () => {
  jest.useFakeTimers();
  try {
    let x = 120;
    let release!: () => void;
    const pause = new Promise<void>((resolve) => {
      release = resolve;
    });
    const virtual = { getBoundingClientRect: () => rectToClientRect({ ...geometry.reference, x }) };
    const install: NonNullable<UseFloatingOptions['whileElementsMounted']> = (
      anchor,
      host,
      update,
    ) => autoUpdate(anchor, host, () => update(), { animationFrame: true });
    const { result } = await renderHook(() =>
      useFloating({
        elements: { reference: virtual, floating },
        whileElementsMounted: install,
        middleware: [
          {
            name: 'pause',
            async fn(state) {
              if (state.x === 90) await pause;
              return {};
            },
          },
        ],
      }),
    );
    x = 130;
    await act(async () => jest.advanceTimersToNextFrame());
    x = 160;
    await act(async () => jest.advanceTimersToNextFrame());
    expect(result.current.x).toBe(120);
    await act(async () => release());
    expect(result.current.x).toBe(120);
  } finally {
    jest.useRealTimers();
  }
});

test('a data-less event does not change manual update ordering for a different pair', async () => {
  const { result } = await renderHook(() => useFloating({ elements }));
  const unrelated = { ...floating, tag: 16 };
  let deliver = false;
  const cleanup = autoUpdate(reference, unrelated, () => {
    if (deliver) result.current.update();
  });
  try {
    const old = deferredGeometry();
    observer.measure.mockReturnValueOnce(old.promise);
    await act(async () => {
      result.current.update();
    });
    deliver = true;
    observer.measure.mockResolvedValueOnce({
      ...geometry,
      reference: { ...geometry.reference, x: 190 },
    });
    await act(async () => emit(resizeId()));
    expect(result.current.x).toBe(150);
    await act(async () => old.resolve(geometry));
    expect(result.current.x).toBe(80);
  } finally {
    cleanup();
  }
});

test('a data-less event does not change manual update ordering for another hook on the same pair', async () => {
  let updateSecond: (() => void) | undefined;
  const install: NonNullable<UseFloatingOptions['whileElementsMounted']> = (
    reference,
    floating,
    update,
  ) =>
    autoUpdate(reference, floating, (...args) => {
      (update as GeometryUpdate)(...args);
      updateSecond?.();
    });
  const { result } = await renderHook(() => ({
    first: useFloating({ elements, whileElementsMounted: install }),
    second: useFloating({ elements }),
  }));
  const older = deferredGeometry();
  observer.measure.mockReturnValueOnce(older.promise);
  await act(async () => result.current.second.update());
  updateSecond = result.current.second.update;

  const newer = { ...geometry, reference: { ...geometry.reference, x: 190 } };
  observer.measure.mockResolvedValueOnce(newer).mockResolvedValueOnce(newer);
  await act(async () => emit(resizeId()));
  expect(result.current.first.x).toBe(150);
  expect(result.current.second.x).toBe(150);

  await act(async () => older.resolve(geometry));
  expect(result.current.first.x).toBe(150);
  expect(result.current.second.x).toBe(80);
});

test.each(['snapshot', 'data-less', 'detachment'] as const)(
  'a wrapped %s event is isolated from another mounted updater on the same pair',
  async (kind) => {
    let forward: (() => void) | undefined;
    let updateSecond!: () => void;
    const installFirst: NonNullable<UseFloatingOptions['whileElementsMounted']> = (
      reference,
      floating,
      update,
    ) =>
      autoUpdate(reference, floating, () => {
        update();
        forward?.();
      });
    const installSecond: NonNullable<UseFloatingOptions['whileElementsMounted']> = (
      _reference,
      _floating,
      update,
    ) => {
      updateSecond = update;
      update();
      return () => {
        forward = undefined;
      };
    };
    const { result } = await renderHook(() => ({
      first: useFloating({ elements, whileElementsMounted: installFirst }),
      second: useFloating({ elements, whileElementsMounted: installSecond }),
    }));
    expect(result.current.first.x).toBe(80);
    expect(result.current.second.x).toBe(80);

    const old = deferredGeometry();
    if (kind === 'data-less') {
      observer.measure.mockReturnValueOnce(old.promise);
      await act(async () => updateSecond());
      observer.measure.mockResolvedValueOnce({
        ...geometry,
        reference: { ...geometry.reference, x: 190 },
      });
    }
    observer.measure.mockResolvedValueOnce({
      ...geometry,
      reference: { ...geometry.reference, x: 220 },
    });
    forward = updateSecond;
    await act(async () => {
      const id = resizeId();
      if (kind === 'detachment')
        DeviceEventEmitter.emit('RNPortsFloatingUIGeometry', { id, detached: true });
      else
        emit(
          id,
          kind === 'snapshot'
            ? { ...geometry, reference: { ...geometry.reference, x: 190 } }
            : undefined,
        );
    });
    if (kind === 'detachment') expect(result.current.first.isPositioned).toBe(false);
    else expect(result.current.first).toMatchObject({ x: 150, isPositioned: true });
    expect(result.current.second).toMatchObject({ x: 180, isPositioned: true });

    if (kind === 'data-less') {
      await act(async () => old.resolve(geometry));
      expect(result.current.second.x).toBe(80);
    }
  },
);

test.each(['snapshot', 'detach'] as const)(
  'an explicit %s is only accepted by its subscription updater',
  async (kind) => {
    let deliver!: () => void;
    let forward: GeometryUpdate;
    const install: NonNullable<UseFloatingOptions['whileElementsMounted']> = (
      reference,
      floating,
      update,
    ) =>
      autoUpdate(reference, floating, (sample) => {
        if (!sample) return update();
        deliver = () => (update as GeometryUpdate)(sample);
        forward(sample);
      });
    const { result } = await renderHook(() => ({
      first: useFloating({ elements, whileElementsMounted: install }),
      second: useFloating({ elements }),
    }));
    forward = result.current.second.update as GeometryUpdate;
    expect(result.current.second).toMatchObject({ x: 80, isPositioned: true });
    await act(async () => {
      if (kind === 'detach')
        DeviceEventEmitter.emit('RNPortsFloatingUIGeometry', { id: resizeId(), detached: true });
      else emit(resizeId(), { ...geometry, reference: { ...geometry.reference, x: 220 } });
    });
    expect(result.current.second).toMatchObject({ x: 80, isPositioned: true });
    expect(observer.measure).toHaveBeenCalledTimes(2);
    await act(async () => deliver());
    expect(result.current.first).toMatchObject(
      kind === 'detach' ? { isPositioned: false } : { x: 180, isPositioned: true },
    );
  },
);

test('standalone autoUpdate preserves event ordering when given the public update directly', async () => {
  const { result } = await renderHook(() => useFloating({ elements }));
  let cleanup: () => void = () => {};
  await act(async () => {
    cleanup = autoUpdate(reference, floating, result.current.update);
  });
  try {
    await act(async () =>
      emit(resizeId(), { ...geometry, reference: { ...geometry.reference, x: 160 } }),
    );
    expect(result.current.x).toBe(120);
    expect(observer.measure).toHaveBeenCalledTimes(2);

    const older = deferredGeometry();
    observer.measure.mockReturnValueOnce(older.promise);
    await act(async () => emit(resizeId()));

    observer.measure.mockResolvedValueOnce({
      ...geometry,
      reference: { ...geometry.reference, x: 190 },
    });
    await act(async () => emit(resizeId()));
    expect(result.current.x).toBe(150);

    await act(async () => older.resolve(geometry));
    expect(result.current.x).toBe(150);
  } finally {
    cleanup();
  }
});

test.each(['success', 'missing view'])(
  'a pending native event returns %s after the same hosts resubscribe',
  async (outcome) => {
    const { rerender, result } = await renderHook(
      (props: UseFloatingOptions) => useFloating(props),
      {
        initialProps: { elements, placement: 'bottom', whileElementsMounted: autoUpdate },
      },
    );
    expect(result.current).toMatchObject({ placement: 'bottom', x: 80, isPositioned: true });
    const oldId = resizeId();
    let resolve!: (sample: typeof geometry) => void;
    let reject!: (error: Error) => void;
    observer.measure.mockReturnValueOnce(
      new Promise((ok, fail) => {
        resolve = ok;
        reject = fail;
      }),
    );
    await act(async () => emit(oldId));
    expect(observer.measure).toHaveBeenCalledTimes(2);

    const next = deferredGeometry();
    observer.measure.mockReturnValueOnce(next.promise);
    await rerender({ elements, placement: 'top', whileElementsMounted: autoUpdate });
    expect(resizeId()).not.toBe(oldId);
    expect(observer.unbindGroup).toHaveBeenCalledWith(oldId);
    expect(observer.measure).toHaveBeenCalledTimes(3);

    await act(async () => {
      if (outcome === 'success')
        resolve({ ...geometry, reference: { ...geometry.reference, x: 220 } });
      else reject(Object.assign(new Error('detached'), { code: 'E_VIEW_NOT_FOUND' }));
    });
    const beforeNext = result.current;
    await act(async () => next.resolve(geometry));
    expect(beforeNext).toMatchObject({
      placement: 'bottom',
      x: outcome === 'success' ? 180 : 80,
      isPositioned: true,
    });
    expect(result.current).toMatchObject({ placement: 'top', x: 80, isPositioned: true });
  },
);

test.each(['standalone', 'mounted', 'wrapped'] as const)(
  '%s autoUpdate only suppresses a retired group’s missing-view reply',
  async (mode) => {
    let stopFirst!: () => void;
    let firstId!: string;
    let secondId!: string;
    const install: NonNullable<UseFloatingOptions['whileElementsMounted']> = (
      reference,
      floating,
      update,
    ) => {
      stopFirst =
        mode === 'wrapped'
          ? wrappedAutoUpdate(reference, floating, update)
          : autoUpdate(reference, floating, update);
      firstId = resizeId();
      const stopSecond = autoUpdate(reference, floating, update);
      secondId = resizeId();
      return () => {
        stopFirst();
        stopSecond();
      };
    };
    const { result, unmount } = await renderHook(() =>
      useFloating({
        elements,
        whileElementsMounted: mode === 'standalone' ? undefined : install,
      }),
    );
    let cleanup: (() => void) | undefined;
    if (mode === 'standalone') {
      await act(async () => {
        cleanup = install(reference, floating, result.current.update);
      });
    }
    try {
      const success = deferredGeometry();
      let reject!: (error: Error) => void;
      observer.measure.mockReturnValueOnce(success.promise).mockReturnValueOnce(
        new Promise((_, fail) => {
          reject = fail;
        }),
      );
      await act(async () => {
        emit(firstId);
        emit(firstId);
      });
      stopFirst();
      expect(observer.unbindGroup.mock.calls).toEqual([[firstId]]);

      await act(async () =>
        success.resolve({ ...geometry, reference: { ...geometry.reference, x: 153 } }),
      );
      expect(result.current).toMatchObject({ x: 113, isPositioned: true });
      await act(async () =>
        reject(Object.assign(new Error('detached'), { code: 'E_VIEW_NOT_FOUND' })),
      );
      expect(result.current).toMatchObject({ x: 113, isPositioned: true });

      await act(async () =>
        emit(secondId, { ...geometry, reference: { ...geometry.reference, x: 173 } }),
      );
      expect(result.current).toMatchObject({ x: 133, isPositioned: true });
    } finally {
      cleanup?.();
      await unmount();
    }
  },
);

test.each(['snapshot', 'detachment', 'data-less'] as const)(
  'a standalone %s event cannot reach a new host before passive cleanup',
  async (kind) => {
    const alternate = { ...floating, tag: 16 };
    let current!: ReturnType<typeof useFloating<typeof reference>>;
    let oldId!: string;
    function Example({ target }: { target: typeof floating }) {
      const result = useFloating({ elements: { reference, floating: target } });
      useEffect(() => {
        if (target === floating) {
          const cleanup = autoUpdate(reference, target, result.update);
          oldId = resizeId();
          return cleanup;
        }
      }, [target, result.update]);
      useLayoutEffect(() => {
        current = result;
      }, [result]);
      useLayoutEffect(() => {
        if (target !== alternate) return;
        expect(current.refs.floating.current).toBe(alternate);
        expect(observer.unbindGroup).not.toHaveBeenCalledWith(oldId);
        if (kind === 'detachment') {
          DeviceEventEmitter.emit('RNPortsFloatingUIGeometry', { id: oldId, detached: true });
        } else {
          emit(
            oldId,
            kind === 'snapshot'
              ? { ...geometry, reference: { ...geometry.reference, x: 220 } }
              : undefined,
          );
        }
      }, [target]);
      return null;
    }
    const { rerender } = await render(createElement(Example, { target: floating }));
    expect(current).toMatchObject({ x: 80, isPositioned: true });
    observer.measure.mockClear();
    const next = deferredGeometry();
    observer.measure.mockReturnValueOnce(next.promise);
    await rerender(createElement(Example, { target: alternate }));
    expect(observer.unbindGroup).toHaveBeenCalledWith(oldId);
    expect(observer.measure.mock.calls).toEqual([[12, 16]]);
    expect(current).toMatchObject({ x: 80, isPositioned: true });

    await act(async () =>
      next.resolve({ ...geometry, reference: { ...geometry.reference, x: 173 } }),
    );
    expect(current).toMatchObject({ x: 133, isPositioned: true });
  },
);

test('an older missing-view reply cannot clear a recovered native position', async () => {
  const { result } = await renderHook(() =>
    useFloating({ elements, whileElementsMounted: autoUpdate }),
  );
  let reject!: (error: Error) => void;
  observer.measure.mockReturnValueOnce(
    new Promise((_, callback) => {
      reject = callback;
    }),
  );
  await act(async () => {
    result.current.update();
  });
  await act(async () =>
    emit(resizeId(), { ...geometry, reference: { ...geometry.reference, x: 173 } }),
  );
  await act(async () => reject(Object.assign(new Error('detached'), { code: 'E_VIEW_NOT_FOUND' })));
  expect(result.current).toMatchObject({ x: 133, isPositioned: true });
});

test('a prior missing-view read must not hide a newer same-group update in flight', async () => {
  const newer = deferredGeometry();
  let failOlder!: (error: Error) => void;
  const { result } = await renderHook(() =>
    useFloating({ elements, whileElementsMounted: autoUpdate }),
  );
  expect(result.current.isPositioned).toBe(true);
  const id = resizeId();
  observer.measure
    .mockReturnValueOnce(
      new Promise((_, reject) => {
        failOlder = reject;
      }),
    )
    .mockReturnValueOnce(newer.promise);
  await act(async () => {
    emit(id);
    emit(id);
  });
  expect(observer.measure).toHaveBeenCalledTimes(3);
  await act(async () =>
    failOlder(Object.assign(new Error('old missing host'), { code: 'E_VIEW_NOT_FOUND' })),
  );
  const staleFailurePositioned = result.current.isPositioned;
  await act(async () =>
    newer.resolve({ ...geometry, reference: { ...geometry.reference, x: 190 } }),
  );
  expect(result.current).toMatchObject({ x: 150, isPositioned: true });
  expect(staleFailurePositioned).toBe(true);
});

test('an older event skips user middleware when a newer position has committed', async () => {
  const late = deferredGeometry();
  const fn = jest.fn(() => ({}));
  const { result } = await renderHook(() =>
    useFloating({
      elements,
      whileElementsMounted: autoUpdate,
      middleware: [{ name: 'caller', fn }],
    }),
  );
  const id = resizeId();
  observer.measure.mockReturnValueOnce(late.promise);
  await act(async () => emit(id));
  expect(observer.measure).toHaveBeenCalledTimes(2);
  await act(async () => emit(id, { ...geometry, reference: { ...geometry.reference, x: 190 } }));
  expect(result.current.x).toBe(150);
  fn.mockClear();

  await act(async () => late.resolve(geometry));
  expect(result.current.x).toBe(150);
  expect(fn).not.toHaveBeenCalled();
});

test('a superseded event cannot reset rects and repeat a native geometry read', async () => {
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const fn = jest.fn(async ({ x }: { x: number }) => {
    if (x !== 110) return {};
    await pending;
    return { reset: { rects: true } };
  });
  const { result } = await renderHook(() =>
    useFloating({
      elements,
      whileElementsMounted: autoUpdate,
      middleware: [{ name: 'reset', fn }],
    }),
  );
  const id = resizeId();
  await act(async () => emit(id, { ...geometry, reference: { ...geometry.reference, x: 150 } }));
  expect(fn.mock.lastCall?.[0].x).toBe(110);
  await act(async () => emit(id, { ...geometry, reference: { ...geometry.reference, x: 190 } }));
  expect(result.current.x).toBe(150);
  expect(observer.measure).toHaveBeenCalledTimes(1);

  await act(async () => finish());
  expect(result.current.x).toBe(150);
  expect(observer.measure).toHaveBeenCalledTimes(1);
});

test.each(['unmount', 'replace'] as const)(
  'an in-flight event skips user middleware after %s',
  async (change) => {
    const late = deferredGeometry();
    const middleware = [{ name: 'caller', fn: jest.fn(() => ({})) }];
    const replacement = { ...floating, tag: 16 };
    const { rerender, unmount } = await renderHook(
      (host: typeof floating) =>
        useFloating({
          elements: { reference, floating: host },
          middleware,
          whileElementsMounted: autoUpdate,
        }),
      { initialProps: floating },
    );
    observer.measure.mockReturnValueOnce(late.promise);
    await act(async () => emit(resizeId()));
    if (change === 'unmount') await unmount();
    else await rerender(replacement);
    middleware[0].fn.mockClear();
    expect(observer.unbindGroup).toHaveBeenCalledTimes(1);
    await act(async () => late.resolve(geometry));
    expect(middleware[0].fn).not.toHaveBeenCalled();
  },
);

test('a stored update after unmount does not start a bridge measurement', async () => {
  const { result, unmount } = await renderHook(() => useFloating({ elements }));
  const { update } = result.current;
  await unmount();
  observer.measure.mockClear();
  await act(async () => update());
  expect(observer.measure).not.toHaveBeenCalled();
});

test('a newer full snapshot is already accepted when an older read reports detachment', async () => {
  let release!: () => void;
  let failOlder!: (error: Error) => void;
  const paused = new Promise<void>((resolve) => {
    release = resolve;
  });
  const middleware = [
    {
      name: 'pause-newer',
      async fn({ x }: { x: number }) {
        if (x === 150) await paused;
        return {};
      },
    },
  ];
  const { result } = await renderHook(() =>
    useFloating({ elements, middleware, whileElementsMounted: autoUpdate }),
  );
  const id = resizeId();
  observer.measure.mockReturnValueOnce(
    new Promise((_, reject) => {
      failOlder = reject;
    }),
  );
  await act(async () => {
    emit(id);
    emit(id, { ...geometry, reference: { ...geometry.reference, x: 190 } });
  });
  expect(result.current).toMatchObject({ x: 80, isPositioned: true });
  await act(async () =>
    failOlder(Object.assign(new Error('old missing host'), { code: 'E_VIEW_NOT_FOUND' })),
  );
  const whileNewerInFlight = result.current.isPositioned;
  await act(async () => release());
  expect(result.current).toMatchObject({ x: 150, isPositioned: true });
  expect(whileNewerInFlight).toBe(true);
});

test.each([false, true])(
  'a stationary frame-only virtual anchor recovers when its floating host attaches (context: %s)',
  async (hasContext) => {
    jest.useFakeTimers();
    const options = {
      ancestorScroll: false,
      ancestorResize: false,
      elementResize: false,
      layoutShift: false,
      animationFrame: true,
    };
    const getBoundingClientRect = jest.fn(() => rectToClientRect(geometry.reference));
    const virtual = { contextElement: hasContext ? reference : undefined, getBoundingClientRect };
    observer.measure.mockRejectedValueOnce(
      Object.assign(new Error('mount delayed'), { code: 'E_VIEW_NOT_FOUND' }),
    );
    try {
      const { result, unmount } = await renderHook(() =>
        useFloating({
          elements: { reference: virtual, floating },
          whileElementsMounted: (anchor, host, update) => autoUpdate(anchor, host, update, options),
        }),
      );
      expect(result.current.isPositioned).toBe(false);
      expect(observer.bindAnimationFrame).not.toHaveBeenCalled();
      await act(async () => jest.advanceTimersByTime(700));
      expect(observer.measure).toHaveBeenCalledTimes(1);

      const id = observer.bindElementResize.mock.lastCall?.[0];
      expect(observer.bindElementResize).toHaveBeenCalledWith(id, hasContext ? 12 : 0, 14, []);
      await act(async () => emit(id));
      expect(result.current).toMatchObject({ x: 80, y: 130, isPositioned: true });
      expect(observer.measure).toHaveBeenCalledTimes(2);

      await unmount();
      const reads = getBoundingClientRect.mock.calls.length;
      await act(async () => {
        emit(id);
        jest.advanceTimersToNextFrame();
      });
      expect(observer.unbindGroup.mock.calls).toEqual([[id]]);
      expect(observer.measure).toHaveBeenCalledTimes(2);
      expect(getBoundingClientRect).toHaveBeenCalledTimes(reads);
    } finally {
      jest.useRealTimers();
    }
  },
);

test.each(['event', 'read'] as const)(
  'native detachment via %s clears positioning until recovery',
  async (source) => {
    const { result } = await renderHook(() =>
      useFloating({ elements, whileElementsMounted: autoUpdate }),
    );
    const id = resizeId();
    const old = deferredGeometry();
    observer.measure.mockReturnValueOnce(old.promise);
    await act(async () => {
      result.current.update();
    });
    expect(result.current.isPositioned).toBe(true);

    await act(async () => {
      if (source === 'event') {
        DeviceEventEmitter.emit('RNPortsFloatingUIGeometry', { id, detached: true });
      } else {
        observer.measure.mockRejectedValueOnce(
          Object.assign(new Error('detached'), { code: 'E_VIEW_NOT_FOUND' }),
        );
        result.current.update();
      }
    });
    expect(result.current.isPositioned).toBe(false);
    expect(result.current.refs.floating.current).toBe(floating);
    await act(async () => old.resolve(geometry));
    expect(result.current.isPositioned).toBe(false);
    await act(async () => emit(id, { ...geometry, reference: { ...geometry.reference, x: 173 } }));
    expect(result.current).toMatchObject({ x: 133, isPositioned: true });
    expect(observer.unbindGroup).not.toHaveBeenCalled();
  },
);

test('one-shot positioning retries the initial native read when refs precede attachment', async () => {
  jest.useFakeTimers();
  try {
    observer.measure.mockRejectedValueOnce(
      Object.assign(new Error('mount delayed'), { code: 'E_VIEW_NOT_FOUND' }),
    );
    const fn = jest.fn(() => ({}));
    const { result, unmount } = await renderHook(() =>
      useFloating({ elements, middleware: [{ name: 'count', fn }] }),
    );
    expect(result.current.isPositioned).toBe(false);
    expect(observer.measure).toHaveBeenCalledTimes(1);
    await act(async () => jest.advanceTimersByTime(32));
    expect(result.current).toMatchObject({ x: 80, y: 130, isPositioned: true });
    expect(observer.measure.mock.calls).toEqual([
      [12, 14],
      [12, 14],
    ]);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(observer.bindElementResize).not.toHaveBeenCalled();
    await unmount();
  } finally {
    jest.useRealTimers();
  }
});

test('one-shot positioning bounds retries when the native hosts remain detached', async () => {
  jest.useFakeTimers();
  try {
    observer.measure.mockRejectedValue(
      Object.assign(new Error('still detached'), { code: 'E_VIEW_NOT_FOUND' }),
    );
    const { result, unmount } = await renderHook(() => useFloating({ elements }));
    for (let attempt = 0; attempt < 5; attempt++) {
      await act(async () => jest.advanceTimersByTime(32));
    }
    expect(result.current.isPositioned).toBe(false);
    expect(observer.measure).toHaveBeenCalledTimes(4);
    await unmount();
  } finally {
    jest.useRealTimers();
  }
});

test.each(['unmount', 'replace', 'manual'] as const)(
  'one-shot positioning skips a pending mount retry after %s',
  async (action) => {
    jest.useFakeTimers();
    const schedule = jest.spyOn(globalThis, 'setTimeout');
    const cancel = jest.spyOn(globalThis, 'clearTimeout');
    try {
      observer.measure.mockRejectedValueOnce(
        Object.assign(new Error('mount delayed'), { code: 'E_VIEW_NOT_FOUND' }),
      );
      const next = { ...elements, floating: { ...floating, tag: 16 } };
      const { result, rerender, unmount } = await renderHook(
        (hosts: typeof elements) => useFloating({ elements: hosts }),
        { initialProps: elements },
      );
      const timer =
        schedule.mock.results[schedule.mock.calls.findIndex(([, delay]) => delay === 32)]?.value;
      expect(timer).toBeDefined();
      if (action === 'unmount') {
        await unmount();
      } else if (action === 'replace') {
        await rerender(next);
      } else {
        await act(async () => {
          result.current.update();
        });
      }
      if (action !== 'manual') expect(cancel).toHaveBeenCalledWith(timer);
      await act(async () => jest.advanceTimersByTime(128));
      expect(observer.measure.mock.calls).toEqual(
        action === 'unmount'
          ? [[12, 14]]
          : [
              [12, 14],
              [12, action === 'replace' ? 16 : 14],
            ],
      );
      if (action !== 'unmount') {
        expect(result.current.isPositioned).toBe(true);
        await unmount();
      }
    } finally {
      schedule.mockRestore();
      cancel.mockRestore();
      jest.useRealTimers();
    }
  },
);

test.each(['first read', 'waiting', 'retry read'] as const)(
  'one-shot positioning recovers from a manual miss during %s',
  async (phase) => {
    jest.useFakeTimers();
    try {
      const missingView = Object.assign(new Error('mount delayed'), { code: 'E_VIEW_NOT_FOUND' });
      const retry = deferredGeometry();
      if (phase === 'first read') observer.measure.mockReturnValueOnce(retry.promise);
      else observer.measure.mockRejectedValueOnce(missingView);
      const { result, unmount } = await renderHook(() => useFloating({ elements }));

      if (phase === 'retry read') {
        observer.measure.mockReturnValueOnce(retry.promise);
        await act(async () => jest.advanceTimersByTime(32));
      }
      observer.measure.mockRejectedValueOnce(missingView);
      await act(async () => {
        result.current.update();
      });
      expect(result.current.isPositioned).toBe(false);

      if (phase !== 'waiting') {
        // The native reply may arrive after the newer measurement found no host.
        await act(async () => retry.resolve(geometry));
        expect(result.current.isPositioned).toBe(false);
      }
      observer.measure.mockResolvedValueOnce({
        ...geometry,
        reference: { ...geometry.reference, x: 170 },
      });
      await act(async () => jest.advanceTimersByTime(32));
      expect(result.current).toMatchObject({ x: 130, y: 130, isPositioned: true });
      expect(observer.measure).toHaveBeenCalledTimes(phase === 'retry read' ? 4 : 3);
      expect(observer.bindElementResize).not.toHaveBeenCalled();
      await unmount();
    } finally {
      jest.useRealTimers();
    }
  },
);

test('a pending mount retry can recover when an earlier manual position has been invalidated', async () => {
  jest.useFakeTimers();
  try {
    const missingView = Object.assign(new Error('mount delayed'), { code: 'E_VIEW_NOT_FOUND' });
    observer.measure.mockRejectedValueOnce(missingView);
    const { result, unmount } = await renderHook(() => useFloating({ elements }));

    await act(async () => {
      result.current.update();
    });
    expect(result.current).toMatchObject({ x: 80, isPositioned: true });
    observer.measure.mockRejectedValueOnce(missingView);
    await act(async () => {
      result.current.update();
    });
    expect(result.current.isPositioned).toBe(false);

    observer.measure.mockResolvedValueOnce({
      ...geometry,
      reference: { ...geometry.reference, x: 170 },
    });
    await act(async () => jest.advanceTimersByTime(32));
    expect(result.current).toMatchObject({ x: 130, isPositioned: true });
    expect(observer.measure).toHaveBeenCalledTimes(4);
    await unmount();
  } finally {
    jest.useRealTimers();
  }
});

test.each(['placement', 'observation'] as const)(
  'a mount retry cannot commit after a %s change on the same hosts',
  async (change) => {
    jest.useFakeTimers();
    try {
      const retry = deferredGeometry();
      const replacement = deferredGeometry();
      observer.measure
        .mockRejectedValueOnce(
          Object.assign(new Error('mount delayed'), { code: 'E_VIEW_NOT_FOUND' }),
        )
        .mockReturnValueOnce(retry.promise)
        .mockReturnValueOnce(replacement.promise);
      const { result, rerender, unmount } = await renderHook(
        (options: UseFloatingOptions) => useFloating(options),
        {
          initialProps: { elements },
        },
      );
      await act(async () => jest.advanceTimersByTime(32));
      await rerender(
        change === 'placement'
          ? { elements, placement: 'top' }
          : { elements, whileElementsMounted: autoUpdate },
      );
      await act(async () => retry.resolve(geometry));
      expect(result.current.isPositioned).toBe(false);
      await act(async () => replacement.resolve(geometry));
      expect(result.current).toMatchObject({
        placement: change === 'placement' ? 'top' : 'bottom',
        isPositioned: true,
      });
      expect(observer.measure).toHaveBeenCalledTimes(3);
      await unmount();
    } finally {
      jest.useRealTimers();
    }
  },
);

test('an in-flight mount retry cannot replace a newer manual position', async () => {
  jest.useFakeTimers();
  try {
    const retry = deferredGeometry();
    observer.measure
      .mockRejectedValueOnce(
        Object.assign(new Error('mount delayed'), { code: 'E_VIEW_NOT_FOUND' }),
      )
      .mockReturnValueOnce(retry.promise);
    const { result, unmount } = await renderHook(() => useFloating({ elements }));
    await act(async () => jest.advanceTimersByTime(32));
    observer.measure.mockResolvedValue({
      ...geometry,
      reference: { ...geometry.reference, x: 170 },
    });
    await act(async () => {
      result.current.update();
    });
    expect(result.current.x).toBe(130);
    await act(async () => retry.resolve(geometry));
    expect(result.current.x).toBe(130);
    await unmount();
  } finally {
    jest.useRealTimers();
  }
});

test('a manual update does not poll for a detached native host', async () => {
  jest.useFakeTimers();
  try {
    const { result, unmount } = await renderHook(() => useFloating({ elements }));
    observer.measure.mockRejectedValueOnce(
      Object.assign(new Error('detached'), { code: 'E_VIEW_NOT_FOUND' }),
    );
    await act(async () => {
      result.current.update();
    });
    await act(async () => jest.advanceTimersByTime(128));
    expect(result.current.isPositioned).toBe(false);
    expect(observer.measure).toHaveBeenCalledTimes(2);
    await unmount();
  } finally {
    jest.useRealTimers();
  }
});

test('a data-less signal retries positioning after the host attaches', async () => {
  observer.measure.mockRejectedValueOnce(
    Object.assign(new Error('detached'), { code: 'E_VIEW_NOT_FOUND' }),
  );
  const { result } = await renderHook(() =>
    useFloating({ elements, whileElementsMounted: autoUpdate }),
  );
  expect(result.current.isPositioned).toBe(false);
  await act(async () => emit(resizeId()));
  expect(result.current).toMatchObject({ x: 80, y: 130, isPositioned: true });
});

test('callback refs install observation for the mounted pair and clear it on removal', async () => {
  const { result } = await renderHook(() => useFloating({ whileElementsMounted: autoUpdate }));
  await act(async () => result.current.refs.setReference(reference));
  expect(observer.measure).not.toHaveBeenCalled();
  await act(async () => result.current.refs.setFloating(floating));
  const id = resizeId();
  expect(result.current.elements).toEqual(elements);
  expect(result.current.isPositioned).toBe(true);
  await act(async () => result.current.refs.setFloating(null));
  expect(observer.unbindGroup).toHaveBeenCalledWith(id);
  await act(async () => emit(id));
  expect(observer.measure).toHaveBeenCalledTimes(1);
});

function Host({ target, targetRef }: { target: typeof floating; targetRef: Ref<typeof floating> }) {
  useImperativeHandle(targetRef, () => target, [target]);
  return null;
}

test.each(['custom', 'autoUpdate', 'none', 'strict'] as const)(
  'a first child layout update positions callback refs with %s observation',
  async (mode) => {
    const install = jest.fn(() => () => {});
    const whileElementsMounted =
      mode === 'autoUpdate' ? autoUpdate : mode === 'none' ? undefined : install;
    const positioned = jest.fn();
    function Child({ refs, update }: Pick<ReturnType<typeof useFloating>, 'refs' | 'update'>) {
      useLayoutEffect(() => {
        refs.setReference(reference);
        refs.setFloating(floating);
        update();
      }, [refs, update]);
      return null;
    }
    function Example() {
      const { refs, update, isPositioned } = useFloating({
        ...(whileElementsMounted && { whileElementsMounted }),
      });
      useLayoutEffect(() => {
        positioned(isPositioned);
      }, [isPositioned]);
      return createElement(Child, { refs, update });
    }
    const example = createElement(Example);
    await render(mode === 'strict' ? createElement(StrictMode, null, example) : example);
    if (mode === 'custom' || mode === 'strict') expect(install).toHaveBeenCalledTimes(1);
    expect(observer.measure.mock.calls).toEqual([[12, 14]]);
    expect(positioned).toHaveBeenLastCalledWith(true);
  },
);

test('replacing a ref callback for the same host preserves its pending measurement', async () => {
  const slow = deferredGeometry();
  observer.measure.mockReturnValueOnce(slow.promise);
  let current!: ReturnType<typeof useFloating<typeof reference>>;
  function Example({ wrapRef }: { wrapRef: boolean }) {
    const result = useFloating({ elements: { reference } });
    useLayoutEffect(() => {
      current = result;
    }, [result]);
    const { setFloating } = result.refs;
    return createElement(Host, {
      target: floating,
      targetRef: wrapRef ? (node) => setFloating(node) : setFloating,
    });
  }
  const { rerender } = await render(createElement(Example, { wrapRef: false }));
  await rerender(createElement(Example, { wrapRef: true }));
  expect(observer.measure.mock.calls).toEqual([[12, 14]]);
  await act(async () => slow.resolve(geometry));
  expect(current).toMatchObject({ x: 80, isPositioned: true });
});

test('the old native subscription cannot deliver a snapshot after the ref switches hosts', async () => {
  const alternate = { ...floating, tag: 16 };
  const slow = deferredGeometry();
  let current!: ReturnType<typeof useFloating<typeof reference>>;
  let oldId: string;
  function Example({ target }: { target: typeof floating }) {
    const result = useFloating({ elements: { reference }, whileElementsMounted: autoUpdate });
    useLayoutEffect(() => {
      current = result;
    }, [result]);
    const { setFloating } = result.refs;
    const targetRef = useCallback(
      (node: typeof floating | null) => {
        setFloating(node);
        // The new ref attaches before the hook installs a subscription for this pair.
        if (node === alternate) {
          expect(observer.unbindGroup).not.toHaveBeenCalledWith(oldId);
          emit(oldId, { ...geometry, reference: { ...geometry.reference, x: 220 } });
        }
      },
      [setFloating],
    );
    return createElement(Host, { target, targetRef });
  }
  const { rerender } = await render(createElement(Example, { target: floating }));
  oldId = resizeId();
  expect(current.x).toBe(80);
  observer.measure.mockReturnValueOnce(slow.promise);
  await rerender(createElement(Example, { target: alternate }));
  expect(current.x).toBe(80);
  await act(async () =>
    slow.resolve({ ...geometry, reference: { ...geometry.reference, x: 173 } }),
  );
  expect(current).toMatchObject({ x: 133, isPositioned: true });
});

test('a delayed detach from a cleaned-up subscription cannot clear a rebound pair', async () => {
  const alternate = { ...floating, tag: 16 };
  let forwardDetached!: () => void;
  const install: NonNullable<UseFloatingOptions['whileElementsMounted']> = (
    reference,
    floating,
    update,
  ) =>
    autoUpdate(reference, floating, (...args) => {
      if (args[0]?.detached) forwardDetached = () => (update as GeometryUpdate)(...args);
      else (update as GeometryUpdate)(...args);
    });
  const { result, rerender } = await renderHook((props: UseFloatingOptions) => useFloating(props), {
    initialProps: { elements, whileElementsMounted: install },
  });
  await act(async () =>
    DeviceEventEmitter.emit('RNPortsFloatingUIGeometry', { id: resizeId(), detached: true }),
  );
  await rerender({ elements: { reference, floating: alternate }, whileElementsMounted: install });
  await rerender({ elements, whileElementsMounted: install });
  await act(async () => forwardDetached());
  expect(result.current).toMatchObject({ x: 80, isPositioned: true });
});

test('replacing the host discards the old native read and unsubscribes old events', async () => {
  const old = deferredGeometry();
  observer.measure.mockReturnValueOnce(old.promise);
  const { rerender, result } = await renderHook((props: UseFloatingOptions) => useFloating(props), {
    initialProps: { elements, whileElementsMounted: autoUpdate },
  });
  const oldId = resizeId();
  const next = { ...floating, tag: 16 };
  await rerender({ elements: { reference, floating: next }, whileElementsMounted: autoUpdate });
  expect(observer.unbindGroup).toHaveBeenCalledWith(oldId);
  expect(observer.measure).toHaveBeenLastCalledWith(12, 16);
  await act(async () => {
    old.resolve({ ...geometry, reference: { ...geometry.reference, x: 200 } });
    emit(oldId);
  });
  expect(result.current).toMatchObject({ x: 80, isPositioned: true });
  expect(observer.measure).toHaveBeenCalledTimes(2);
});

test('a read from the first binding cannot commit after switching away and back', async () => {
  const old = deferredGeometry();
  observer.measure.mockReturnValueOnce(old.promise);
  const { rerender, result } = await renderHook((props: UseFloatingOptions) => useFloating(props), {
    initialProps: { elements },
  });
  const alternate = { ...floating, tag: 16 };
  await rerender({ elements: { reference, floating: alternate } });
  await rerender({ elements });
  expect(observer.measure.mock.calls).toEqual([
    [12, 14],
    [12, 16],
    [12, 14],
  ]);
  expect(result.current.x).toBe(80);
  await act(async () => old.resolve({ ...geometry, reference: { ...geometry.reference, x: 220 } }));
  expect(result.current.x).toBe(80);
});

test('concurrent update calls run independently with the configuration each captured', async () => {
  const slow = deferredGeometry();
  observer.measure.mockReturnValueOnce(slow.promise);
  const { rerender, result } = await renderHook((props: UseFloatingOptions) => useFloating(props), {
    initialProps: { elements, placement: 'bottom' },
  });
  const bottomUpdate = result.current.update;
  await rerender({ elements, placement: 'top', middleware: [offset(5)] });
  expect(result.current).toMatchObject({ placement: 'top', y: 75 });
  await act(async () => {
    slow.resolve(geometry);
  });
  expect(result.current).toMatchObject({ placement: 'bottom', y: 130 });
  await act(async () => {
    bottomUpdate();
  });
  expect(observer.measure).toHaveBeenCalledTimes(3);
});

test('a placement change cleans up and reinstalls the mounted updater', async () => {
  const lifecycle: string[] = [];
  const install: NonNullable<UseFloatingOptions['whileElementsMounted']> = (
    reference,
    floating,
    update,
  ) => {
    lifecycle.push('install');
    const stop = autoUpdate(reference, floating, update);
    return () => {
      lifecycle.push('cleanup');
      stop();
    };
  };
  const { rerender, result } = await renderHook((props: UseFloatingOptions) => useFloating(props), {
    initialProps: { elements, placement: 'bottom', whileElementsMounted: install },
  });
  const initialUpdate = result.current.update;
  const initialResize = resizeId();
  await rerender({ elements, placement: 'top', whileElementsMounted: install });
  expect(lifecycle).toEqual(['install', 'cleanup', 'install']);
  expect(result.current.update).not.toBe(initialUpdate);
  expect(observer.unbindGroup).toHaveBeenCalledWith(initialResize);
  expect(result.current).toMatchObject({ placement: 'top', y: 80 });
});

test('each update uses the platform it captured even when its native read finishes later', async () => {
  const { rerender, result } = await renderHook((props: UseFloatingOptions) => useFloating(props), {
    initialProps: { elements, placement: 'bottom-start', platform: { isRTL: () => false } },
  });
  const slow = deferredGeometry();
  observer.measure.mockReturnValueOnce(slow.promise);
  await act(async () => {
    result.current.update();
  });
  await rerender({ elements, placement: 'bottom-start', platform: { isRTL: () => true } });
  expect(observer.measure).toHaveBeenCalledTimes(2);
  await act(async () => {
    result.current.update();
  });
  expect(result.current.x).toBe(60);
  await act(async () => {
    slow.resolve(geometry);
  });
  expect(result.current.x).toBe(100);
});

test('closed views still publish coordinates with isPositioned false', async () => {
  const { rerender, result } = await renderHook((props: UseFloatingOptions) => useFloating(props), {
    initialProps: { elements, whileElementsMounted: autoUpdate, open: true },
  });
  await rerender({ elements, whileElementsMounted: autoUpdate, open: false });
  await act(async () =>
    emit(resizeId(), { ...geometry, reference: { ...geometry.reference, x: 153 } }),
  );
  expect(result.current).toMatchObject({ x: 113, isPositioned: false });
});

test('virtual anchors use current JS coordinates and the floating window', async () => {
  let x = 90;
  const anchor = {
    getBoundingClientRect: () => rectToClientRect({ x, y: 100, width: 0, height: 0 }),
  };
  const { result } = await renderHook(() =>
    useFloating({ elements: { reference: anchor, floating } }),
  );
  expect(observer.measure).toHaveBeenCalledWith(0, 14);
  expect(result.current.x).toBe(30);
  x = 123;
  await act(async () => {
    result.current.update();
  });
  expect(result.current.x).toBe(63);
});

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/core/src/middleware/size.ts#L116-L129 */
test.each([undefined, () => ({})])(
  'size without apply rereads dimensions without a layout commit (%s)',
  async (options) => {
    let renders = 0;
    const { result } = await renderHook(() => {
      renders++;
      return useFloating({ elements, middleware: [size(options)] });
    });
    await waitFor(() => expect(result.current.isPositioned).toBe(true));
    expect(observer.getDimensions).toHaveBeenCalledTimes(1);
    expect(renders).toBe(2);
  },
);

test.each(['sync', 'async'] as const)(
  'size rereads dimensions without an extra React commit when opted out (%s)',
  async (mode) => {
    let renders = 0;
    const calls: string[] = [];
    const apply = () => {
      calls.push('apply');
    };
    const options = {
      waitForLayout: false,
      apply:
        mode === 'sync'
          ? apply
          : async () => {
              await Promise.resolve();
              apply();
            },
    };
    const middleware = [size(() => options)];
    observer.getDimensions.mockImplementation(async () => {
      calls.push('read');
      return geometry.floating;
    });
    const { result } = await renderHook(() => {
      renders++;
      return useFloating({ elements, middleware });
    });
    expect(result.current.isPositioned).toBe(true);
    const before = renders;
    calls.length = 0;
    await act(async () => {
      result.current.update();
    });
    expect(calls).toEqual(['apply', 'read']);
    expect(renders).toBe(before);
  },
);

test.each(['once', 'without elementResize', 'derived apply'] as const)(
  'size reads committed React layout in the same computation (%s)',
  async (mode) => {
    let committedWidth = 80;
    const reads: number[] = [];
    const downstreamWidths: number[] = [];
    const publishedX: number[] = [];
    observer.measure.mockImplementation(async () => ({
      ...geometry,
      floating: { ...geometry.floating, width: committedWidth },
    }));
    observer.getDimensions.mockImplementation(async () => {
      reads.push(committedWidth);
      return { ...geometry.floating, width: committedWidth };
    });
    const whileElementsMounted: UseFloatingOptions['whileElementsMounted'] =
      mode !== 'without elementResize'
        ? undefined
        : (anchor, host, update) => autoUpdate(anchor, host, update, { elementResize: false });
    const { result } = await renderHook(() => {
      const [width, setWidth] = useState(80);
      useLayoutEffect(() => {
        committedWidth = width;
      }, [width]);
      const options = {
        apply() {
          setWidth(140);
        },
      };
      const position = useFloating({
        elements,
        whileElementsMounted,
        middleware: [
          size(mode === 'derived apply' ? () => options : options),
          {
            name: 'trace',
            fn({ rects }) {
              downstreamWidths.push(rects.floating.width);
              return {};
            },
          },
        ],
      });
      useLayoutEffect(() => {
        if (position.isPositioned) publishedX.push(position.x);
      }, [position.isPositioned, position.x]);
      return position;
    });
    expect(committedWidth).toBe(140);
    expect(reads).toEqual([140, 140]);
    expect(downstreamWidths).toEqual([140]);
    expect(publishedX).toEqual([50]);
    expect(observer.bindElementResize).not.toHaveBeenCalled();
    expect(observer.measure).toHaveBeenCalledTimes(2);
    expect(result.current).toMatchObject({ x: 50, isPositioned: true });
  },
);

test.each(['elementResize', 'manual update', 'apply promise'] as const)(
  'size rereads a suspended transition after layout commits (%s)',
  async (mode) => {
    let committedWidth = 80;
    let finishTransition!: () => void;
    let finishLayout!: () => void;
    const transition = new Promise<void>((resolve) => {
      finishTransition = resolve;
    });
    const layout = new Promise<void>((resolve) => {
      finishLayout = resolve;
    });
    const currentGeometry = () => ({
      ...geometry,
      floating: { ...geometry.floating, width: committedWidth },
    });
    observer.measure.mockImplementation(async () => currentGeometry());
    observer.getDimensions.mockImplementation(async () => currentGeometry().floating);
    const whileElementsMounted: NonNullable<UseFloatingOptions['whileElementsMounted']> = (
      ref,
      host,
      update,
    ) => autoUpdate(ref, host, update, { elementResize: mode === 'elementResize' });
    let position!: ReturnType<typeof useFloating<typeof reference>>;
    function Layout({ width, update }: { width: number; update: () => void }) {
      if (width === 140) use(transition);
      useLayoutEffect(() => {
        committedWidth = width;
        if (width !== 140) return;
        if (mode === 'manual update') update();
        if (mode === 'apply promise') finishLayout();
      }, [width, update]);
      return null;
    }
    function Example() {
      const [width, setWidth] = useState(80);
      const current = useFloating({
        elements,
        whileElementsMounted,
        middleware: [
          size({
            apply() {
              if (committedWidth === 140) return;
              startTransition(() => setWidth(140));
              if (mode === 'apply promise') return layout;
            },
          }),
        ],
      });
      useLayoutEffect(() => {
        position = current;
      }, [current]);
      return createElement(
        Suspense,
        { fallback: null },
        createElement(Layout, { width, update: current.update }),
      );
    }
    await render(createElement(Example));
    expect(committedWidth).toBe(80);
    if (mode === 'apply promise') expect(position.isPositioned).toBe(false);
    else expect(position).toMatchObject({ x: 80, isPositioned: true });
    await act(async () => finishTransition());
    expect(committedWidth).toBe(140);
    if (mode === 'elementResize') await act(async () => emit(resizeId(), currentGeometry()));
    expect(position).toMatchObject({ x: 50, isPositioned: true });
  },
);

test.each([false, true])(
  'a stale anchor cannot apply size to the current floating host (custom dimensions: %s)',
  async (customDimensions) => {
    const old = deferredGeometry();
    const next = { tag: 16, measure: jest.fn() };
    let width = geometry.floating.width;
    const dimensions = () => ({ ...geometry.floating, width });
    observer.getDimensions.mockImplementation(async () => dimensions());
    observer.measure.mockImplementation((tag: number) =>
      tag === reference.tag
        ? old.promise
        : Promise.resolve({
            ...geometry,
            reference: { ...geometry.reference, width: 150 },
            floating: dimensions(),
          }),
    );
    const apply = jest.fn(({ rects }) => {
      width = rects.reference.width;
    });
    const middleware = [size({ apply })];
    const platform = customDimensions ? { getDimensions: dimensions } : undefined;
    const { result, rerender } = await renderHook(
      ({ anchor }: { anchor: typeof reference }) =>
        useFloating({
          elements: { reference: anchor, floating },
          middleware,
          ...(platform && { platform }),
        }),
      { initialProps: { anchor: reference } },
    );
    expect(observer.measure).toHaveBeenCalledWith(12, 14);

    await rerender({ anchor: next });
    expect(result.current.isPositioned).toBe(true);
    expect(width).toBe(150);
    apply.mockClear();

    await act(async () =>
      old.resolve({ ...geometry, reference: { ...geometry.reference, width: 100 } }),
    );
    expect(width).toBe(150);
    expect(apply).not.toHaveBeenCalled();
  },
);

test.each([
  { older: 'event', newer: 'event' },
  { older: 'event', newer: 'manual update' },
  { older: 'manual update', newer: 'event' },
])('size skips a stale $older after a newer $newer commits', async ({ older, newer }) => {
  let release!: () => void;
  const pause = new Promise<void>((resolve) => {
    release = resolve;
  });
  const beforeSize = jest.fn(async ({ rects }: { rects: { reference: { width: number } } }) => {
    if (rects.reference.width === 120) await pause;
    return {};
  });
  let committedWidth = 80;
  const layoutWidths: number[] = [];
  observer.getDimensions.mockImplementation(async () => ({
    ...geometry.floating,
    width: committedWidth,
  }));
  const { result } = await renderHook(() => {
    const [width, setWidth] = useState(80);
    useLayoutEffect(() => {
      committedWidth = width;
      layoutWidths.push(width);
    }, [width]);
    return useFloating({
      elements,
      whileElementsMounted: autoUpdate,
      middleware: [
        { name: 'beforeSize', fn: beforeSize },
        size({
          apply({ rects }) {
            setWidth(rects.reference.width);
          },
        }),
      ],
    });
  });
  const update = async (trigger: string, x: number, width: number) => {
    const snapshot = { ...geometry, reference: { ...geometry.reference, x, width } };
    await act(async () => {
      if (trigger === 'event') emit(resizeId(), snapshot);
      else {
        observer.measure.mockResolvedValueOnce(snapshot);
        result.current.update();
      }
    });
  };

  // Start both in the same committed layout and pause the older calculation before apply.
  layoutWidths.length = 0;
  await update(older, 130, 120);
  expect(beforeSize.mock.lastCall?.[0].rects.reference.width).toBe(120);
  await update(newer, 190, 80);
  expect(result.current.x).toBe(170);
  await act(async () => release());
  expect(result.current.x).toBe(170);
  expect(layoutWidths).toEqual([80]);
});

test('size leaves custom platform dimensions to the caller', async () => {
  let renders = 0;
  const calls: string[] = [];
  const { result } = await renderHook(() => {
    renders++;
    return useFloating({
      elements,
      middleware: [
        size({
          async apply() {
            await Promise.resolve();
            calls.push('apply');
          },
        }),
      ],
      platform: {
        getDimensions() {
          calls.push('read');
          return geometry.floating;
        },
      },
    });
  });
  await waitFor(() => expect(result.current.isPositioned).toBe(true));
  expect(calls).toEqual(['read', 'apply', 'read']);
  expect(observer.getDimensions).not.toHaveBeenCalled();
  expect(renders).toBe(2);
});

test.each([
  { waitForLayout: true, customDimensions: false },
  { waitForLayout: false, customDimensions: false },
  { waitForLayout: true, customDimensions: true },
])(
  'size skips the dimension read after unmount ($waitForLayout, custom: $customDimensions)',
  async ({ waitForLayout, customDimensions }) => {
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    const apply = jest.fn(() => pending);
    const afterSize = jest.fn(() => ({}));
    const middleware = [size({ apply, waitForLayout }), { name: 'afterSize', fn: afterSize }];
    const getDimensions = jest.fn(() => geometry.floating);
    const platform = customDimensions ? { getDimensions } : undefined;
    const { unmount } = await renderHook(() =>
      useFloating({ elements, middleware, platform, whileElementsMounted: autoUpdate }),
    );
    expect(apply).toHaveBeenCalledTimes(1);
    expect(observer.getDimensions).not.toHaveBeenCalled();
    expect(getDimensions).toHaveBeenCalledTimes(customDimensions ? 1 : 0);
    getDimensions.mockClear();

    const id = resizeId();
    await unmount();
    expect(observer.unbindGroup).toHaveBeenCalledWith(id);
    await act(async () => release());
    expect(observer.getDimensions).not.toHaveBeenCalled();
    expect(getDimensions).not.toHaveBeenCalled();
    expect(afterSize).not.toHaveBeenCalled();
  },
);

test('a custom middleware can read live floating dimensions without a layout commit', async () => {
  let renders = 0;
  const { result } = await renderHook(() => {
    renders++;
    return useFloating({
      elements,
      middleware: [
        {
          name: 'dimensions',
          async fn({ platform, elements }) {
            return { data: await platform.getDimensions(elements.floating) };
          },
        },
      ],
    });
  });
  await waitFor(() => expect(result.current.middlewareData.dimensions).toEqual(geometry.floating));
  expect(observer.getDimensions).toHaveBeenCalledTimes(1);
  expect(renders).toBe(2);
});

test('size observes renderer commits through element resize when apply changes React layout', async () => {
  const apply = jest.fn();
  const { result } = await renderHook(() =>
    useFloating({
      elements,
      whileElementsMounted: autoUpdate,
      middleware: [flip(), size({ apply })],
    }),
  );
  expect(result.current).toMatchObject({ x: 80, y: 130 });
  expect(apply).toHaveBeenCalledTimes(1);
  const resized = { ...geometry, floating: { width: 120, height: 30 } };
  observer.getDimensions.mockClear().mockResolvedValue(resized.floating);
  await act(async () => emit(resizeId(), { ...resized, floatingClipping: clipping }));
  await waitFor(() => expect(result.current.x).toBe(60));
  expect(observer.measure).toHaveBeenCalledTimes(1);
  expect(observer.getDimensions).toHaveBeenCalledTimes(1);
  expect(apply).toHaveBeenCalledTimes(2);
});

test.each(['snapshot', 'detach'] as const)(
  'a late %s cannot supersede a newer notification from the same subscription',
  async (kind) => {
    const pending: (() => void)[] = [];
    const install: NonNullable<UseFloatingOptions['whileElementsMounted']> = (
      reference,
      floating,
      update,
    ) =>
      autoUpdate(reference, floating, (sample) => {
        if (!sample) return update();
        pending.push(() => (update as GeometryUpdate)(sample));
      });
    const { result } = await renderHook(() =>
      useFloating({ elements, whileElementsMounted: install }),
    );
    const id = resizeId();
    await act(async () => {
      if (kind === 'detach')
        DeviceEventEmitter.emit('RNPortsFloatingUIGeometry', { id, detached: true });
      else emit(id, { ...geometry, reference: { ...geometry.reference, x: 140 } });
      emit(id, { ...geometry, reference: { ...geometry.reference, x: 240 } });
    });
    expect(pending).toHaveLength(2);
    await act(async () => pending[1]());
    expect(result.current).toMatchObject({ x: 200, isPositioned: true });
    await act(async () => pending[0]());
    expect(result.current).toMatchObject({ x: 200, isPositioned: true });
  },
);

test.each(['snapshot', 'detach'] as const)(
  'a delayed %s cannot supersede a newer manual measurement',
  async (kind) => {
    const pending: (() => void)[] = [];
    const install: NonNullable<UseFloatingOptions['whileElementsMounted']> = (
      reference,
      floating,
      update,
    ) =>
      autoUpdate(reference, floating, (sample) => {
        if (!sample) return update();
        pending.push(() => (update as GeometryUpdate)(sample));
      });
    const { result } = await renderHook(() =>
      useFloating({ elements, whileElementsMounted: install }),
    );
    const id = resizeId();
    const detach = () =>
      DeviceEventEmitter.emit('RNPortsFloatingUIGeometry', { id, detached: true });
    await act(async () => {
      if (kind === 'detach') detach();
      else emit(id, { ...geometry, reference: { ...geometry.reference, x: 140 } });
    });
    observer.measure.mockResolvedValue({
      ...geometry,
      reference: { ...geometry.reference, x: 173 },
    });
    await act(async () => result.current.update());
    expect(result.current).toMatchObject({ x: 133, isPositioned: true });
    await act(async () => pending[0]());
    expect(result.current).toMatchObject({ x: 133, isPositioned: true });
    await act(async () => {
      detach();
      pending[1]();
    });
    expect(result.current.isPositioned).toBe(false);
  },
);

test('an async middleware reset after unmount does not start a second native measurement', async () => {
  let resume!: () => void;
  const wait = new Promise<void>((resolve) => {
    resume = resolve;
  });
  let entered = 0;
  const { unmount } = await renderHook(() =>
    useFloating({
      elements,
      middleware: [
        {
          name: 'asyncReset',
          async fn() {
            entered++;
            await wait;
            return { reset: { rects: true } };
          },
        },
      ],
    }),
  );
  expect(entered).toBe(1);
  expect(observer.measure.mock.calls).toEqual([[12, 14]]);
  await unmount();
  await act(async () => resume());
  expect(observer.measure.mock.calls).toEqual([[12, 14]]);
});

test.each(['unmount', 'newer result'] as const)(
  'Core does not call the custom getElementRects for an obsolete reset after %s',
  async (change) => {
    let resume!: () => void;
    const wait = new Promise<void>((resolve) => {
      resume = resolve;
    });
    let referenceX = geometry.reference.x;
    const getElementRects = jest.fn(() => ({
      reference: { ...geometry.reference, x: referenceX },
      floating: { x: 0, y: 0, ...geometry.floating },
    }));
    const fn = jest.fn(async ({ x }: { x: number }) => {
      if (x !== 160) return {};
      await wait;
      return { reset: { rects: true } };
    });
    const { result, unmount } = await renderHook(() =>
      useFloating({
        elements,
        whileElementsMounted: autoUpdate,
        platform: { getElementRects },
        middleware: [{ name: 'reset', fn }],
      }),
    );
    referenceX = 180;
    await act(async () => emit(resizeId(), geometry));
    expect(fn.mock.lastCall?.[0].x).toBe(160);
    if (change === 'unmount') await unmount();
    else {
      referenceX = 220;
      await act(async () => emit(resizeId(), geometry));
      expect(result.current.x).toBe(200);
    }
    getElementRects.mockClear();
    await act(async () => resume());
    expect(getElementRects).not.toHaveBeenCalled();
  },
);

test('default geometry does not read an old pair after an async platform override resumes', async () => {
  let finishFirstDirection!: (rtl: boolean) => void;
  const wait = new Promise<boolean>((resolve) => {
    finishFirstDirection = resolve;
  });
  const oldPlatform = { isRTL: () => wait };
  const newPlatform = { isRTL: () => false };
  const { rerender } = await renderHook((opts: UseFloatingOptions) => useFloating(opts), {
    initialProps: { elements, platform: oldPlatform },
  });
  expect(observer.measure).not.toHaveBeenCalled();
  const nextReference = { ...reference, tag: 17 };
  await rerender({ elements: { reference: nextReference, floating }, platform: newPlatform });
  expect(observer.measure.mock.calls).toEqual([[17, 14]]);
  await act(async () => finishFirstDirection(false));
  expect(observer.measure.mock.calls).toEqual([[17, 14]]);
});

test('a stale initial rect read cannot call getOffsetParent after custom dimensions resolve', async () => {
  let resume!: (dimensions: typeof geometry.floating) => void;
  const wait = new Promise<typeof geometry.floating>((resolve) => {
    resume = resolve;
  });
  const getDimensions = jest.fn(() => wait);
  const getOffsetParent = jest.fn(() => geometry.origin);
  const { unmount } = await renderHook(() =>
    useFloating({ elements, platform: { getDimensions, getOffsetParent } }),
  );
  expect(getDimensions).toHaveBeenCalledTimes(1);
  expect(getOffsetParent).not.toHaveBeenCalled();
  await unmount();
  await act(async () => resume(geometry.floating));
  expect(getOffsetParent).not.toHaveBeenCalled();
});

test('a stale rect read cannot evaluate a virtual reference after getOffsetParent resolves', async () => {
  let resume!: (origin: typeof geometry.origin) => void;
  const wait = new Promise<typeof geometry.origin>((resolve) => {
    resume = resolve;
  });
  const getOffsetParent = jest.fn(() => wait);
  const getBoundingClientRect = jest.fn(() => rectToClientRect(geometry.reference));
  const virtual = { getBoundingClientRect, contextElement: reference };
  const { result, rerender } = await renderHook((opts: UseFloatingOptions) => useFloating(opts), {
    initialProps: { elements: { reference: virtual, floating }, platform: { getOffsetParent } },
  });
  expect(getOffsetParent).toHaveBeenCalledTimes(1);
  expect(getBoundingClientRect).not.toHaveBeenCalled();
  await rerender({ elements });
  expect(result.current).toMatchObject({ x: 80, y: 130, isPositioned: true });
  await act(async () => resume(geometry.origin));
  expect(getBoundingClientRect).not.toHaveBeenCalled();
  expect(result.current).toMatchObject({ x: 80, y: 130, isPositioned: true });
});

test('an observed shift cannot read the custom offset parent after newer geometry commits', async () => {
  let resume!: (rect: typeof clipping.viewport) => void;
  const wait = new Promise<typeof clipping.viewport>((resolve) => {
    resume = resolve;
  });
  const getClippingRect = jest.fn().mockReturnValue(clipping.viewport);
  const getOffsetParent = jest.fn(() => geometry.origin);
  const { result } = await renderHook(() =>
    useFloating({
      elements,
      whileElementsMounted: autoUpdate,
      platform: { getClippingRect, getOffsetParent },
      middleware: [shift()],
    }),
  );
  const nextSample = (x: number) => ({ ...geometry, reference: { ...geometry.reference, x } });
  getClippingRect.mockReturnValueOnce(wait);
  await act(async () => emit(resizeId(), nextSample(140)));
  expect(getClippingRect).toHaveReturnedWith(wait);
  await act(async () => emit(resizeId(), nextSample(160)));
  expect(result.current).toMatchObject({ x: 120, isPositioned: true });
  getOffsetParent.mockClear();
  await act(async () => resume(clipping.viewport));
  expect(getOffsetParent).not.toHaveBeenCalled();
  expect(result.current.x).toBe(120);
});

test('a hook override keeps its receiver and access to custom platform metadata', async () => {
  const key = Symbol('positioning space');
  const platform = {
    [key]: geometry.origin,
    getOffsetParent() {
      return this[key];
    },
  };
  const { result } = await renderHook(() => useFloating({ elements, platform }));
  expect(result.current).toMatchObject({ x: 80, y: 130, isPositioned: true });
});

test('the hook keeps a custom dimensions method inherited from a prototype', async () => {
  class CustomPlatform {
    getDimensions() {
      return { width: 40, height: 10 };
    }
  }
  const { result } = await renderHook(() =>
    useFloating({ elements, platform: new CustomPlatform() }),
  );
  expect(result.current).toMatchObject({ x: 100, y: 130, isPositioned: true });
});

test('an async middleware cannot read virtual client rects after unmount', async () => {
  let resume!: () => void;
  const wait = new Promise<void>((resolve) => {
    resume = resolve;
  });
  const rect = rectToClientRect(geometry.reference);
  const reference = { getBoundingClientRect: () => rect, getClientRects: jest.fn(() => [rect]) };
  const entered = jest.fn();
  const { unmount } = await renderHook(() =>
    useFloating({
      elements: { reference, floating },
      middleware: [
        {
          name: 'asyncFragments',
          async fn({ platform }) {
            entered();
            await wait;
            await platform.getClientRects?.(reference);
            return {};
          },
        },
      ],
    }),
  );
  expect(entered).toHaveBeenCalledTimes(1);
  await unmount();
  await act(async () => resume());
  expect(reference.getClientRects).not.toHaveBeenCalled();
});

test('an async middleware cannot start a default clipping read after unmount', async () => {
  let resume!: () => void;
  const wait = new Promise<void>((resolve) => {
    resume = resolve;
  });
  const { unmount } = await renderHook(() =>
    useFloating({
      elements,
      middleware: [
        {
          name: 'asyncClip',
          async fn({ platform, elements: current, strategy }) {
            await wait;
            await platform.getClippingRect({
              element: current.floating,
              boundary: 'clippingAncestors',
              rootBoundary: 'viewport',
              strategy,
            });
            return {};
          },
        },
      ],
    }),
  );
  expect(observer.measure.mock.calls).toEqual([[12, 14]]);
  await unmount();
  await act(async () => resume());
  expect(observer.getClippingGeometry).not.toHaveBeenCalled();
});

test.each(['custom', 'sync', 'autoUpdate', 'none'] as const)(
  'a child layout update positions hosts mounted later with %s observation',
  async (mode) => {
    const cleanup = jest.fn();
    const install: NonNullable<UseFloatingOptions['whileElementsMounted']> = jest.fn(
      (_reference, _floating, update) => {
        if (mode === 'sync') update();
        return cleanup;
      },
    );
    const whileElementsMounted =
      mode === 'autoUpdate' ? autoUpdate : mode === 'none' ? undefined : install;
    let latest!: ReturnType<typeof useFloating>;
    function Child({ refs, update }: Pick<ReturnType<typeof useFloating>, 'refs' | 'update'>) {
      useLayoutEffect(() => {
        refs.setReference(reference);
        refs.setFloating(floating);
        update();
        return () => {
          refs.setReference(null);
          refs.setFloating(null);
        };
      }, [refs, update]);
      return null;
    }
    function Example({
      visible,
      placement = 'bottom',
    }: {
      visible: boolean;
      placement?: UseFloatingOptions['placement'];
    }) {
      const result = useFloating({
        placement,
        ...(whileElementsMounted && { whileElementsMounted }),
      });
      useLayoutEffect(() => {
        latest = result;
      }, [result]);
      return visible ? createElement(Child, { refs: result.refs, update: result.update }) : null;
    }
    // The first reveal also changes the update callback before the new hosts commit.
    const { rerender } = await render(createElement(Example, { visible: false, placement: 'top' }));
    expect(observer.measure).not.toHaveBeenCalled();
    for (let opening = 1; opening <= 2; opening++) {
      await rerender(createElement(Example, { visible: true }));
      expect(latest).toMatchObject({ isPositioned: true, x: 80, y: 130 });
      expect(observer.measure).toHaveBeenCalledTimes(opening);
      expect(observer.measure).toHaveBeenLastCalledWith(12, 14);
      if (mode === 'custom' || mode === 'sync') expect(install).toHaveBeenCalledTimes(opening);
      await rerender(createElement(Example, { visible: false }));
      expect(latest.isPositioned).toBe(false);
      if (mode === 'custom' || mode === 'sync') expect(cleanup).toHaveBeenCalledTimes(opening);
    }
  },
);

test('an in-flight middleware cannot start an auxiliary host read after the pair unmounts', async () => {
  const auxiliary = { tag: 16, measure: jest.fn() };
  let resume!: () => void;
  const pause = new Promise<void>((resolve) => {
    resume = resolve;
  });
  const entered = jest.fn();
  observer.getElementDimensions.mockResolvedValue({ width: 16, height: 8 });
  const { unmount } = await renderHook(() =>
    useFloating({
      elements,
      middleware: [
        {
          name: 'asyncAuxiliary',
          async fn({ platform }) {
            entered();
            await pause;
            await platform.getDimensions(auxiliary);
            return {};
          },
        },
      ],
    }),
  );
  expect(entered).toHaveBeenCalledTimes(1);
  await unmount();
  await act(async () => resume());
  expect(observer.getElementDimensions).not.toHaveBeenCalled();
});
