import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';

type ElementNode = {
  parentElement?: ElementNode | null;
  offsetParent?: ElementNode | null;
  __internalInstanceHandle?: {
    stateNode?: { canonical?: { currentProps?: { style?: StyleProp<ViewStyle> } } };
  };
};

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/utils/src/dom.ts#L150 */
// RN has no computed style query. Use Fabric's committed declarative props,
// or defer to the host offsetParent when the internal handle is unavailable.
function getDeclaredStyle(element: ElementNode) {
  return StyleSheet.flatten(
    element.__internalInstanceHandle?.stateNode?.canonical?.currentProps?.style,
  );
}

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/core/src/middleware/arrow.ts#L64-L70 Core reads the offset parent's inner dimensions. */
export function getArrowOffsetParent(element: ElementNode | null | undefined) {
  const offsetParent = element?.offsetParent ?? null;
  if (!element || getDeclaredStyle(element)?.position !== 'absolute') return offsetParent;

  // Fabric's offsetParent only checks position. For an absolute child, Yoga
  // also lets a static View with a transform or filter establish its padding box.
  for (
    let ancestor = element.parentElement;
    ancestor && ancestor !== offsetParent;
    ancestor = ancestor.parentElement
  ) {
    const style = getDeclaredStyle(ancestor);
    if (style?.position !== 'static' || style.display === 'contents') continue;
    if (style.transform?.length && style.transform !== 'none') return ancestor;
    if (style.filter?.length && style.filter !== 'none') return ancestor;
  }
  // Older hosts or hosts without committed style access use their offsetParent.
  return offsetParent;
}
