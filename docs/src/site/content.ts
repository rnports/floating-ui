export const upstream = 'https://floating-ui.com/docs';
export const apiGroups = [
  {
    title: 'Positioning and updates',
    entries: [
      {
        name: 'useFloating',
        description:
          'Connects two elements and returns their positioning styles, resolved placement, positioning status, and middleware data.',
      },
      { name: 'computePosition', description: 'Computes a position once, without a React Hook.' },
      {
        name: 'autoUpdate',
        description:
          'Recomputes the position when the elements or their ancestors change. When calling it directly, run the returned cleanup function.',
      },
    ],
  },
  {
    title: 'Spacing and overflow',
    entries: [
      {
        name: 'offset',
        description:
          'Adjusts the gap between the anchor and the floating element. Usually placed first in the middleware array.',
      },
      {
        name: 'flip',
        description: 'Tries fallback placements when the preferred one does not fit.',
      },
      {
        name: 'shift',
        description:
          'Moves the floating element within the current placement to reduce overflow. Use limitShift to limit that movement.',
      },
      {
        name: 'autoPlacement',
        description:
          'Chooses a placement based on available space. Use either autoPlacement or flip.',
      },
      {
        name: 'size',
        description:
          'Reports available width and height. Use apply to constrain the floating element.',
      },
      {
        name: 'detectOverflow',
        description:
          'Reports overflow relative to each side of the clipping area. Useful when writing custom middleware.',
      },
    ],
  },
  {
    title: 'Anchors and visibility',
    entries: [
      {
        name: 'arrow',
        description: 'Computes arrow coordinates, available via middlewareData.arrow.',
      },
      {
        name: 'hide',
        description:
          'Reports whether the reference is clipped or the floating element has escaped its boundary. Your app decides when to hide it.',
      },
      {
        name: 'inline',
        description:
          'Positions against individual rectangles of a multiline or fragmented reference.',
      },
    ],
  },
];

export const quickStart = `import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import {
  autoUpdate, flip, offset, shift, useFloating,
} from '@rnports/floating-ui';

export function AnchoredPopover() {
  const [open, setOpen] = useState(false);
  const { refs, floatingStyles, isPositioned } = useFloating({
    open,
    placement: 'bottom-start',
    middleware: [offset(8), flip(), shift({ padding: 8 })],
    whileElementsMounted: autoUpdate,
  });

  return (
    <View>
      <View ref={refs.setReference} collapsable={false}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          onPress={() => setOpen(!open)}
        >
          <Text>Details</Text>
        </Pressable>
      </View>
      {open && (
        <View
          ref={refs.setFloating}
          collapsable={false}
          pointerEvents={isPositioned ? 'auto' : 'none'}
          accessibilityElementsHidden={!isPositioned}
          importantForAccessibility={isPositioned ? 'auto' : 'no-hide-descendants'}
          style={[floatingStyles, { opacity: isPositioned ? 1 : 0 }]}
        >
          <Text>Popover content</Text>
        </View>
      )}
    </View>
  );
}`;

export const webExample = `import { autoUpdate, offset, useFloating } from '@rnports/floating-ui';

export function PositionedLabel() {
  const { refs, floatingStyles, isPositioned } = useFloating({
    placement: 'right',
    middleware: [offset(8)],
    whileElementsMounted: autoUpdate,
  });

  return (
    <div style={{ position: 'relative' }}>
      <span ref={refs.setReference}>Reference</span>
      <span
        ref={refs.setFloating}
        style={{ ...floatingStyles, visibility: isPositioned ? 'visible' : 'hidden' }}
      >
        Popover content
      </span>
    </div>
  );
}`;

export const capabilities = [
  ['initial', 'Position on mount', true, true],
  ['manual', 'Manual updates via update()', true, true],
  ['portal', 'Track scroll in a same-window portal without modifying ScrollView', false, true],
  ['nested', 'Automatic tracking of nested scrolling', false, true],
  ['layout', 'Automatic updates on layout shifts or element and ancestor resizes', false, true],
  ['animation', 'Opt-in frame-by-frame tracking for animated transforms', false, true],
  [
    'clipping',
    'Overflow detection against clipping ancestors and the available window area',
    false,
    true,
  ],
  ['keyboard', 'Reposition when the keyboard changes the available window area', false, true],
  ['positioned', 'isPositioned status', false, true],
  ['compute', 'Standalone native computePosition()', false, true],
  ['web', 'Official React DOM implementation through the same package name', false, true],
  ['expoGo', 'Works in Expo Go', true, false],
] as const;

export const installCommand = 'npm install @rnports/floating-ui';
export const webInstallCommand = 'npm install @rnports/floating-ui @floating-ui/react-dom';
