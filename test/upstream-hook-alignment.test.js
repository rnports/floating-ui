import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

import { JSDOM } from 'jsdom';
import { act, createElement, useLayoutEffect, useRef } from 'react';

const require = createRequire(import.meta.url);

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/autoUpdate.ts#L89-L115 */
test('installed DOM autoUpdate reports clipping with a stationary reference', () => {
  const { window } = new JSDOM('<button></button><div></div>');
  const { document } = window;
  const previousObserver = globalThis.IntersectionObserver;
  let deliver;
  Object.assign(globalThis, {
    window,
    document,
    Element: window.Element,
    HTMLElement: window.HTMLElement,
    Node: window.Node,
    IntersectionObserver: class {
      constructor(callback) {
        deliver = (intersectionRatio) => callback([{ intersectionRatio }]);
      }
      observe() {}
      disconnect() {}
    },
  });
  const { autoUpdate } = require('@floating-ui/react-dom');
  const reference = document.querySelector('button');
  const floating = document.querySelector('div');
  reference.getBoundingClientRect = () => new window.DOMRect(30, 80, 40, 20);
  let updates = 0;
  const cleanup = autoUpdate(
    reference,
    floating,
    () => {
      updates++;
    },
    {
      ancestorScroll: false,
      ancestorResize: false,
      elementResize: false,
    },
  );
  try {
    deliver(1);
    assert.equal(updates, 1);
    deliver(0);
    assert.equal(updates, 2);
  } finally {
    cleanup();
    globalThis.IntersectionObserver = previousObserver;
    window.close();
  }
});

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/react-dom/src/useFloating.ts#L80-L147 */
test('the installed React DOM hook runs each child layout update when placement changes', async (t) => {
  const { window } = new JSDOM();
  const { document } = window;
  Object.assign(globalThis, {
    window,
    document,
    Element: window.Element,
    HTMLElement: window.HTMLElement,
    Node: window.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  // Load React DOM and Floating UI with a browser environment already in place.
  const { createRoot } = require('react-dom/client');
  const { autoUpdate, useFloating } = require('@floating-ui/react-dom');
  try {
    const modes = Object.entries({ once: 3, autoUpdate: 3, wrappedAutoUpdate: 4, custom: 2 });
    for (const { mode, expected, cached } of modes.flatMap(([mode, expected]) =>
      [false, true].map((cached) => ({ mode, expected, cached })),
    )) {
      await t.test(`${mode}, cached update: ${cached}`, async () => {
        const root = createRoot(document.body.appendChild(document.createElement('div')));
        const elements = {
          reference: document.body.appendChild(document.createElement('button')),
          floating: document.body.appendChild(document.createElement('div')),
        };
        const placements = [];
        const middleware = [
          {
            name: 'trace',
            fn({ placement }) {
              placements.push(placement);
              return {};
            },
          },
        ];
        const observe = (reference, floating, update) =>
          autoUpdate(reference, floating, update, {
            ancestorScroll: false,
            ancestorResize: false,
            elementResize: false,
            layoutShift: false,
          });
        const whileElementsMounted =
          mode === 'autoUpdate'
            ? observe
            : mode === 'wrappedAutoUpdate'
              ? (reference, floating, update) =>
                  observe(reference, floating, () => {
                    update();
                    update();
                  })
              : mode === 'custom'
                ? () => () => {}
                : undefined;
        function Child({ update, changed }) {
          const firstUpdate = useRef(update);
          useLayoutEffect(() => {
            if (changed) {
              (cached ? firstUpdate.current : update)();
              update();
            }
          }, [changed, update]);
          return null;
        }
        function App({ changed }) {
          const { update } = useFloating({
            elements,
            middleware,
            whileElementsMounted,
            placement: changed ? 'top' : 'bottom',
          });
          return createElement(Child, { update, changed });
        }
        try {
          await act(async () => root.render(createElement(App, { changed: false })));
          const initial = { once: 1, autoUpdate: 1, wrappedAutoUpdate: 2, custom: 0 }[mode];
          assert.deepEqual(placements.splice(0), Array(initial).fill('bottom'));
          await act(async () => root.render(createElement(App, { changed: true })));
          assert.deepEqual(placements, [
            cached ? 'bottom' : 'top',
            ...Array(expected - 1).fill('top'),
          ]);
        } finally {
          await act(async () => root.unmount());
          for (const element of Object.values(elements)) element.remove();
        }
      });
    }
  } finally {
    window.close();
  }
});

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/react-dom/src/useFloating.ts#L80-L147 */
test('the installed React DOM hook honors a first child layout update with both callback refs set', async () => {
  const { window } = new JSDOM();
  const { document } = window;
  Object.assign(globalThis, {
    window,
    document,
    Element: window.Element,
    HTMLElement: window.HTMLElement,
    Node: window.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = require('react-dom/client');
  const { useFloating } = require('@floating-ui/react-dom');
  const root = createRoot(document.body.appendChild(document.createElement('div')));
  const reference = document.body.appendChild(document.createElement('button'));
  const floating = document.body.appendChild(document.createElement('div'));
  let installs = 0;
  let computations = 0;
  const whileElementsMounted = () => {
    installs++;
    return () => {};
  };
  const middleware = [
    {
      name: 'trace',
      fn() {
        computations++;
        return {};
      },
    },
  ];
  function Child({ refs, update }) {
    useLayoutEffect(() => {
      refs.setReference(reference);
      refs.setFloating(floating);
      update();
    }, [refs, update]);
    return null;
  }
  function App() {
    const { refs, update, isPositioned } = useFloating({ middleware, whileElementsMounted });
    return createElement(
      'div',
      { 'data-positioned': isPositioned },
      createElement(Child, { refs, update }),
    );
  }
  try {
    await act(async () => root.render(createElement(App)));
    assert.equal(installs, 1);
    assert.equal(computations, 1);
    assert.ok(document.querySelector('[data-positioned="true"]'));
  } finally {
    await act(async () => root.unmount());
    window.close();
  }
});

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/react-dom/src/useFloating.ts#L54-L66 */
test('the installed React DOM hook completes a pending update when a ref callback changes but its host stays mounted', async () => {
  const { window } = new JSDOM();
  const { document } = window;
  Object.assign(globalThis, {
    window,
    document,
    Element: window.Element,
    HTMLElement: window.HTMLElement,
    Node: window.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = require('react-dom/client');
  const { useFloating } = require('@floating-ui/react-dom');
  const root = createRoot(document.body.appendChild(document.createElement('div')));
  let result;
  let release;
  let calls = 0;
  const middleware = [
    {
      name: 'delay',
      fn() {
        calls++;
        return new Promise((resolve) => {
          release = () => resolve({});
        });
      },
    },
  ];
  function App({ wrapRef }) {
    const current = useFloating({ middleware });
    useLayoutEffect(() => {
      result = current;
    }, [current]);
    const { setReference, setFloating } = current.refs;
    return createElement(
      'div',
      null,
      createElement('button', { ref: setReference }),
      createElement('div', { ref: wrapRef ? (node) => setFloating(node) : setFloating }),
    );
  }
  try {
    await act(async () => root.render(createElement(App, { wrapRef: false })));
    const host = result.refs.floating.current;
    await act(async () => root.render(createElement(App, { wrapRef: true })));
    assert.equal(result.refs.floating.current, host);
    assert.equal(calls, 1);
    assert.equal(result.isPositioned, false);
    await act(async () => release());
    assert.equal(result.isPositioned, true);
  } finally {
    await act(async () => root.unmount());
    window.close();
  }
});

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/react-dom/src/useFloating.ts#L95-L147 */
test('the installed React DOM hook keeps its position while a replacement virtual reference is measured', async () => {
  const { window } = new JSDOM();
  const { document } = window;
  Object.assign(globalThis, {
    window,
    document,
    Element: window.Element,
    HTMLElement: window.HTMLElement,
    Node: window.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = require('react-dom/client');
  const { useFloating } = require('@floating-ui/react-dom');
  const root = createRoot(document.body.appendChild(document.createElement('div')));
  const contextElement = document.body.appendChild(document.createElement('button'));
  const floating = document.body.appendChild(document.createElement('div'));
  const referenceAt = (x) => ({
    contextElement,
    getBoundingClientRect: () => ({
      x,
      y: 90,
      left: x,
      top: 90,
      right: x,
      bottom: 90,
      width: 0,
      height: 0,
    }),
  });
  let completePosition;
  const middleware = [
    {
      name: 'delay',
      fn({ x }) {
        if (x === 120)
          return new Promise((resolve) => {
            completePosition = () => resolve({});
          });
        return {};
      },
    },
  ];
  let result;
  function App() {
    const current = useFloating({ elements: { floating }, placement: 'bottom-start', middleware });
    useLayoutEffect(() => {
      result = current;
    }, [current]);
    return null;
  }
  const position = () => [result.isPositioned, result.x, result.y];
  try {
    await act(async () => root.render(createElement(App)));
    await act(async () => result.refs.setReference(referenceAt(50)));
    assert.deepEqual(position(), [true, 50, 90]);

    await act(async () => result.refs.setReference(referenceAt(120)));
    assert.equal(typeof completePosition, 'function');
    assert.deepEqual(position(), [true, 50, 90]);
    await act(async () => completePosition());
    assert.deepEqual(position(), [true, 120, 90]);
  } finally {
    await act(async () => root.unmount());
    window.close();
  }
});

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/core/src/computePosition.ts#L86-L96 */
test('the installed Floating UI reads fresh rects, captures the update platform, and separates layout size', async (t) => {
  const { window } = new JSDOM();
  const { document } = window;
  Object.assign(globalThis, {
    window,
    document,
    Element: window.Element,
    HTMLElement: window.HTMLElement,
    Node: window.Node,
    getComputedStyle: window.getComputedStyle.bind(window),
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = require('react-dom/client');
  const { autoUpdate, computePosition, size, useFloating } = require('@floating-ui/react-dom');
  const { rectToClientRect } = require('@floating-ui/core');
  const elements = {
    reference: document.body.appendChild(document.createElement('button')),
    floating: document.body.appendChild(document.createElement('div')),
  };
  elements.reference.getBoundingClientRect = () =>
    rectToClientRect({ x: 100, y: 110, width: 40, height: 20 });
  Object.assign(elements.floating.style, { position: 'absolute', width: '80px', height: '30px' });
  Object.defineProperties(elements.floating, {
    offsetWidth: { get: () => Number.parseFloat(elements.floating.style.width) },
    offsetHeight: { value: 30 },
  });
  const observeWithoutSignals = (reference, floating, update) =>
    autoUpdate(reference, floating, update, {
      ancestorScroll: false,
      ancestorResize: false,
      elementResize: false,
      layoutShift: false,
    });
  const observeResize = (reference, floating, update) =>
    autoUpdate(reference, floating, update, {
      ancestorScroll: false,
      ancestorResize: true,
      elementResize: false,
      layoutShift: false,
    });
  let result;
  let onPosition;
  function App(options) {
    const current = useFloating({ elements, ...options });
    result = current;
    const { isPositioned, x } = current;
    useLayoutEffect(() => {
      if (isPositioned) onPosition?.(x);
    }, [isPositioned, x]);
    return null;
  }
  async function withHook(run, Component = App) {
    const container = document.body.appendChild(document.createElement('div'));
    const root = createRoot(container);
    try {
      await run((options) => act(async () => root.render(createElement(Component, options))));
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  }
  try {
    for (const mode of ['once', 'continuous']) {
      await t.test(`rect reset in ${mode} positioning`, () =>
        withHook(async (render) => {
          elements.floating.style.width = '80px';
          const widths = [];
          await render({
            whileElementsMounted: mode === 'continuous' ? observeWithoutSignals : undefined,
            middleware: [
              {
                name: 'resize',
                fn({ rects, middlewareData }) {
                  widths.push(rects.floating.width);
                  if (!middlewareData.resize) {
                    elements.floating.style.width = '120px';
                    return { data: { applied: true }, reset: { rects: true } };
                  }
                  return {};
                },
              },
            ],
          });
          assert.deepEqual(widths, [80, 120]);
          assert.equal(result.x, 60);
        }),
      );
    }

    await t.test('both initial subscriptions update after a placement change', () =>
      withHook(async (render) => {
        const placements = [];
        const middleware = [
          {
            name: 'trace',
            fn({ placement }) {
              placements.push(placement);
              return {};
            },
          },
        ];
        const whileElementsMounted = (reference, floating, update) => {
          const stopFirst = observeWithoutSignals(reference, floating, update);
          const stopSecond = observeWithoutSignals(reference, floating, update);
          return () => {
            stopFirst();
            stopSecond();
          };
        };
        await render({ middleware, whileElementsMounted, placement: 'bottom' });
        assert.deepEqual(placements.splice(0), ['bottom', 'bottom']);
        await render({ middleware, whileElementsMounted, placement: 'top' });
        assert.deepEqual(placements, ['top', 'top']);
      }),
    );

    await t.test('a pending event can publish while a replacement subscription computes', () =>
      withHook(async (render) => {
        let releaseOld;
        let releaseNew;
        let cleanups = 0;
        const whileElementsMounted = (reference, floating, update) => {
          const stop = observeResize(reference, floating, update);
          return () => {
            cleanups++;
            stop();
          };
        };
        const middleware = [
          {
            name: 'pause',
            fn({ placement, x }) {
              if (placement === 'top')
                return new Promise((resolve) => {
                  releaseNew = resolve;
                });
              if (x === 180)
                return new Promise((resolve) => {
                  releaseOld = resolve;
                });
              return {};
            },
          },
        ];
        elements.floating.style.width = '80px';
        const initialRect = elements.reference.getBoundingClientRect;
        try {
          await render({ middleware, whileElementsMounted, placement: 'bottom' });
          assert.equal(result.x, 80);
          elements.reference.getBoundingClientRect = () =>
            rectToClientRect({ x: 200, y: 110, width: 40, height: 20 });
          await act(async () => window.dispatchEvent(new window.Event('resize')));
          assert.equal(typeof releaseOld, 'function');
          elements.reference.getBoundingClientRect = initialRect;
          await render({ middleware, whileElementsMounted, placement: 'top' });
          assert.equal(cleanups, 1);
          assert.equal(typeof releaseNew, 'function');
          await act(async () => releaseOld({}));
          assert.deepEqual([result.placement, result.x], ['bottom', 180]);
          await act(async () => releaseNew({}));
          assert.deepEqual([result.placement, result.x], ['top', 80]);
        } finally {
          elements.reference.getBoundingClientRect = initialRect;
        }
      }),
    );

    await t.test(
      'a manual update of another hook stays independent during a resize event on the same pair',
      async () => {
        let referenceX = 100;
        let updateSecond;
        let release;
        const initialRect = elements.reference.getBoundingClientRect;
        elements.reference.getBoundingClientRect = () =>
          rectToClientRect({ x: referenceX, y: 110, width: 40, height: 20 });
        elements.floating.style.width = '80px';
        const middleware = [
          {
            name: 'pause',
            fn({ x }) {
              if (x === 103)
                return new Promise((resolve) => {
                  release = resolve;
                });
              return {};
            },
          },
        ];
        const whileElementsMounted = (reference, floating, update) =>
          observeResize(reference, floating, () => {
            update();
            updateSecond?.();
          });
        function TwoHooks() {
          const first = useFloating({ elements, whileElementsMounted });
          const second = useFloating({ elements, middleware });
          result = { first, second };
          return null;
        }
        try {
          await withHook(async (render) => {
            await render({});
            assert.equal(result.second.x, 80);
            referenceX = 123;
            await act(async () => result.second.update());
            assert.equal(typeof release, 'function');
            updateSecond = result.second.update;
            referenceX = 170;
            await act(async () => window.dispatchEvent(new window.Event('resize')));
            assert.deepEqual([result.first.x, result.second.x], [150, 150]);
            await act(async () => release({}));
            assert.deepEqual([result.first.x, result.second.x], [150, 103]);
          }, TwoHooks);
        } finally {
          elements.reference.getBoundingClientRect = initialRect;
        }
      },
    );

    await t.test('an old resize update can reread rects after a newer one publishes', () =>
      withHook(async (render) => {
        let referenceX = 100;
        let release;
        const reads = [];
        const platform = {
          getElementRects() {
            reads.push(referenceX);
            return {
              reference: { x: referenceX, y: 110, width: 40, height: 20 },
              floating: { x: 0, y: 0, width: 80, height: 30 },
            };
          },
        };
        const middleware = [
          {
            name: 'reset',
            fn({ x }) {
              if (x === 110)
                return new Promise((resolve) => {
                  release = () => resolve({ reset: { rects: true } });
                });
              return {};
            },
          },
        ];
        try {
          await render({ platform, middleware, whileElementsMounted: observeResize });
          referenceX = 130;
          await act(async () => window.dispatchEvent(new window.Event('resize')));
          assert.equal(typeof release, 'function');
          referenceX = 170;
          await act(async () => window.dispatchEvent(new window.Event('resize')));
          assert.equal(result.x, 150);
          assert.deepEqual(reads, [100, 130, 170]);
          referenceX = 180;
        } finally {
          if (release) await act(async () => release());
        }
        assert.deepEqual(reads, [100, 130, 170, 180]);
        assert.equal(result.x, 160);
      }),
    );

    for (const subscriptions of [1, 2]) {
      for (const resetRects of [false, true]) {
        await t.test(
          `a manual update survives cleanup with ${subscriptions - 1} surviving subscriptions (rect reset: ${resetRects})`,
          () =>
            withHook(async (render) => {
              let referenceX = 100;
              elements.reference.getBoundingClientRect = () =>
                rectToClientRect({ x: referenceX, y: 110, width: 40, height: 20 });
              elements.floating.style.width = '80px';
              let stopFirst;
              let release;
              const middleware = [
                {
                  name: 'pause',
                  fn({ x, middlewareData }) {
                    if (x !== 103 || middlewareData.pause?.waited) return {};
                    return new Promise((resolve) => {
                      release = () =>
                        resolve({
                          data: { waited: true },
                          ...(resetRects && { reset: { rects: true } }),
                        });
                    });
                  },
                },
              ];
              const whileElementsMounted = (reference, floating, update) => {
                stopFirst = observeWithoutSignals(reference, floating, update);
                return subscriptions === 2
                  ? observeWithoutSignals(reference, floating, update)
                  : stopFirst;
              };
              await render({ middleware, whileElementsMounted });
              assert.equal(result.x, 80);
              referenceX = 123;
              await act(async () => result.update());
              assert.equal(result.x, 80);
              assert.equal(typeof release, 'function');
              await act(async () => {
                stopFirst();
                release();
              });
              assert.equal(result.x, 103);
              referenceX = 100;
            }),
        );
      }
    }

    await t.test('a slow one-shot update does not block the next manual update', () =>
      withHook(async (render) => {
        let referenceX = 100;
        elements.reference.getBoundingClientRect = () =>
          rectToClientRect({ x: referenceX, y: 110, width: 40, height: 20 });
        elements.floating.style.width = '80px';
        let release;
        const entered = [];
        const middleware = [
          {
            name: 'pause',
            fn({ x }) {
              entered.push(x);
              if (x === 103)
                return new Promise((resolve) => {
                  release = () => resolve({});
                });
              return {};
            },
          },
        ];
        await render({ middleware });
        referenceX = 123;
        await act(async () => result.update());
        assert.equal(typeof release, 'function');
        try {
          assert.equal(result.x, 80);
          referenceX = 143;
          await act(async () => result.update());
          assert.deepEqual(entered, [80, 103, 123]);
          assert.equal(result.x, 123);
        } finally {
          await act(async () => release());
          referenceX = 100;
        }
      }),
    );

    for (const anotherUpdate of [false, true]) {
      await t.test(
        `two updates from the same autoUpdate callback overlap (additional update: ${anotherUpdate})`,
        () =>
          withHook(async (render) => {
            let referenceX = 100;
            elements.reference.getBoundingClientRect = () =>
              rectToClientRect({ x: referenceX, y: 110, width: 40, height: 20 });
            elements.floating.style.width = '80px';
            const entered = [];
            let release;
            const blocked = new Promise((resolve) => {
              release = () => resolve({});
            });
            const middleware = [
              {
                name: 'pause',
                fn({ x }) {
                  entered.push(x);
                  return entered.length === 1 ? blocked : { x: 123 };
                },
              },
            ];
            const whileElementsMounted = (reference, floating, update) =>
              observeWithoutSignals(reference, floating, () => {
                update();
                update();
              });
            try {
              await render({ middleware, whileElementsMounted });
              assert.deepEqual(entered, [80, 80]);
              assert.equal(result.isPositioned, true);
              assert.equal(result.x, 123);
              if (anotherUpdate) {
                referenceX = 123;
                await act(async () => result.update());
                assert.deepEqual(entered, [80, 80, 103]);
              }
            } finally {
              await act(async () => release());
              referenceX = 100;
            }
          }),
      );
    }

    for (const [mode, whileElementsMounted] of [
      ['once', undefined],
      ['continuous', observeWithoutSignals],
    ]) {
      await t.test(`runs every committed placement in ${mode} positioning`, () =>
        withHook(async (render) => {
          const placements = [];
          const middleware = [
            {
              name: 'trace',
              fn({ placement }) {
                placements.push(placement);
                return {};
              },
            },
          ];
          for (const placement of ['bottom', 'top', 'left']) {
            await render({ middleware, placement, whileElementsMounted });
          }
          assert.deepEqual(placements, ['bottom', 'top', 'left']);
          assert.equal(result.placement, 'left');
        }),
      );
    }

    for (const [mode, whileElementsMounted] of [
      ['once', undefined],
      ['autoUpdate', autoUpdate],
      ['no elementResize', observeWithoutSignals],
    ]) {
      await t.test(`size commits before later middleware (${mode})`, () =>
        withHook(async (render) => {
          elements.floating.style.width = '80px';
          const widths = [];
          const positions = [];
          onPosition = (x) => positions.push(x);
          try {
            await render({
              whileElementsMounted,
              middleware: [
                size({
                  apply({ elements }) {
                    elements.floating.style.width = '140px';
                  },
                }),
                {
                  name: 'trace',
                  fn({ rects }) {
                    widths.push(rects.floating.width);
                    return {};
                  },
                },
              ],
            });
            assert.deepEqual(widths, [140]);
            assert.deepEqual(positions, [50]);
          } finally {
            onPosition = undefined;
          }
        }),
      );
    }

    await t.test('an older update can apply size while a newer placement computes', () =>
      withHook(async (render) => {
        elements.floating.style.width = '80px';
        let previousUpdate;
        let pendingWidth;
        let release;
        const whileElementsMounted = (reference, floating, update) =>
          observeWithoutSignals(reference, floating, () => {
            previousUpdate?.();
            update();
          });
        const middleware = [
          size({
            async apply() {
              if (pendingWidth) elements.floating.style.width = `${await pendingWidth}px`;
            },
          }),
        ];
        try {
          await render({ whileElementsMounted, placement: 'bottom', middleware });
          previousUpdate = result.update;
          pendingWidth = new Promise((resolve) => {
            release = resolve;
          });
          await render({ whileElementsMounted, placement: 'top' });
          assert.equal(result.placement, 'top');
          assert.equal(result.x, 80);
        } finally {
          if (release) await act(async () => release(40));
        }
        assert.equal(result.placement, 'bottom');
        assert.equal(result.x, 100);
      }),
    );

    await t.test('platform is captured when update is called', () =>
      withHook(async (render) => {
        elements.floating.style.width = '80px';
        let gate;
        let release;
        const calls = [];
        const platform = {
          isRTL: () => {
            calls.push('old');
            return gate ?? false;
          },
        };
        const nextPlatform = {
          isRTL: () => {
            calls.push('new');
            return true;
          },
        };
        const options = { placement: 'bottom-start', whileElementsMounted: observeWithoutSignals };
        await render({ ...options, platform });
        calls.length = 0;
        const update = result.update;
        gate = new Promise((resolve) => {
          release = resolve;
        });
        await act(async () => update());
        await render({ ...options, platform: nextPlatform });
        assert.equal(result.update, update);
        await act(async () => release(false));
        assert.equal(result.x, 100);
        await act(async () => update());
        assert.equal(result.x, 60);
        assert.deepEqual(calls, ['old', 'new']);

        gate = new Promise((resolve) => {
          release = resolve;
        });
        await render({ ...options, platform });
        calls.length = 0;
        await act(async () => update());
        platform.isRTL = nextPlatform.isRTL;
        await act(async () => release(false));
        assert.deepEqual(calls, ['old']);
        assert.equal(result.x, 100);
      }),
    );

    await t.test('layout size excludes the anchor transform', async () => {
      const dimensions = { width: 40, height: 20 };
      const rect = { x: 100, y: 110, width: 80, height: 40 };
      Object.assign(elements.reference.style, {
        width: '40px',
        height: '20px',
        transform: 'scale(2)',
      });
      Object.defineProperties(elements.reference, {
        offsetWidth: { value: 40 },
        offsetHeight: { value: 20 },
      });
      elements.reference.getBoundingClientRect = () => rectToClientRect(rect);
      const { middlewareData } = await computePosition(elements.reference, elements.floating, {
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
      });
      assert.deepEqual(middlewareData.dimensions, { dimensions, rect });
    });
  } finally {
    window.close();
  }
});

test('published React DOM honors the child layout update when the hosts mount later', async () => {
  const { window } = new JSDOM();
  const { document } = window;
  Object.assign(globalThis, {
    window,
    document,
    Element: window.Element,
    HTMLElement: window.HTMLElement,
    Node: window.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = require('react-dom/client');
  const { useFloating } = require('@floating-ui/react-dom');
  const root = createRoot(document.body.appendChild(document.createElement('div')));
  const reference = document.createElement('button');
  const floating = document.createElement('div');
  let latest;
  let readCount = 0;
  let installations = 0;
  const install = () => {
    installations++;
    return () => {};
  };
  const platform = {
    isRTL: () => false,
    getElementRects() {
      readCount++;
      return {
        reference: { x: 100, y: 110, width: 40, height: 20 },
        floating: { x: 0, y: 0, width: 80, height: 30 },
      };
    },
  };
  function Child({ refs, update }) {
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
  function App({ visible }) {
    const result = useFloating({ platform, whileElementsMounted: install });
    useLayoutEffect(() => {
      latest = result;
    }, [result]);
    return visible ? createElement(Child, { refs: result.refs, update: result.update }) : null;
  }
  try {
    await act(async () => root.render(createElement(App, { visible: false })));
    assert.equal(readCount, 0);
    await act(async () => root.render(createElement(App, { visible: true })));
    assert.equal(installations, 1);
    assert.equal(readCount, 1);
    assert.deepEqual([latest.isPositioned, latest.x, latest.y], [true, 80, 130]);
  } finally {
    await act(async () => root.unmount());
    window.close();
  }
});
