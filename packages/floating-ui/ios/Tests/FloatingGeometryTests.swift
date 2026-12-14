import XCTest
import UIKit
@testable import RNPortsFloatingUIGeometry

final class FloatingGeometryTests: XCTestCase {
  func testClippingAncestorUsesInnerBorderEdgesBeforeWindowConversion() throws {
    let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 400, height: 400))
    let parent = UIView(frame: CGRect(x: 20, y: 30, width: 200, height: 100))
    let child = UIView(frame: CGRect(x: 10, y: 10, width: 30, height: 20))
    parent.clipsToBounds = true
    parent.layer.borderWidth = 4
    window.addSubview(parent)
    parent.addSubview(child)

    func sample() throws -> [String: CGFloat] {
      let geometry = FloatingGeometry().getClippingGeometry(for: child, in: window,
        usePresentation: false, useKeyboardLayoutGuide: false)
      let ancestors = try XCTUnwrap(geometry["ancestors"] as? [[String: CGFloat]])
      XCTAssertEqual(ancestors.count, 1)
      return try XCTUnwrap(ancestors.first)
    }

    XCTAssertEqual(try sample(), ["x": 24, "y": 34, "width": 192, "height": 92])
    parent.transform = CGAffineTransform(scaleX: 2, y: 1.5)
    XCTAssertEqual(try sample(), ["x": -72, "y": 11, "width": 384, "height": 138])
  }

  func testKeyboardNotificationClipsAvailableRect() {
    let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 402, height: 874))
    var geometry = FloatingGeometry()
    geometry.updateKeyboard(Notification(
      name: UIResponder.keyboardWillChangeFrameNotification,
      userInfo: [UIResponder.keyboardFrameEndUserInfoKey:
        NSValue(cgRect: CGRect(x: 0, y: 545, width: 402, height: 329))]
    ))

    let available = geometry.getViewportRect(in: window)

    XCTAssertEqual(available.maxY, 545, accuracy: 0.01)
  }

  func testScaledReferenceKeepsItsLayoutDimensions() throws {
    let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 400, height: 400))
    let reference = UIView(frame: CGRect(x: 100, y: 100, width: 40, height: 20))
    let floating = UIView(frame: CGRect(x: 0, y: 0, width: 80, height: 30))
    window.addSubview(reference)
    window.addSubview(floating)
    reference.transform = CGAffineTransform(scaleX: 2, y: 2)

    let sample = try XCTUnwrap(FloatingGeometry().getElementRects(reference: reference, floating: floating, in: window,
      usePresentation: false))
    let dimensions = FloatingGeometry.getDimensions(reference)
    let rect = try XCTUnwrap(sample["reference"] as? [String: CGFloat])
    XCTAssertEqual(dimensions, ["width": 40, "height": 20])
    XCTAssertEqual(rect["width"], 80)
    XCTAssertEqual(rect["height"], 40)
  }

  func testOriginIncludesCommittedLayoutPositionButNotTransformTranslation() {
    let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 402, height: 874))
    let host = UIView(frame: CGRect(x: 17, y: 137, width: 350, height: 600))
    let floating = UIView(frame: CGRect(x: 32, y: 280, width: 160, height: 110))
    window.addSubview(host)
    host.addSubview(floating)
    floating.transform = CGAffineTransform(translationX: 10, y: 20)

    let origin = FloatingGeometry.getOffsetParent(for: floating, in: window)!.origin

    XCTAssertEqual(origin.x, 49, accuracy: 0.01)
    XCTAssertEqual(origin.y, 417, accuracy: 0.01)
  }

  func testKeyboardHideRestoresSafeAreaAndLaterShowClipsAgain() {
    let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 402, height: 874))
    var geometry = FloatingGeometry()
    let safeBottom = geometry.getViewportRect(in: window).maxY
    let frame = NSValue(cgRect: CGRect(x: 0, y: 545, width: 402, height: 329))
    geometry.updateKeyboard(Notification(name: UIResponder.keyboardDidChangeFrameNotification,
      userInfo: [UIResponder.keyboardFrameEndUserInfoKey: frame]))
    XCTAssertEqual(geometry.getViewportRect(in: window).maxY, 545, accuracy: 0.01)

    geometry.updateKeyboard(Notification(name: UIResponder.keyboardWillHideNotification))
    XCTAssertEqual(geometry.getViewportRect(in: window).maxY, safeBottom, accuracy: 0.01)
    geometry.updateKeyboard(Notification(name: UIResponder.keyboardDidShowNotification,
      userInfo: [UIResponder.keyboardFrameEndUserInfoKey: frame]))
    XCTAssertEqual(geometry.getViewportRect(in: window).maxY, 545, accuracy: 0.01)
    geometry.updateKeyboard(Notification(name: UIResponder.keyboardDidHideNotification))
    XCTAssertEqual(geometry.getViewportRect(in: window).maxY, safeBottom, accuracy: 0.01)
  }

  func testFrameModeUsesKeyboardLayoutGuideInsteadOfNotificationCache() {
    let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 402, height: 874))
    var geometry = FloatingGeometry()
    let guideRect = geometry.getViewportRect(in: window, useKeyboardLayoutGuide: true)
    geometry.updateKeyboard(Notification(name: UIResponder.keyboardDidShowNotification,
      userInfo: [UIResponder.keyboardFrameEndUserInfoKey:
        NSValue(cgRect: CGRect(x: 0, y: 545, width: 402, height: 329))]))

    XCTAssertEqual(geometry.getViewportRect(in: window, useKeyboardLayoutGuide: true), guideRect)
    XCTAssertNotEqual(geometry.getViewportRect(in: window), guideRect)
  }

  func testInvalidAndUnrelatedNotificationsPreserveLastKeyboardFrame() {
    let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 402, height: 874))
    var geometry = FloatingGeometry()
    geometry.updateKeyboard(Notification(name: UIResponder.keyboardWillChangeFrameNotification,
      userInfo: [UIResponder.keyboardFrameEndUserInfoKey:
        NSValue(cgRect: CGRect(x: 0, y: 545, width: 402, height: 329))]))
    geometry.updateKeyboard(Notification(name: UIResponder.keyboardWillChangeFrameNotification))
    geometry.updateKeyboard(Notification(name: Notification.Name("unrelated")))

    XCTAssertEqual(geometry.getViewportRect(in: window).maxY, 545, accuracy: 0.01)
  }

  func testOnlyBottomDockedFullWidthKeyboardClips() {
    let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 402, height: 874))
    let safeBottom = FloatingGeometry().getViewportRect(in: window).maxY
    let frames = [
      CGRect(x: 0, y: 900, width: 402, height: 300),
      CGRect(x: 0, y: 545, width: 402, height: 100),
      CGRect(x: 20, y: 545, width: 382, height: 329),
      CGRect(x: 0, y: 545, width: 200, height: 329),
    ]
    for frame in frames {
      var geometry = FloatingGeometry()
      geometry.updateKeyboard(Notification(name: UIResponder.keyboardWillChangeFrameNotification,
        userInfo: [UIResponder.keyboardFrameEndUserInfoKey: NSValue(cgRect: frame)]))
      XCTAssertEqual(geometry.getViewportRect(in: window).maxY, safeBottom, accuracy: 0.01)
    }
  }

  func testUnattachedFloatingHasNoWindowOrigin() {
    let floating = UIView(frame: CGRect(x: 20, y: 30, width: 100, height: 40))
    let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 402, height: 874))

    XCTAssertNil(FloatingGeometry.getOffsetParent(for: floating, in: window))
  }

  func testOriginTracksCommittedLayoutOffset() {
    let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 402, height: 874))
    let floating = UIView(frame: CGRect(x: 0, y: 137, width: 160, height: 110))
    window.addSubview(floating)
    XCTAssertEqual(FloatingGeometry.getOffsetParent(for: floating, in: window)!.origin.y, 137, accuracy: 0.01)

    floating.frame.origin.y = 417
    XCTAssertEqual(FloatingGeometry.getOffsetParent(for: floating, in: window)!.origin.y, 417, accuracy: 0.01)
  }

  func testOriginDoesNotMoveWhenFloatingTranslatesInsideScaledParent() {
    let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 402, height: 874))
    let parent = UIView(frame: CGRect(x: 20, y: 100, width: 200, height: 200))
    let floating = UIView(frame: CGRect(x: 0, y: 0, width: 60, height: 40))
    window.addSubview(parent)
    parent.addSubview(floating)
    parent.transform = CGAffineTransform(scaleX: 0.8, y: 0.5)
    let baseline = FloatingGeometry.getOffsetParent(for: floating, in: window)!.origin
    floating.transform = CGAffineTransform(translationX: 100, y: 50)
    let translated = FloatingGeometry.getOffsetParent(for: floating, in: window)!
    XCTAssertEqual(translated.origin.x, baseline.x, accuracy: 0.01)
    XCTAssertEqual(translated.origin.y, baseline.y, accuracy: 0.01)
    XCTAssertEqual(translated.scaleX, 0.8, accuracy: 0.001)
    XCTAssertEqual(translated.scaleY, 0.5, accuracy: 0.001)
  }
}
