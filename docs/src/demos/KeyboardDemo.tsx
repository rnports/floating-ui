import { autoUpdate, flip, offset, shift, useFloating } from '@rnports/floating-ui';
/* eslint-disable react-hooks/refs -- Floating UI exposes callback refs and computed styles for rendering. */
import { Link } from 'expo-router';
import { Platform, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { sitePaths } from '../site/siteRoutes';
import { colors, pageStyles } from '../site/theme';
import { hostRef, hostStyle } from './floatingHost';
import { demoStyles } from './ui';

const middleware = [offset(8), flip({ padding: 8 }), shift({ padding: 8 })];

export default function KeyboardDemo() {
  const floating = useFloating({
    placement: 'bottom',
    middleware,
    whileElementsMounted: autoUpdate,
  });

  return (
    <View role="main" nativeID="main-content" style={[pageStyles.width, styles.screen]}>
      <Link
        href={sitePaths.demos}
        replace={Platform.OS === 'web'}
        dismissTo={Platform.OS !== 'web'}
        style={styles.back}
      >
        ‹ Back to demos
      </Link>
      <Text role="heading" aria-level={1} style={pageStyles.title}>
        Keyboard
      </Text>
      <Text style={pageStyles.body}>
        Open the on-screen keyboard to see how the popover moves out of its way.
      </Text>
      <TextInput
        testID="keyboard-input"
        accessibilityLabel="Enter text"
        placeholder="Enter text"
        placeholderTextColor="#47556c"
        style={[demoStyles.anchor, styles.input]}
      />
      <View style={styles.stage}>
        <View
          ref={hostRef(floating.refs.setReference)}
          collapsable={false}
          style={[demoStyles.anchor, styles.anchor]}
        >
          <Text style={demoStyles.anchorLabel}>Reference</Text>
        </View>
        <Animated.View
          ref={hostRef(floating.refs.setFloating)}
          collapsable={false}
          testID="keyboard-popup"
          accessible={floating.isPositioned}
          accessibilityElementsHidden={!floating.isPositioned}
          importantForAccessibility={floating.isPositioned ? 'auto' : 'no-hide-descendants'}
          style={[
            {
              ...hostStyle(floating.floatingStyles),
              transitionDuration: 300,
              transitionProperty: ['left', 'top', 'transform'],
            },
            demoStyles.popover,
            styles.popover,
            !floating.isPositioned && demoStyles.concealed,
          ]}
        >
          <Text style={demoStyles.popoverLabel}>{floating.placement}</Text>
        </Animated.View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingVertical: 14, gap: 10 },
  back: {
    alignSelf: 'flex-start',
    minHeight: 44,
    paddingVertical: 12,
    color: colors.accent,
    fontWeight: '700',
  },
  input: { height: 48, width: '100%', borderRadius: 8, paddingHorizontal: 12, color: '#172034' },
  stage: { flex: 1 },
  anchor: { position: 'absolute', top: '48%', left: 36 },
  popover: { width: 124, height: 96 },
});
