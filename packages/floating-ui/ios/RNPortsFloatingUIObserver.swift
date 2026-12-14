import UIKit
import React

private struct HostTags: Hashable {
  let reference: Int
  let floating: Int
}

private struct Hosts {
  let reference: UIView?
  let floating: UIView?
  let window: UIWindow
}

private enum Signal: CaseIterable {
  case ancestorScroll, ancestorResize, elementResize, layoutShift, animationFrame
}

private struct PendingUpdate {
  var viewportResize = false
  var rebind = false
  var hasOrdinarySignal = false
  var previousMaskClips: [ObjectIdentifier: (layer: CALayer, rect: CGRect)] = [:]

  var needsDelivery: Bool {
    rebind || hasOrdinarySignal || previousMaskClips.values.contains { layer, rect in
      FloatingGeometry.innerClippingRect(of: layer, mask: layer.mask) != rect
    }
  }
}

private struct ObservationKey: Hashable {
  let id: String
  let signal: Signal
}

private struct ResizeDelivery: Hashable {
  let id: String
  let tags: HostTags
  let usePresentation: Bool
}

// Demand belongs to live subscriptions and is only reusable for the same host objects.
private final class GeometryDemand {
  weak var reference: UIView?
  weak var floating: UIView?
  var elementRects = false
  var floatingDimensions = false
  var referenceDimensions = false
  var clipping: [String: Bool] = [:]

  init(_ hosts: Hosts) {
    reference = hosts.reference
    floating = hosts.floating
  }
}

private final class ObservedPair {
  var count = 0
  var demand: GeometryDemand?
}

// Ancestor resize also needs to refresh clipping when only the safe area
// changes. A full-window view receives UIKit's safe-area callback.
// @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/autoUpdate.ts#L189-L192
private final class SafeAreaObserverView: UIView {
  private var previousInsets: UIEdgeInsets
  private let onChange: (UIWindow) -> Void

  init(window: UIWindow, onChange: @escaping (UIWindow) -> Void) {
    previousInsets = window.safeAreaInsets
    self.onChange = onChange
    super.init(frame: window.bounds)
    autoresizingMask = [.flexibleWidth, .flexibleHeight]
    isUserInteractionEnabled = false
    isAccessibilityElement = false
  }

  required init?(coder: NSCoder) { return nil }

  override func safeAreaInsetsDidChange() {
    super.safeAreaInsetsDidChange()
    guard let window else { return }
    let insets = window.safeAreaInsets
    guard insets != previousInsets else { return }
    previousInsets = insets
    onChange(window)
  }
}

private final class Observation {
  let id: String
  let tags: HostTags
  let signal: Signal
  var key: ObservationKey { ObservationKey(id: id, signal: signal) }
  let resizeTargets: Set<Int>
  var listeners: [NSKeyValueObservation] = []
  weak var floating: UIView?
  weak var window: UIWindow?
  var tracksViewport: Bool { signal == .ancestorResize || signal == .layoutShift }
  var previousReference: CGRect?
  var previousVisibleReference: CGRect?
  var lastDeliveredFloatingSize: CGSize?
  var previousPositioningSpace: FloatingGeometry.PositioningSpace?
  var ignoreFloatingResize = false
  var retryUntil = CACurrentMediaTime() + 0.5

  init(_ id: String, _ tags: HostTags, _ signal: Signal, _ resizeTargets: Set<Int>) {
    self.id = id
    self.tags = tags
    self.signal = signal
    self.resizeTargets = resizeTargets
  }
}

@objc(RNPortsFloatingUIObserver)
final class RNPortsFloatingUIObserver: RCTEventEmitter {
  private typealias Recoveries = [String: (observation: Observation, hosts: Hosts, usePresentation: Bool)]

  private var observations: [ObservationKey: Observation] = [:]
  private var observedPairs: [HostTags: ObservedPair] = [:]
  private var displayLink: CADisplayLink?
  private var attachmentTimer: Timer?
  private var notifications: [NSObjectProtocol] = []
  private var safeAreaViews: [ObjectIdentifier: SafeAreaObserverView] = [:]
  private var geometry = FloatingGeometry()
  private var pending: [ObservationKey: PendingUpdate] = [:]
  private var drainScheduled = false
  private let lifetimeLock = NSLock()
  private var _invalidated = false

