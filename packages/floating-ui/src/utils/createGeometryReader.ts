import type {
  ElementKind,
  GeometrySnapshot,
  NativeClipping,
  NativeGeometry,
} from '../nativeObserver';

// RN only: event snapshots can omit fields. Share one fallback measurement until Core resets the rects.
export function createGeometryReader(
  getClippingGeometry: (element: ElementKind, ancestors: boolean) => Promise<NativeClipping>,
  initialGeometry?: GeometrySnapshot,
  refreshGeometry?: () => Promise<NativeGeometry>,
  assertCurrentRequest?: () => void,
) {
  let snapshot = initialGeometry;
  let measurement: Promise<NativeGeometry> | undefined;
  const ancestorQueries = new Map<ElementKind, Promise<NativeClipping>>();
  let viewportSource: Promise<NativeClipping> | undefined;

  async function read<K extends keyof NativeGeometry>(
    key: K,
  ): Promise<NativeGeometry[K] | undefined> {
    const value = snapshot?.[key];
    if (value !== undefined || !refreshGeometry) return value;
    return (await (measurement ??= refreshGeometry()))[key];
  }

  async function requireGeometry<K extends 'reference' | 'floating'>(
    key: K,
  ): Promise<NativeGeometry[K]> {
    const value = await read(key);
    if (!value) throw new Error(`@rnports/floating-ui received no ${key} geometry`);
    return value;
  }

  async function readClipping(kind: ElementKind, ancestors: boolean): Promise<NativeClipping> {
    const key = kind === 'reference' ? 'referenceClipping' : 'floatingClipping';
    const clipping = snapshot?.[key];
    if (clipping && (!ancestors || clipping.includesAncestors !== false)) return clipping;
    return getClippingGeometry(kind, ancestors);
  }

  async function readClippingAncestors(kind: ElementKind) {
    let query = ancestorQueries.get(kind);
    if (!query) {
      query = readClipping(kind, true);
      ancestorQueries.set(kind, query);
      viewportSource ??= query;
    }
    return (await query).ancestors;
  }

  async function readViewport(kind: ElementKind, boundary: 'viewport' | 'layoutViewport') {
    // Native requires both hosts to share a window. Prefer the event viewport
    // even when an ancestor query has to fill a gap in that event's sample.
    const clipping = snapshot?.referenceClipping ?? snapshot?.floatingClipping ??
      await (viewportSource ??= readClipping(kind, false));
    const rect = clipping[boundary];
    if (!rect) {
      throw new Error('@rnports/floating-ui layoutViewport requires rebuilding the native app');
    }
    return rect;
  }

  return {
    get snapshot() {
      return snapshot;
    },
    readClippingAncestors,
    readViewport,
    read,
    requireGeometry,
    assertCurrentRequest,
    reset() {
      if (refreshGeometry) snapshot = undefined;
      measurement = undefined;
      ancestorQueries.clear();
      viewportSource = undefined;
    },
  };
}

export type GeometryReader = ReturnType<typeof createGeometryReader>;
