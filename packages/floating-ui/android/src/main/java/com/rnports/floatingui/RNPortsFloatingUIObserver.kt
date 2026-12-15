package com.rnports.floatingui

import android.graphics.Matrix
import android.graphics.Rect
import android.graphics.RectF
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.Choreographer
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.uimanager.IllegalViewOperationException
import com.facebook.react.uimanager.UIManagerHelper
import java.lang.ref.WeakReference

private data class HostTags(val reference: Int, val floating: Int)
private data class Hosts(val reference: View?, val floating: View?, val root: View)
private enum class Signal { ANCESTOR_SCROLL, ANCESTOR_RESIZE, ELEMENT_RESIZE, LAYOUT_SHIFT, ANIMATION_FRAME }
private data class ObservationKey(val id: String, val signal: Signal)
private data class FrameDelivery(val id: String, val tags: HostTags, val hosts: Hosts)
private data class PreDrawKey(
  val id: String,
  val tags: HostTags,
  val tree: ViewTreeObserver,
  val referenceChain: List<View>,
  val floatingChain: List<View>,
)

private class ClipCheck {
  var bounds: List<RectF> = emptyList()
  val baselines = mutableMapOf<Observation, List<RectF>>()
}

private class PreDrawGroup {
  val motionChecks = mutableMapOf<Observation, (() -> Unit)?>()
  val clipping = mutableMapOf<ViewGroup, ClipCheck>()
  val clipBounds = Rect()
  val bounds = RectF()
  lateinit var listener: ViewTreeObserver.OnPreDrawListener
}

// Demand belongs to live subscriptions and is only reusable for the same host objects.
private class GeometryDemand(hosts: Hosts) {
  val reference = hosts.reference?.let(::WeakReference)
  val floating = hosts.floating?.let(::WeakReference)
  var elementRects = false
  var floatingDimensions = false
  var referenceDimensions = false
  val clipping = mutableMapOf<String, Boolean>()

  fun matches(hosts: Hosts) = reference?.get() === hosts.reference && floating?.get() === hosts.floating
}

private class ObservedPair {
  var count = 0
  var demand: GeometryDemand? = null
}

private class Observation(val id: String, val tags: HostTags, val signal: Signal, val targets: Set<Int>) {
  val key = ObservationKey(id, signal)
  val cleanup = mutableListOf<() -> Unit>()
  var previousReference: RectF? = null
  var previousVisibleReference: RectF? = null
  var previousPositioningSpace: PositioningSpace? = null
  var previousViewports: ViewportRects? = null
  var ignoreFloatingResize = false
  var retryUntil = 0L
  var hosts: Hosts? = null
  // Pause drops listeners and host references but does not report a detachment.
  var wasAttached = false

  fun detach() {
    cleanup.forEach { it() }
    cleanup.clear()
    // The frame that would lift the old binding's resize suppression may have been cancelled.
    ignoreFloatingResize = false
    hosts = null
  }
}

