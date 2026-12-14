import * as web from '@rnports/floating-ui';

// The scroll demos can extend past the browser viewport. Use the document
// boundary on Web and let the native entry use the available window bounds.
const root = { rootBoundary: 'document' } as const;

export const autoPlacement = (options: web.AutoPlacementOptions) =>
  web.autoPlacement({ ...options, ...root });
export const flip = (options: web.FlipOptions) => web.flip({ ...options, ...root });
export const hide = () => web.hide(root);
export const shift = (options: web.ShiftOptions) => web.shift({ ...options, ...root });
export function size({
  waitForLayout: _waitForLayout,
  ...options
}: web.SizeOptions & { waitForLayout?: boolean }) {
  return web.size({ ...options, ...root });
}
