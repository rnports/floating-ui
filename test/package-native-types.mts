import { arrow, computePosition, offset, useFloating, type NativeView } from '@rnports/floating-ui';
import { useRef, type ComponentProps, type ComponentRef } from 'react';
import { View } from 'react-native';

declare const reference: ComponentRef<typeof View>;
const host: NativeView = reference;
void computePosition(host, reference, {
  middleware: [
    offset(({ elements }) => {
      elements.floating.measure(() => {});
      // @ts-expect-error A virtual reference need not be a native host.
      elements.reference.measure(() => {});
      return 1;
    }),
  ],
});

function Example() {
  const viewRef = useRef<ComponentRef<typeof View>>(null);
  const { refs, update } = useFloating({
    middleware: [arrow({ element: viewRef })],
    whileElementsMounted(_reference, _floating, update) {
      const onLayout: ComponentProps<typeof View>['onLayout'] = update;
      void onLayout;
      return () => {};
    },
  });
  const ref: (node: ComponentRef<typeof View> | null) => void = refs.setFloating;
  const onLayout: ComponentProps<typeof View>['onLayout'] = update;
  return { ref, onLayout, collapsable: false };
}
void Example;
