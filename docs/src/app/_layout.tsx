import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { NativeModules, Platform, StyleSheet, Text, View } from 'react-native';
import { PortalProvider } from 'react-native-teleport';

export default function RootLayout() {
  const { OS } = Platform;
  if (OS === 'android' || OS === 'ios') {
    const observer = NativeModules.RNPortsFloatingUIObserver;
    if (
      typeof observer?.bindElementResize !== 'function' ||
      typeof observer.getDimensions !== 'function' ||
      typeof observer.measure !== 'function' ||
      typeof observer.getClippingGeometry !== 'function' ||
      typeof observer.unbindGroup !== 'function'
    ) {
      return (
        <View style={styles.notice}>
          <Text accessibilityRole="header" style={styles.title}>
            Rebuild the example app
          </Text>
          <Text style={styles.description}>
            This build is missing the native positioning module. Run this command from the docs
            directory.
          </Text>
          <Text selectable style={styles.command}>{`npx expo run:${OS}`}</Text>
        </View>
      );
    }
  }

  return (
    <PortalProvider>
      <StatusBar style="dark" />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="index" options={{ animation: 'none' }} />
        <Stack.Screen name="demos" options={{ animation: 'none' }} />
      </Stack>
    </PortalProvider>
  );
}

const styles = StyleSheet.create({
  notice: { flex: 1, justifyContent: 'center', padding: 24, gap: 12, backgroundColor: '#f8fafc' },
  title: { fontSize: 22, fontWeight: '700', color: '#172034' },
  description: { fontSize: 15, lineHeight: 22, color: '#47556c' },
  command: { fontSize: 15, fontWeight: '700', color: '#6240b2' },
});
