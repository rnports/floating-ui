import { render, screen } from '@testing-library/react-native';
import { NativeModules, Platform } from 'react-native';

import RootLayout from '../docs/src/app/_layout';

jest.mock('expo-router', () => ({
  Stack: () => {
    const { Text } = jest.requireActual('react-native');
    return <Text>Example navigation</Text>;
  },
}));
jest.mock('expo-status-bar', () => ({ StatusBar: () => null }));
jest.mock('react-native-teleport', () => jest.requireActual('react-native-teleport/jest'));

const oldObserver = { getClippingGeometry: jest.fn() };
const standaloneObserver = {
  bindElementResize: jest.fn(),
  getDimensions: jest.fn(),
  measure: jest.fn(),
  getClippingGeometry: jest.fn(),
};

const currentObserver = { ...standaloneObserver, unbindGroup: jest.fn() };

const originalPlatform = Platform.OS;
const originalObserver = NativeModules.RNPortsFloatingUIObserver;

afterEach(() => {
  Platform.OS = originalPlatform;
  NativeModules.RNPortsFloatingUIObserver = originalObserver;
});

test.each([
  ['android', { bindElementResize: jest.fn() }, 'npx expo run:android'],
  ['ios', { getClippingGeometry: jest.fn() }, 'npx expo run:ios'],
  ['android', { bindElementResize: jest.fn(), getDimensions: jest.fn() }, 'npx expo run:android'],
  ['android', oldObserver, 'npx expo run:android'],
  ['ios', oldObserver, 'npx expo run:ios'],
  ['ios', standaloneObserver, 'npx expo run:ios'],
] as const)(
  'explains how to rebuild an outdated %s development app',
  async (platform, observer, command) => {
    Platform.OS = platform;
    NativeModules.RNPortsFloatingUIObserver = observer;

    await render(<RootLayout />);

    expect(screen.getByRole('header', { name: 'Rebuild the example app' })).toBeVisible();
    expect(screen.getByText(command)).toBeVisible();
    expect(screen.queryByText('Example navigation')).toBeNull();
  },
);

test.each([
  ['android', currentObserver],
  ['ios', currentObserver],
  ['web', undefined],
] as const)('opens the gallery on %s when the build supports it', async (platform, observer) => {
  Platform.OS = platform;
  NativeModules.RNPortsFloatingUIObserver = observer;

  await render(<RootLayout />);

  expect(screen.getByText('Example navigation')).toBeVisible();
});
