import { rectToClientRect } from '@floating-ui/core';
import { autoUpdate } from '@floating-ui/react-dom';
import { JSDOM } from 'jsdom';

import { autoUpdate as nativeAutoUpdate } from '../packages/floating-ui/src';

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/test/unit/autoUpdate.test.ts#L25-L68 */
test.each([false, true])(
  'the installed DOM autoUpdate reports one window resize with ancestorResize=%s',
  (ancestorResize) => {
    const { window } = new JSDOM();
    const { Element, Node, HTMLElement, IntersectionObserver } = globalThis;
    Object.assign(globalThis, {
      Element: window.Element,
      Node: window.Node,
      HTMLElement: window.HTMLElement,
    });
    // Exercise the synchronous resize listeners without simulating later intersection callbacks.
    globalThis.IntersectionObserver = class {
      observe() {}
      disconnect() {}
    } as unknown as typeof IntersectionObserver;
    const reference = window.document.createElement('div');
    const floating = window.document.createElement('div');
    reference.getBoundingClientRect = () => new window.DOMRect(40, 60, 20, 20);
    window.document.body.append(reference, floating);
    const update = jest.fn();
    let stop: (() => void) | undefined;
    try {
      stop = autoUpdate(reference, floating, update, {
        ancestorResize,
        ancestorScroll: false,
        elementResize: false,
      });
      expect(update).toHaveBeenCalledTimes(1);
      window.dispatchEvent(new window.Event('resize'));
      expect(update).toHaveBeenCalledTimes(2);
      stop();
      window.dispatchEvent(new window.Event('resize'));
      expect(update).toHaveBeenCalledTimes(2);
    } finally {
      stop?.();
      Object.assign(globalThis, { Element, Node, HTMLElement, IntersectionObserver });
      window.close();
    }
  },
);

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/autoUpdate.ts#L230-L249 */
test.each([false, true])(
  'virtual frame setup matches the installed DOM entry when the initial rect changes=%s',
  (changes) => {
    const { window } = new JSDOM();
    const originalElement = globalThis.Element;
    globalThis.Element = window.Element;
    let nextFrame: FrameRequestCallback | undefined;
    const raf = jest.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((callback) => {
      nextFrame = callback;
      return 1;
    });
    const cancel = jest.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation(() => {
      nextFrame = undefined;
    });
    const options = {
      ancestorScroll: false,
      ancestorResize: false,
      elementResize: false,
      layoutShift: false,
      animationFrame: true,
    };

    const trace = (subscribe: typeof autoUpdate | typeof nativeAutoUpdate) => {
      let reads = 0;
      const events: string[] = [];
      const reference = {
        getBoundingClientRect: () => {
          events.push('read');
          return rectToClientRect({
            x: ++reads === 1 && changes ? 100 : 120,
            y: 140,
            width: 40,
            height: 20,
          });
        },
      };
      const stop = subscribe(reference, null, () => events.push('update'), options);
      try {
        const initial = [...events];
        expect(nextFrame).toBeDefined();
        nextFrame?.(16);
        return { initial, nextFrame: events.slice(initial.length) };
      } finally {
        stop();
      }
    };

    try {
      const upstream = trace(autoUpdate);
      expect(upstream).toEqual({
        initial: ['read', 'read', ...(changes ? ['update'] : []), 'update'],
        nextFrame: ['read'],
      });
      expect(trace(nativeAutoUpdate)).toEqual(upstream);
    } finally {
      cancel.mockRestore();
      raf.mockRestore();
      globalThis.Element = originalElement;
      window.close();
    }
  },
);

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/autoUpdate.ts#L230-L262 */
test('the installed DOM autoUpdate compares only the virtual rect in frame mode', () => {
  jest.useFakeTimers();
  const { window } = new JSDOM();
  const { document, DOMRect } = window;
  // The RN preset provides a window alias but no DOM constructors.
  const originalElement = globalThis.Element;
  globalThis.Element = window.Element;
  const contextElement = document.createElement('div');
  const floating = document.createElement('div');
  document.body.append(contextElement, floating);
  let hostX = 120;
  let virtualX = 120;
  contextElement.getBoundingClientRect = () => new DOMRect(hostX, 140, 40, 20);
  const virtualReference = {
    contextElement,
    getBoundingClientRect: () => new DOMRect(virtualX, 140, 40, 20),
  };
  const update = jest.fn();
  const stop = autoUpdate(virtualReference, floating, update, {
    ancestorScroll: false,
    ancestorResize: false,
    elementResize: false,
    layoutShift: false,
    animationFrame: true,
  });
  try {
    expect(update).toHaveBeenCalledTimes(1);
    hostX = 150;
    jest.advanceTimersToNextFrame();
    expect(update).toHaveBeenCalledTimes(1);
    virtualX = 160;
    jest.advanceTimersToNextFrame();
    expect(update).toHaveBeenCalledTimes(2);
    stop();
    virtualX = 180;
    jest.advanceTimersToNextFrame();
    expect(update).toHaveBeenCalledTimes(2);
  } finally {
    stop();
    globalThis.Element = originalElement;
    window.close();
    jest.useRealTimers();
  }
});

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/autoUpdate.ts#L201-L228 */
test.each([false, true])(
  'the installed DOM observer retains the floating resize role when present=%s',
  (hasFloating) => {
    const { window } = new JSDOM();
    const originalElement = globalThis.Element;
    const originalResizeObserver = globalThis.ResizeObserver;
    const observe = jest.fn();
    const disconnect = jest.fn();
    globalThis.Element = window.Element;
    globalThis.ResizeObserver = class {
      observe = observe;
      disconnect = disconnect;
      unobserve() {}
    };
    jest.useFakeTimers();
    const host = window.document.createElement('div');
    const reference = {
      contextElement: host,
      getBoundingClientRect: () => new window.DOMRect(40, 60, 20, 20),
    };
    let stop: (() => void) | undefined;
    try {
      stop = autoUpdate(reference, hasFloating ? host : null, jest.fn(), {
        ancestorScroll: false,
        ancestorResize: false,
        elementResize: true,
        layoutShift: false,
        animationFrame: true,
      });
      expect(observe.mock.calls).toEqual(hasFloating ? [[host]] : []);
    } finally {
      stop?.();
      jest.useRealTimers();
      globalThis.Element = originalElement;
      globalThis.ResizeObserver = originalResizeObserver;
      window.close();
    }
  },
);
