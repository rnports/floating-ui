import type { Dimensions, Platform } from '@floating-ui/core';

import type { ElementKind } from '../nativeObserver';
import type { NativeView, ReferenceType } from '../types';
import { convertRect } from '../utils/convertRect';
import type { GeometryReader } from '../utils/createGeometryReader';
import { getBoundingClientRect } from '../utils/getBoundingClientRect';
import { isVirtualElement } from '../utils/unwrapElement';
import { getScale } from './getScale';

export class AuxiliaryHostNotFoundError extends Error {
  readonly code = 'E_VIEW_NOT_FOUND';

  constructor(cause: unknown) {
    super('@rnports/floating-ui could not measure the auxiliary host', { cause });
  }
}

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/platform/getDimensions.ts#L5 */
// Layout dimensions come from the native sample or Fabric's untransformed
// offset size. Read older hosts on the native UI thread.
export function createGetDimensions({
  geometry,
  reference,
  floating,
  measureDimensions,
  measureAuxiliaryDimensions,
  getOffsetParent,
  allowMissingAuxiliaryHost,
}: {
  geometry: GeometryReader;
  reference: ReferenceType;
  floating: NativeView;
  measureDimensions: (element: ElementKind) => Promise<Dimensions>;
  measureAuxiliaryDimensions: (view: NativeView) => Promise<Dimensions>;
  getOffsetParent: NonNullable<Platform['getOffsetParent']>;
  allowMissingAuxiliaryHost: boolean;
}): Platform['getDimensions'] {
  return async function getDimensions(this: Platform, element) {
    if (element === floating) {
      // Core reads live dimensions again after size.apply().
      return measureDimensions('floating');
    }
    if (element === reference && !isVirtualElement(reference)) {
      return geometry.snapshot?.referenceDimensions ?? measureDimensions('reference');
    }
    const host = element as { isConnected?: boolean; offsetWidth?: number; offsetHeight?: number };
    // Detached Fabric nodes report zero offsets, which are also valid layout dimensions.
    const detached = element !== reference && host.isConnected === false;
    if (!detached) {
      const { offsetWidth, offsetHeight } = host;
      if (
        typeof offsetWidth === 'number' &&
        Number.isFinite(offsetWidth) &&
        offsetWidth >= 0 &&
        typeof offsetHeight === 'number' &&
        Number.isFinite(offsetHeight) &&
        offsetHeight >= 0
      ) {
        return { width: offsetWidth, height: offsetHeight };
      }
    }
    if (element === reference) {
      // Virtual anchors only supply a positioning rect.
      const offsetParent = await (this.getOffsetParent ?? getOffsetParent).call(this, floating);
      const { width, height } = await convertRect(
        this,
        await getBoundingClientRect(reference, geometry),
        offsetParent,
        false,
        getScale,
      );
      return { width, height };
    }
    try {
      if (detached)
        throw Object.assign(new Error('The measured host is not mounted'), {
          code: 'E_VIEW_NOT_FOUND',
        });
      return await measureAuxiliaryDimensions(element as NativeView);
    } catch (error) {
      if (
        allowMissingAuxiliaryHost &&
        error &&
        typeof error === 'object' &&
        'code' in error &&
        error.code === 'E_VIEW_NOT_FOUND'
      ) {
        throw new AuxiliaryHostNotFoundError(error);
      }
      throw error;
    }
  };
}