  private var invalidated: Bool {
    lifetimeLock.lock()
    defer { lifetimeLock.unlock() }
    return _invalidated
  }

  override static func requiresMainQueueSetup() -> Bool { true }
  override func supportedEvents() -> [String]! { ["RNPortsFloatingUIGeometry"] }

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/autoUpdate.ts#L181-L192 */
  @objc func bindAncestorScroll(_ id: String, referenceTag: NSNumber, floatingTag: NSNumber) {
    bind(id, referenceTag, floatingTag, .ancestorScroll)
  }

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/autoUpdate.ts#L189-L192 */
  @objc func bindAncestorResize(_ id: String, referenceTag: NSNumber, floatingTag: NSNumber) {
    bind(id, referenceTag, floatingTag, .ancestorResize)
  }

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/autoUpdate.ts#L194-L197 */
  @objc func bindLayoutShift(_ id: String, referenceTag: NSNumber, floatingTag: NSNumber) {
    bind(id, referenceTag, floatingTag, .layoutShift)
  }

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/autoUpdate.ts#L201-L228 */
  @objc func bindElementResize(_ id: String, referenceTag: NSNumber, floatingTag: NSNumber, targets: [NSNumber]) {
    bind(id, referenceTag, floatingTag, .elementResize, Set(targets.map(\.intValue)))
  }

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/autoUpdate.ts#L230-L246 */
  @objc func bindAnimationFrame(_ id: String, referenceTag: NSNumber, floatingTag: NSNumber) {
    bind(id, referenceTag, floatingTag, .animationFrame)
  }

  private func bind(_ id: String, _ reference: NSNumber, _ floating: NSNumber, _ signal: Signal,
                    _ targets: Set<Int> = []) {
    DispatchQueue.main.async {
      guard !self.invalidated else { return }
      let observation = Observation(id, self.tags(reference, floating), signal, targets)
      self.pending.removeValue(forKey: observation.key)
      let previous = self.observations.updateValue(observation, forKey: observation.key)
      if previous?.tags != observation.tags {
        if let previous { self.releasePair(previous.tags) }
        let pair = self.observedPairs[observation.tags] ?? ObservedPair()
        self.observedPairs[observation.tags] = pair
        pair.count += 1
      }
      if let hosts = self.findHosts(observation.tags) {
        self.attach(observation, to: hosts)
      } else if observation.tracksViewport {
        self.syncSafeAreaViews()
      }
      self.syncSources()
    }
  }

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/autoUpdate.ts#L250-L263 */
  @objc func unbindGroup(_ id: String) {
    DispatchQueue.main.async {
      for signal in Signal.allCases {
        let key = ObservationKey(id: id, signal: signal)
        if let observation = self.observations.removeValue(forKey: key) {
          self.releasePair(observation.tags)
        }
        self.pending.removeValue(forKey: key)
      }
      self.syncSafeAreaViews()
      self.syncSources()
    }
  }

  // RCTEventEmitter's listener count is also read by sendEvent on the main queue.
  override func addListener(_ eventName: String!) {
    DispatchQueue.main.async {
      guard !self.invalidated else { return }
      super.addListener(eventName)
    }
  }

  override func removeListeners(_ count: Double) {
    DispatchQueue.main.async {
      guard !self.invalidated else { return }
      super.removeListeners(count)
    }
  }

  override func invalidate() {
    lifetimeLock.lock()
    _invalidated = true
    lifetimeLock.unlock()
    let cleanup = {
      self.observations.removeAll()
      self.pending.removeAll()
      self.observedPairs.removeAll()
      self.syncSafeAreaViews()
      self.syncSources()
      super.invalidate()
    }
    if Thread.isMainThread { cleanup() }
    else { DispatchQueue.main.async(execute: cleanup) }
  }

  private func tags(_ reference: NSNumber, _ floating: NSNumber) -> HostTags {
    HostTags(reference: reference.intValue, floating: floating.intValue)
  }

  // Resolve React tags in this instance before measuring or binding observers.
  // UIView.tag is also available to unrelated native views.
  private func findHosts(_ tags: HostTags) -> Hosts? {
    let reference = tags.reference == 0 ? nil : viewRegistry_DEPRECATED?.view(forReactTag: NSNumber(value: tags.reference))
    let floating = tags.floating == 0 ? nil : viewRegistry_DEPRECATED?.view(forReactTag: NSNumber(value: tags.floating))
    guard let window = reference?.window ?? floating?.window, !window.isHidden,
          tags.reference == 0 || reference?.window === window,
          tags.floating == 0 || floating?.window === window else { return nil }
    return Hosts(reference: reference, floating: floating, window: window)
  }

