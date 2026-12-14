/* eslint-disable react-hooks/refs -- Floating UI exposes callback refs and computed styles for rendering. */
import { autoUpdate, inline, offset, useFloating, type VirtualElement } from '@rnports/floating-ui';
import { useRef, useState } from 'react';
import { StyleSheet, Text, View, type TextInstance, type TextLayoutEvent } from 'react-native';

import { Choice, DemoCard, DemoWindow, demoStyles } from './ui';

const placements = ['top', 'bottom'] as const;
const middleware = [inline(), offset(8)];

export default function InlineDemo() {
  const textRef = useRef<TextInstance>(null);
  const [placement, setPlacement] = useState<(typeof placements)[number]>('bottom');
  const floating = useFloating<VirtualElement>({
    placement,
    middleware,
    whileElementsMounted: autoUpdate,
  });

  function updateLines({ nativeEvent: { lines } }: TextLayoutEvent) {
    const contextElement = textRef.current;
    if (!contextElement || lines.length === 0) return;

    floating.refs.setReference({
      contextElement,
      getBoundingClientRect: () => contextElement.getBoundingClientRect(),
      getClientRects() {
        // onTextLayout reports local line boxes. Read the current window origin after scrolling.
        const { x: left, y: top } = contextElement.getBoundingClientRect();
        return lines.map((line) => {
          const x = left + line.x;
          const y = top + line.y;
          return {
            x,
            y,
            left: x,
            top: y,
            right: x + line.width,
            bottom: y + line.height,
            width: line.width,
            height: line.height,
          };
        });
      },
    });
  }

  return (
    <DemoCard
      title="Inline"
      description="Position the popover using each line’s bounds. Switch placements to compare the first and last lines."
    >
      <DemoWindow hint="See which line the popover aligns with">
        <View style={[demoStyles.stage, styles.stage]}>
          <Text ref={textRef} onTextLayout={updateLines} style={styles.paragraph}>
            {'Floating UI positioning\nNative text'}
          </Text>
          <View
            ref={floating.refs.setFloating}
            collapsable={false}
            pointerEvents="none"
            accessibilityElementsHidden={!floating.isPositioned}
            importantForAccessibility={floating.isPositioned ? 'auto' : 'no-hide-descendants'}
            style={[
              floating.floatingStyles,
              demoStyles.popover,
              !floating.isPositioned && demoStyles.concealed,
            ]}
          >
            <Text style={demoStyles.popoverLabel}>inline()</Text>
          </View>
        </View>
      </DemoWindow>
      <Choice values={placements} selected={placement} onChange={setPlacement} />
    </DemoCard>
  );
}

const styles = StyleSheet.create({
  stage: { padding: 24, alignItems: 'center', justifyContent: 'center' },
  paragraph: {
    width: 200,
    fontSize: 16,
    lineHeight: 28,
    color: '#402586',
    backgroundColor: '#e8ddff',
    fontWeight: '700',
  },
});
