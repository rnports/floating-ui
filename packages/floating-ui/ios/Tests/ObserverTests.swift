import XCTest
import UIKit
import React
@testable import RNPortsFloatingUIGeometry

final class ObserverTests: XCTestCase {
  private final class SafeAreaWindow: UIWindow {
    var insets = UIEdgeInsets.zero
    var onReadInsets: (() -> Void)?
    override var safeAreaInsets: UIEdgeInsets {
      onReadInsets?()
      return insets
    }
  }

  private func fixture(window: UIWindow = UIWindow(frame: CGRect(x: 0, y: 0, width: 400, height: 800)))
    -> (RNPortsFloatingUIObserver, UIWindow, UIScrollView, UIView, UIView) {
    window.isHidden = false
    let scroll = UIScrollView(frame: CGRect(x: 10, y: 20, width: 300, height: 300))
    scroll.clipsToBounds = true
    scroll.contentSize = CGSize(width: 600, height: 600)
    let reference = UIView(frame: CGRect(x: 20, y: 60, width: 40, height: 20))
    let floating = UIView(frame: CGRect(x: 0, y: 0, width: 80, height: 30))
    reference.tag = 12
    floating.tag = 14
    window.addSubview(scroll)
    scroll.addSubview(reference)
    window.addSubview(floating)
    let observer = RNPortsFloatingUIObserver()
    observer.viewRegistry_DEPRECATED?.setView(reference, forReactTag: 12)
    observer.viewRegistry_DEPRECATED?.setView(floating, forReactTag: 14)
    return (observer, window, scroll, reference, floating)
  }

  private func afterQueue() {
    let flushed = expectation(description: "main queue flushed")
    DispatchQueue.main.async { flushed.fulfill() }
    wait(for: [flushed], timeout: 2)
  }

  private func events(_ observer: RNPortsFloatingUIObserver) -> [[String: Any]] {
    observer.emittedEvents.compactMap { ($0 as? [String: Any])?["body"] as? [String: Any] }
  }

  private func fail(_ code: String?, _ message: String?, _ error: Error?) {
    XCTFail("\(code ?? "") \(message ?? "") \(String(describing: error))")
  }

  func testScrollEmitsIndependentlyAndCopiesOnlyRequestedFields() throws {
    let (observer, _, scroll, _, _) = fixture()
    defer { observer.invalidate() }
    observer.bindAncestorScroll("scroll", referenceTag: 12, floatingTag: 14)
    observer.bindElementResize("resize", referenceTag: 12, floatingTag: 14, targets: [14])
    afterQueue()
    XCTAssertTrue(events(observer).isEmpty)
    scroll.contentOffset.x = 15
    afterQueue()
    XCTAssertEqual(events(observer).compactMap { $0["id"] as? String }, ["scroll"])
    XCTAssertNil(events(observer).last?["geometry"])

    var measured: [String: Any]?
    observer.measure(12, floatingTag: 14, resolver: { measured = $0 as? [String: Any] }, rejecter: fail)
    observer.getClippingGeometry(12, floatingTag: 14, element: "reference", ancestors: false,
      resolver: { XCTAssertEqual(($0 as? [String: Any])?["includesAncestors"] as? Bool, false) }, rejecter: fail)
    afterQueue()
    XCTAssertEqual(Set(try XCTUnwrap(measured).keys), ["origin", "reference", "floating", "isRTL"])
    scroll.contentOffset.x = 20
    afterQueue()
    let partial = try XCTUnwrap(events(observer).last?["geometry"] as? [String: Any])
    XCTAssertNil(partial["floatingClipping"])
    let clipping = try XCTUnwrap(partial["referenceClipping"] as? [String: Any])
    XCTAssertEqual(Set(clipping.keys), ["viewport", "layoutViewport", "ancestors", "includesAncestors"])
    XCTAssertEqual(clipping["ancestors"] as? [[String: CGFloat]], [])
    XCTAssertEqual(clipping["includesAncestors"] as? Bool, false)

    observer.getClippingGeometry(12, floatingTag: 14, element: "reference", ancestors: true,
      resolver: { XCTAssertEqual((($0 as? [String: Any])?["ancestors"] as? [Any])?.count, 1) }, rejecter: fail)
    afterQueue()
    scroll.contentOffset.x = 25
    afterQueue()
    let full = try XCTUnwrap(events(observer).last?["geometry"] as? [String: Any])
    XCTAssertEqual((full["referenceClipping"] as? [String: Any])?["includesAncestors"] as? Bool, true)
    observer.unbindGroup("scroll")
    afterQueue()
    scroll.contentOffset.x = 30
    afterQueue()
    XCTAssertEqual(events(observer).count, 3)
  }

  func testStandaloneReadDoesNotSeedFutureObservation() throws {
    let (observer, window, scroll, _, _) = fixture()
    defer { observer.invalidate(); withExtendedLifetime(window) {} }
    observer.measure(12, floatingTag: 14, resolver: { XCTAssertNotNil($0) }, rejecter: fail)
    observer.bindAncestorScroll("scroll", referenceTag: 12, floatingTag: 14)
    afterQueue()
    scroll.contentOffset.x += 10
    afterQueue()
    XCTAssertEqual(events(observer).count, 1)
    XCTAssertNil(events(observer).last?["geometry"])
  }

  func testOnlyTheLastUnbindClearsDemandForTheHostPair() throws {
    let (observer, window, _, _, floating) = fixture()
    defer { observer.invalidate(); withExtendedLifetime(window) {} }
    observer.bindElementResize("old", referenceTag: 12, floatingTag: 14, targets: [14])
    observer.bindLayoutShift("old", referenceTag: 12, floatingTag: 14)
    observer.bindElementResize("shared", referenceTag: 12, floatingTag: 14, targets: [14])
    observer.getClippingGeometry(12, floatingTag: 14, element: "floating", ancestors: true,
      resolver: { _ in }, rejecter: fail)
    observer.unbindGroup("old")
    afterQueue()
    floating.frame.size.width += 20
    afterQueue()
    XCTAssertEqual(events(observer).compactMap { $0["id"] as? String }, ["shared"])
    let shared = try XCTUnwrap(events(observer).last?["geometry"] as? [String: Any])
    XCTAssertNotNil(shared["floatingClipping"])

    observer.unbindGroup("shared")
    observer.bindElementResize("new", referenceTag: 12, floatingTag: 14, targets: [14])
    observer.measure(12, floatingTag: 14, resolver: { _ in }, rejecter: fail)
    afterQueue()
    observer.emittedEvents.removeAllObjects()
    floating.frame.size.width += 20
    afterQueue()
    XCTAssertEqual(events(observer).compactMap { $0["id"] as? String }, ["new"])
    let fresh = try XCTUnwrap(events(observer).last?["geometry"] as? [String: Any])
    XCTAssertNil(fresh["floatingClipping"])
  }

  func testResizeTargetsAndReferenceMovementUseIndependentSignals() {
    let (observer, _, scroll, reference, floating) = fixture()
    defer { observer.invalidate() }
    observer.bindLayoutShift("move", referenceTag: 12, floatingTag: 14)
    observer.bindAncestorResize("ancestor", referenceTag: 12, floatingTag: 14)
    observer.bindElementResize("element", referenceTag: 12, floatingTag: 14, targets: [14])
    afterQueue()
    reference.center.x += 20
    afterQueue()
    XCTAssertEqual(events(observer).last?["id"] as? String, "move")
    observer.emittedEvents.removeAllObjects()
    floating.frame.size.width += 20
    afterQueue()
    XCTAssertEqual(events(observer).compactMap { $0["id"] as? String }, ["element"])
    observer.emittedEvents.removeAllObjects()
    scroll.frame.size.height -= 20
    afterQueue()
    XCTAssertEqual(events(observer).compactMap { $0["id"] as? String }, ["ancestor"])
  }

  func testLayoutShiftDetectsClippingWithAnUnchangedReferenceRect() {
    let (observer, window, scroll, reference, _) = fixture()
    let clipper = UIView(frame: CGRect(x: 10, y: 20, width: 300, height: 300))
    clipper.clipsToBounds = true
    window.addSubview(clipper)
    clipper.addSubview(reference)
    scroll.removeFromSuperview()
    defer { observer.invalidate() }
    observer.bindAncestorScroll("scroll", referenceTag: 12, floatingTag: 14)
    observer.bindAncestorResize("ancestor", referenceTag: 12, floatingTag: 14)
    observer.bindElementResize("element", referenceTag: 12, floatingTag: 14, targets: [12, 14])
    observer.bindLayoutShift("move", referenceTag: 12, floatingTag: 14)
    afterQueue()
    let initial = reference.convert(reference.bounds, to: window)

    clipper.center.y += 90
    reference.center.y -= 90
    XCTAssertEqual(reference.convert(reference.bounds, to: window), initial)
    afterQueue()
    XCTAssertEqual(events(observer).compactMap { $0["id"] as? String }, ["move"])

    clipper.center.y += 10
    reference.center.y -= 10
    afterQueue()
    XCTAssertEqual(events(observer).count, 1)
  }

