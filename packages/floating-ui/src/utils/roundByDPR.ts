import { PixelRatio } from 'react-native';

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/react-dom/src/utils/roundByDPR.ts#L3-L6 */
export function roundByDPR(value: number): number {
  // Native dp use the renderer's pixel ratio instead of the element's window DPR.
  return PixelRatio.roundToNearestPixel(value);
}
