/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/platform/getDocumentElement.ts#L1 */
// The window takes the document element's role for a virtual reference without contextElement.
export function createGetDocumentElement(windowElement: object) {
  return function getDocumentElement() {
    return windowElement;
  };
}