  func testElementResizeDeliversFinalFloatingSizeAfterReferenceSuppression() throws {
    let (observer, _, _, reference, floating) = fixture()
    defer { observer.invalidate() }
    observer.bindElementResize("element", referenceTag: 12, floatingTag: 14, targets: [12, 14])
    observer.measure(12, floatingTag: 14, resolver: { _ in }, rejecter: fail)
    afterQueue()

    func widths() -> [CGFloat] {
      events(observer).compactMap {
        let geometry = $0["geometry"] as? [String: Any]
        return (geometry?["floating"] as? [String: CGFloat])?["width"]
      }
    }
    reference.bounds.size.width += 10
    let recovered = expectation(description: "resize suppression ended after first delivery")
    DispatchQueue.main.async {
      XCTAssertEqual(widths(), [80])
      floating.bounds.size.width = 120
      observer.perform(NSSelectorFromString("frameLoop"))
      recovered.fulfill()
    }
    wait(for: [recovered], timeout: 2)
    afterQueue()
    XCTAssertEqual(widths(), [80, 120])
    observer.perform(NSSelectorFromString("frameLoop"))
    afterQueue()
    XCTAssertEqual(widths(), [80, 120])
  }

  func testSharedClipDeliversOncePerGroupAndKeepsTheLayoutBaseline() throws {
    let (observer, window, scroll, reference, _) = fixture()
    defer { observer.invalidate(); withExtendedLifetime(window) {} }
    observer.bindAncestorResize("both", referenceTag: 12, floatingTag: 14)
    observer.bindLayoutShift("both", referenceTag: 12, floatingTag: 14)
    observer.bindLayoutShift("layout-only", referenceTag: 12, floatingTag: 14)
    observer.measure(12, floatingTag: 14, resolver: { XCTAssertNotNil($0) }, rejecter: fail)
    observer.getClippingGeometry(12, floatingTag: 14, element: "reference", ancestors: true,
      resolver: { XCTAssertNotNil($0) }, rejecter: fail)
    afterQueue()
    XCTAssertTrue(events(observer).isEmpty)

    for (index, width) in [CGFloat(30), 35].enumerated() {
      scroll.layer.borderWidth = width
      afterQueue()
      let received = Array(events(observer).dropFirst(index * 2))
      XCTAssertEqual(received.compactMap { $0["id"] as? String }.sorted(), ["both", "layout-only"])
      let geometry = try received.map { try XCTUnwrap($0["geometry"] as? NSDictionary) }
      XCTAssertEqual(geometry.first, geometry.last)
    }
    reference.layer.transform = CATransform3DIdentity
    afterQueue()
    XCTAssertEqual(events(observer).count, 4)
    scroll.layer.position.x += 20
    afterQueue()
    XCTAssertEqual(events(observer).count, 6)
  }

  func testFabricPaddingMaskIsSampledAndReplacementNotifiesObservers() throws {
    let (observer, window, scroll, reference, _) = fixture()
    let clipper = UIView(frame: scroll.frame)
    clipper.clipsToBounds = true
    window.addSubview(clipper)
    clipper.addSubview(reference)
    scroll.removeFromSuperview()
    defer { observer.invalidate(); withExtendedLifetime(window) {} }
    func mask() -> CAShapeLayer {
      let layer = CAShapeLayer()
      layer.path = UIBezierPath(rect: CGRect(x: 25, y: 35, width: 200, height: 225)).cgPath
      return layer
    }
    clipper.layer.mask = mask()
    XCTAssertEqual(clipper.layer.borderWidth, 0)
    observer.bindAncestorResize("resize", referenceTag: 12, floatingTag: 14)
    observer.bindLayoutShift("move", referenceTag: 12, floatingTag: 14)
    observer.measure(12, floatingTag: 14, resolver: { XCTAssertNotNil($0) }, rejecter: fail)
    var reported: [String: CGFloat]?
    observer.getClippingGeometry(12, floatingTag: 14, element: "reference", ancestors: true,
      resolver: { value in
        let clip = value as? [String: Any]
        reported = (clip?["ancestors"] as? [[String: CGFloat]])?.first
      }, rejecter: fail)
    afterQueue()
    XCTAssertEqual(reported, ["x": 35, "y": 55, "width": 200, "height": 225])
    let realRect = clipper.convert(try XCTUnwrap((clipper.layer.mask as? CAShapeLayer)?.path).boundingBoxOfPath, to: window)
    XCTAssertEqual(realRect, CGRect(x: 35, y: 55, width: 200, height: 225))
    // Fabric clears and recreates the mask even when only a color changes.
    clipper.layer.mask = nil
    clipper.layer.mask = mask()
    afterQueue()
    XCTAssertTrue(events(observer).isEmpty)
    observer.emittedEvents.removeAllObjects()

    let replacement = CAShapeLayer()
    replacement.path = UIBezierPath(rect: CGRect(x: 55, y: 75, width: 100, height: 100)).cgPath
    // A mask is not a sublayer. These coordinates still move its shape by (-20, -30).
    replacement.bounds = CGRect(x: 40, y: 40, width: 200, height: 200)
    replacement.position = CGPoint(x: 120, y: 110)
    clipper.layer.mask = replacement
    afterQueue()
    let received = events(observer)
    XCTAssertEqual(received.compactMap { $0["id"] as? String }.sorted(), ["move", "resize"])
    for event in received {
      let geometry = try XCTUnwrap(event["geometry"] as? [String: Any])
      let clip = try XCTUnwrap(geometry["referenceClipping"] as? [String: Any])
      let ancestors = try XCTUnwrap(clip["ancestors"] as? [[String: CGFloat]])
      XCTAssertEqual(ancestors.first, ["x": 45, "y": 65, "width": 100, "height": 100])
    }
    clipper.layer.mask = nil
    afterQueue()
    let removal = Array(events(observer).dropFirst(2))
    XCTAssertEqual(removal.compactMap { $0["id"] as? String }.sorted(), ["move", "resize"])
    observer.unbindGroup("move")
    observer.unbindGroup("resize")
    clipper.layer.mask = mask()
    afterQueue()
    XCTAssertEqual(events(observer).count, 4)
  }

  func testClippingBorderChangeEmitsAncestorResize() throws {
    let (observer, _, scroll, _, _) = fixture()
    defer { observer.invalidate() }
    observer.bindAncestorResize("clip", referenceTag: 12, floatingTag: 14)
    observer.getClippingGeometry(12, floatingTag: 14, element: "reference", ancestors: true,
      resolver: { _ in }, rejecter: fail)
    afterQueue()
    XCTAssertTrue(events(observer).isEmpty)

    scroll.layer.borderWidth = 4
    afterQueue()
    XCTAssertEqual(events(observer).compactMap { $0["id"] as? String }, ["clip"])
    let snapshot = try XCTUnwrap(events(observer).last?["geometry"] as? [String: Any])
    let clipping = try XCTUnwrap(snapshot["referenceClipping"] as? [String: Any])
    let ancestors = try XCTUnwrap(clipping["ancestors"] as? [[String: CGFloat]])
    XCTAssertEqual(ancestors.first, ["x": 14, "y": 24, "width": 292, "height": 292])
  }

  func testLayoutShiftTracksTransformsWithoutFramePolling() throws {
    let (observer, window, scroll, reference, floating) = fixture()
    defer { observer.invalidate() }
    var initial: [String: CGFloat]?
    observer.bindLayoutShift("move", referenceTag: 12, floatingTag: 14)
    observer.measure(12, floatingTag: 14, resolver: {
      initial = ($0 as? [String: Any])?["reference"] as? [String: CGFloat]
    }, rejecter: fail)
    afterQueue()
    let initialX = try XCTUnwrap(initial?["x"])

    reference.transform = CGAffineTransform(translationX: 40, y: 0)
    XCTAssertEqual(FloatingGeometry.getBoundingClientRect(for: reference, in: window, usePresentation: false).minX,
      initialX + 40, accuracy: 0.01)
    afterQueue()
    XCTAssertEqual(events(observer).count, 1)
    let first = events(observer).last?["geometry"] as? [String: Any]
    XCTAssertEqual((first?["reference"] as? [String: CGFloat])?["x"], initialX + 40)

    scroll.layer.transform = CATransform3DMakeTranslation(20, 0, 0)
    afterQueue()
    XCTAssertEqual(events(observer).count, 2)
    let second = events(observer).last?["geometry"] as? [String: Any]
    XCTAssertEqual((second?["reference"] as? [String: CGFloat])?["x"], initialX + 60)

    floating.transform = CGAffineTransform(translationX: 60, y: 0)
    afterQueue()
    XCTAssertEqual(events(observer).count, 2)

    observer.unbindGroup("move")
    afterQueue()
    reference.transform = .identity
    afterQueue()
    XCTAssertEqual(events(observer).count, 2)
  }