  private func releasePair(_ tags: HostTags) {
    guard let pair = observedPairs[tags] else { return }
    pair.count -= 1
    if pair.count == 0 { observedPairs.removeValue(forKey: tags) }
  }

  private func demand(for tags: HostTags, hosts: Hosts) -> GeometryDemand? {
    guard let pair = observedPairs[tags] else { return nil }
    if let previous = pair.demand, previous.reference === hosts.reference, previous.floating === hosts.floating {
      return previous
    }
    let demand = GeometryDemand(hosts)
    pair.demand = demand
    return demand
  }

  private func read(_ tags: HostTags, _ resolve: @escaping RCTPromiseResolveBlock,
                    _ reject: @escaping RCTPromiseRejectBlock, _ body: @escaping (Hosts, GeometryDemand?) -> Any?) {
    DispatchQueue.main.async {
      guard !self.invalidated else { reject("E_INVALIDATED", "Floating observer was invalidated", nil); return }
      guard let hosts = self.findHosts(tags), hosts.floating != nil else {
        reject("E_VIEW_NOT_FOUND", "Floating views are not attached to the same window", nil)
        return
      }
      let demand = self.demand(for: tags, hosts: hosts)
      guard let result = body(hosts, demand) else {
        reject("E_INVALID_GEOMETRY", "Unsupported floating geometry", nil)
        return
      }
      resolve(result)
    }
  }

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/platform/getElementRects.ts#L5-L26 */
  @objc func measure(_ referenceTag: NSNumber, floatingTag: NSNumber,
                     resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    read(tags(referenceTag, floatingTag), resolve, reject) { hosts, demand in
      guard let rects = self.elementRects(hosts) else { return nil }
      demand?.elementRects = true
      return rects
    }
  }

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/platform/getDimensions.ts#L5-L8 */
  @objc func getDimensions(_ referenceTag: NSNumber, floatingTag: NSNumber, element: String,
                           resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    read(tags(referenceTag, floatingTag), resolve, reject) { hosts, demand in
      switch element {
      case "reference":
        guard let reference = hosts.reference else { return nil }
        demand?.referenceDimensions = true
        return FloatingGeometry.getDimensions(reference)
      case "floating":
        demand?.floatingDimensions = true
        return hosts.floating.map(FloatingGeometry.getDimensions)
      default: return nil
      }
    }
  }

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/platform/getDimensions.ts#L5-L8 */
  // An auxiliary host (such as the arrow) has no pair-scoped snapshot fields.
  @objc func getElementDimensions(_ tag: NSNumber,
                                  resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    DispatchQueue.main.async {
      guard !self.invalidated else { reject("E_INVALIDATED", "Floating observer was invalidated", nil); return }
      guard let view = self.viewRegistry_DEPRECATED?.view(forReactTag: tag), let window = view.window, !window.isHidden else {
        reject("E_VIEW_NOT_FOUND", "Measured view is not attached to a visible window", nil)
        return
      }
      resolve(FloatingGeometry.getDimensions(view))
    }
  }

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/platform/getClippingRect.ts#L143-L164 */
  @objc func getClippingGeometry(_ referenceTag: NSNumber, floatingTag: NSNumber, element: String, ancestors: Bool,
                                 resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    read(tags(referenceTag, floatingTag), resolve, reject) { hosts, demand in
      guard let clipping = self.clipping(hosts, element, ancestors) else { return nil }
      demand?.clipping[element] = ancestors || demand?.clipping[element] == true
      return clipping
    }
  }

  // These value-only calls use the sampled coordinate space. They never resolve views.
  private func elementRects(_ hosts: Hosts, usePresentation: Bool = true) -> [String: Any]? {
    guard let floating = hosts.floating else { return nil }
    return geometry.getElementRects(reference: hosts.reference, floating: floating,
      in: hosts.window, usePresentation: usePresentation)
  }