class RNPortsFloatingUIObserver(private val context: ReactApplicationContext) :
  ReactContextBaseJavaModule(context), LifecycleEventListener {
  private val observations = mutableMapOf<ObservationKey, Observation>()
  private val observedPairs = mutableMapOf<HostTags, ObservedPair>()
  private val preDrawGroups = mutableMapOf<PreDrawKey, PreDrawGroup>()
  private val platform = FloatingGeometry()
  private val choreographer by lazy { Choreographer.getInstance() }
  private val handler = Handler(Looper.getMainLooper())
  private val pending = mutableMapOf<Observation, Boolean>()
  private var frameScheduled = false
  private var retryScheduled = false
  private var paused = false
  @Volatile private var invalidated = false
  private val density get() = context.resources.displayMetrics.density

  init { context.addLifecycleEventListener(this) }
  override fun getName() = "RNPortsFloatingUIObserver"

  @ReactMethod fun addListener(eventName: String) = Unit
  @ReactMethod fun removeListeners(count: Int) = Unit

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/autoUpdate.ts#L181-L192 */
  @ReactMethod fun bindAncestorScroll(id: String, referenceTag: Int, floatingTag: Int) =
    bind(id, HostTags(referenceTag, floatingTag), Signal.ANCESTOR_SCROLL)

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/autoUpdate.ts#L189-L192 */
  @ReactMethod fun bindAncestorResize(id: String, referenceTag: Int, floatingTag: Int) =
    bind(id, HostTags(referenceTag, floatingTag), Signal.ANCESTOR_RESIZE)

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/autoUpdate.ts#L194-L197 */
  @ReactMethod fun bindLayoutShift(id: String, referenceTag: Int, floatingTag: Int) =
    bind(id, HostTags(referenceTag, floatingTag), Signal.LAYOUT_SHIFT)

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/autoUpdate.ts#L201-L228 */
  @ReactMethod fun bindElementResize(id: String, referenceTag: Int, floatingTag: Int, targets: ReadableArray) =
    bind(id, HostTags(referenceTag, floatingTag), Signal.ELEMENT_RESIZE,
      (0 until targets.size()).map(targets::getInt).toSet())

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/autoUpdate.ts#L230-L246 */
  @ReactMethod fun bindAnimationFrame(id: String, referenceTag: Int, floatingTag: Int) =
    bind(id, HostTags(referenceTag, floatingTag), Signal.ANIMATION_FRAME)

  private fun bind(id: String, tags: HostTags, signal: Signal, targets: Set<Int> = emptySet()) {
    context.runOnUiQueueThread {
      if (invalidated) return@runOnUiQueueThread
      val observation = Observation(id, tags, signal, targets)
      val previous = removeObservation(observation.key)
      if (previous?.tags != tags) {
        previous?.let { releasePair(it.tags) }
        observedPairs.getOrPut(tags, ::ObservedPair).count++
      }
      observations[observation.key] = observation
      if (!paused) attachWhenReady(observation)
    }
  }

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/autoUpdate.ts#L250-L263 */
  @ReactMethod fun unbindGroup(id: String) {
    context.runOnUiQueueThread {
      for (signal in Signal.entries) {
        removeObservation(ObservationKey(id, signal))?.let { releasePair(it.tags) }
      }
      if (observations.isEmpty()) cancelCallbacks() else syncCallbacks()
    }
  }

  private fun releasePair(tags: HostTags) {
    val pair = observedPairs[tags] ?: return
    if (--pair.count == 0) observedPairs.remove(tags)
  }

  private fun removeObservation(key: ObservationKey): Observation? {
    val observation = observations.remove(key) ?: return null
    pending.remove(observation)
    observation.detach()
    return observation
  }

  private fun resolveAttachedView(tag: Int): View? = try {
    UIManagerHelper.getUIManagerForReactTag(context, tag)?.resolveView(tag)
      ?.takeIf { it.isAttachedToWindow }
  } catch (_: IllegalViewOperationException) {
    // The tag can be registered before a native view exists.
    null
  }

  // For measurement and observer binding, resolve tags in the owning renderer
  // and use the attached root (including Dialog roots) as the positioning window.
  private fun findHosts(tags: HostTags): Hosts? {
    val reference = if (tags.reference == 0) null else resolveAttachedView(tags.reference) ?: return null
    val floating = if (tags.floating == 0) null else resolveAttachedView(tags.floating) ?: return null
    val root = reference?.rootView ?: floating?.rootView ?: return null
    if (floating != null && floating.rootView !== root) return null
    return Hosts(reference, floating, root)
  }

  private fun read(tags: HostTags, promise: Promise, readGeometry: (Hosts, GeometryDemand?) -> WritableMap?) {
    context.runOnUiQueueThread {
      if (invalidated) {
        promise.reject("E_INVALIDATED", "Floating observer was invalidated")
        return@runOnUiQueueThread
      }
      val hosts = if (paused) null else findHosts(tags)
      if (hosts?.floating == null) {
        promise.reject("E_VIEW_NOT_FOUND", "Floating views are not attached to the same window")
        return@runOnUiQueueThread
      }
      val demand = observedPairs[tags]?.let { pair ->
        pair.demand?.takeIf { it.matches(hosts) } ?: GeometryDemand(hosts).also { pair.demand = it }
      }
      val result = readGeometry(hosts, demand)
      if (result == null) promise.reject("E_INVALID_GEOMETRY", "Unsupported floating geometry")
      else promise.resolve(result)
    }
  }

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/platform/getElementRects.ts#L5-L26 */
  @ReactMethod fun measure(referenceTag: Int, floatingTag: Int, promise: Promise) {
    read(HostTags(referenceTag, floatingTag), promise) { hosts, demand ->
      elementRects(hosts)?.also { demand?.elementRects = true }
    }
  }

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/platform/getDimensions.ts#L5-L8 */
  @ReactMethod fun getDimensions(referenceTag: Int, floatingTag: Int, element: String, promise: Promise) {
    read(HostTags(referenceTag, floatingTag), promise) { hosts, demand ->
      when (element) {
        "reference" -> hosts.reference?.let {
          demand?.referenceDimensions = true
          dimensions(it.width, it.height)
        }
        "floating" -> hosts.floating?.let {
          demand?.floatingDimensions = true
          dimensions(it.width, it.height)
        }
        else -> null
      }
    }
  }

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/platform/getDimensions.ts#L5-L8 */
  // An auxiliary host (such as the arrow) has no pair-scoped snapshot fields.
  @ReactMethod fun getElementDimensions(tag: Int, promise: Promise) {
    context.runOnUiQueueThread {
      if (invalidated) {
        promise.reject("E_INVALIDATED", "Floating observer was invalidated")
        return@runOnUiQueueThread
      }
      val view = if (paused) null else resolveAttachedView(tag)
      if (view == null) promise.reject("E_VIEW_NOT_FOUND", "Measured view is not attached to a window")
      else promise.resolve(dimensions(view.width, view.height))
    }
  }

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/platform/getClippingRect.ts#L143-L164 */
  @ReactMethod fun getClippingGeometry(referenceTag: Int, floatingTag: Int, element: String,
    ancestors: Boolean, promise: Promise) {
    read(HostTags(referenceTag, floatingTag), promise) { hosts, demand ->
      clipping(hosts, element, ancestors)?.also {
        if (demand != null) demand.clipping[element] = ancestors || demand.clipping[element] == true
      }
    }
  }

  private fun rectMap(rect: RectF): WritableMap = Arguments.createMap().apply {
    putDouble("x", (rect.left / density).toDouble())
    putDouble("y", (rect.top / density).toDouble())
    putDouble("width", (rect.width() / density).toDouble())
    putDouble("height", (rect.height() / density).toDouble())
  }

  private fun dimensions(width: Int, height: Int): WritableMap = Arguments.createMap().apply {
    putDouble("width", (width / density).toDouble())
    putDouble("height", (height / density).toDouble())
  }

  private fun elementRects(hosts: Hosts): WritableMap? {
    val floating = hosts.floating ?: return null
    val geometry = platform.getElementRects(hosts.reference, floating) ?: return null
    val x = (geometry.space.x / density).toDouble()
    val y = (geometry.space.y / density).toDouble()
    val scaleX = geometry.space.scaleX.toDouble()
    val scaleY = geometry.space.scaleY.toDouble()
    return Arguments.createMap().apply {
      putMap("reference", rectMap(geometry.reference))
      putMap("floating", dimensions(geometry.floatingWidth, geometry.floatingHeight))
      putMap("origin", Arguments.createMap().apply {
        putDouble("x", x)
        putDouble("y", y)
        putDouble("scaleX", scaleX)
        putDouble("scaleY", scaleY)
      })
      putBoolean("isRTL", geometry.isRTL)
    }
  }

  private fun clipping(hosts: Hosts, element: String, ancestors: Boolean): WritableMap? {
    val view = when (element) {
      "reference" -> hosts.reference ?: hosts.root
      "floating" -> hosts.floating ?: hosts.root
      else -> return null
    }
    val geometry = platform.getClippingGeometry(view, ancestors)
    return Arguments.createMap().apply {
      putMap("viewport", rectMap(geometry.viewports.visual))
      putMap("layoutViewport", rectMap(geometry.viewports.layout))
      putArray("ancestors", Arguments.createArray().apply { geometry.ancestors.forEach { pushMap(rectMap(it)) } })
      putBoolean("includesAncestors", ancestors)
    }
  }

  private fun sampleGeometry(hosts: Hosts, demand: GeometryDemand): WritableMap {
    val rects = if (demand.elementRects) elementRects(hosts) else null
    val snapshot = rects ?: Arguments.createMap()
    if (demand.floatingDimensions && rects == null) hosts.floating?.let {
      snapshot.putMap("floating", dimensions(it.width, it.height))
    }
    if (demand.referenceDimensions) hosts.reference?.let {
      snapshot.putMap("referenceDimensions", dimensions(it.width, it.height))
    }
    for ((element, ancestors) in demand.clipping) {
      snapshot.putMap("${element}Clipping", clipping(hosts, element, ancestors))
    }
    return snapshot
  }

  private fun emit(observation: Observation, hosts: Hosts?,
                   samples: MutableMap<GeometryDemand, WritableMap>? = null) {
    val event = Arguments.createMap().apply {
      putString("id", observation.id)
      if (hosts == null) putBoolean("detached", true)
    }
    val demand = observedPairs[observation.tags]?.demand
    if (hosts != null && demand != null && demand.matches(hosts)) {
      val snapshot = samples?.getOrPut(demand) { sampleGeometry(hosts, demand) } ?: sampleGeometry(hosts, demand)
      if (snapshot.keySetIterator().hasNextKey()) {
        // RN consumes a WritableNativeMap when it is inserted into another map.
        event.putMap("geometry", if (samples == null) snapshot else snapshot.copy())
      }
    }
    // React can invalidate the module on another thread while sampling geometry.
    if (invalidated) return
    context.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
      .emit("RNPortsFloatingUIGeometry", event)
  }

  private fun ancestorChain(view: View?): List<View> = generateSequence(view) { it.parent as? View }.toList()

  private fun attachWhenReady(observation: Observation): Hosts? {
    val hosts = findHosts(observation.tags)
    if (hosts == null) retryAttachment(observation)
    else {
      attach(observation, hosts)
      syncCallbacks()
    }
    return hosts
  }

  // RN only: a Fabric host may be absent when JS binds or temporarily detached during a move.
  private fun retryAttachment(observation: Observation) {
    observation.retryUntil = SystemClock.uptimeMillis() + 500
    syncCallbacks()
  }

  private inline fun recoverHosts(observation: Observation, publish: (Hosts) -> Unit) {
    val hosts = findHosts(observation.tags)
    if (hosts == null) {
      notifyDetached(observation)
      return
    }
    attach(observation, hosts)
    publish(hosts)
  }

  // RN only: a view can leave its window while its React ref is still mounted.
  // Notify once, then keep looking for the same pair until the group unbinds.
  private fun notifyDetached(observation: Observation) {
    if (!observation.wasAttached) return
    for (signal in Signal.entries) {
      val member = observations[ObservationKey(observation.id, signal)] ?: continue
      if (member.tags != observation.tags || !member.wasAttached) continue
      member.wasAttached = false
      member.detach()
      member.retryUntil = observation.retryUntil
      pending.remove(member)
    }
    emit(observation, null)
  }

  private fun attach(observation: Observation, hosts: Hosts) {
    observation.detach()
    observation.hosts = hosts
    observation.wasAttached = true
    observation.retryUntil = 0
    val signal = observation.signal
    val referenceChain = ancestorChain(hosts.reference)
    val floatingChain = ancestorChain(hosts.floating)
    val ancestors = (referenceChain.drop(1) + floatingChain.drop(1)).distinct()
    val elements = listOfNotNull(hosts.reference, hosts.floating).distinct()
    if (signal == Signal.LAYOUT_SHIFT || signal == Signal.ANIMATION_FRAME) {
      observation.previousReference = hosts.reference?.let { platform.getBoundingClientRect(it) }
    }
    if (signal == Signal.LAYOUT_SHIFT) {
      observation.previousVisibleReference = hosts.reference?.let { view ->
        observation.previousReference?.let { platform.visibleReferenceRect(view, it) }
      }
      observation.previousPositioningSpace = hosts.floating?.let(platform::getOffsetParent)
    }
    val tree = hosts.root.viewTreeObserver
    if (signal == Signal.ANCESTOR_SCROLL) {
      // The window-wide signal also reports ListView moving its children with
      // unchanged scrollX/Y. Include both hosts' positioning inputs in the comparison.
      fun offsets() = ancestors.map { it.scrollX to it.scrollY }
      var previousOffsets = offsets()
      var previousReference = hosts.reference?.let { platform.getBoundingClientRect(it) }
      var previousSpace = hosts.floating?.let(platform::getOffsetParent)
      val listener = ViewTreeObserver.OnScrollChangedListener {
        val nextOffsets = offsets()
        val nextReference = hosts.reference?.let { platform.getBoundingClientRect(it) }
        val nextSpace = hosts.floating?.let(platform::getOffsetParent)
        if (previousOffsets != nextOffsets || previousReference != nextReference || previousSpace != nextSpace) {
          schedule(observation)
        }
        previousOffsets = nextOffsets
        previousReference = nextReference
        previousSpace = nextSpace
      }
      tree.addOnScrollChangedListener(listener)
      observation.cleanup.add { if (tree.isAlive) tree.removeOnScrollChangedListener(listener) }
    } else if (signal == Signal.LAYOUT_SHIFT) {
      // @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/autoUpdate.ts#L89-L101
      // Scrolling can move the reference or the positioning origin without a layout or matrix change.
      val listener = ViewTreeObserver.OnScrollChangedListener { schedule(observation) }
      tree.addOnScrollChangedListener(listener)
      observation.cleanup.add { if (tree.isAlive) tree.removeOnScrollChangedListener(listener) }
    }

    if (signal == Signal.ANCESTOR_RESIZE || signal == Signal.LAYOUT_SHIFT) {
      observation.previousViewports = platform.getViewports(hosts.root)
      val listener = ViewTreeObserver.OnGlobalLayoutListener {
        val next = platform.getViewports(hosts.root)
        if (next != observation.previousViewports) {
          observation.previousViewports = next
          schedule(observation, viewportResize = signal == Signal.LAYOUT_SHIFT)
        } else if (signal == Signal.LAYOUT_SHIFT) schedule(observation)
      }
      tree.addOnGlobalLayoutListener(listener)
      observation.cleanup.add { if (tree.isAlive) tree.removeOnGlobalLayoutListener(listener) }
    }

    if (signal == Signal.ANCESTOR_SCROLL || signal == Signal.ANCESTOR_RESIZE || signal == Signal.LAYOUT_SHIFT) {
      val clippingAncestors = when (signal) {
        Signal.LAYOUT_SHIFT -> referenceChain.drop(1)
        Signal.ANCESTOR_RESIZE -> ancestors
        else -> emptyList()
      }.filterIsInstance<ViewGroup>().filter { it !== hosts.root }
      val checkMotion = if (signal == Signal.LAYOUT_SHIFT) {
        watchMotion(observation, (referenceChain + floatingChain).distinct(), hosts.floating)
      } else null
      watchPreDraw(PreDrawKey(observation.id, observation.tags, tree, referenceChain, floatingChain),
        observation, checkMotion, clippingAncestors)
    }

    val layoutTargets = when (signal) {
      Signal.ELEMENT_RESIZE -> elements.filter { it.id in observation.targets }
      Signal.ANCESTOR_RESIZE -> ancestors
      // RN positioning also depends on the floating host's layout origin.
      Signal.LAYOUT_SHIFT -> (referenceChain + floatingChain).distinct()
      else -> emptyList()
    }
    val layout = View.OnLayoutChangeListener { view, left, top, right, bottom, oldLeft, oldTop, oldRight, oldBottom ->
      val resized = right - left != oldRight - oldLeft || bottom - top != oldBottom - oldTop
      when (signal) {
        Signal.LAYOUT_SHIFT -> {
          if (view === hosts.root && resized) {
            observation.previousViewports = platform.getViewports(hosts.root)
            schedule(observation, viewportResize = true)
          } else schedule(observation)
        }
        Signal.ELEMENT_RESIZE -> if (resized) {
          if (!(view === hosts.floating && view !== hosts.reference && observation.ignoreFloatingResize)) {
            if (view === hosts.reference && view !== hosts.floating && hosts.floating?.id in observation.targets) {
              observation.ignoreFloatingResize = true
            }
            schedule(observation)
          }
        }
        Signal.ANCESTOR_RESIZE -> if (resized) {
          if (view === hosts.root) observation.previousViewports = platform.getViewports(hosts.root)
          schedule(observation)
        }
        else -> Unit
      }
    }
    for (view in layoutTargets) {
      view.addOnLayoutChangeListener(layout)
      observation.cleanup.add { view.removeOnLayoutChangeListener(layout) }
    }

    // A reparent can replace all scroll and resize ancestors without replacing the React tag.
    val attachListener = object : View.OnAttachStateChangeListener {
      override fun onViewAttachedToWindow(view: View) = Unit
      override fun onViewDetachedFromWindow(view: View) {
        retryAttachment(observation)
      }
    }
    for (view in elements) {
      view.addOnAttachStateChangeListener(attachListener)
      observation.cleanup.add { view.removeOnAttachStateChangeListener(attachListener) }
    }
  }

  // Same-window Portal moves can replace ancestry without a detach callback.
  // Signals that share a group and the same attached chains check them once per draw.
  private fun watchPreDraw(key: PreDrawKey, observation: Observation, checkMotion: (() -> Unit)?,
                           clippingAncestors: List<ViewGroup>) {
    val group = preDrawGroups.getOrPut(key) {
      PreDrawGroup().also { group ->
        group.listener = ViewTreeObserver.OnPreDrawListener {
          val matches = matchesChain(key.referenceChain) && matchesChain(key.floatingChain)
          for ((member, compare) in group.motionChecks) {
            if (member.retryUntil != 0L) continue
            if (matches) compare?.invoke() else retryAttachment(member)
          }
          if (matches) {
            for ((ancestor, check) in group.clipping) {
              var sampled = false
              for (entry in check.baselines.entries) {
                if (entry.key.retryUntil != 0L) continue
                if (!sampled) {
                  sampleClipping(group, ancestor, check)
                  sampled = true
                }
                if (entry.value != check.bounds) {
                  entry.setValue(check.bounds)
                  schedule(entry.key)
                }
              }
            }
          }
          true
        }
        key.tree.addOnPreDrawListener(group.listener)
      }
    }
    group.motionChecks[observation] = checkMotion
    for (ancestor in clippingAncestors) {
      val check = group.clipping.getOrPut(ancestor, ::ClipCheck)
      sampleClipping(group, ancestor, check)
      check.baselines[observation] = check.bounds
    }
    observation.cleanup.add {
      for (ancestor in clippingAncestors) {
        val check = group.clipping.getValue(ancestor)
        check.baselines.remove(observation)
        if (check.baselines.isEmpty()) group.clipping.remove(ancestor)
      }
      group.motionChecks.remove(observation)
      if (group.motionChecks.isEmpty()) {
        preDrawGroups.remove(key)
        if (key.tree.isAlive) key.tree.removeOnPreDrawListener(group.listener)
      }
    }
  }

  private fun matchesChain(chain: List<View>): Boolean {
    var current = chain.firstOrNull()
    for (view in chain) {
      if (current !== view) return false
      current = view.parent as? View
    }
    return current == null
  }

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/autoUpdate.ts#L46-L155 */
  // A direct layout offset can skip OnLayoutChangeListener. Check positions
  // and transforms before drawing, then deduplicate by the final window geometry.
  private fun watchMotion(observation: Observation, views: List<View>, floating: View?): () -> Unit {
    val positions = views.map { Rect(it.left, it.top, it.right, it.bottom) }
    val transforms = views.map { if (it === floating && it !== observation.hosts?.reference) null else Matrix(it.matrix) }
    return {
      var changed = false
      for (i in views.indices) {
        val view = views[i]
        val position = positions[i]
        if (position.left != view.left || position.top != view.top || position.right != view.right || position.bottom != view.bottom) {
          position.set(view.left, view.top, view.right, view.bottom)
          changed = true
        }
        val previous = transforms[i]
        if (previous != null && previous != view.matrix) {
          previous.set(view.matrix)
          changed = true
        }
      }
      if (changed) schedule(observation)
    }
  }

  // RN only: sample each ancestor's native clipping once per pre-draw. Share
  // unchanged bounds while letting each signal establish its own bind-time baseline.
  private fun sampleClipping(group: PreDrawGroup, ancestor: ViewGroup, check: ClipCheck) {
    val previous = check.bounds
    var changed: MutableList<RectF>? = null
    var count = 0
    platform.forEachClippingBound(ancestor, group.clipBounds, group.bounds) { bound ->
      if (changed == null && previous.getOrNull(count) != bound) {
        changed = previous.take(count).toMutableList()
      }
      changed?.add(RectF(bound))
      count++
    }
    check.bounds = changed ?: if (previous.size == count) previous else previous.take(count)
  }

  private fun schedule(observation: Observation, viewportResize: Boolean = false) {
    if (paused || invalidated || observations[observation.key] !== observation) return
    // A layout callback and a root resize can arrive in the same frame.
    pending[observation] = viewportResize || pending[observation] == true
    syncCallbacks()
  }

  private val frameCallback = Choreographer.FrameCallback {
    frameScheduled = false
    // React invalidation marks the module before its main-queue cleanup runs.
    if (paused || invalidated) return@FrameCallback
    val events = pending.toMap()
    pending.clear()
    val now = SystemClock.uptimeMillis()
    val active = observations.values.toList()
    var recoveries: MutableMap<FrameDelivery, Observation>? = null
    // Finish rebinds first so a resize queued before the reparent check can
    // use the same update as the group's recovery, regardless of bind order.
    // @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/autoUpdate.ts#L140-L148
    for (observation in active) {
      if (observation.retryUntil != 0L && (observation.hosts != null || observation.retryUntil > now)) {
        recoverHosts(observation) { hosts ->
          val groups = recoveries ?: mutableMapOf<FrameDelivery, Observation>().also { recoveries = it }
          groups.putIfAbsent(FrameDelivery(observation.id, observation.tags, hosts), observation)
        }
      }
    }
    val samples = if (events.size + (recoveries?.size ?: 0) > 1) mutableMapOf<GeometryDemand, WritableMap>() else null
    recoveries?.forEach { (delivery, observation) -> emit(observation, delivery.hosts, samples) }
    var deliveredResizes: MutableSet<FrameDelivery>? = null
    for (observation in active) {
      if (observations[observation.key] !== observation || observation.retryUntil != 0L) continue
      observation.ignoreFloatingResize = false
      val signal = observation.signal
      if (signal != Signal.ANIMATION_FRAME && observation !in events) continue
      val hosts = observation.hosts
      val viewportResize = events[observation] == true
      if (signal == Signal.ANIMATION_FRAME || signal == Signal.LAYOUT_SHIFT) {
        val next = hosts?.reference?.let { platform.getBoundingClientRect(it) }
        val visible = if (signal == Signal.LAYOUT_SHIFT && next != null) {
          platform.visibleReferenceRect(hosts.reference, next)
        } else null
        val space = if (signal == Signal.LAYOUT_SHIFT) hosts?.floating?.let(platform::getOffsetParent) else null
        if (!viewportResize && next == observation.previousReference && visible == observation.previousVisibleReference &&
          space == observation.previousPositioningSpace) continue
        observation.previousReference = next
        observation.previousVisibleReference = visible
        observation.previousPositioningSpace = space
        if (signal == Signal.LAYOUT_SHIFT && hosts != null) {
          // @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/autoUpdate.ts#L140-L148
          // Refresh the layout baseline even when another event updates this pair.
          fun coversLayoutShift(signal: Signal): Boolean {
            val covering = observations[ObservationKey(observation.id, signal)] ?: return false
            return covering.tags == observation.tags && covering.hosts == hosts &&
              covering.retryUntil == 0L && covering in events
          }
          // A shared ancestor's clip can enqueue both signals on Android.
          // The matching resize signal delivers the same frame sample.
          if (coversLayoutShift(Signal.ANCESTOR_RESIZE) ||
            (!viewportResize && coversLayoutShift(Signal.ANCESTOR_SCROLL))) continue
        }
      }
      if (recoveries != null && hosts != null && FrameDelivery(observation.id, observation.tags, hosts) in recoveries) continue
      // Native layout callbacks can enqueue both resize signals with the same
      // frame sample (or neither has a sample yet). Coalesce delivery while
      // keeping both bindings and their baselines independent.
      if (samples != null && hosts != null && (signal == Signal.ANCESTOR_RESIZE || signal == Signal.ELEMENT_RESIZE)) {
        val delivered = deliveredResizes ?: mutableSetOf<FrameDelivery>().also { deliveredResizes = it }
        if (!delivered.add(FrameDelivery(observation.id, observation.tags, hosts))) continue
      }
      emit(observation, hosts, samples)
    }
    syncCallbacks()
  }

  // After the initial frame retries, unresolved hosts are checked on the main queue at a lower cadence.
  private val retryCallback = Runnable {
    retryScheduled = false
    if (paused || invalidated) return@Runnable
    val now = SystemClock.uptimeMillis()
    val recoveredGroups = mutableSetOf<String>()
    for (observation in observations.values.toList()) {
      if (observation.retryUntil in 1..now) {
        recoverHosts(observation) { hosts ->
          if (recoveredGroups.add(observation.id)) emit(observation, hosts)
        }
      }
    }
    syncCallbacks()
  }

  // Choreographer coalesces native layout callbacks and provides animation-frame baselines.
  private fun syncCallbacks() {
    if (paused || invalidated) return
    val now = SystemClock.uptimeMillis()
    if (!frameScheduled && (pending.isNotEmpty() || observations.values.any {
      it.retryUntil > now || (it.signal == Signal.ANIMATION_FRAME && it.hosts != null)
    })) {
      frameScheduled = true
      choreographer.postFrameCallback(frameCallback)
    }
    val needsRetry = observations.values.any { it.retryUntil in 1..now }
    if (needsRetry && !retryScheduled) {
      retryScheduled = true
      handler.postDelayed(retryCallback, 100)
    } else if (!needsRetry && retryScheduled) {
      handler.removeCallbacks(retryCallback)
      retryScheduled = false
    }
  }

  private fun cancelCallbacks() {
    if (frameScheduled) choreographer.removeFrameCallback(frameCallback)
    frameScheduled = false
    handler.removeCallbacks(retryCallback)
    retryScheduled = false
    pending.clear()
  }

  override fun onHostPause() {
    context.runOnUiQueueThread {
      paused = true
      cancelCallbacks()
      observations.values.forEach { it.detach() }
    }
  }

  override fun onHostResume() {
    context.runOnUiQueueThread {
      if (invalidated) return@runOnUiQueueThread
      val wasPaused = paused
      paused = false
      val recoveredGroups = mutableSetOf<String>()
      observations.values.forEach { observation ->
        val hosts = attachWhenReady(observation)
        // Resume restores each group independently of the window resize signal.
        if (wasPaused && hosts != null && recoveredGroups.add(observation.id)) emit(observation, hosts)
      }
    }
  }

  override fun onHostDestroy() {
    onHostPause()
  }

  override fun invalidate() {
    invalidated = true
    context.removeLifecycleEventListener(this)
    context.runOnUiQueueThread {
      cancelCallbacks()
      observations.values.forEach { it.detach() }
      observations.clear()
      observedPairs.clear()
    }
    super.invalidate()
  }
}
