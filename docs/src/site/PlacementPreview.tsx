/* eslint-disable react-hooks/refs -- Floating UI supplies callback refs and computed styles. */
import { arrow, autoUpdate, flip, offset, shift, useFloating } from '@rnports/floating-ui';
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ComponentRef,
  type KeyboardEvent,
  type WheelEvent,
} from 'react';
import {
  PanResponder,
  PixelRatio,
  Platform,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  View,
  type ViewStyle,
} from 'react-native';
import Animated, {
  Easing,
  useAnimatedReaction,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { arrowElement, hostRef, hostStyle } from '../demos/floatingHost';
import { Choice } from '../demos/ui';
import { colors, mono } from './theme';

const sides = ['top', 'right', 'bottom', 'left'] as const;
const sideLabels = { top: '↑ Top', right: '→ Right', bottom: '↓ Bottom', left: '← Left' };
const middlewareSwitches = ['flip', 'shift'] as const;
const keyboardMoves: Record<string, Point> = {
  ArrowLeft: { x: -24, y: 0 },
  ArrowRight: { x: 24, y: 0 },
  ArrowUp: { x: 0, y: -24 },
  ArrowDown: { x: 0, y: 24 },
};
const anchorWidth = 84;
const anchorHeight = 44;
// Leave room on both sides of a centered anchor for the popover, offset, and padding.
const stageHeight = 208;
const verticalGuides = ['12.5%', '25%', '37.5%', '50%', '62.5%', '75%', '87.5%'] as const;
const horizontalGuides = ['25%', '50%', '75%'] as const;
const webSwitchColors = { activeThumbColor: colors.surface };
const arrowSize = 10;
const padding = 8;
const center = { x: 0.5, y: 0.5 };

type StageKeyEvent = Parameters<NonNullable<ComponentProps<typeof View>['onKeyDown']>>[0];

type Point = { x: number; y: number };

function moveAnchor(point: Point, delta: Point, width: number): Point {
  const clamp = (value: number) => Math.min(1, Math.max(0, value));
  return {
    x: clamp(point.x + delta.x / Math.max(1, width - anchorWidth)),
    y: clamp(point.y + delta.y / (stageHeight - anchorHeight)),
  };
}

export default function PlacementPreview({
  onDraggingChange,
}: {
  onDraggingChange: (dragging: boolean) => void;
}) {
  const reduceMotion = useReducedMotion();
  const [placement, setPlacement] = useState<(typeof sides)[number]>('top');
  const [enabled, setEnabled] = useState({ flip: true, shift: true });
  const [width, setWidth] = useState(0);
  const [point, setPoint] = useState(center);
  const arrowRef = useRef<ComponentRef<typeof View>>(null);
  const floating = useFloating({
    placement,
    middleware: [
      offset(12),
      enabled.flip && flip({ crossAxis: false, padding }),
      enabled.shift && shift({ padding }),
      arrow({ element: arrowElement(arrowRef), padding }),
    ],
    whileElementsMounted: autoUpdate,
  });
  const { update, placement: side, isPositioned } = floating;
  const x = PixelRatio.roundToNearestPixel(floating.x);
  const y = PixelRatio.roundToNearestPixel(floating.y);
  const target = useSharedValue({ x, y, side, isPositioned });
  const slideOffset = useSharedValue({ x: 0, y: 0 });
  const remaining = useSharedValue(0);

  useLayoutEffect(() => {
    target.set({ x, y, side, isPositioned });
  }, [target, x, y, side, isPositioned]);

  useAnimatedReaction(
    () => target.get(),
    (next, previous) => {
      if (reduceMotion || !next.isPositioned || !previous?.isPositioned) {
        remaining.set(0);
      } else if (next.side !== previous.side) {
        // Start from the current visual position, even if another slide is in progress.
        const offset = slideOffset.get();
        const progress = remaining.get();
        slideOffset.set({
          x: previous.x + offset.x * progress - next.x,
          y: previous.y + offset.y * progress - next.y,
        });
        remaining.set(1);
        remaining.set(withTiming(0, { duration: 220, easing: Easing.out(Easing.cubic) }));
      }
    },
  );

  const slideStyle = useAnimatedStyle(() => {
    const position = target.get();
    const offset = slideOffset.get();
    const progress = remaining.get();
    // Follow the live position while the offset from the previous side decays.
    return {
      transform: [
        { translateX: position.x + offset.x * progress },
        { translateY: position.y + offset.y * progress },
      ],
    };
  });

  useEffect(() => {
    // Android autoUpdate observes the committed anchor layout during a drag.
    // Extra JS updates repeat the native geometry reads for the same move.
    if (Platform.OS !== 'android') update();
  }, [point, width, update]);

  const pan = useMemo(() => {
    let last = { x: 0, y: 0 };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
        last = { x: 0, y: 0 };
        onDraggingChange(true);
      },
      onPanResponderMove: (_, { dx, dy }) => {
        const delta = { x: dx - last.x, y: dy - last.y };
        last = { x: dx, y: dy };
        setPoint((current) => moveAnchor(current, delta, width));
      },
      onPanResponderRelease: () => onDraggingChange(false),
      onPanResponderTerminate: () => onDraggingChange(false),
    });
  }, [onDraggingChange, width]);

  function moveBy(delta: Point) {
    setPoint((current) => moveAnchor(current, delta, width));
  }

  const webInput =
    Platform.OS === 'web'
      ? {
          tabIndex: 0 as const,
          onKeyDown: (event: KeyboardEvent | StageKeyEvent) => {
            const delta = keyboardMoves['key' in event ? event.key : event.nativeEvent.key];
            if (!delta) return;
            event.preventDefault();
            moveBy(delta);
          },
          onWheel: (event: WheelEvent) => {
            if (
              event.ctrlKey ||
              event.currentTarget !== event.currentTarget.ownerDocument.activeElement
            )
              return;
            moveBy({ x: -event.deltaX, y: -event.deltaY });
          },
        }
      : {};
  const flipped = isPositioned && side !== placement;
  const placementLabel = `placement: '${placement}'`;
  const flipLabel = `→ '${side}'`;
  const arrowPosition = floating.middlewareData.arrow;
  const arrowEdge = { top: 'bottom', right: 'left', bottom: 'top', left: 'right' }[
    side.split('-')[0] as (typeof sides)[number]
  ];

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Text role="heading" aria-level={2} style={styles.title}>
          Placement preview
        </Text>
        <View
          accessible
          accessibilityLabel={flipped ? `${placementLabel} ${flipLabel}` : placementLabel}
          accessibilityLiveRegion="polite"
          role="status"
          style={styles.placementStatusRow}
        >
          <Text numberOfLines={1} style={styles.placementStatus}>
            {placementLabel}
          </Text>
          {/* Keep the fallback glyph in the layout while hiding the whole suffix view. */}
          <Text
            aria-hidden={!flipped}
            numberOfLines={1}
            style={[styles.placementStatus, styles.placementSuffix, !flipped && styles.concealed]}
          >
            {'\u00a0' + flipLabel}
          </Text>
        </View>
      </View>
      <View
        {...pan.panHandlers}
        {...webInput}
        accessibilityLabel="Draggable preview"
        testID="placement-preview-stage"
        onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
        style={styles.stage}
      >
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          {verticalGuides.map((left) => (
            <View key={left} style={[styles.verticalGuide, { left }]} />
          ))}
          {horizontalGuides.map((top) => (
            <View key={top} style={[styles.horizontalGuide, { top }]} />
          ))}
        </View>
        <View
          ref={hostRef(floating.refs.setReference)}
          collapsable={false}
          onLayout={Platform.OS === 'android' ? undefined : update}
          style={[
            styles.anchor,
            {
              left: width ? point.x * Math.max(0, width - anchorWidth) : '38%',
              top: point.y * (stageHeight - anchorHeight),
            },
          ]}
        >
          <Text style={styles.anchorLabel}>Reference</Text>
        </View>
        <Animated.View
          ref={hostRef(floating.refs.setFloating)}
          collapsable={false}
          pointerEvents="none"
          accessibilityElementsHidden={!floating.isPositioned}
          importantForAccessibility={floating.isPositioned ? 'auto' : 'no-hide-descendants'}
          style={[
            hostStyle(floating.floatingStyles),
            styles.popover,
            !floating.isPositioned && styles.concealed,
            slideStyle,
          ]}
        >
          <Text style={styles.popoverLabel}>Popover</Text>
          <View
            ref={arrowRef}
            collapsable={false}
            style={[
              styles.arrow,
              { left: arrowPosition?.x, top: arrowPosition?.y, [arrowEdge]: -arrowSize / 2 },
            ]}
          />
        </Animated.View>
      </View>
      <Text style={styles.hint}>
        Drag, swipe, or use arrow keys to move the reference to an edge.
      </Text>
      <View style={styles.toolbar}>
        <Choice
          values={sides}
          selected={placement}
          onChange={setPlacement}
          label={(value) => sideLabels[value]}
        />
        <View style={styles.switches}>
          {middlewareSwitches.map((name) => {
            const label = `${name}()`;
            const testID = `placement-preview-${name}`;
            const checked = enabled[name];
            if (Platform.OS === 'web') {
              return (
                <View key={name} style={styles.control}>
                  <Switch
                    {...webSwitchColors}
                    accessibilityLabel={label}
                    testID={testID}
                    value={checked}
                    onValueChange={(value) =>
                      setEnabled((current) => ({ ...current, [name]: value }))
                    }
                    trackColor={{ false: colors.line, true: colors.accent }}
                    thumbColor={colors.surface}
                  />
                  <Text accessible={false} style={styles.status}>
                    {label}
                  </Text>
                </View>
              );
            }
            return (
              <Pressable
                key={name}
                accessibilityRole="switch"
                accessibilityLabel={label}
                accessibilityState={{ checked }}
                testID={testID}
                onPress={() => setEnabled((current) => ({ ...current, [name]: !current[name] }))}
                style={styles.control}
              >
                <View style={[styles.switchTrack, checked && styles.switchTrackChecked]}>
                  <View style={styles.switchThumb} />
                </View>
                <Text style={styles.status}>{label}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    minWidth: 0,
    padding: 14,
    gap: 12,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 18,
    backgroundColor: colors.surface,
    boxShadow: '0px 10px 32px #171b300d',
  },
  // Keep the status on its own row so a flip cannot move the stage during a drag.
  header: { gap: 4 },
  title: { color: colors.ink, fontSize: 16, lineHeight: 20, fontWeight: '700' },
  status: { color: colors.accent, fontSize: 12, fontFamily: mono },
  placementStatusRow: { flexDirection: 'row', alignItems: 'baseline' },
  placementStatus: {
    color: colors.accent,
    fontSize: 12,
    lineHeight: 16,
    fontFamily: mono,
    includeFontPadding: false,
  },
  placementSuffix: { flexShrink: 1 },
  stage: {
    height: stageHeight,
    overflow: 'hidden',
    borderRadius: 11,
    backgroundColor: colors.paper,
    ...Platform.select({
      web: {
        touchAction: 'none',
        userSelect: 'none',
        // React Native's cursor type omits the 'grab' value supported on web.
        cursor: 'grab' as ViewStyle['cursor'],
      } as const,
    }),
  },
  verticalGuide: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 1,
    backgroundColor: colors.grid,
  },
  horizontalGuide: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: colors.grid,
  },
  anchor: {
    position: 'absolute',
    width: anchorWidth,
    height: anchorHeight,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: colors.accent,
    borderRadius: 8,
    backgroundColor: colors.surface,
  },
  anchorLabel: { color: colors.accent, fontSize: 12, fontWeight: '700' },
  popover: {
    width: 132,
    height: 58,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.panel,
    borderRadius: 10,
    boxShadow: '0px 6px 14px #171b3030',
  },
  popoverLabel: { color: colors.onPanel, fontWeight: '700', fontSize: 14 },
  arrow: {
    position: 'absolute',
    width: arrowSize,
    height: arrowSize,
    backgroundColor: colors.panel,
    transform: [{ rotate: '45deg' }],
  },
  concealed: { opacity: 0 },
  hint: { color: colors.muted, fontSize: 12, lineHeight: 18 },
  toolbar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: 14,
    rowGap: 6,
  },
  switches: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  control: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44 },
  switchTrack: {
    width: 48,
    height: 26,
    paddingHorizontal: 3,
    justifyContent: 'center',
    alignItems: 'flex-start',
    borderRadius: 13,
    backgroundColor: colors.muted,
  },
  switchTrackChecked: { alignItems: 'flex-end', backgroundColor: colors.accent },
  switchThumb: { width: 20, height: 20, borderRadius: 10, backgroundColor: colors.surface },
});