  private func clipping(_ hosts: Hosts, _ element: String, _ ancestors: Bool,
                        usePresentation: Bool = true, useKeyboardLayoutGuide: Bool = false) -> [String: Any]? {
    let view: UIView
    switch element {
    case "reference": view = hosts.reference ?? hosts.window
    case "floating": view = hosts.floating ?? hosts.window
    default: return nil
    }
    return geometry.getClippingGeometry(for: view, in: hosts.window, usePresentation: usePresentation,
      useKeyboardLayoutGuide: useKeyboardLayoutGuide, includeAncestors: ancestors)
  }

  private func sampleGeometry(_ hosts: Hosts, demand: GeometryDemand, usePresentation: Bool,
                              useKeyboardLayoutGuide: Bool = false) -> [String: Any] {
    var snapshot = demand.elementRects ? elementRects(hosts, usePresentation: usePresentation) ?? [:] : [:]
    if demand.floatingDimensions, snapshot["floating"] == nil, let floating = hosts.floating {
      snapshot["floating"] = FloatingGeometry.getDimensions(floating)
    }
    if demand.referenceDimensions, let reference = hosts.reference {
      snapshot["referenceDimensions"] = FloatingGeometry.getDimensions(reference)
    }
    for (element, ancestors) in demand.clipping {
      // Each display-link sample uses the current keyboard layout.
      snapshot["\(element)Clipping"] = clipping(hosts, element, ancestors,
        usePresentation: usePresentation, useKeyboardLayoutGuide: useKeyboardLayoutGuide)
    }
    return snapshot
  }

  private func emit(_ observation: Observation, _ hosts: Hosts, usePresentation: Bool = false,
                    queuedSample: ((Hosts, GeometryDemand, Bool) -> [String: Any])? = nil) {
    var event: [String: Any] = ["id": observation.id]
    if observation.signal == .elementResize {
      observation.lastDeliveredFloatingSize = hosts.floating?.bounds.size
    }
    if let demand = observedPairs[observation.tags]?.demand,
       demand.reference === hosts.reference, demand.floating === hosts.floating {
      let animationFrame = observation.signal == .animationFrame
      let snapshot = queuedSample?(hosts, demand, usePresentation) ??
        sampleGeometry(hosts, demand: demand, usePresentation: usePresentation || animationFrame,
          useKeyboardLayoutGuide: animationFrame)
      if !snapshot.isEmpty { event["geometry"] = snapshot }
    }
    emitEvent(event)
  }

  // React can invalidate the module off the main queue while geometry is being sampled.
  private func emitEvent(_ event: [String: Any]) {
    guard !invalidated else { return }
    sendEvent(withName: "RNPortsFloatingUIGeometry", body: event)
  }

  // Coalesce repeated callbacks from the same source on the main queue.
  private func schedule(_ observation: Observation, viewportResize: Bool = false, rebind: Bool = false,
                        maskChange: (layer: CALayer, previousMask: CALayer?)? = nil) {
    let key = observation.key
    guard !invalidated, observations[key] === observation else { return }
    var update = pending[key] ?? PendingUpdate()
    // A layout callback and a window resize can arrive before the same drain.
    update.rebind = update.rebind || rebind
    update.viewportResize = update.viewportResize || (observation.signal == .layoutShift && viewportResize)
    if let (layer, previousMask) = maskChange {
      let layerID = ObjectIdentifier(layer)
      if !update.hasOrdinarySignal && update.previousMaskClips[layerID] == nil {
        update.previousMaskClips[layerID] = (layer, FloatingGeometry.innerClippingRect(of: layer, mask: previousMask))
      }
    } else if !rebind {
      update.hasOrdinarySignal = true
      update.previousMaskClips.removeAll()
    }
    pending[key] = update
    guard !drainScheduled else { return }
    drainScheduled = true
    DispatchQueue.main.async { [weak self] in self?.drain() }
  }

