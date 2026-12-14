/* eslint-disable react-hooks/refs -- Floating UI exposes callback refs and computed styles for rendering. */
import { autoUpdate, offset, shift, useFloating, type VirtualElement } from '@rnports/floating-ui';
import { useRef, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
  type ViewInstance,
} from 'react-native';
import Animated from 'react-native-reanimated';

import { DemoCard, DemoWindow, demoStyles } from './ui';

const middleware = [offset(10), shift({ crossAxis: true, padding: 8 })];

export default function VirtualDemo() {
  const stageRef = useRef<ViewInstance>(null);
  const [point, setPoint] = useState<{ x: number; y: number } | null>(null);
  const floating = useFloating<VirtualElement>({
    placement: 'bottom-start',
    middleware,
    whileElementsMounted: autoUpdate,
  });

  function placePoint({ nativeEvent: { locationX, locationY } }: GestureResponderEvent) {
    const contextElement = stageRef.current;
    if (!contextElement) return;

    const nextPoint = { x: locationX, y: locationY };
    setPoint(nextPoint);
    floating.refs.setReference({
      contextElement,
      // Touch coordinates are local. Read the window origin again after scrolling.
      getBoundingClientRect() {
        const { x: left, y: top } = contextElement.getBoundingClientRect();
        const x = left + nextPoint.x;
        const y = top + nextPoint.y;
        return { x, y, left: x, top: y, right: x, bottom: y, width: 0, height: 0 };
      },
    });
  }

  return (
    <DemoCard
      title="Virtual"
      description="Use the point you tap as a virtual anchor for the popover."
    >
      <DemoWindow hint="Tap anywhere in the demo window">
        <View style={demoStyles.stage}>
          <Pressable
            ref={stageRef}
            testID="virtual-stage"
            accessibilityRole="button"
            accessibilityLabel="Virtual anchor demo"
            onPress={placePoint}
            style={styles.target}
          >
            <View pointerEvents="none" aria-hidden>
              <Text style={styles.crosshair}>+</Text>
            </View>
          </Pressable>
          {point && (
            <View
              pointerEvents="none"
              style={[styles.point, { left: point.x - 4, top: point.y - 4 }]}
            />
          )}
          <Animated.View
            ref={floating.refs.setFloating}
            testID="virtual-popup"
            collapsable={false}
            pointerEvents="none"
            accessibilityElementsHidden={!floating.isPositioned}
            importantForAccessibility={floating.isPositioned ? 'auto' : 'no-hide-descendants'}
            style={[
              {
                ...floating.floatingStyles,
                transitionDuration: 300,
                transitionProperty: ['left', 'top', 'transform'],
              },
              demoStyles.popover,
              !floating.isPositioned && demoStyles.concealed,
            ]}
          >
            <Text style={demoStyles.popoverLabel}>Pointer</Text>
          </Animated.View>
        </View>
      </DemoWindow>
    </DemoCard>
  );
}

const styles = StyleSheet.create({
  target: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  crosshair: { color: '#7253c9', fontSize: 30 },
  point: { position: 'absolute', width: 8, height: 8, borderRadius: 4, backgroundColor: '#7253c9' },
});
