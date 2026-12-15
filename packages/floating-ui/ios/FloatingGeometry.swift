import UIKit

struct FloatingGeometry {
  struct PositioningSpace: Equatable {
    let origin: CGPoint
    let scaleX: CGFloat
    let scaleY: CGFloat
  }

  private var keyboardFrameInScreen: CGRect?
  private var receivedKeyboardNotification = false

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/utils/getViewportRect.ts#L17 */
  // RN only: cache UIKit keyboard transitions for the same viewport role as visualViewport.
  mutating func updateKeyboard(_ notification: Notification) {
    switch notification.name {
    case UIResponder.keyboardWillHideNotification, UIResponder.keyboardDidHideNotification:
      receivedKeyboardNotification = true
      keyboardFrameInScreen = nil
    case UIResponder.keyboardWillChangeFrameNotification,
         UIResponder.keyboardDidChangeFrameNotification,
         UIResponder.keyboardDidShowNotification:
      guard let frame = (notification.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? NSValue)?.cgRectValue else {
        return
      }
      receivedKeyboardNotification = true
      keyboardFrameInScreen = frame
    default:
      break
    }
  }

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/utils/getViewportRect.ts#L17 */
  // UIWindow safe area and keyboard bounds take the place of visualViewport.
  func getViewportRect(in window: UIWindow, useKeyboardLayoutGuide: Bool = false) -> CGRect {
    return getVisualViewportRect(in: window, layoutViewport: window.bounds.inset(by: window.safeAreaInsets),
                                 useKeyboardLayoutGuide: useKeyboardLayoutGuide)
  }

  private func getVisualViewportRect(in window: UIWindow, layoutViewport safe: CGRect,
                                     useKeyboardLayoutGuide: Bool) -> CGRect {
    let keyboard: CGRect
    // Notification end frames capture keyboard transitions before the layout
    // guide necessarily settles. When no notification is known, the guide is
    // the current source of truth; the observer resets this cache on close.
    if useKeyboardLayoutGuide {
      keyboard = window.keyboardLayoutGuide.layoutFrame
    } else if receivedKeyboardNotification {
      keyboard = keyboardFrameInScreen.map {
        window.convert($0, from: window.screen.coordinateSpace)
      } ?? .null
    } else {
      keyboard = window.keyboardLayoutGuide.layoutFrame
    }
    guard keyboard.intersects(safe), keyboard.maxY >= window.bounds.maxY - 1,
          keyboard.minX <= safe.minX + 1, keyboard.maxX >= safe.maxX - 1 else {
      return safe
    }
    return CGRect(x: safe.minX, y: safe.minY, width: safe.width,
                  height: max(0, keyboard.minY - safe.minY))
  }

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/autoUpdate.ts#L237-L246 */
  // RN only: CALayer.presentation() reads the visible animation instead of the model target.
  // The DOM frame loop reads the rendered rect directly.
  private static func presentationLayers(for view: UIView, in window: UIWindow)
      -> (CALayer, CALayer)? {
    // Presentation values can lag a direct model change until the next commit.
    // Use the presentation tree while this layer or one of its ancestors animates.
    var ancestor: CALayer? = view.layer
    while let current = ancestor {
      if current.animationKeys()?.isEmpty == false {
        guard let layer = view.layer.presentation(), let windowLayer = window.layer.presentation()
        else { return nil }
        return (layer, windowLayer)
      }
      if current === window.layer { break }
      ancestor = current.superlayer
    }
    return nil
  }

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/utils/getBoundingClientRect.ts#L16 */
  // UIView and CALayer conversions apply scroll offsets and transforms to produce the window rect.
  static func getBoundingClientRect(for view: UIView, in window: UIWindow, usePresentation: Bool,
                                    clippingInterior: Bool = false) -> CGRect {
    func localRect(_ layer: CALayer) -> CGRect {
      guard clippingInterior else { return layer.bounds }
      return innerClippingRect(of: layer, mask: layer.mask)
    }
    if usePresentation, let (layer, windowLayer) = presentationLayers(for: view, in: window) {
      return layer.convert(localRect(layer), to: windowLayer)
    }
    return view.convert(localRect(view.layer), to: window)
  }

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/platform/getClippingRect.ts#L33-L52 */
  // Fabric can represent the padding box as a shape mask on the clipping container.
  // https://github.com/facebook/react-native/blob/c30b7f86850d47422637a64c70508e7411dbd8ea/packages/react-native/React/Fabric/Mounting/ComponentViews/View/RCTViewComponentView.mm#L1396-L1404
  static func innerClippingRect(of layer: CALayer, mask: CALayer?) -> CGRect {
    let bounds = layer.bounds
    let inner = bounds.insetBy(dx: min(layer.borderWidth, bounds.width / 2),
                               dy: min(layer.borderWidth, bounds.height / 2))
    guard let mask = mask as? CAShapeLayer, let path = mask.path,
          CATransform3DIsAffine(mask.transform) else { return inner }
    let box = path.boundingBoxOfPath
    guard !box.isNull else { return CGRect(origin: inner.origin, size: .zero) }
    // The mask has no superlayer, so map its local coordinates via its anchor and position.
    let anchor = CGPoint(x: mask.bounds.minX + mask.anchorPoint.x * mask.bounds.width,
                         y: mask.bounds.minY + mask.anchorPoint.y * mask.bounds.height)
    let clip = box.offsetBy(dx: -anchor.x, dy: -anchor.y).applying(mask.affineTransform())
      .offsetBy(dx: mask.position.x, dy: mask.position.y)
    let intersection = inner.intersection(clip)
    if !intersection.isNull { return intersection }
    return CGRect(x: max(inner.minX, clip.minX), y: max(inner.minY, clip.minY), width: 0, height: 0)
  }

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/platform/getOffsetParent.ts#L48 */
  // RN resolves the floating view’s layout origin in its enclosing UIView instead of finding a CSS containing block.
  static func getOffsetParent(for floating: UIView, in window: UIWindow, usePresentation: Bool = false)
      -> PositioningSpace? {
    guard let parent = floating.superview else { return nil }
    let layer: CALayer
    let presentationParent: (CALayer, CALayer)?
    if usePresentation, let (visible, windowLayer) = presentationLayers(for: floating, in: window),
       let parentLayer = visible.superlayer {
      layer = visible
      presentationParent = (parentLayer, windowLayer)
    } else {
      layer = floating.layer
      presentationParent = nil
    }
    /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/utils/getRectRelativeToOffsetParent.ts#L24-L43 */
    // RN only: convert a layout point to the common UIWindow instead of composing client offsets and scroll in JS.
    func toWindow(_ point: CGPoint) -> CGPoint {
      if let (parentLayer, windowLayer) = presentationParent {
        return parentLayer.convert(point, to: windowLayer)
      }
      return parent.convert(point, to: window)
    }
    let zero = toWindow(.zero)
    let x = toWindow(CGPoint(x: 1, y: 0))
    let y = toWindow(CGPoint(x: 0, y: 1))
    let scaleX = x.x - zero.x
    let scaleY = y.y - zero.y
    guard scaleX > 0, scaleY > 0, abs(x.y - zero.y) < 0.000001,
          abs(y.x - zero.x) < 0.000001 else { return nil }
    // Read the layout origin and its parent from the same layer tree.
    // Using layout properties excludes the transform emitted by useFloating.
    let layoutOrigin = CGPoint(x: layer.position.x - layer.anchorPoint.x * layer.bounds.width,
                               y: layer.position.y - layer.anchorPoint.y * layer.bounds.height)
    return PositioningSpace(origin: toWindow(layoutOrigin), scaleX: scaleX, scaleY: scaleY)
  }

