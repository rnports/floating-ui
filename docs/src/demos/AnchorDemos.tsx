/* eslint-disable react-hooks/refs -- Floating UI exposes callback refs and computed styles for rendering. */
import { autoUpdate, offset, useFloating } from '@rnports/floating-ui';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Portal, PortalHost } from 'react-native-teleport';

import { hostRef, hostStyle } from './floatingHost';
import { Choice, DemoCard, DemoWindow, demoStyles } from './ui';

const layoutMiddleware = [offset(8)];
type LayoutContainer = 'Local' | 'Portal';

export function OffsetDemo() {
  const [gap, setGap] = useState(8);
  const floating = useFloating({ middleware: [offset(gap)], whileElementsMounted: autoUpdate });

  return (
    <DemoCard title="Offset" description="Change the gap between the anchor and the popover.">
      <DemoWindow hint="Choose a gap below">
        <View style={[demoStyles.stage, styles.center]}>
          <View
            ref={hostRef(floating.refs.setReference)}
            collapsable={false}
            style={demoStyles.anchor}
          >
            <Text style={demoStyles.anchorLabel}>Reference</Text>
          </View>
          <View
            ref={hostRef(floating.refs.setFloating)}
            collapsable={false}
            style={[
              hostStyle(floating.floatingStyles),
              demoStyles.popover,
              !floating.isPositioned && demoStyles.concealed,
            ]}
          >
            <Text style={demoStyles.popoverLabel}>{gap} px</Text>
          </View>
        </View>
      </DemoWindow>
      <Choice values={[0, 8, 20, 36]} selected={gap} onChange={setGap} />
    </DemoCard>
  );
}

export function LayoutDemo() {
  const [position, setPosition] = useState<'Left' | 'Right'>('Left');
  const [container, setContainer] = useState<LayoutContainer>('Local');
  const [displayedContainer, setDisplayedContainer] = useState<LayoutContainer>('Local');
  const [open, setOpen] = useState(true);
  const local = useFloating({
    open,
    middleware: layoutMiddleware,
    whileElementsMounted: autoUpdate,
  });
  const portal = useFloating({
    open,
    middleware: layoutMiddleware,
    whileElementsMounted: autoUpdate,
  });
  const target = container === 'Portal' ? portal : local;

  // Keep the old popover visible until the new one has coordinates in its own container.
  // Switch visibility and remove the old popover in the same render.
  if (container !== displayedContainer && (!open || target.isPositioned)) {
    setDisplayedContainer(container);
  }

  const renderPopup = (destination: LayoutContainer, floating: typeof local) => {
    if (!open || (destination !== container && destination !== displayedContainer)) return null;
    const visible = destination === displayedContainer && floating.isPositioned;
    const inPortal = destination === 'Portal';
    return (
      <View
        ref={hostRef(floating.refs.setFloating)}
        collapsable={false}
        testID={inPortal ? 'layout-portal-popup' : 'layout-local-popup'}
        pointerEvents="none"
        aria-hidden={!visible}
        style={[
          hostStyle(floating.floatingStyles),
          demoStyles.popover,
          styles.layoutPopup,
          !visible && demoStyles.concealed,
        ]}
      >
        <Text style={demoStyles.popoverLabel}>{inPortal ? 'Portal popover' : 'Local popover'}</Text>
      </View>
    );
  };
  const portalPopup = renderPopup('Portal', portal);

  return (
    <DemoCard
      title="Layout &amp; Portal"
      description="Move the anchor or render the popover in a separate portal container."
    >
      <DemoWindow hint="Tap the anchor to toggle the popover">
        <View style={demoStyles.stage}>
          <View style={[styles.local, position === 'Left' ? styles.start : styles.end]}>
            {/* The wrapper and button share bounds and provide separate refs for the two popovers. */}
            <View ref={hostRef(portal.refs.setReference)} collapsable={false}>
              <Pressable
                ref={hostRef(local.refs.setReference)}
                collapsable={false}
                testID="layout-reference"
                accessibilityRole="button"
                accessibilityState={{ expanded: open }}
                onPress={() => setOpen(!open)}
                style={demoStyles.anchor}
              >
                <Text style={demoStyles.anchorLabel}>Reference</Text>
              </Pressable>
            </View>
            {renderPopup('Local', local)}
            {portalPopup && <Portal hostName="layout-demo">{portalPopup}</Portal>}
          </View>
          <PortalHost name="layout-demo" style={styles.host} />
        </View>
      </DemoWindow>
      <Choice values={['Left', 'Right']} selected={position} onChange={setPosition} />
      <Choice values={['Local', 'Portal']} selected={container} onChange={setContainer} />
    </DemoCard>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  local: {
    marginHorizontal: 32,
    marginTop: 38,
    height: 164,
    padding: 12,
    borderWidth: 1,
    borderColor: '#dee4ed',
    borderRadius: 6,
    backgroundColor: '#eef2f8',
  },
  start: { alignItems: 'flex-start' },
  end: { alignItems: 'flex-end', justifyContent: 'center' },
  layoutPopup: { width: 118 },
  host: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
});