  private func drain() {
    drainScheduled = false
    var events = pending
    pending.removeAll()
    guard !invalidated else { return }
    // Filter mask-only no-ops before checking which signals can cover a layout shift.
    for (key, update) in events where !update.needsDelivery {
      events.removeValue(forKey: key)
    }
    var modelSamples: [ObjectIdentifier: [String: Any]] = [:]
    var presentationSamples: [ObjectIdentifier: [String: Any]] = [:]
    func queuedSample(_ hosts: Hosts, _ demand: GeometryDemand, _ usePresentation: Bool) -> [String: Any] {
      let key = ObjectIdentifier(demand)
      if let snapshot = usePresentation ? presentationSamples[key] : modelSamples[key] { return snapshot }
      let snapshot = sampleGeometry(hosts, demand: demand, usePresentation: usePresentation)
      if usePresentation { presentationSamples[key] = snapshot }
      else { modelSamples[key] = snapshot }
      return snapshot
    }
    var recoveries = Recoveries()
    var deliveredResizes = Set<ResizeDelivery>()
    for (key, update) in events {
      guard let observation = observations[key], observation.retryUntil == 0 else { continue }
      guard let hosts = findHosts(observation.tags) else {
        hostDetached(observation)
        continue
      }
      let viewportResize = update.viewportResize
      // @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/autoUpdate.ts#L189-L197
      // A scroll callback reads visible geometry. Use that sample for the group
      // even if a viewport or rebind notification also needs to be delivered.
      let scrollKey = ObservationKey(id: key.id, signal: .ancestorScroll)
      let scrolling = events[scrollKey]?.hasOrdinarySignal == true && observations[scrollKey].map {
        $0.tags == observation.tags && $0.retryUntil == 0 && $0.window === hosts.window
      } == true
      if update.rebind {
        // The new ancestor chain can change clipping even if both rects match.
        restore(observation, to: hosts, usePresentation: scrolling, into: &recoveries)
        continue
      }
      if observation.signal == .layoutShift {
        let next = referenceRect(hosts, usePresentation: false)
        let visible = visibleReferenceRect(hosts, rect: next)
        let space = positioningSpace(hosts)
        guard viewportResize || observation.previousReference != next ||
              observation.previousVisibleReference != visible ||
              observation.previousPositioningSpace != space else { continue }
        observation.previousReference = next
        observation.previousVisibleReference = visible
        observation.previousPositioningSpace = space
        // @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/autoUpdate.ts#L140-L148
        // Refresh the layout baseline even when another event updates this pair.
        let resizeKey = ObservationKey(id: key.id, signal: .ancestorResize)
        if events[resizeKey]?.rebind == false, let resize = observations[resizeKey],
           resize.tags == observation.tags, resize.retryUntil == 0, resize.window === hosts.window {
          continue
        }
        if !viewportResize && scrolling && events[scrollKey]?.rebind == false { continue }
      }
      // Native resize signals in the same batch share a host pair and sampling mode,
      // even when the subscriber has not requested a snapshot. Keep the size
      // baseline when an ancestor resize delivers the update first.
      if observation.signal == .ancestorResize || observation.signal == .elementResize {
        let delivery = ResizeDelivery(id: key.id, tags: observation.tags, usePresentation: scrolling)
        if !deliveredResizes.insert(delivery).inserted {
          if observation.signal == .elementResize {
            observation.lastDeliveredFloatingSize = hosts.floating?.bounds.size
          }
          continue
        }
      }
      emit(observation, hosts, usePresentation: scrolling, queuedSample: queuedSample)
    }
    emitRecoveries(recoveries, queuedSample: queuedSample)
    syncSources()
  }

  private func visibleReferenceRect(_ hosts: Hosts, rect: CGRect?) -> CGRect? {
    guard let reference = hosts.reference, let rect else { return nil }
    return geometry.visibleReferenceRect(rect, of: reference, in: hosts.window)
  }

  private func referenceRect(_ hosts: Hosts, usePresentation: Bool) -> CGRect? {
    guard let reference = hosts.reference else { return nil }
    return FloatingGeometry.getBoundingClientRect(for: reference, in: hosts.window, usePresentation: usePresentation)
  }

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/autoUpdate.ts#L194-L197 */
  // RN only: moving the floating host's container changes the origin used by the platform.
  private func positioningSpace(_ hosts: Hosts) -> FloatingGeometry.PositioningSpace? {
    guard let floating = hosts.floating else { return nil }
    return FloatingGeometry.getOffsetParent(for: floating, in: hosts.window)
  }

  private func ancestorChain(_ view: UIView?) -> [UIView] {
    var chain: [UIView] = []
    var current = view
    while let view = current {
      chain.append(view)
      current = view.superview
    }
    return chain
  }

