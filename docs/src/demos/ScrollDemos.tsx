/* eslint-disable react-hooks/refs -- Floating UI exposes callback refs and computed styles for rendering. */
import {
  arrow,
  autoUpdate,
  limitShift,
  offset,
  useFloating,
  type Middleware,
  type Placement,
} from '@rnports/floating-ui';
import { useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View, type ViewInstance } from 'react-native';

import { arrowElement, hostRef, hostStyle } from './floatingHost';
import { flip, hide, shift, size, autoPlacement } from './scrollMiddleware';
import { Choice, DemoCard, DemoWindow, demoStyles } from './ui';

const demos = {
  shift: {
    placement: 'right',
    title: 'Shift',
    description:
      'shift() keeps the popover in view. Add limitShift() to keep it attached to its anchor.',
  },
  flip: {
    placement: 'top',
    title: 'Flip',
    description:
      'Flip the popover to the opposite side when there is too little room on the preferred side.',
  },
  size: {
    placement: 'bottom',
    title: 'Size',
    description: 'Resize the dropdown to fit the available space.',
  },
  arrow: {
    placement: 'right',
    title: 'Arrow',
    description: 'Keep the arrow pointing toward the center of the anchor as the popover shifts.',
  },
  auto: {
    placement: 'bottom',
    title: 'Auto Placement',
    description: 'Automatically choose the side with the most available space.',
  },
  hide: {
    placement: 'right',
    title: 'Hide',
    description: 'Hide the popover when the anchor scrolls completely out of view.',
  },
} satisfies Record<string, { placement: Placement; title: string; description: string }>;

const padding = 8;
const options = { padding };
const sizeMiddleware: Middleware = {
  name: 'size',
  // @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/core/src/middleware/size.ts#L116-L129
  async fn(state) {
    let maxHeight = 0;
    const result = await size({
      ...options,
      waitForLayout: false,
      apply({ availableHeight }) {
        maxHeight = Math.max(0, availableHeight);
      },
    }).fn({
      ...state,
      platform: {
        ...state.platform,
        // This apply only records a limit. The popup gets it with the final coordinates.
        getDimensions: () => state.rects.floating,
      },
    });
    // Publish the limit with the coordinates from this computation.
    return { ...result, data: { maxHeight } };
  },
};
const shiftModes = ['shift()', 'shift() + limitShift()'] as const;
const middlewareByDemo = {
  flip: [offset(8), flip(options)],
  auto: [offset(8), autoPlacement(options)],
  hide: [offset(8), hide()],
};

export function ScrollDemo({ mode }: { mode: keyof typeof demos }) {
  const { title, description, placement } = demos[mode];
  const [shiftMode, setShiftMode] = useState<(typeof shiftModes)[number]>('shift()');
  const arrowRef = useRef<ViewInstance>(null);
  const middleware =
    mode === 'size'
      ? [offset(8), sizeMiddleware]
      : mode === 'arrow'
        ? [offset(14), shift(options), arrow({ element: arrowElement(arrowRef), padding })]
        : mode === 'shift'
          ? [
              offset(8),
              shift({
                ...options,
                limiter: shiftMode === 'shift() + limitShift()' ? limitShift() : undefined,
              }),
            ]
          : middlewareByDemo[mode];
  const floating = useFloating({
    placement,
    middleware,
    whileElementsMounted: autoUpdate,
  });
  const maxHeight: number = floating.middlewareData.size?.maxHeight ?? 120;
  const concealed = !floating.isPositioned || floating.middlewareData.hide?.referenceHidden;
  const verticalPopover = mode === 'shift' || mode === 'arrow' || mode === 'hide';

  return (
    <DemoCard title={title} description={description}>
      <DemoWindow
        hint={
          mode === 'shift'
            ? 'Scroll down until the anchor passes the top edge, then switch modes'
            : 'Scroll up and down'
        }
      >
        <View style={demoStyles.stage}>
          <ScrollView testID={`${mode}-scroll`} nestedScrollEnabled style={styles.scroll}>
            <View
              style={[
                styles.track,
                verticalPopover ? styles.left : styles.center,
                mode === 'flip'
                  ? styles.nearTop
                  : mode === 'size'
                    ? styles.nearMiddle
                    : styles.lower,
              ]}
            >
              <View
                ref={hostRef(floating.refs.setReference)}
                collapsable={false}
                style={demoStyles.anchor}
              >
                <Text style={demoStyles.anchorLabel}>Reference</Text>
              </View>
            </View>
          </ScrollView>
          <View
            ref={hostRef(floating.refs.setFloating)}
            testID={`${mode}-popup`}
            collapsable={false}
            pointerEvents={mode === 'size' && !concealed ? 'auto' : 'none'}
            accessibilityElementsHidden={!!concealed}
            importantForAccessibility={concealed ? 'no-hide-descendants' : 'auto'}
            style={[
              hostStyle(floating.floatingStyles),
              demoStyles.popover,
              verticalPopover && styles.verticalPopover,
              mode === 'size' && [styles.dropdown, { maxHeight: Math.max(1, maxHeight) }],
              (concealed || (mode === 'size' && maxHeight < 24)) && demoStyles.concealed,
            ]}
          >
            <Text style={demoStyles.popoverLabel}>
              {mode === 'flip' || mode === 'auto'
                ? floating.placement
                : mode === 'size'
                  ? 'Dropdown'
                  : 'Popover'}
            </Text>
            {mode === 'size' && (
              <ScrollView nestedScrollEnabled style={styles.dropdownList}>
                {['Profile', 'Preferences', 'Shortcuts', 'Notifications', 'Privacy'].map((item) => (
                  <Text key={item} style={styles.item}>
                    {item}
                  </Text>
                ))}
              </ScrollView>
            )}
            {mode === 'arrow' && (
              <View
                ref={arrowRef}
                collapsable={false}
                style={[styles.arrow, { top: floating.middlewareData.arrow?.y }]}
              />
            )}
          </View>
        </View>
      </DemoWindow>
      {mode === 'shift' && (
        <Choice values={shiftModes} selected={shiftMode} onChange={setShiftMode} />
      )}
    </DemoCard>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  track: { height: 444, backgroundColor: demoStyles.stage.backgroundColor },
  center: { alignItems: 'center' },
  left: { paddingLeft: 24 },
  nearTop: { paddingTop: 70 },
  nearMiddle: { paddingTop: 77 },
  lower: { paddingTop: 108 },
  verticalPopover: { width: 92, height: 140 },
  dropdown: {
    width: 134,
    height: 157,
    paddingVertical: 0,
    paddingHorizontal: 0,
    overflow: 'hidden',
  },
  dropdownList: { alignSelf: 'stretch', flexGrow: 1, marginTop: 4 },
  item: {
    color: '#fff',
    fontSize: 12,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderTopWidth: 1,
    borderColor: '#49536c',
  },
  arrow: {
    position: 'absolute',
    width: 12,
    height: 12,
    left: -5,
    backgroundColor: demoStyles.popover.backgroundColor,
    transform: [{ rotate: '45deg' }],
  },
});
