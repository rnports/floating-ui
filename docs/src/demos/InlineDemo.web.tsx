/* eslint-disable react-hooks/refs -- Floating UI exposes callback refs and computed styles for rendering. */
import { autoUpdate, inline, offset, useFloating } from '@rnports/floating-ui';
import { StyleSheet, Text, View } from 'react-native';

import { hostRef, hostStyle } from './floatingHost';
import { DemoCard, DemoWindow, demoStyles } from './ui';

const middleware = [inline(), offset(8)];

export default function InlineDemo() {
  const floating = useFloating({
    placement: 'bottom',
    middleware,
    whileElementsMounted: autoUpdate,
  });

  return (
    <DemoCard
      title="Inline"
      description="Position the popover based on where the nested text wraps."
    >
      <DemoWindow hint="Resize the window to see the text wrap">
        <View style={[demoStyles.stage, styles.stage]}>
          <Text style={styles.paragraph}>
            {'Read the '}
            <Text ref={hostRef(floating.refs.setReference)} style={styles.reference}>
              Floating UI positioning guide
            </Text>
            {' for more details.'}
          </Text>
          <View
            ref={hostRef(floating.refs.setFloating)}
            style={[
              hostStyle(floating.floatingStyles),
              demoStyles.popover,
              !floating.isPositioned && demoStyles.concealed,
            ]}
          >
            <Text style={demoStyles.popoverLabel}>inline()</Text>
          </View>
        </View>
      </DemoWindow>
    </DemoCard>
  );
}

const styles = StyleSheet.create({
  stage: { padding: 24, alignItems: 'center', justifyContent: 'center' },
  paragraph: { maxWidth: 164, fontSize: 18, lineHeight: 29, color: '#172034' },
  reference: { backgroundColor: '#e8ddff', color: '#402586', fontWeight: '700' },
});