  func testLayoutShiftTracksFloatingPositioningOriginWithoutReferenceMovement() throws {
    let (observer, window, _, _, floating) = fixture()
    defer { observer.invalidate() }
    let container = UIView(frame: CGRect(x: 60, y: 90, width: 200, height: 200))
    window.addSubview(container)
    container.addSubview(floating)
    var initial: [String: Any]?
    observer.bindLayoutShift("move", referenceTag: 12, floatingTag: 14)
    observer.measure(12, floatingTag: 14, resolver: { initial = $0 as? [String: Any] }, rejecter: fail)
    afterQueue()
    XCTAssertTrue(events(observer).isEmpty)

    container.center.x += 25
    afterQueue()

    XCTAssertEqual(events(observer).compactMap { $0["id"] as? String }, ["move"])
    let snapshot = try XCTUnwrap(events(observer).last?["geometry"] as? [String: Any])
    XCTAssertEqual(snapshot["reference"] as? [String: CGFloat], initial?["reference"] as? [String: CGFloat])
    let origin = try XCTUnwrap(snapshot["origin"] as? [String: CGFloat])
    let initialX = try XCTUnwrap((initial?["origin"] as? [String: CGFloat])?["x"])
    XCTAssertEqual(try XCTUnwrap(origin["x"]), initialX + 25, accuracy: 0.01)

    floating.transform = CGAffineTransform(translationX: 12, y: 8)
    afterQueue()
    XCTAssertEqual(events(observer).count, 1)
  }

  func testLayoutShiftTracksFloatingOriginWithoutAReferenceHost() throws {
    let (observer, window, _, _, floating) = fixture()
    defer { observer.invalidate() }
    let container = UIView(frame: CGRect(x: 60, y: 90, width: 200, height: 200))
    window.addSubview(container)
    container.addSubview(floating)
    observer.bindLayoutShift("virtual", referenceTag: 0, floatingTag: 14)
    observer.measure(0, floatingTag: 14, resolver: { _ in }, rejecter: fail)
    afterQueue()
    container.center.x += 25
    afterQueue()
    XCTAssertEqual(events(observer).compactMap { $0["id"] as? String }, ["virtual"])
    let snapshot = try XCTUnwrap(events(observer).last?["geometry"] as? [String: Any])
    XCTAssertEqual((snapshot["origin"] as? [String: CGFloat])?["x"], 85)
  }

