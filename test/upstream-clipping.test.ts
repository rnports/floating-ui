import {
  computePosition,
  detectOverflow,
  rectToClientRect,
  type DetectOverflowOptions,
} from '@floating-ui/core';
import {
  computePosition as computeDOMPosition,
  platform as domPlatform,
  type Boundary as DOMBoundary,
} from '@floating-ui/dom';
import { JSDOM } from 'jsdom';
import type { ViewInstance } from 'react-native';

import { createPlatform } from '../packages/floating-ui/src/platform';

const referenceRect = { x: 120, y: 140, width: 40, height: 20 };
const floatingRect = { x: 0, y: 0, width: 80, height: 30 };
const viewport = { x: 0, y: 0, width: 300, height: 400 };
const reducedVisualHeight = 175;
const referenceClip = { x: 110, y: 100, width: 60, height: 80 };
const floatingClip = { x: 95, y: 95, width: 100, height: 110 };
const explicitClip = { x: 135, y: 95, width: 60, height: 110 };
const disjointRoot = { x: 500, y: 100, width: 100, height: 100 };

type Case = {
  name: string;
  options?: DetectOverflowOptions;
  explicit?: 'rect' | 'elements';
  virtual?: 'hosted' | 'unhosted';
  visualHeight?: number;
  reads: [string, boolean][];
  overflow: { top: number; right: number; bottom: number; left: number };
};

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/platform/getClippingRect.ts#L143-L186 */
/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/core/src/detectOverflow.ts#L49-L78 */
test.each<Case>([
  {
    name: 'default floating clipping ancestors',
    reads: [['floating', true]],
    overflow: { top: -65, right: -15, bottom: -15, left: -5 },
  },
  {
    name: 'viewport clips to the smaller visual viewport',
    options: { rootBoundary: 'viewport' },
    visualHeight: reducedVisualHeight,
    reads: [['floating', true]],
    overflow: { top: -65, right: -15, bottom: 15, left: -5 },
  },
  {
    name: 'layoutViewport still clips to ancestors with a smaller visual viewport',
    options: { rootBoundary: 'layoutViewport' },
    visualHeight: reducedVisualHeight,
    reads: [['floating', true]],
    overflow: { top: -65, right: -15, bottom: -15, left: -5 },
  },
  {
    name: 'explicit boundary replaces floating ancestors',
    explicit: 'rect',
    reads: [['floating', false]],
    overflow: { top: -60, right: 10, bottom: 10, left: 10 },
  },
  {
    name: 'disjoint explicit root intersects the ancestor',
    options: { rootBoundary: disjointRoot },
    reads: [['floating', true]],
    overflow: { top: -60, right: -15, bottom: -10, left: 400 },
  },
  {
    name: 'explicit boundaries intersect without bridge reads',
    explicit: 'elements',
    options: { rootBoundary: viewport },
    reads: [],
    overflow: { top: -60, right: 10, bottom: 10, left: 35 },
  },
  {
    name: 'altBoundary selects the hosted virtual reference ancestors',
    virtual: 'hosted',
    options: { altBoundary: true },
    reads: [['reference', true]],
    overflow: { top: -60, right: 10, bottom: 10, left: 10 },
  },
  {
    name: 'altBoundary with reference context still tests the reference rect',
    options: { altBoundary: true, elementContext: 'reference' },
    reads: [['floating', true]],
    overflow: { top: -45, right: -35, bottom: -45, left: -25 },
  },
  {
    name: 'altBoundary with an unhosted virtual reference only uses the viewport',
    virtual: 'unhosted',
    options: { altBoundary: true },
    reads: [['floating', false]],
    overflow: { top: -160, right: -120, bottom: -210, left: -100 },
  },
])(
  'matches installed DOM clipping for $name',
  async ({ options, explicit, virtual, visualHeight, reads, overflow }) => {
    const { window } = new JSDOM();
    const globals = {
      Node: globalThis.Node,
      Element: globalThis.Element,
      HTMLElement: globalThis.HTMLElement,
      getComputedStyle: globalThis.getComputedStyle,
    };
    Object.assign(globalThis, {
      Node: window.Node,
      Element: window.Element,
      HTMLElement: window.HTMLElement,
      getComputedStyle: window.getComputedStyle.bind(window),
    });
    try {
      const { document, DOMRect } = window;
      const setSize = (element: HTMLElement, width: number, height: number) => {
        Object.defineProperties(element, {
          clientWidth: { value: width },
          clientHeight: { value: height },
        });
      };
      setSize(document.documentElement, viewport.width, viewport.height);
      setSize(document.body, viewport.width, viewport.height);
      if (visualHeight !== undefined) {
        Object.defineProperty(window, 'visualViewport', {
          value: { width: viewport.width, height: visualHeight, offsetLeft: 0, offsetTop: 0 },
        });
      }
      function clippingHost(rect: typeof viewport) {
        const host = document.createElement('div');
        host.style.overflow = 'hidden';
        host.style.position = 'relative';
        host.style.width = `${rect.width}px`;
        host.style.height = `${rect.height}px`;
        host.getBoundingClientRect = () => new DOMRect(rect.x, rect.y, rect.width, rect.height);
        setSize(host, rect.width, rect.height);
        document.body.append(host);
        return host;
      }
      const domReferenceHost = clippingHost(referenceClip);
      const domFloatingHost = clippingHost(floatingClip);
      const domReference = document.createElement('button');
      const domFloating = document.createElement('div');
      domReference.style.position = 'relative';
      domFloating.style.position = 'absolute';
      domReferenceHost.append(domReference);
      domFloatingHost.append(domFloating);
      const webBoundary: DOMBoundary =
        explicit === 'elements'
          ? [domReferenceHost, clippingHost(explicitClip)]
          : explicit === 'rect'
            ? referenceClip
            : 'clippingAncestors';
      const nativeBoundary =
        explicit === 'elements'
          ? [referenceClip, explicitClip]
          : explicit === 'rect'
            ? referenceClip
            : 'clippingAncestors';
      const getBoundingClientRect = () => rectToClientRect(referenceRect);
      const expected = await computeDOMPosition(
        virtual
          ? {
              getBoundingClientRect,
              ...(virtual === 'hosted' && { contextElement: domReference }),
            }
          : domReference,
        domFloating,
        {
          middleware: [
            {
              name: 'overflow',
              async fn(state) {
                return {
                  data: await state.platform.detectOverflow(state, {
                    ...options,
                    boundary: webBoundary,
                  }),
                };
              },
            },
          ],
          // JSDOM supplies the tree and styles. Both platforms use the same measured positions.
          platform: {
            ...domPlatform,
            getElementRects: () => ({ reference: referenceRect, floating: floatingRect }),
            getOffsetParent: () => window as unknown as Window,
          },
        },
      );
      const reference = {} as ViewInstance;
      const floating = {} as ViewInstance;
      const anchor = virtual
        ? {
            getBoundingClientRect,
            ...(virtual === 'hosted' && { contextElement: reference }),
          }
        : reference;
      const getClippingGeometry = jest.fn(
        async (kind: 'reference' | 'floating', ancestors: boolean) => ({
          viewport: { ...viewport, height: visualHeight ?? viewport.height },
          layoutViewport: viewport,
          ancestors: ancestors ? [kind === 'reference' ? referenceClip : floatingClip] : [],
        }),
      );
      const platform = createPlatform({
        geometry: {
          reference: referenceRect,
          floating: floatingRect,
          origin: { x: 0, y: 0 },
          isRTL: false,
        },
        reference: anchor,
        floating,
        getClippingGeometry,
        measureDimensions: async () => floatingRect,
      });
      const actual = await computePosition(anchor, floating, {
        platform,
        middleware: [
          {
            name: 'overflow',
            async fn(state) {
              return {
                data: await detectOverflow(state, { ...options, boundary: nativeBoundary }),
              };
            },
          },
        ],
      });
      expect(expected).toMatchObject({ x: 100, y: 160, middlewareData: { overflow } });
      expect(actual).toEqual(expected);
      expect(getClippingGeometry.mock.calls).toEqual(reads);
    } finally {
      Object.assign(globalThis, globals);
      window.close();
    }
  },
);
