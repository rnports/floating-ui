import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { NativeModules } from 'react-native';
import { DeviceEventEmitter, StyleSheet } from 'react-native';

import PlacementDemo from '../docs/src/demos/PlacementDemo';
import { ScrollDemo } from '../docs/src/demos/ScrollDemos';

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
const geometry = {
  reference: { x: 120, y: 140, width: 70, height: 60 },
  floating: { width: 96, height: 32 },
  origin: { x: 20, y: 30 },
  isRTL: false,
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(jest.requireActual('react-native'), 'findNodeHandle').mockReturnValue(12);
  NativeModules.RNPortsFloatingUIObserver = observer;
  observer.measure.mockResolvedValue(geometry);
  observer.getDimensions.mockResolvedValue(geometry.floating);
  observer.getClippingGeometry.mockResolvedValue({
    viewport: { x: 0, y: 0, width: 360, height: 400 },
    ancestors: [],
  });
});
afterEach(() => jest.restoreAllMocks());

test('places the popover at the selected point using native geometry', async () => {
  await render(<PlacementDemo />);
  expect(screen.getByTestId('placement-reference').props.collapsable).toBe(false);
  expect(screen.getByTestId('placement-popup').props.collapsable).toBe(false);

  const popupStyle = () => StyleSheet.flatten(screen.getByTestId('placement-popup').props.style);
  const initialStyle = popupStyle();
  expect(screen.getAllByRole('button')).toHaveLength(12);
  expect(popupStyle().transform).toEqual([{ translateX: 87 }, { translateY: 70 }]);

  await fireEvent.press(screen.getByRole('button', { name: 'bottom-end' }));

  expect(observer.measure).toHaveBeenCalledTimes(2);

  await waitFor(() => expect(screen.getByText('bottom-end')).toBeVisible());
  expect(popupStyle()).toEqual({
    ...initialStyle,
    transform: [{ translateX: 74 }, { translateY: 178 }],
  });
  expect(screen.getByRole('button', { name: 'bottom-end' }).props.accessibilityState.selected).toBe(
    true,
  );
  expect(screen.getByRole('button', { name: 'top' }).props.accessibilityState.selected).toBe(false);
});

test('lets the placement label determine the Flip popup width when switching sides', async () => {
  await render(<ScrollDemo mode="flip" />);
  const popupStyle = () => StyleSheet.flatten(screen.getByTestId('flip-popup').props.style);
  expect(screen.getByText('top')).toBeVisible();
  expect(popupStyle().width).toBeUndefined();
  const { transform } = popupStyle();
  const [id] = observer.bindAncestorScroll.mock.lastCall!;
  await act(async () =>
    DeviceEventEmitter.emit('RNPortsFloatingUIGeometry', {
      id,
      geometry: {
        ...geometry,
        reference: { ...geometry.reference, y: 20 },
      },
    }),
  );
  expect(screen.getByText('bottom')).toBeVisible();
  expect(popupStyle().transform).not.toEqual(transform);
  expect(popupStyle().width).toBeUndefined();
});

test('publishes the fractional Size limit and position together without another layout read', async () => {
  observer.getClippingGeometry.mockResolvedValue({
    viewport: { x: 0, y: 0, width: 360, height: 400.5 },
    ancestors: [],
  });
  await render(<ScrollDemo mode="size" />);
  const popupStyle = () => StyleSheet.flatten(screen.getByTestId('size-popup').props.style);
  expect(popupStyle()).toMatchObject({
    maxHeight: 184.5,
    transform: [{ translateX: 87 }, { translateY: 178 }],
  });
  expect(observer.getDimensions).not.toHaveBeenCalled();
  const [id] = observer.bindAncestorScroll.mock.lastCall!;
  await act(async () =>
    DeviceEventEmitter.emit('RNPortsFloatingUIGeometry', {
      id,
      geometry: {
        ...geometry,
        reference: { ...geometry.reference, y: 180 },
      },
    }),
  );

  expect(observer.getDimensions).not.toHaveBeenCalled();
  expect(popupStyle()).toMatchObject({
    maxHeight: 144.5,
    transform: [{ translateX: 87 }, { translateY: 218 }],
  });
});