  static func rectMap(_ value: CGRect) -> [String: CGFloat] {
    ["x": value.origin.x, "y": value.origin.y, "width": value.size.width, "height": value.size.height]
  }

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/platform/getClippingRect.ts#L157-L169 Ancestor and root rectangle inputs. */
  // UIKit clipsToBounds selects the ancestors. JS intersects their window rects with the viewport.
  func getClippingGeometry(for view: UIView, in window: UIWindow,
                           usePresentation: Bool, useKeyboardLayoutGuide: Bool, includeAncestors: Bool = true) -> [String: Any] {
    // UIKit clips descendants against the actual superview tree. CALayer's
    // masksToBounds is UIView.clipsToBounds and supplies the DOM overflow test.
    var ancestors: [CGRect] = []
    if includeAncestors {
      forEachClippingAncestor(of: view, in: window, usePresentation: usePresentation) { ancestors.append($0) }
    }
    let layoutViewport = window.bounds.inset(by: window.safeAreaInsets)
    let viewport = getVisualViewportRect(in: window, layoutViewport: layoutViewport,
                                         useKeyboardLayoutGuide: useKeyboardLayoutGuide)
    return ["viewport": Self.rectMap(viewport), "layoutViewport": Self.rectMap(layoutViewport),
            "ancestors": ancestors.map(Self.rectMap), "includesAncestors": includeAncestors]
  }

  private func forEachClippingAncestor(of view: UIView, in window: UIWindow, usePresentation: Bool = false,
                                      _ visit: (CGRect) -> Void) {
    var ancestor = view.superview
    while let current = ancestor, current !== window {
      if current.clipsToBounds {
        // Match DOM client dimensions using the border and any Fabric padding mask.
        visit(Self.getBoundingClientRect(for: current, in: window, usePresentation: usePresentation,
          clippingInterior: true))
      }
      ancestor = current.superview
    }
  }

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/autoUpdate.ts#L89-L101 */
  // Model the visible part of a stationary reference without a DOM IntersectionObserver.
  func visibleReferenceRect(_ rect: CGRect, of view: UIView, in window: UIWindow) -> CGRect? {
    var visible = rect.intersection(getViewportRect(in: window))
    forEachClippingAncestor(of: view, in: window) { visible = visible.intersection($0) }
    return visible.isEmpty ? nil : visible
  }

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/platform/getElementRects.ts#L5 */
  // Sample the reference in window coordinates and the floating view’s positioning space.
  func getElementRects(reference: UIView?, floating: UIView, in window: UIWindow,
                       usePresentation: Bool) -> [String: Any]? {
    guard let offsetParent = Self.getOffsetParent(
      for: floating, in: window, usePresentation: usePresentation) else { return nil }
    let rect = Self.getBoundingClientRect(for: reference ?? window, in: window, usePresentation: usePresentation)
    return [
      "reference": Self.rectMap(rect),
      "floating": Self.getDimensions(floating),
      "origin": ["x": offsetParent.origin.x, "y": offsetParent.origin.y,
                 "scaleX": offsetParent.scaleX, "scaleY": offsetParent.scaleY],
      "isRTL": floating.effectiveUserInterfaceLayoutDirection == .rightToLeft,
    ]
  }

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/platform/getDimensions.ts#L5-L8 */
  // UIView.bounds supplies layout dimensions independently of the rendered transform.
  static func getDimensions(_ view: UIView) -> [String: CGFloat] {
    ["width": view.bounds.width, "height": view.bounds.height]
  }
}