  private func attach(_ observation: Observation, to hosts: Hosts) {
    observation.retryUntil = 0
    observation.floating = hosts.floating
    observation.window = hosts.window
    observation.listeners.removeAll()
    if observation.signal == .layoutShift || observation.signal == .animationFrame {
      observation.previousReference = referenceRect(hosts, usePresentation: observation.signal == .animationFrame)
    }
    if observation.signal == .layoutShift {
      observation.previousVisibleReference = visibleReferenceRect(hosts, rect: observation.previousReference)
      observation.previousPositioningSpace = positioningSpace(hosts)
    }
    guard observation.signal != .animationFrame else { return }
    let referenceChain = ancestorChain(hosts.reference)
    let floatingChain = ancestorChain(hosts.floating)
    var seen = Set<ObjectIdentifier>()
    for view in referenceChain + floatingChain where seen.insert(ObjectIdentifier(view)).inserted {
      let isAncestor = referenceChain.dropFirst().contains(view) || floatingChain.dropFirst().contains(view)
      let isWindow = view === hosts.window
      let referenceTarget = view === hosts.reference && observation.resizeTargets.contains(observation.tags.reference)
      let floatingTarget = view === hosts.floating && observation.resizeTargets.contains(observation.tags.floating)
      let tracksSize = observation.signal == .ancestorResize && isAncestor ||
        observation.signal == .elementResize && (referenceTarget || floatingTarget)
      // The containing view can move independently of the reference chain.
      let tracksMove = observation.signal == .layoutShift
      if tracksSize || tracksMove {
        observation.listeners.append(view.layer.observe(\.bounds, options: [.old, .new]) {
          [weak self, weak observation] _, change in
          guard let self, let observation, let old = change.oldValue, let new = change.newValue else { return }
          let resized = old.size != new.size
          if tracksSize && resized {
            if observation.signal == .elementResize {
              if !referenceTarget && floatingTarget && observation.ignoreFloatingResize { return }
              if referenceTarget && observation.tags.reference != observation.tags.floating &&
                 observation.resizeTargets.contains(observation.tags.floating) {
                observation.ignoreFloatingResize = true
                self.syncSources()
              }
            }
            self.schedule(observation)
          } else if tracksMove && (resized || old.origin != new.origin) {
            // Resizing around the layer's anchor point can move the rect at a fixed position.
            self.schedule(observation, viewportResize: isWindow && resized)
          }
        })
      }
      if tracksMove {
        observation.listeners.append(view.layer.observe(\.position, options: [.old, .new]) {
          [weak self, weak observation] _, change in
          guard let observation, change.oldValue != change.newValue else { return }
          self?.schedule(observation)
        })
        // @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/autoUpdate.ts#L46-L155
        // DOM observeMove includes visual movement from transforms. The model
        // layer reports a committed transform even when its position is unchanged.
        if referenceChain.contains(view) || view !== hosts.floating {
          observation.listeners.append(view.layer.observe(\.transform) { [weak self, weak observation] _, _ in
            guard let observation else { return }
            self?.schedule(observation)
          })
        }
      }
      if observation.signal == .ancestorScroll, isAncestor, let scroll = view as? UIScrollView {
        observation.listeners.append(scroll.observe(\.contentOffset, options: [.old, .new]) {
          [weak self, weak observation] _, change in
          guard let observation, change.oldValue != change.newValue else { return }
          self?.schedule(observation)
        })
      }
      if (observation.signal == .ancestorResize && isAncestor) ||
          (tracksMove && referenceChain.dropFirst().contains(view)) {
        observation.listeners.append(view.layer.observe(\.masksToBounds, options: [.old, .new]) {
          [weak self, weak observation] _, change in
          guard let observation, change.oldValue != change.newValue else { return }
          self?.schedule(observation)
        })
        // Fabric clears and rebuilds the mask in one commit, including on paint-only changes.
        observation.listeners.append(view.layer.observe(\.mask, options: [.old]) {
          [weak self, weak observation] layer, change in
          guard layer.masksToBounds, let observation else { return }
          if observation.signal == .ancestorResize {
            self?.schedule(observation, maskChange: (layer, change.oldValue ?? nil))
          } else {
            self?.schedule(observation)
          }
        })
        // A layer border changes the sampled inner clip without resizing the ancestor.
        observation.listeners.append(view.layer.observe(\.borderWidth, options: [.old, .new]) {
          [weak self, weak observation] layer, change in
          guard layer.masksToBounds, let observation, change.oldValue != change.newValue else { return }
          self?.schedule(observation)
        })
      }
      let children = (referenceChain + floatingChain).filter { $0.superview === view }.map(\.layer)
      if !children.isEmpty {
        observation.listeners.append(view.layer.observe(\.sublayers, options: [.new]) {
          [weak self, weak observation] layer, _ in
          guard let self, let observation, children.contains(where: { !(layer.sublayers ?? []).contains($0) }) else { return }
          // A single React commit can move both hosts and several ancestors.
          self.schedule(observation, rebind: true)
        })
      }
    }
    if observation.tracksViewport { syncSafeAreaViews() }
  }

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/autoUpdate.ts#L189-L197 */
  // Share UIKit's viewport signal within a window and release it when the last
  // viewport subscription leaves that window.
  private func syncSafeAreaViews() {
    var windows: [ObjectIdentifier: UIWindow] = [:]
    for observation in observations.values where observation.tracksViewport {
      if let window = observation.window { windows[ObjectIdentifier(window)] = window }
    }
    for (id, view) in safeAreaViews where windows[id] == nil || view.superview !== windows[id] {
      safeAreaViews.removeValue(forKey: id)
      view.removeFromSuperview()
    }
    for (id, window) in windows where safeAreaViews[id] == nil {
      let view = SafeAreaObserverView(window: window) { [weak self] window in
        guard let self, !self.invalidated else { return }
        for observation in self.observations.values where observation.tracksViewport && observation.window === window {
          self.schedule(observation, viewportResize: true)
        }
      }
      safeAreaViews[id] = view
      window.insertSubview(view, at: 0)
    }
  }

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/autoUpdate.ts#L189-L246 */
  // UIKit notifications supply viewport events. CADisplayLink supplies frame comparisons and short attach recovery.
  private func syncSources() {
    let tracksViewport = observations.values.contains { $0.tracksViewport }
    var names: [Notification.Name] = observations.isEmpty ? [] : [
      UIWindow.didBecomeVisibleNotification, UIWindow.didBecomeHiddenNotification,
    ]
    if tracksViewport {
      names += [
        UIResponder.keyboardWillChangeFrameNotification, UIResponder.keyboardDidChangeFrameNotification,
        UIResponder.keyboardDidShowNotification, UIResponder.keyboardWillHideNotification, UIResponder.keyboardDidHideNotification,
      ]
    }
    if names.count != notifications.count {
      notifications.forEach { NotificationCenter.default.removeObserver($0) }
      notifications = names.map { name in
        NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { [weak self] note in
          self?.windowOrKeyboardChanged(note)
        }
      }
    }
    if !tracksViewport { geometry = FloatingGeometry() }
    let now = CACurrentMediaTime()
    let needsFrames = observations.values.contains {
      ($0.signal == .animationFrame && $0.retryUntil == 0) || $0.retryUntil > now || $0.ignoreFloatingResize
    }
    if needsFrames && displayLink == nil {
      let link = CADisplayLink(target: self, selector: #selector(frameLoop))
      link.add(to: .main, forMode: .common)
      displayLink = link
    } else if !needsFrames {
      displayLink?.invalidate()
      displayLink = nil
    }
    // RN only: a host can appear after the initial frame retries in an already visible window.
    let needsRetry = observations.values.contains { $0.retryUntil > 0 && $0.retryUntil <= now }
    if needsRetry && attachmentTimer == nil {
      let timer = Timer(timeInterval: 0.1, repeats: true) { [weak self] _ in
        self?.retryAttachment()
      }
      RunLoop.main.add(timer, forMode: .common)
      attachmentTimer = timer
    } else if !needsRetry {
      attachmentTimer?.invalidate()
      attachmentTimer = nil
    }
  }

  // RN only: the native view can leave its window before its React ref changes.
  // All signals for the same group and host pair become unavailable together.
  // Keep their bindings for reattachment and invalidate the last JS position once.
  private func hostDetached(_ observation: Observation) {
    let retryUntil = CACurrentMediaTime() + 0.5
    var tracksViewport = false
    for signal in Signal.allCases {
      let key = ObservationKey(id: observation.id, signal: signal)
      guard let member = observations[key], member.tags == observation.tags, member.retryUntil == 0 else { continue }
      member.listeners.removeAll()
      member.retryUntil = retryUntil
      member.window = nil
      tracksViewport = tracksViewport || member.tracksViewport
      pending.removeValue(forKey: key)
    }
    if tracksViewport { syncSafeAreaViews() }
    emitEvent(["id": observation.id, "detached": true])
  }

  // RN only: restore every signal's listeners and baseline, then notify once per JS subscription.
  private func restore(_ observation: Observation, to hosts: Hosts, usePresentation: Bool = false,
                       into recoveries: inout Recoveries) {
    attach(observation, to: hosts)
    if observation.signal == .elementResize {
      observation.lastDeliveredFloatingSize = hosts.floating?.bounds.size
    }
    // Preserve presentation geometry and keyboard-guide sampling when frame tracking resumes.
    if recoveries[observation.id] == nil || observation.signal == .animationFrame {
      recoveries[observation.id] = (observation, hosts, usePresentation)
    }
  }

  private func emitRecoveries(_ recoveries: Recoveries,
                              queuedSample: ((Hosts, GeometryDemand, Bool) -> [String: Any])? = nil) {
    for (observation, hosts, usePresentation) in recoveries.values {
      emit(observation, hosts, usePresentation: usePresentation, queuedSample: queuedSample)
    }
  }

  private func retryAttachment() {
    guard !invalidated else { return }
    let now = CACurrentMediaTime()
    var recoveries = Recoveries()
    for observation in observations.values where observation.retryUntil > 0 && observation.retryUntil <= now {
      guard let hosts = findHosts(observation.tags) else { continue }
      restore(observation, to: hosts, into: &recoveries)
    }
    emitRecoveries(recoveries)
    syncSources()
  }

  private func windowOrKeyboardChanged(_ note: Notification) {
    guard !invalidated else { return }
    if let window = note.object as? UIWindow {
      var recoveries = Recoveries()
      for observation in observations.values {
        if note.name == UIWindow.didBecomeHiddenNotification {
          // Hidden windows cannot be resolved. Match the last attached window.
          guard observation.retryUntil == 0,
                observation.window === window else { continue }
          hostDetached(observation)
        } else if note.name == UIWindow.didBecomeVisibleNotification {
          guard let hosts = findHosts(observation.tags), hosts.window === window else { continue }
          restore(observation, to: hosts, into: &recoveries)
        }
      }
      emitRecoveries(recoveries)
      syncSources()
      return
    }
    let previous = geometry
    geometry.updateKeyboard(note)
    // The keyboard changes the window viewport. Share the comparison across
    // signals and subscriptions, and keep each affected subscription notified.
    // @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/autoUpdate.ts#L140-L148
    var changedViewports: [ObjectIdentifier: Bool] = [:]
    for observation in observations.values where observation.tracksViewport {
      guard let hosts = findHosts(observation.tags) else { continue }
      let window = hosts.window
      let key = ObjectIdentifier(window)
      let changed = changedViewports[key] ?? (previous.getViewportRect(in: window) != geometry.getViewportRect(in: window))
      changedViewports[key] = changed
      if changed { schedule(observation, viewportResize: true) }
    }
  }

  @objc private func frameLoop() {
    guard !invalidated else { return }
    let now = CACurrentMediaTime()
    var recoveries = Recoveries()
    for observation in observations.values {
      if observation.ignoreFloatingResize {
        observation.ignoreFloatingResize = false
        // Like re-observing after requestAnimationFrame, deliver a size that
        // changed after the last notification while the floating view was suppressed.
        // @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/autoUpdate.ts#L202-L218
        if observation.retryUntil == 0, pending[observation.key] == nil,
           let delivered = observation.lastDeliveredFloatingSize,
           observation.floating?.bounds.size != delivered {
          schedule(observation)
        }
      }
      if observation.retryUntil > 0 {
        if observation.retryUntil > now, let hosts = findHosts(observation.tags) {
          restore(observation, to: hosts, into: &recoveries)
        }
      } else if observation.signal == .animationFrame {
        guard let hosts = findHosts(observation.tags) else {
          hostDetached(observation)
          continue
        }
        let next = referenceRect(hosts, usePresentation: true)
        if next != observation.previousReference {
          observation.previousReference = next
          emit(observation, hosts)
        }
      }
    }
    emitRecoveries(recoveries)
    syncSources()
  }
}