  func testAnimatedLayoutSettlesWithoutFrameTracking() throws {
    let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 400, height: 800))
    let vc = UIViewController()
    window.rootViewController = vc
    window.makeKeyAndVisible()
    let reference = UIView(frame: CGRect(x: 20, y: 60, width: 40, height: 20))
    let floating = UIView(frame: CGRect(x: 0, y: 0, width: 80, height: 30))
    reference.tag = 12
    floating.tag = 14
    vc.view.addSubview(reference)
    vc.view.addSubview(floating)
    let observer = RNPortsFloatingUIObserver()
    defer { observer.invalidate() }
    observer.viewRegistry_DEPRECATED?.setView(reference, forReactTag: 12)
    observer.viewRegistry_DEPRECATED?.setView(floating, forReactTag: 14)
    let attached = expectation(description: "views committed")
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { attached.fulfill() }
    wait(for: [attached], timeout: 2)
    observer.bindLayoutShift("move", referenceTag: 12, floatingTag: 14)
    observer.measure(12, floatingTag: 14, resolver: { _ in }, rejecter: fail)
    afterQueue()
    CATransaction.begin()
    let animation = CABasicAnimation(keyPath: "position")
    animation.fromValue = NSValue(cgPoint: reference.layer.position)
    animation.toValue = NSValue(cgPoint: CGPoint(x: 140, y: 70))
    animation.duration = 0.8
    reference.layer.add(animation, forKey: "position")
    reference.layer.position.x = 140
    CATransaction.commit()
    let settled = expectation(description: "animation settled")
    DispatchQueue.main.asyncAfter(deadline: .now() + 1.0) { settled.fulfill() }
    wait(for: [settled], timeout: 2)
    let last = (events(observer).last?["geometry"] as? [String: Any])?["reference"] as? [String: CGFloat]
    XCTAssertEqual(last?["x"], 120)
  }

  func testDetachedHostEmitsBeforeReattachment() {
    let (observer, window, _, _, floating) = fixture()
    defer { observer.invalidate() }
    observer.bindLayoutShift("move", referenceTag: 12, floatingTag: 14)
    observer.measure(12, floatingTag: 14, resolver: { _ in }, rejecter: fail)
    afterQueue()

    floating.removeFromSuperview()
    afterQueue()
    XCTAssertEqual(events(observer).count, 1)
    XCTAssertEqual(events(observer).last?["detached"] as? Bool, true)
    XCTAssertNil(events(observer).last?["geometry"])

    window.addSubview(floating)
    let recovered = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in
      self.events(observer).last?["geometry"] != nil
    }, object: nil)
    wait(for: [recovered], timeout: 2)
    XCTAssertEqual(events(observer).count, 2)
  }

  func testAnimationFrameMeasuresPresentationGeometryWithAndWithoutSnapshot() throws {
    let (observer, window, _, reference, floating) = fixture()
    defer { observer.invalidate() }
    let initialX = FloatingGeometry.getBoundingClientRect(for: reference, in: window, usePresentation: false).minX
    observer.bindAnimationFrame("frame", referenceTag: 12, floatingTag: 14)
    afterQueue()

    let animation = CABasicAnimation(keyPath: "position.x")
    animation.fromValue = reference.layer.position.x
    animation.toValue = reference.layer.position.x + 120
    animation.duration = 8
    reference.layer.position.x += 120
    reference.layer.add(animation, forKey: "move")

    let firstFrame = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in
      self.events(observer).contains { $0["id"] as? String == "frame" }
    }, object: nil)
    wait(for: [firstFrame], timeout: 3)
    XCTAssertNil(events(observer).first?["geometry"])

    func assertPresentationX(_ sampledX: CGFloat) {
      let liveRect = FloatingGeometry.getBoundingClientRect(for: reference, in: window, usePresentation: true)
      XCTAssertEqual(sampledX, liveRect.minX, accuracy: 3)
      XCTAssertGreaterThan(sampledX, initialX)
      XCTAssertLessThan(sampledX, initialX + 80)
    }

    let measured = expectation(description: "fallback measure")
    observer.measure(12, floatingTag: 14, resolver: { value in
      let rect = (value as? [String: Any])?["reference"] as? [String: CGFloat]
      if let x = rect?["x"] { assertPresentationX(x) } else { XCTFail("Missing measured rect") }
      measured.fulfill()
    }, rejecter: fail)
    wait(for: [measured], timeout: 2)

    let snapshotFrame = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in
      self.events(observer).last?["geometry"] != nil
    }, object: nil)
    wait(for: [snapshotFrame], timeout: 2)
    let snapshot = try XCTUnwrap(events(observer).last?["geometry"] as? [String: Any])
    let rect = try XCTUnwrap(snapshot["reference"] as? [String: CGFloat])
    assertPresentationX(try XCTUnwrap(rect["x"]))
    withExtendedLifetime(floating) {}
  }

  func testPresentationSamplesUseTheVisibleFloatingLayoutOriginDuringAnimation() throws {
    let (observer, window, scroll, reference, floating) = fixture()
    defer { observer.invalidate() }
    let parent = UIView(frame: CGRect(x: 30, y: 100, width: 200, height: 200))
    window.addSubview(parent)
    parent.addSubview(floating)
    parent.transform = CGAffineTransform(scaleX: 0.75, y: 0.5)
    floating.transform = CGAffineTransform(translationX: 16, y: 12)
    observer.bindAncestorScroll("scroll", referenceTag: 12, floatingTag: 14)
    observer.measure(12, floatingTag: 14, resolver: { _ in }, rejecter: fail)
    afterQueue()

    func animate(_ layer: CALayer, keyPath: String, from: CGFloat, to: CGFloat) {
      let animation = CAKeyframeAnimation(keyPath: keyPath)
      // Hold the intermediate value while XCTest waits for the frame event.
      let intermediate = from + (to - from) / 6
      animation.values = [from, intermediate, intermediate, to]
      animation.keyTimes = [0, 0.002, 0.9, 1]
      animation.duration = 60
      layer.add(animation, forKey: keyPath)
    }

    func waitForPresentationCommit() {
      let ready = expectation(description: "presentation layers committed")
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { ready.fulfill() }
      wait(for: [ready], timeout: 2)
    }

    func assertOrigin(_ sample: [String: Any]?, matches visible: CGRect) throws {
      let origin = try XCTUnwrap(sample?["origin"] as? [String: CGFloat])
      // Remove the positioning translation from the visible rect in window points.
      XCTAssertEqual(try XCTUnwrap(origin["x"]), visible.minX - 16 * 0.75, accuracy: 2)
      XCTAssertEqual(try XCTUnwrap(origin["y"]), visible.minY - 12 * 0.5, accuracy: 2)
      XCTAssertEqual(origin["scaleX"], 0.75)
      XCTAssertEqual(origin["scaleY"], 0.5)
    }

    let fromX = floating.layer.position.x
    floating.layer.position.x += 120
    animate(floating.layer, keyPath: "position.x", from: fromX, to: floating.layer.position.x)
    waitForPresentationCommit()

    scroll.contentOffset.x = 10
    afterQueue()
    let model = FloatingGeometry.getBoundingClientRect(for: floating, in: window, usePresentation: false)
    let visible = FloatingGeometry.getBoundingClientRect(for: floating, in: window, usePresentation: true)
    XCTAssertGreaterThan(model.minX - visible.minX, 60)
    XCTAssertEqual(events(observer).map { $0["id"] as? String }, ["scroll"])
    try assertOrigin(events(observer).last?["geometry"] as? [String: Any], matches: visible)

    var measured: [String: Any]?
    observer.measure(12, floatingTag: 14, resolver: { measured = $0 as? [String: Any] }, rejecter: fail)
    afterQueue()
    try assertOrigin(measured, matches: visible)

    observer.bindAnimationFrame("frame", referenceTag: 12, floatingTag: 14)
    afterQueue()
    let fromY = parent.layer.position.y
    parent.layer.position.y += 120
    animate(parent.layer, keyPath: "position.y", from: fromY, to: parent.layer.position.y)
    waitForPresentationCommit()
    XCTAssertFalse(events(observer).contains { $0["id"] as? String == "frame" })
    reference.center.x += 15
    let frame = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in
      self.events(observer).contains { $0["id"] as? String == "frame" }
    }, object: nil)
    wait(for: [frame], timeout: 2)
    let frameSample = events(observer).last { $0["id"] as? String == "frame" }?["geometry"] as? [String: Any]
    let visibleFrame = FloatingGeometry.getBoundingClientRect(for: floating, in: window, usePresentation: true)
    let modelFrame = FloatingGeometry.getBoundingClientRect(for: floating, in: window, usePresentation: false)
    XCTAssertGreaterThan(modelFrame.minY - visibleFrame.minY, 80)
    try assertOrigin(frameSample, matches: visibleFrame)

    floating.layer.removeAllAnimations()
    parent.layer.removeAllAnimations()
    observer.measure(12, floatingTag: 14, resolver: { measured = $0 as? [String: Any] }, rejecter: fail)
    afterQueue()
    try assertOrigin(measured, matches: modelFrame)
  }

  func testScrollRebindingDuringFloatingAnimationUsesNewParent() throws {
    let (observer, window, scroll, _, floating) = fixture()
    defer { observer.invalidate() }
    let oldParent = UIView(frame: CGRect(x: 20, y: 60, width: 200, height: 200))
    let newParent = UIView(frame: CGRect(x: 200, y: 120, width: 200, height: 200))
    window.addSubview(oldParent)
    window.addSubview(newParent)
    oldParent.addSubview(floating)
    observer.bindAncestorScroll("auto", referenceTag: 12, floatingTag: 14)
    observer.bindLayoutShift("auto", referenceTag: 12, floatingTag: 14)
    observer.measure(12, floatingTag: 14, resolver: { _ in }, rejecter: fail)
    afterQueue()

    let animation = CABasicAnimation(keyPath: "position.x")
    animation.fromValue = floating.layer.position.x
    animation.toValue = floating.layer.position.x + 120
    animation.duration = 60
    floating.layer.add(animation, forKey: "position.x")
    let ready = expectation(description: "old layer tree committed")
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { ready.fulfill() }
    wait(for: [ready], timeout: 2)
    XCTAssertNotNil(floating.layer.presentation()?.superlayer)
    observer.emittedEvents.removeAllObjects()

    scroll.contentOffset.x += 10
    newParent.addSubview(floating)
    afterQueue()

    XCTAssertEqual(events(observer).count, 1)
    let sample = try XCTUnwrap(events(observer).last?["geometry"] as? [String: Any])
    let origin = try XCTUnwrap(sample["origin"] as? [String: CGFloat])
    XCTAssertEqual(try XCTUnwrap(origin["x"]), 200, accuracy: 2)
    XCTAssertEqual(try XCTUnwrap(origin["y"]), 120, accuracy: 2)
  }

  func testAnimationFrameSnapshotReadsKeyboardGuideInsteadOfNotificationEndFrame() throws {
    let (observer, window, _, reference, _) = fixture()
    defer { observer.invalidate() }
    observer.bindAncestorResize("resize", referenceTag: 12, floatingTag: 14)
    observer.bindAnimationFrame("frame", referenceTag: 12, floatingTag: 14)
    observer.getClippingGeometry(12, floatingTag: 14, element: "floating", ancestors: false,
      resolver: { _ in }, rejecter: fail)
    afterQueue()

    let keyboard = window.convert(CGRect(x: 0, y: 500, width: 400, height: 300),
                                  to: window.screen.coordinateSpace)
    NotificationCenter.default.post(name: UIResponder.keyboardWillChangeFrameNotification, object: nil,
      userInfo: [UIResponder.keyboardFrameEndUserInfoKey: NSValue(cgRect: keyboard)])
    var directViewport: [String: CGFloat]?
    observer.getClippingGeometry(12, floatingTag: 14, element: "floating", ancestors: false,
      resolver: { directViewport = ($0 as? [String: Any])?["viewport"] as? [String: CGFloat] }, rejecter: fail)
    afterQueue()
    let guideViewport = FloatingGeometry.rectMap(FloatingGeometry().getViewportRect(in: window, useKeyboardLayoutGuide: true))
    XCTAssertNotEqual(directViewport, guideViewport)

    reference.center.x += 25
    let frameDelivered = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in
      self.events(observer).contains { $0["id"] as? String == "frame" }
    }, object: nil)
    wait(for: [frameDelivered], timeout: 2)
    let event = try XCTUnwrap(events(observer).last { $0["id"] as? String == "frame" })
    let snapshot = try XCTUnwrap(event["geometry"] as? [String: Any])
    let clipping = try XCTUnwrap(snapshot["floatingClipping"] as? [String: Any])
    XCTAssertEqual(clipping["viewport"] as? [String: CGFloat], guideViewport)
    let resize = try XCTUnwrap(events(observer).last { $0["id"] as? String == "resize" })
    let resizeSnapshot = try XCTUnwrap(resize["geometry"] as? [String: Any])
    let resizeClipping = try XCTUnwrap(resizeSnapshot["floatingClipping"] as? [String: Any])
    XCTAssertEqual(resizeClipping["viewport"] as? [String: CGFloat], directViewport)
  }

  func testOneUnbindRemovesEverySourceInTheGroup() {
    let (observer, _, _, reference, floating) = fixture()
    defer { observer.invalidate() }
    observer.bindLayoutShift("first", referenceTag: 12, floatingTag: 14)
    observer.bindElementResize("first", referenceTag: 12, floatingTag: 14, targets: [14])
    observer.bindLayoutShift("second", referenceTag: 12, floatingTag: 14)
    afterQueue()

    reference.center.x += 20
    afterQueue()
    XCTAssertEqual(events(observer).compactMap { $0["id"] as? String }.sorted(), ["first", "second"])
    observer.emittedEvents.removeAllObjects()
    floating.frame.size.width += 20
    afterQueue()
    XCTAssertEqual(events(observer).compactMap { $0["id"] as? String }, ["first"])

    observer.emittedEvents.removeAllObjects()
    observer.unbindGroup("first")
    floating.frame.size.width += 20
    reference.center.x += 20
    afterQueue()
    XCTAssertEqual(events(observer).compactMap { $0["id"] as? String }, ["second"])
  }

  func testLayoutShiftDetectsBoundsResizeAtFixedLayerPosition() {
    let (observer, window, _, reference, floating) = fixture()
    defer { observer.invalidate() }
    observer.bindLayoutShift("move", referenceTag: 12, floatingTag: 14)
    afterQueue()

    let position = reference.layer.position
    let origin = reference.bounds.origin
    let minX = reference.convert(reference.bounds, to: window).minX
    reference.bounds.size.width += 20
    XCTAssertEqual(reference.layer.position, position)
    XCTAssertEqual(reference.bounds.origin, origin)
    XCTAssertEqual(reference.convert(reference.bounds, to: window).minX, minX - 10, accuracy: 0.001)
    afterQueue()
    XCTAssertEqual(events(observer).compactMap { $0["id"] as? String }, ["move"])

    observer.emittedEvents.removeAllObjects()
    floating.frame.size.width += 20
    afterQueue()
    XCTAssertTrue(events(observer).isEmpty)
  }

  func testLayoutShiftTracksScrollingWithOrWithoutAncestorScroll() {
    let (observer, window, scroll, reference, _) = fixture()
    defer { observer.invalidate() }
    observer.bindLayoutShift("move", referenceTag: 12, floatingTag: 14)
    afterQueue()
    let initial = reference.convert(reference.bounds, to: window).minX
    scroll.contentOffset.x += 10
    afterQueue()
    XCTAssertEqual(reference.convert(reference.bounds, to: window).minX, initial - 10)
    XCTAssertEqual(events(observer).compactMap { $0["id"] as? String }, ["move"])

    observer.emittedEvents.removeAllObjects()
    observer.bindAncestorScroll("scroll", referenceTag: 12, floatingTag: 14)
    afterQueue()
    scroll.contentOffset.x += 10
    afterQueue()
    XCTAssertEqual(events(observer).compactMap { $0["id"] as? String }.sorted(), ["move", "scroll"])

    observer.emittedEvents.removeAllObjects()
    observer.unbindGroup("move")
    observer.unbindGroup("scroll")
    scroll.contentOffset.x += 10
    afterQueue()
    XCTAssertTrue(events(observer).isEmpty)
  }

  func testKeyboardComparesViewportOncePerWindow() {
    let window = SafeAreaWindow(frame: CGRect(x: 0, y: 0, width: 400, height: 800))
    let (observer, _, _, _, _) = fixture(window: window)
    let otherWindow = SafeAreaWindow(frame: CGRect(x: 0, y: 0, width: 320, height: 400))
    let (_, _, _, otherReference, otherFloating) = fixture(window: otherWindow)
    defer { observer.invalidate() }
    observer.viewRegistry_DEPRECATED?.setView(otherReference, forReactTag: 22)
    observer.viewRegistry_DEPRECATED?.setView(otherFloating, forReactTag: 24)
    observer.bindAncestorResize("group", referenceTag: 12, floatingTag: 14)
    observer.bindLayoutShift("group", referenceTag: 12, floatingTag: 14)
    observer.bindAncestorResize("independent", referenceTag: 12, floatingTag: 14)
    observer.bindAncestorResize("other-window", referenceTag: 22, floatingTag: 24)
    observer.bindLayoutShift("other-window", referenceTag: 22, floatingTag: 24)
    afterQueue()

    var reads = 0
    var otherReads = 0
    window.onReadInsets = { reads += 1 }
    otherWindow.onReadInsets = { otherReads += 1 }
    let keyboard = window.convert(CGRect(x: 0, y: 500, width: 400, height: 300),
                                  to: window.screen.coordinateSpace)
    NotificationCenter.default.post(name: UIResponder.keyboardWillChangeFrameNotification, object: window.screen,
      userInfo: [UIResponder.keyboardFrameEndUserInfoKey: NSValue(cgRect: keyboard)])
    XCTAssertEqual(reads, 2)
    XCTAssertEqual(otherReads, 2)
    window.onReadInsets = nil
    otherWindow.onReadInsets = nil
    afterQueue()
    XCTAssertEqual(events(observer).compactMap { $0["id"] as? String }.sorted(), ["group", "independent"])
  }

  func testLayoutViewportKeepsSafeAreaWhenKeyboardAppears() throws {
    let window = SafeAreaWindow(frame: CGRect(x: 0, y: 0, width: 400, height: 800))
    window.insets = UIEdgeInsets(top: 30, left: 0, bottom: 20, right: 0)
    let (_, _, _, reference, _) = fixture(window: window)
    var platform = FloatingGeometry()
    let keyboard = window.convert(CGRect(x: 0, y: 500, width: 400, height: 300),
                                  to: window.screen.coordinateSpace)
    platform.updateKeyboard(Notification(name: UIResponder.keyboardWillChangeFrameNotification,
      userInfo: [UIResponder.keyboardFrameEndUserInfoKey: NSValue(cgRect: keyboard)]))

    let clipping = platform.getClippingGeometry(for: reference, in: window, usePresentation: false,
      useKeyboardLayoutGuide: false, includeAncestors: false)
    XCTAssertEqual(clipping["viewport"] as? [String: CGFloat], ["x": 0, "y": 30, "width": 400, "height": 470])
    XCTAssertEqual(clipping["layoutViewport"] as? [String: CGFloat], ["x": 0, "y": 30, "width": 400, "height": 750])
  }

  func testSafeAreaChangesReachOnlyViewportSubscriptionsInThatWindow() throws {
    let window = SafeAreaWindow(frame: CGRect(x: 0, y: 0, width: 400, height: 800))
    let (observer, _, _, _, _) = fixture(window: window)
    let (_, otherWindow, _, otherReference, otherFloating) = fixture()
    defer { observer.invalidate(); withExtendedLifetime(otherWindow) {} }
    observer.viewRegistry_DEPRECATED?.setView(otherReference, forReactTag: 22)
    observer.viewRegistry_DEPRECATED?.setView(otherFloating, forReactTag: 24)
    let originalSubviews = window.subviews
    observer.bindAncestorResize("group", referenceTag: 12, floatingTag: 14)
    observer.bindLayoutShift("group", referenceTag: 12, floatingTag: 14)
    observer.bindElementResize("element", referenceTag: 12, floatingTag: 14, targets: [12, 14])
    observer.bindAncestorResize("other-window", referenceTag: 22, floatingTag: 24)
    observer.getClippingGeometry(12, floatingTag: 14, element: "floating", ancestors: false,
      resolver: { _ in }, rejecter: fail)
    afterQueue()

    // Simulate UIKit delivering its safe-area callback to the full-window subview.
    // Overriding the window's getter controls the measured insets without changing bounds.
    window.insets.top = 30
    let viewportViews = window.subviews.filter { !originalSubviews.contains($0) }
    for view in viewportViews {
      view.safeAreaInsetsDidChange()
      view.safeAreaInsetsDidChange()
    }
    afterQueue()
    let updates = events(observer)
    XCTAssertEqual(updates.compactMap { $0["id"] as? String }, ["group"])
    for update in updates {
      let geometry = try XCTUnwrap(update["geometry"] as? [String: Any])
      let clipping = try XCTUnwrap(geometry["floatingClipping"] as? [String: Any])
      XCTAssertEqual((clipping["viewport"] as? [String: CGFloat])?["height"], 770)
    }
    XCTAssertEqual(viewportViews.count, 1)

    observer.unbindGroup("group")
    afterQueue()
    XCTAssertEqual(window.subviews, originalSubviews)
    XCTAssertTrue(viewportViews.allSatisfy { $0.superview == nil })
  }

  func testViewportResizeCoalescesWithinTheGroup() {
    let (observer, window, _, _, _) = fixture()
    defer { observer.invalidate() }
    observer.bindAncestorResize("group", referenceTag: 12, floatingTag: 14)
    observer.bindLayoutShift("group", referenceTag: 12, floatingTag: 14)
    afterQueue()

    window.bounds.size.width -= 20
    afterQueue()
    XCTAssertEqual(events(observer).compactMap { $0["id"] as? String }, ["group"])
  }

  func testWindowAndElementResizeShareOneSnapshotPerGroup() throws {
    let (observer, window, _, reference, floating) = fixture()
    defer { observer.invalidate() }
    for id in ["first", "second"] {
      observer.bindAncestorResize(id, referenceTag: 12, floatingTag: 14)
      observer.bindLayoutShift(id, referenceTag: 12, floatingTag: 14)
      observer.bindElementResize(id, referenceTag: 12, floatingTag: 14, targets: [12, 14])
    }
    observer.measure(12, floatingTag: 14, resolver: { _ in }, rejecter: fail)
    afterQueue()
    observer.emittedEvents.removeAllObjects()

    window.bounds.size.width += 40
    floating.bounds.size.width += 20
    afterQueue()
    let updates = events(observer)
    XCTAssertEqual(updates.compactMap { $0["id"] as? String }.sorted(), ["first", "second"])
    for update in updates {
      let geometry = try XCTUnwrap(update["geometry"] as? [String: Any])
      XCTAssertEqual((geometry["floating"] as? [String: CGFloat])?["width"], 100)
    }

    observer.emittedEvents.removeAllObjects()
    reference.bounds.size.width += 10
    afterQueue()
    XCTAssertTrue(events(observer).contains { $0["id"] as? String == "first" })
  }

  func testWindowAndElementResizeNotifyOncePerGroupWithoutGeometryDemand() {
    let (observer, window, _, _, floating) = fixture()
    defer { observer.invalidate() }
    observer.bindAncestorResize("both", referenceTag: 12, floatingTag: 14)
    observer.bindElementResize("both", referenceTag: 12, floatingTag: 14, targets: [14])
    observer.bindElementResize("independent", referenceTag: 12, floatingTag: 14, targets: [14])
    afterQueue()
    XCTAssertTrue(events(observer).isEmpty)

    window.bounds.size.width += 40
    floating.bounds.size.width += 20
    afterQueue()
    XCTAssertEqual(events(observer).compactMap { $0["id"] as? String }.sorted(), ["both", "independent"])
    XCTAssertTrue(events(observer).allSatisfy { $0["geometry"] == nil })

    observer.emittedEvents.removeAllObjects()
    floating.bounds.size.width += 20
    afterQueue()
    XCTAssertEqual(events(observer).compactMap { $0["id"] as? String }.sorted(), ["both", "independent"])
  }

  func testViewportResizeKeepsOtherGroupsAndTheLayoutBaseline() {
    let (observer, window, scroll, reference, _) = fixture()
    defer { observer.invalidate() }
    observer.bindAncestorResize("both", referenceTag: 12, floatingTag: 14)
    observer.bindLayoutShift("both", referenceTag: 12, floatingTag: 14)
    observer.bindAncestorScroll("both", referenceTag: 12, floatingTag: 14)
    observer.bindLayoutShift("move", referenceTag: 12, floatingTag: 14)
    afterQueue()

    window.bounds.size.width -= 20
    scroll.contentOffset.x += 10
    reference.center.x += 10
    afterQueue()
    XCTAssertEqual(events(observer).compactMap { $0["id"] as? String }.sorted(), ["both", "both", "move"])

    observer.emittedEvents.removeAllObjects()
    reference.center.x += 10
    reference.center.x -= 10
    afterQueue()
    XCTAssertTrue(events(observer).isEmpty)
  }

  func testLayoutShiftKeepsViewportResizeWhenAnAncestorAlsoMoves() {
    let (observer, window, scroll, _, _) = fixture()
    defer { observer.invalidate() }
    observer.bindLayoutShift("move", referenceTag: 12, floatingTag: 14)
    afterQueue()

    window.bounds.size.width -= 20
    // Move the ancestor and move it back before event sampling.
    let center = scroll.center
    scroll.center.x += 10
    scroll.center = center
    afterQueue()

    XCTAssertEqual(events(observer).compactMap { $0["id"] as? String }, ["move"])
  }

  func testHiddenWindowDetachesAndResumesOnlyItsOwnObservation() {
    let (observer, window, scroll, _, _) = fixture()
    let (_, otherWindow, otherScroll, otherReference, otherFloating) = fixture()
    defer { observer.invalidate() }
    observer.viewRegistry_DEPRECATED?.setView(otherReference, forReactTag: 16)
    observer.viewRegistry_DEPRECATED?.setView(otherFloating, forReactTag: 18)
    observer.bindAncestorScroll("scroll", referenceTag: 12, floatingTag: 14)
    observer.bindAncestorScroll("other", referenceTag: 16, floatingTag: 18)
    XCTAssertTrue(otherWindow === otherReference.window)
    observer.measure(12, floatingTag: 18, resolver: { _ in XCTFail("Cross-window measurement succeeded") },
      rejecter: { code, _, _ in XCTAssertEqual(code, "E_VIEW_NOT_FOUND") })
    afterQueue()

    window.isHidden = true
    afterQueue()
    XCTAssertEqual(events(observer).compactMap { $0["id"] as? String }, ["scroll"])
    XCTAssertEqual(events(observer).first?["detached"] as? Bool, true)

    otherScroll.contentOffset.x = 10
    afterQueue()
    XCTAssertEqual(events(observer).last?["id"] as? String, "other")

    window.isHidden = false
    afterQueue()
    XCTAssertEqual(events(observer).last?["id"] as? String, "scroll")
    XCTAssertNil(events(observer).last?["detached"])
    let restoredCount = events(observer).count
    scroll.contentOffset.x = 10
    afterQueue()
    XCTAssertEqual(events(observer).count, restoredCount + 1)
    XCTAssertEqual(events(observer).last?["id"] as? String, "scroll")
  }

  func testScrollBindsWhenItsWindowBecomesVisible() {
    let (observer, window, scroll, _, _) = fixture()
    defer { observer.invalidate() }
    window.isHidden = true
    observer.bindAncestorScroll("scroll", referenceTag: 12, floatingTag: 14)
    afterQueue()
    let elapsed = expectation(description: "initial attach retry elapsed")
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) { elapsed.fulfill() }
    wait(for: [elapsed], timeout: 2)
    XCTAssertTrue(events(observer).isEmpty)

    window.isHidden = false
    NotificationCenter.default.post(name: UIWindow.didBecomeVisibleNotification, object: window)
    afterQueue()
    observer.emittedEvents.removeAllObjects()
    scroll.contentOffset.x = 15
    afterQueue()
    XCTAssertEqual(events(observer).compactMap { $0["id"] as? String }, ["scroll"])
  }

  func testGroupedSignalsReportDetachmentOncePerGroup() {
    let (observer, window, _, _, floating) = fixture()
    defer { observer.invalidate() }
    observer.bindAncestorScroll("default", referenceTag: 12, floatingTag: 14)
    observer.bindAncestorResize("default", referenceTag: 12, floatingTag: 14)
    observer.bindElementResize("default", referenceTag: 12, floatingTag: 14, targets: [12, 14])
    observer.bindLayoutShift("default", referenceTag: 12, floatingTag: 14)
    observer.bindAnimationFrame("default", referenceTag: 12, floatingTag: 14)
    observer.bindLayoutShift("independent", referenceTag: 12, floatingTag: 14)
    observer.measure(12, floatingTag: 14, resolver: { XCTAssertNotNil($0) }, rejecter: fail)
    afterQueue()

    for hideWindow in [false, true] {
      observer.emittedEvents.removeAllObjects()
      if hideWindow { window.isHidden = true }
      else {
        floating.removeFromSuperview()
        observer.perform(NSSelectorFromString("frameLoop"))
      }
      afterQueue()
      XCTAssertEqual(events(observer).compactMap { $0["id"] as? String }.sorted(), ["default", "independent"])
      XCTAssertTrue(events(observer).allSatisfy { $0["detached"] as? Bool == true && $0["geometry"] == nil })

      if hideWindow { window.isHidden = false }
      else { window.addSubview(floating) }
      observer.perform(NSSelectorFromString("frameLoop"))
      afterQueue()
      let recovered = events(observer).filter { $0["detached"] == nil }
      XCTAssertEqual(recovered.compactMap { $0["id"] as? String }.sorted(), ["default", "independent"])
      XCTAssertTrue(recovered.allSatisfy { $0["geometry"] != nil })
    }
  }

  func testGroupedSignalsNotifyOnceWhenWindowBecomesVisible() {
    let (observer, window, _, _, _) = fixture()
    defer { observer.invalidate() }
    window.isHidden = true
    observer.bindAncestorScroll("default", referenceTag: 12, floatingTag: 14)
    observer.bindAncestorResize("default", referenceTag: 12, floatingTag: 14)
    observer.bindElementResize("default", referenceTag: 12, floatingTag: 14, targets: [12, 14])
    observer.bindLayoutShift("default", referenceTag: 12, floatingTag: 14)
    observer.bindLayoutShift("independent", referenceTag: 12, floatingTag: 14)
    afterQueue()

    window.isHidden = false
    afterQueue()
    XCTAssertEqual(events(observer).compactMap { $0["id"] as? String }.sorted(), ["default", "independent"])
  }

  func testGroupedSignalsNotifyOnceWhenHostAppearsDuringFrameRetry() {
    let (observer, _, _, _, floating) = fixture()
    defer { observer.invalidate() }
    observer.viewRegistry_DEPRECATED?.setView(nil, forReactTag: 14)
    observer.bindAncestorScroll("default", referenceTag: 12, floatingTag: 14)
    observer.bindAncestorResize("default", referenceTag: 12, floatingTag: 14)
    observer.bindElementResize("default", referenceTag: 12, floatingTag: 14, targets: [12, 14])
    observer.bindLayoutShift("default", referenceTag: 12, floatingTag: 14)
    afterQueue()
    XCTAssertTrue(events(observer).isEmpty)

    observer.viewRegistry_DEPRECATED?.setView(floating, forReactTag: 14)
    let recovered = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in
      !self.events(observer).isEmpty
    }, object: nil)
    wait(for: [recovered], timeout: 2)
    XCTAssertEqual(events(observer).compactMap { $0["id"] as? String }, ["default"])
  }

  func testLateHostInVisibleWindowRecoversOnlyActiveSubscriptions() {
    let (observer, _, _, _, floating) = fixture()
    defer { observer.invalidate() }
    observer.viewRegistry_DEPRECATED?.setView(nil, forReactTag: 14)
    observer.bindElementResize("late", referenceTag: 12, floatingTag: 14, targets: [14])
    observer.bindAncestorScroll("late", referenceTag: 12, floatingTag: 14)
    observer.bindElementResize("cancelled", referenceTag: 12, floatingTag: 14, targets: [14])
    observer.unbindGroup("cancelled")
    let elapsed = expectation(description: "initial attach retry elapsed")
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) { elapsed.fulfill() }
    wait(for: [elapsed], timeout: 2)
    XCTAssertTrue(events(observer).isEmpty)

    observer.viewRegistry_DEPRECATED?.setView(floating, forReactTag: 14)
    let recovered = expectation(description: "late host recovered")
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { recovered.fulfill() }
    wait(for: [recovered], timeout: 2)
    XCTAssertEqual(events(observer).compactMap { $0["id"] as? String }, ["late"])
    observer.emittedEvents.removeAllObjects()
    floating.bounds.size.width += 20
    afterQueue()
    XCTAssertEqual(events(observer).compactMap { $0["id"] as? String }, ["late"])
  }

  func testEmptyResizeTargetsRecoverAttachmentWithoutTrackingSize() {
    let (observer, window, _, _, floating) = fixture()
    defer { observer.invalidate() }
    floating.removeFromSuperview()
    observer.bindElementResize("attachment", referenceTag: 0, floatingTag: 14, targets: [])
    afterQueue()
    XCTAssertTrue(events(observer).isEmpty)

    window.addSubview(floating)
    let recovered = expectation(description: "floating host attached")
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { recovered.fulfill() }
    wait(for: [recovered], timeout: 2)
    XCTAssertEqual(events(observer).compactMap { $0["id"] as? String }, ["attachment"])
    XCTAssertNil(events(observer).last?["detached"])

    floating.bounds.size.width += 10
    afterQueue()
    XCTAssertEqual(events(observer).count, 1)
    floating.removeFromSuperview()
    afterQueue()
    XCTAssertEqual(events(observer).count, 2)
    XCTAssertEqual(events(observer).last?["detached"] as? Bool, true)

    observer.unbindGroup("attachment")
    afterQueue()
    window.addSubview(floating)
    let unbound = expectation(description: "no retry after unbind")
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { unbound.fulfill() }
    wait(for: [unbound], timeout: 2)
    XCTAssertEqual(events(observer).count, 2)
  }

  func testOneShotDimensionsAndVirtualWindowReference() {
    let (observer, _, _, reference, _) = fixture()
    defer { observer.invalidate() }
    reference.transform = CGAffineTransform(scaleX: 2, y: 2)
    observer.getDimensions(12, floatingTag: 14, element: "reference", resolver: {
      XCTAssertEqual(($0 as? [String: CGFloat])?["width"], 40)
    }, rejecter: fail)
    observer.measure(0, floatingTag: 14, resolver: {
      let data = $0 as? [String: Any]
      XCTAssertEqual((data?["reference"] as? [String: CGFloat])?["width"], 400)
    }, rejecter: fail)
    afterQueue()
    XCTAssertTrue(events(observer).isEmpty)
  }

  func testAuxiliaryHostDimensionsUseLayoutSizeAndRejectMissingHosts() {
    let (observer, window, _, _, floating) = fixture()
    defer { observer.invalidate() }
    let arrow = UIView(frame: CGRect(x: 0, y: 0, width: 0, height: 8))
    floating.addSubview(arrow)
    observer.viewRegistry_DEPRECATED?.setView(arrow, forReactTag: 16)
    arrow.transform = CGAffineTransform(scaleX: 1, y: 2)
    let measured = expectation(description: "auxiliary dimensions")
    observer.getElementDimensions(16, resolver: {
      XCTAssertEqual($0 as? [String: CGFloat], ["width": 0, "height": 8])
      measured.fulfill()
    }, rejecter: fail)
    wait(for: [measured], timeout: 2)

    arrow.removeFromSuperview()
    for tag in [16, 18] {
      let missing = expectation(description: "missing host \(tag)")
      observer.getElementDimensions(NSNumber(value: tag), resolver: { _ in XCTFail("Unexpected resolution") },
        rejecter: { code, _, _ in
          XCTAssertEqual(code, "E_VIEW_NOT_FOUND")
          missing.fulfill()
        })
      wait(for: [missing], timeout: 2)
    }
    XCTAssertFalse(window.isHidden)
    XCTAssertTrue(events(observer).isEmpty)
  }

  func testLooksUpDeeplyNestedHostsWithOneTraversal() {
    let (observer, window, _, reference, _) = fixture()
    defer { observer.invalidate() }
    var container: UIView = window
    for _ in 0..<45 {
      let child = UIView(frame: container.bounds)
      container.addSubview(child)
      container = child
    }
    container.addSubview(reference)
    observer.measure(12, floatingTag: 14, resolver: { XCTAssertNotNil($0) }, rejecter: fail)
    afterQueue()
  }

  func testEmitterListenerLifecycleRunsOnTheSameThreadAsEvents() {
    let observer = RNPortsFloatingUIObserver()
    let finished = expectation(description: "emitter lifecycle drained")
    let name = "RNPortsFloatingUIGeometry"
    let backgroundCalls = expectation(description: "module calls returned")
    DispatchQueue.global().async {
      observer.addListener(name)
      observer.removeListeners(1)
      DispatchQueue.main.async { backgroundCalls.fulfill() }
    }
    wait(for: [backgroundCalls], timeout: 2)
    DispatchQueue.global().async {
      observer.invalidate()
      observer.addListener(name)
      DispatchQueue.main.async { finished.fulfill() }
    }
    wait(for: [finished], timeout: 2)
    XCTAssertEqual(observer.emitterLifecycleOnMainThread as? [Bool], [true, true, true])
  }

  func testInvalidationDropsQueuedEventsAndRejectsReads() {
    let (observer, _, scroll, _, _) = fixture()
    observer.bindAncestorScroll("scroll", referenceTag: 12, floatingTag: 14)
    afterQueue()
    scroll.contentOffset.x = 20
    observer.invalidate()
    observer.measure(12, floatingTag: 14, resolver: { _ in XCTFail("Unexpected resolution") },
      rejecter: { code, _, _ in XCTAssertEqual(code, "E_INVALIDATED") })
    afterQueue()
    XCTAssertTrue(events(observer).isEmpty)
  }

  func testInvalidationDuringGeometrySamplingDropsTheEvent() {
    let window = SafeAreaWindow(frame: CGRect(x: 0, y: 0, width: 400, height: 800))
    let (observer, _, scroll, _, _) = fixture(window: window)
    observer.bindAncestorScroll("scroll", referenceTag: 12, floatingTag: 14)
    observer.getClippingGeometry(12, floatingTag: 14, element: "reference", ancestors: false,
      resolver: { XCTAssertNotNil($0) }, rejecter: fail)
    afterQueue()

    var sampled = false
    window.onReadInsets = {
      window.onReadInsets = nil
      sampled = true
      // Finish marking the module invalid before the main queue can run cleanup.
      let invalidated = DispatchSemaphore(value: 0)
      DispatchQueue.global().async {
        observer.invalidate()
        invalidated.signal()
      }
      XCTAssertEqual(invalidated.wait(timeout: .now() + 2), .success)
    }
    scroll.contentOffset.x = 20
    afterQueue()
    afterQueue()
    XCTAssertTrue(sampled)
    XCTAssertTrue(events(observer).isEmpty)
  }

  func testGroupedSignalsRebindOnceWhenBothHostsMoveInOneTurn() {
    let (observer, window, _, reference, floating) = fixture()
    defer { observer.invalidate() }
    let newParent = UIView(frame: window.bounds)
    window.addSubview(newParent)
    observer.bindAncestorScroll("move", referenceTag: 12, floatingTag: 14)
    observer.bindAncestorResize("move", referenceTag: 12, floatingTag: 14)
    observer.bindElementResize("move", referenceTag: 12, floatingTag: 14, targets: [12, 14])
    observer.bindLayoutShift("move", referenceTag: 12, floatingTag: 14)
    afterQueue()
    newParent.addSubview(reference)
    newParent.addSubview(floating)
    afterQueue()
    XCTAssertEqual(events(observer).count, 1)
    observer.emittedEvents.removeAllObjects()
    newParent.center.x += 20
    afterQueue()
    XCTAssertEqual(events(observer).compactMap { $0["id"] as? String }, ["move"])

    observer.emittedEvents.removeAllObjects()
    observer.unbindGroup("move")
    window.addSubview(floating)
    afterQueue()
    XCTAssertTrue(events(observer).isEmpty)
  }

  func testMeasureUsesRegisteredHostWhenNativeSiblingHasSameTag() throws {
    let (observer, window, _, reference, _) = fixture()
    defer { observer.invalidate() }
    let unrelated = UIView(frame: CGRect(x: 270, y: 20, width: 15, height: 15))
    unrelated.tag = reference.tag
    window.insertSubview(unrelated, at: 0)
    var measured: [String: Any]?
    observer.measure(12, floatingTag: 14, resolver: { measured = $0 as? [String: Any] }, rejecter: fail)
    afterQueue()
    let rect = try XCTUnwrap(try XCTUnwrap(measured)["reference"] as? [String: CGFloat])
    XCTAssertEqual(rect["x"], reference.convert(reference.bounds, to: window).minX)
  }

  func testSameGroupScrollOnlyPublishesOnce() {
    let (observer, window, scroll, reference, _) = fixture()
    defer { observer.invalidate() }
    observer.bindAncestorScroll("same", referenceTag: 12, floatingTag: 14)
    observer.bindLayoutShift("same", referenceTag: 12, floatingTag: 14)
    observer.measure(12, floatingTag: 14, resolver: { _ in }, rejecter: fail)
    afterQueue()
    scroll.contentOffset.x += 10
    afterQueue()
    XCTAssertEqual(events(observer).compactMap { $0["id"] as? String }, ["same"])

    observer.emittedEvents.removeAllObjects()
    reference.center.x += 10
    reference.center.x -= 10
    afterQueue()
    XCTAssertTrue(events(observer).isEmpty, "The scroll batch should update the layout baseline")

    scroll.contentOffset.x += 10
    window.bounds.size.width -= 20
    afterQueue()
    XCTAssertEqual(events(observer).compactMap { $0["id"] as? String }, ["same", "same"])
  }

  func testScrollAndRebindSampleTheVisibleReferenceOnce() throws {
    let (observer, window, scroll, reference, floating) = fixture()
    defer { observer.invalidate() }
    let newParent = UIView(frame: CGRect(x: 15, y: 25, width: 300, height: 300))
    window.addSubview(newParent)
    observer.bindAncestorScroll("auto", referenceTag: 12, floatingTag: 14)
    observer.bindLayoutShift("auto", referenceTag: 12, floatingTag: 14)
    observer.measure(12, floatingTag: 14, resolver: { _ in }, rejecter: fail)
    afterQueue()

    let animation = CABasicAnimation(keyPath: "position.x")
    animation.fromValue = reference.layer.position.x
    animation.toValue = reference.layer.position.x + 120
    animation.duration = 60
    reference.layer.position.x += 120
    reference.layer.add(animation, forKey: "move")
    let ready = expectation(description: "presentation layer sampled")
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { ready.fulfill() }
    wait(for: [ready], timeout: 2)
    observer.emittedEvents.removeAllObjects()

    scroll.contentOffset.x += 10
    newParent.addSubview(floating)
    afterQueue()

    let live = FloatingGeometry.getBoundingClientRect(for: reference, in: window, usePresentation: true)
    let model = FloatingGeometry.getBoundingClientRect(for: reference, in: window, usePresentation: false)
    XCTAssertGreaterThan(abs(model.minX - live.minX), 80)
    XCTAssertEqual(events(observer).count, 1)
    let sample = try XCTUnwrap(events(observer).last?["geometry"] as? [String: Any])
    let rect = try XCTUnwrap(sample["reference"] as? [String: CGFloat])
    let origin = try XCTUnwrap(sample["origin"] as? [String: CGFloat])
    XCTAssertEqual(try XCTUnwrap(rect["x"]), live.minX, accuracy: 2)
    XCTAssertEqual(origin["x"], 15)
    XCTAssertEqual(origin["y"], 25)

    observer.emittedEvents.removeAllObjects()
    window.addSubview(floating)
    afterQueue()
    XCTAssertEqual(events(observer).count, 1)
    let rebindSample = try XCTUnwrap(events(observer).last?["geometry"] as? [String: Any])
    let rebindRect = try XCTUnwrap(rebindSample["reference"] as? [String: CGFloat])
    XCTAssertEqual(rebindRect["x"], model.minX)
  }

  func testScrollSamplesVisibleAnimation() throws {
    let (observer, window, scroll, reference, _) = fixture(
      window: SafeAreaWindow(frame: CGRect(x: 0, y: 0, width: 400, height: 800)))
    defer { observer.invalidate() }
    observer.bindAncestorScroll("scroll", referenceTag: 12, floatingTag: 14)
    observer.bindAncestorResize("resize", referenceTag: 12, floatingTag: 14)
    observer.measure(12, floatingTag: 14, resolver: { _ in }, rejecter: fail)
    afterQueue()
    var notifiedViewport: [String: CGFloat]?
    let keyboard = window.convert(CGRect(x: 0, y: 500, width: 400, height: 300),
                                  to: window.screen.coordinateSpace)
    NotificationCenter.default.post(name: UIResponder.keyboardWillChangeFrameNotification, object: nil,
      userInfo: [UIResponder.keyboardFrameEndUserInfoKey: NSValue(cgRect: keyboard)])
    observer.getClippingGeometry(12, floatingTag: 14, element: "reference", ancestors: true,
      resolver: { notifiedViewport = ($0 as? [String: Any])?["viewport"] as? [String: CGFloat] }, rejecter: fail)
    afterQueue()
    let animation = CABasicAnimation(keyPath: "position.x")
    animation.fromValue = reference.layer.position.x
    animation.toValue = reference.layer.position.x + 120
    animation.duration = 60
    reference.layer.position.x += 120
    reference.layer.add(animation, forKey: "move")
    let ready = expectation(description: "presentation layer sampled")
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { ready.fulfill() }
    wait(for: [ready], timeout: 2)
    scroll.contentOffset.x += 10
    afterQueue()
    let live = FloatingGeometry.getBoundingClientRect(for: reference, in: window, usePresentation: true)
    let model = FloatingGeometry.getBoundingClientRect(for: reference, in: window, usePresentation: false)
    XCTAssertGreaterThan(abs(model.minX - live.minX), 80)
    let event = try XCTUnwrap(events(observer).last { $0["id"] as? String == "scroll" })
    let sample = try XCTUnwrap(event["geometry"] as? [String: Any])
    let rect = try XCTUnwrap(sample["reference"] as? [String: CGFloat])
    XCTAssertEqual(try XCTUnwrap(rect["x"]), live.minX, accuracy: 2)
    let clipping = try XCTUnwrap(sample["referenceClipping"] as? [String: Any])
    XCTAssertEqual(try XCTUnwrap(notifiedViewport)["height"], 500)
    XCTAssertEqual(clipping["viewport"] as? [String: CGFloat], notifiedViewport)
  }
}
