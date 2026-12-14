import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { NativeModules } from 'react-native';
import { DeviceEventEmitter, StyleSheet } from 'react-native';

import { LayoutDemo } from '../docs/src/demos/AnchorDemos';
import Gallery from '../docs/src/demos/Gallery';

jest.mock('expo-router', () => ({ Link: jest.requireActual('react-native').Text }));
jest.mock('react-native-teleport', () => jest.requireActual('react-native-teleport/jest'));

const observer = {
  bindAncestorScroll: jest.fn(),
  bindAncestorResize: jest.fn(),
  bindLayoutShift: jest.fn(),
  bindElementResize: jest.fn(),
  unbindGroup: jest.fn(),
  addListener: jest.fn(),
  removeListeners: jest.fn(),
  measure: jest.fn(),
  getClippingGeometry: jest.fn(),
  getDimensions: jest.fn(),
};

beforeEach(() => {
  jest.clearAllMocks();
  const tags = new WeakMap<object, number>();
  let nextTag = 1;
  jest
    .spyOn(jest.requireActual('react-native'), 'findNodeHandle')
    .mockImplementation((view: unknown) => {
      if (typeof view !== 'object' || !view) return null;
      if (!tags.has(view)) tags.set(view, nextTag++);
      return tags.get(view);
    });
  NativeModules.RNPortsFloatingUIObserver = observer;
  observer.measure.mockImplementation(() => new Promise(() => {}));
  observer.getClippingGeometry.mockResolvedValue({
    viewport: { x: 0, y: 0, width: 400, height: 800 },
    ancestors: [],
  });
  observer.getDimensions.mockResolvedValue({ width: 118, height: 32 });
});
afterEach(() => jest.restoreAllMocks());

test('shows the native demos in the gallery', async () => {
  await render(<Gallery />);

  expect(screen.getAllByRole('heading').map((heading) => heading.props.children)).toEqual([
    'Floating UI Demos',
    'Placement',
    'Shift',
    'Flip',
    'Size',
    'Arrow',
    'Offset',
    'Auto Placement',
    'Hide',
    'Layout & Portal',
    'Virtual',
    'Inline',
    'Keyboard',
  ]);
});

test('keeps the Offset and Shift controls independent', async () => {
  await render(<Gallery />);

  await fireEvent.press(screen.getByRole('button', { name: '20' }));
  expect(screen.getByRole('button', { name: '20' }).props.accessibilityState.selected).toBe(true);
  expect(screen.getByRole('button', { name: 'shift()' }).props.accessibilityState.selected).toBe(
    true,
  );

  await fireEvent.press(screen.getByRole('button', { name: 'shift() + limitShift()' }));
  expect(
    screen.getByRole('button', { name: 'shift() + limitShift()' }).props.accessibilityState
      .selected,
  ).toBe(true);
  expect(screen.getByRole('button', { name: '20' }).props.accessibilityState.selected).toBe(true);
});

test('keeps the positioned popover visible while switching containers in either direction', async () => {
  await render(<LayoutDemo />);
  const popup = (container: string) =>
    screen.getByTestId(`layout-${container}-popup`, { includeHiddenElements: true });
  const getStyle = (container: string) => StyleSheet.flatten(popup(container).props.style);
  const emitGeometry = async (id: string, origin = { x: 20, y: 30 }) => {
    await act(async () =>
      DeviceEventEmitter.emit('RNPortsFloatingUIGeometry', {
        id,
        geometry: {
          reference: { x: 120, y: 140, width: 80, height: 72 },
          floating: { width: 118, height: 32 },
          origin,
          isRTL: false,
        },
      }),
    );
  };
  const select = (name: string) => fireEvent.press(screen.getByRole('button', { name }));

  const [localId] = observer.bindElementResize.mock.lastCall!;
  expect(screen.getByTestId('layout-reference').props.collapsable).toBe(false);
  expect(screen.getByText('Local popover', { includeHiddenElements: true })).not.toBeVisible();
  await emitGeometry(localId);
  expect(screen.getByText('Local popover')).toBeVisible();

  await select('Portal');
  expect(screen.getByText('Local popover')).toBeVisible();
  expect(getStyle('local').transform).toEqual([{ translateX: 81 }, { translateY: 190 }]);
  expect(popup('local').props.collapsable).toBe(false);
  const [portalId] = observer.bindElementResize.mock.lastCall!;
  expect(portalId).not.toBe(localId);
  expect(popup('portal').props.collapsable).toBe(false);
  expect(getStyle('portal').opacity).toBe(0);
  expect(observer.unbindGroup).not.toHaveBeenCalledWith(localId);

  // Reversing a pending switch cancels that session, so its late geometry cannot take over.
  await select('Local');
  await emitGeometry(portalId, { x: 0, y: 0 });
  expect(screen.getByText('Local popover')).toBeVisible();
  expect(observer.unbindGroup).toHaveBeenCalledWith(portalId);
  await select('Portal');
  const [nextPortalId] = observer.bindElementResize.mock.lastCall!;
  expect(nextPortalId).not.toBe(portalId);
  await emitGeometry(portalId, { x: 0, y: 0 });
  expect(screen.getByText('Local popover')).toBeVisible();
  await emitGeometry(nextPortalId, { x: 0, y: 0 });
  expect(screen.getByText('Portal popover')).toBeVisible();
  expect(screen.queryByText('Local popover')).toBeNull();
  expect(getStyle('portal').transform).toEqual([{ translateX: 101 }, { translateY: 220 }]);
  expect(observer.unbindGroup).toHaveBeenCalledWith(localId);

  await select('Local');
  expect(screen.getByText('Portal popover')).toBeVisible();
  expect(getStyle('portal').transform).toEqual([{ translateX: 101 }, { translateY: 220 }]);
  expect(getStyle('local').opacity).toBe(0);
  const [nextLocalId] = observer.bindElementResize.mock.lastCall!;
  expect(nextLocalId).not.toBe(localId);
  await emitGeometry(nextLocalId);
  expect(screen.getByText('Local popover')).toBeVisible();
  expect(screen.queryByText('Portal popover')).toBeNull();
  expect(getStyle('local').transform).toEqual([{ translateX: 81 }, { translateY: 190 }]);

  await select('Portal');
  const [pendingPortalId] = observer.bindElementResize.mock.lastCall!;
  await fireEvent.press(screen.getByTestId('layout-reference'));
  expect(
    screen.queryAllByTestId(/layout-(local|portal)-popup/, { includeHiddenElements: true }),
  ).toHaveLength(0);
  expect(observer.unbindGroup).toHaveBeenCalledWith(nextLocalId);
  expect(observer.unbindGroup).toHaveBeenCalledWith(pendingPortalId);

  await fireEvent.press(screen.getByTestId('layout-reference'));
  const [reopenedId] = observer.bindElementResize.mock.lastCall!;
  expect(reopenedId).not.toBe(pendingPortalId);
  expect(getStyle('portal').opacity).toBe(0);
  await emitGeometry(pendingPortalId, { x: 0, y: 0 });
  expect(screen.queryByText('Portal popover')).toBeNull();
  await emitGeometry(reopenedId, { x: 0, y: 0 });
  expect(screen.getByText('Portal popover')).toBeVisible();
});
