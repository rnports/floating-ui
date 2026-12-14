/* eslint-disable react-hooks/refs -- Floating UI exposes callback refs and computed styles for rendering. */
import { autoUpdate, offset, useFloating, type Placement } from '@rnports/floating-ui';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { hostRef, hostStyle } from './floatingHost';
import { DemoCard, DemoWindow, demoStyles } from './ui';

const middleware = [offset(8)];
const edges = [
  { side: 'top', placements: ['top-start', 'top', 'top-end'] },
  { side: 'right', placements: ['right-start', 'right', 'right-end'] },
  { side: 'bottom', placements: ['bottom-end', 'bottom', 'bottom-start'] },
  { side: 'left', placements: ['left-end', 'left', 'left-start'] },
] as const;

export default function PlacementDemo() {
  const [placement, setPlacement] = useState<Placement>('top');
  const floating = useFloating({ placement, middleware, whileElementsMounted: autoUpdate });

  return (
    <DemoCard
      title="Placement"
      description="Place the popover on any side of the anchor, centered or aligned to an edge."
    >
      <DemoWindow hint="Select a dot to change placement">
        <View style={[demoStyles.stage, styles.center]}>
          <View
            ref={hostRef(floating.refs.setReference)}
            testID="placement-reference"
            collapsable={false}
            style={demoStyles.anchor}
          >
            <Text style={demoStyles.anchorLabel}>Reference</Text>
          </View>
          {edges.map(({ side, placements }) => (
            <View key={side} pointerEvents="box-none" style={[styles.edge, styles[side]]}>
              {placements.map((value) => (
                <Pressable
                  key={value}
                  accessibilityRole="button"
                  accessibilityLabel={value}
                  accessibilityState={{ selected: value === placement }}
                  onPress={() => setPlacement(value)}
                  style={[styles.point, styles[`${side}Point`]]}
                >
                  {({ pressed }) => (
                    <View style={[styles.dot, (value === placement || pressed) && styles.active]} />
                  )}
                </Pressable>
              ))}
            </View>
          ))}
          <Animated.View
            ref={hostRef(floating.refs.setFloating)}
            testID="placement-popup"
            accessible={floating.isPositioned}
            accessibilityLabel={`Popover placement: ${floating.placement}`}
            accessibilityElementsHidden={!floating.isPositioned}
            importantForAccessibility={floating.isPositioned ? 'auto' : 'no-hide-descendants'}
            collapsable={false}
            pointerEvents="none"
            style={[
              {
                ...hostStyle(floating.floatingStyles),
                transitionDuration: 300,
                transitionProperty: ['left', 'top', 'transform'],
              },
              demoStyles.popover,
              styles.popup,
              !floating.isPositioned && demoStyles.concealed,
            ]}
          >
            <Text style={demoStyles.popoverLabel}>{floating.placement}</Text>
          </Animated.View>
        </View>
      </DemoWindow>
    </DemoCard>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  edge: { position: 'absolute', alignItems: 'center', justifyContent: 'center', zIndex: 1 },
  top: { top: 0, left: 0, right: 0, flexDirection: 'row' },
  right: { right: 0, top: 0, bottom: 0, flexDirection: 'column' },
  bottom: { bottom: 0, left: 0, right: 0, flexDirection: 'row-reverse' },
  left: { left: 0, top: 0, bottom: 0, flexDirection: 'column-reverse' },
  point: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  topPoint: { justifyContent: 'flex-start', paddingTop: 6 },
  rightPoint: { alignItems: 'flex-end', paddingRight: 6 },
  bottomPoint: { justifyContent: 'flex-end', paddingBottom: 6 },
  leftPoint: { alignItems: 'flex-start', paddingLeft: 6 },
  dot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: '#6c4bc4',
    backgroundColor: '#fff',
  },
  active: { backgroundColor: '#6c4bc4' },
  popup: { height: 32 },
});
