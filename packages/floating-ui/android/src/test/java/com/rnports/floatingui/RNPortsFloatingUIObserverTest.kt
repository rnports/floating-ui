package com.rnports.floatingui

import android.app.Activity
import android.app.Dialog
import android.content.Context
import android.content.ContextWrapper
import android.content.pm.ApplicationInfo
import android.graphics.Rect
import android.graphics.RectF
import android.os.Build
import android.os.Looper
import android.view.Choreographer
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.WindowManager
import android.view.WindowManager.LayoutParams
import android.view.WindowMetrics
import android.widget.FrameLayout
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.JavaOnlyArray
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.UIManager
import com.facebook.react.bridge.WritableArray
import com.facebook.react.bridge.WritableMap
import com.facebook.react.internal.featureflags.ReactNativeFeatureFlagsForTests
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.modules.i18nmanager.I18nUtil
import com.facebook.react.uimanager.BackgroundStyleApplicator
import com.facebook.react.uimanager.DisplayMetricsHolder
import com.facebook.react.uimanager.IllegalViewOperationException
import com.facebook.react.uimanager.ReactOverflowView
import com.facebook.react.uimanager.style.LogicalEdge
import com.facebook.react.views.view.ReactViewGroup
import com.facebook.react.views.view.ReactViewManager
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.ArgumentCaptor
import org.mockito.Mockito
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows
import org.robolectric.annotation.Config
import org.robolectric.annotation.Implementation
import org.robolectric.annotation.Implements
import org.robolectric.shadows.ShadowWindowManagerImpl
import java.util.concurrent.TimeUnit

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class RNPortsFloatingUIObserverTest {
  private lateinit var activity: Activity
  private lateinit var context: ReactApplicationContext
  private lateinit var observer: RNPortsFloatingUIObserver
  private lateinit var maps: org.mockito.MockedStatic<Arguments>
  private val registeredViews = mutableMapOf<Int, View>()
  private val events = mutableListOf<WritableMap>()
  private var bridgeMapsCreated = 0

  @Test fun listViewScrollMovesReferenceWithoutChangingAncestorScrollOffsets() {
    val root = FrameLayout(activity)
    val list = android.widget.ListView(activity)
    val reference = View(activity).apply { id = 12 }
    val floating = View(activity).apply { id = 14 }
    register(reference, floating)
    list.adapter = object : android.widget.BaseAdapter() {
      override fun getCount() = 20
      override fun getItem(position: Int): Any = position
      override fun getItemId(position: Int) = position.toLong()
      override fun getView(position: Int, convertView: View?, parent: android.view.ViewGroup): View {
        val row = if (position == 0) reference else View(activity)
        row.layoutParams = android.widget.AbsListView.LayoutParams(-1, 120)
        return row
      }
    }
    root.addView(list, FrameLayout.LayoutParams(240, 240))
    root.addView(floating, FrameLayout.LayoutParams(20, 20))
    activity.setContentView(root)
    advanceMainThread(40)
    root.measure(View.MeasureSpec.makeMeasureSpec(400, View.MeasureSpec.EXACTLY),
      View.MeasureSpec.makeMeasureSpec(600, View.MeasureSpec.EXACTLY))
    root.layout(0, 0, 400, 600)
    assertTrue(reference.isAttachedToWindow)
    observer.bindAncestorScroll("scroll", 12, 14)
    observer.bindLayoutShift("move", 12, 14)
    advanceMainThread(40)
    events.clear()
    val ancestors = generateSequence(reference.parent as? View) { it.parent as? View }.toList()
    val offsets = ancestors.map { it.scrollX to it.scrollY }
    val oldTop = reference.top
    var notified = false
    reference.viewTreeObserver.addOnScrollChangedListener { notified = true }
    list.scrollListBy(15)
    assertEquals(oldTop - 15, reference.top)
    assertEquals(offsets, ancestors.map { it.scrollX to it.scrollY })
    val attached = View::class.java.getDeclaredField("mAttachInfo").apply { isAccessible = true }.get(list)
    val scrolled = attached.javaClass.getDeclaredField("mViewScrollChanged").apply { isAccessible = true }
    assertTrue("ListView requested a ViewTreeObserver scroll dispatch", scrolled.getBoolean(attached))
    val tree = list.viewTreeObserver
    tree.javaClass.getDeclaredMethod("dispatchOnScrollChanged").apply { isAccessible = true }.invoke(tree)
    advanceMainThread(64)
    assertTrue("The ViewTreeObserver saw the scroll", notified)
    assertEquals(listOf("move", "scroll"), events.mapNotNull { it.getString("id") }.sorted())
  }

  @Test fun layoutShiftOnlyFollowsScrollingReference() {
    val scene = createScene()
    observer.bindLayoutShift("move", 12, 14)
    val initial = measure().getMap("reference")!!.getDouble("x")
    scene.referenceParent.scrollTo(10, 0)
    val tree = scene.reference.viewTreeObserver
    val dispatch = tree.javaClass.getDeclaredMethod("dispatchOnScrollChanged").apply { isAccessible = true }
    dispatch.invoke(tree)
    advanceMainThread(40)
    assertEquals("move", events.single().getString("id"))
    assertEquals(initial - 10, snapshot().getMap("reference")!!.getDouble("x"), 0.01)

    events.clear()
    observer.unbindGroup("move")
    scene.referenceParent.scrollTo(20, 0)
    dispatch.invoke(tree)
    advanceMainThread(40)
    assertTrue(events.isEmpty())
  }

  @Test fun measureUsesRegisteredHostWhenNativeSiblingHasSameId() {
    val scene = createScene()
    val initial = measure().getMap("reference")!!
    val root = scene.referenceParent.parent as FrameLayout
    val unrelated = View(activity).apply { id = 12 }
    root.addView(unrelated, 0)
    unrelated.layout(200, 10, 220, 30)
    assertEquals(initial, measure().getMap("reference"))
  }

  @Test fun windowScrollNotifiesOnlyWhenSubscribedInputsChange() {
    val scene = createScene()
    val root = scene.floatingParent.parent as FrameLayout
    val unrelated = FrameLayout(activity)
    root.addView(unrelated)
    observer.bindAncestorScroll("scroll", 12, 14)
    val tree = root.viewTreeObserver
    val dispatch = tree.javaClass.getDeclaredMethod("dispatchOnScrollChanged").apply { isAccessible = true }

    unrelated.scrollTo(15, 0)
    dispatch.invoke(tree)
    advanceMainThread(40)
    assertTrue(events.isEmpty())

    val initial = measure().getMap("origin")!!.getDouble("x")
    scene.floatingParent.offsetLeftAndRight(15)
    dispatch.invoke(tree)
    advanceMainThread(40)
    assertEquals("scroll", events.single().getString("id"))
    assertEquals(initial + 15, snapshot().getMap("origin")!!.getDouble("x"), 0.01)
  }

  @Test fun detachedHostEmitsBeforeReattachment() {
    val scene = createScene()
    observer.bindLayoutShift("move", 12, 14)
    measure()
    advanceMainThread(40)
    events.clear()

    scene.floatingParent.removeView(scene.floating)
    advanceMainThread(40)
    assertEquals(1, events.size)
    assertTrue(events.single().getBoolean("detached"))
    assertFalse(events.single().hasKey("geometry"))

    scene.floatingParent.addView(scene.floating, FrameLayout.LayoutParams(80, 30))
    scene.floating.layout(0, 0, 80, 30)
    assertTrue(scene.floating.isAttachedToWindow)
    advanceMainThread(650)
    assertEquals(2, events.size)
    assertTrue(events.last().hasKey("geometry"))
  }

  @Before fun setUp() {
    activity = Robolectric.buildActivity(Activity::class.java).setup().visible().get()
    val emitter = DeviceEventManagerModule.RCTDeviceEventEmitter { _, data ->
      val payload = data as WritableMap
      events.add(payload)
    }
    context = Mockito.mock(ReactApplicationContext::class.java)
    val uiManager = Mockito.mock(UIManager::class.java)
    Mockito.`when`(context.hasActiveReactInstance()).thenReturn(true)
    Mockito.`when`(context.getFabricUIManager()).thenReturn(uiManager)
    Mockito.`when`(uiManager.resolveView(Mockito.anyInt())).thenAnswer {
      val tag = it.getArgument<Int>(0)
      registeredViews[tag] ?: throw IllegalViewOperationException("Missing view $tag")
    }
    Mockito.`when`(context.resources).thenReturn(activity.resources)
    Mockito.`when`(context.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java))
      .thenReturn(emitter)
    Mockito.doAnswer {
      (it.arguments[0] as Runnable).run()
      null
    }.`when`(context).runOnUiQueueThread(Mockito.any(Runnable::class.java))
    maps = Mockito.mockStatic(Arguments::class.java)
    maps.`when`<WritableMap> { Arguments.createMap() }.thenAnswer {
      bridgeMapsCreated++
      JavaOnlyMap()
    }
    maps.`when`<WritableArray> { Arguments.createArray() }.thenAnswer { JavaOnlyArray() }
    observer = RNPortsFloatingUIObserver(context)
  }

  @After fun tearDown() {
    observer.invalidate()
    maps.close()
    activity.finish()
  }

  private fun read(action: (Promise) -> Unit): ReadableMap {
    val promise = Mockito.mock(Promise::class.java)
    action(promise)
    val result = ArgumentCaptor.forClass(ReadableMap::class.java)
    Mockito.verify(promise).resolve(result.capture())
    return result.value
  }

  private fun measure(reference: Int = 12, floating: Int = 14) = read { observer.measure(reference, floating, it) }
  private fun snapshot() = events.last().getMap("geometry")!!

  @Test fun scrollNotifiesWithoutDemandAndThenIncludesOnlyWhatWasRead() {
    val scene = createScene()
    observer.bindAncestorScroll("scroll", 12, 14)
    observer.bindElementResize("element", 12, 14, JavaOnlyArray.of(14))
    advanceMainThread(40)
    assertTrue(events.isEmpty())
    fun scrollTo(x: Int) {
      scene.referenceParent.scrollTo(x, 0)
      val tree = scene.referenceParent.viewTreeObserver
      tree.javaClass.getDeclaredMethod("dispatchOnScrollChanged").apply { isAccessible = true }.invoke(tree)
      advanceMainThread(40)
    }
    scrollTo(10)
    assertEquals("scroll", events.single().getString("id"))
    assertFalse(events.single().hasKey("geometry"))
    val measured = measure()
    assertFalse(measured.hasKey("referenceDimensions"))
    assertFalse(measured.hasKey("floatingClipping"))
    read { observer.getClippingGeometry(12, 14, "reference", false, it) }
    scrollTo(20)
    assertEquals(measured.getMap("reference")!!.getDouble("x") - 10,
      snapshot().getMap("reference")!!.getDouble("x"), 0.01)
    assertEquals(measured.getMap("origin"), snapshot().getMap("origin"))
    assertFalse(snapshot().hasKey("floatingClipping"))
    assertFalse(snapshot().getMap("referenceClipping")!!.getBoolean("includesAncestors"))
    read { observer.getClippingGeometry(12, 14, "reference", true, it) }
    scrollTo(30)
    assertTrue(snapshot().getMap("referenceClipping")!!.getBoolean("includesAncestors"))
    assertTrue(snapshot().getMap("referenceClipping")!!.getArray("ancestors")!!.size() > 0)
    observer.unbindGroup("scroll")
    scrollTo(40)
    assertEquals(3, events.size)
  }

  @Test fun scrollAndLayoutShiftSampleThePairOncePerFrame() {
    val scene = createScene()
    observer.bindAncestorScroll("scroll", 12, 14)
    observer.bindLayoutShift("move", 12, 14)
    measure()
    read { observer.getClippingGeometry(12, 14, "reference", true, it) }

    val tree = scene.reference.viewTreeObserver
    val dispatch = tree.javaClass.getDeclaredMethod("dispatchOnScrollChanged").apply { isAccessible = true }
    fun scrollTo(x: Int): Int {
      val before = bridgeMapsCreated
      scene.referenceParent.scrollTo(x, 0)
      dispatch.invoke(tree)
      advanceMainThread(64)
      return bridgeMapsCreated - before
    }

    val both = scrollTo(10)
    assertEquals(listOf("move", "scroll"), events.mapNotNull { it.getString("id") }.sorted())
    assertTrue(events.all { it.hasKey("geometry") })
    assertEquals(events[0].getMap("geometry"), events[1].getMap("geometry"))

    observer.unbindGroup("move")
    events.clear()
    val scrollOnly = scrollTo(20)
    assertEquals("scroll", events.single().getString("id"))
    assertEquals(scrollOnly + 1, both) // Only the second event envelope is built separately.
  }

  @Test fun scrollAndLayoutShiftEmitOnlyOncePerGroupInTheSameFrame() {
    val scene = createScene()
    observer.bindAncestorScroll("both", 12, 14)
    observer.bindLayoutShift("both", 12, 14)
    observer.bindLayoutShift("only-move", 12, 14)
    measure()
    val tree = scene.reference.viewTreeObserver
    val dispatch = tree.javaClass.getDeclaredMethod("dispatchOnScrollChanged").apply { isAccessible = true }

    scene.referenceParent.scrollTo(10, 0)
    dispatch.invoke(tree)
    advanceMainThread(64)
    assertEquals(listOf("both", "only-move"), events.mapNotNull { it.getString("id") }.sorted())
    assertEquals(events[0].getMap("geometry"), events[1].getMap("geometry"))

    events.clear()
    scene.reference.layout(15, 15, 55, 35)
    advanceMainThread(64)
    assertEquals(listOf("both", "only-move"), events.mapNotNull { it.getString("id") }.sorted())
  }

  @Test fun standaloneReadDoesNotSeedFutureObservation() {
    val scene = createScene()
    assertTrue(measure().hasKey("reference"))
    observer.bindElementResize("resize", 12, 14, JavaOnlyArray.of(14))
    scene.floating.layout(30, 40, 90, 60)
    advanceMainThread(64)
    assertFalse(events.single().hasKey("geometry"))
  }

  @Test fun ancestorAndElementResizeDeliverOneSnapshotPerGroupInTheSameFrame() {
    val scene = createScene()
    observer.bindAncestorResize("both", 12, 14)
    observer.bindElementResize("both", 12, 14, JavaOnlyArray.of(12, 14))
    observer.bindElementResize("only-element", 12, 14, JavaOnlyArray.of(12, 14))
    measure()

    val frame = RNPortsFloatingUIObserver::class.java.getDeclaredField("frameCallback").apply {
      isAccessible = true
    }.get(observer) as Choreographer.FrameCallback
    val parent = scene.floatingParent
    val floating = scene.floating
    parent.layout(parent.left, parent.top, parent.right + 30, parent.bottom)
    floating.layout(floating.left, floating.top, floating.right + 20, floating.bottom)
    frame.doFrame(0L)
    assertEquals(listOf("both", "only-element"), events.mapNotNull { it.getString("id") }.sorted())
    assertEquals(events[0].getMap("geometry"), events[1].getMap("geometry"))

    events.clear()
    floating.layout(floating.left, floating.top, floating.right + 20, floating.bottom)
    frame.doFrame(16_000_000L)
    assertEquals(listOf("both", "only-element"), events.mapNotNull { it.getString("id") }.sorted())
    assertEquals(events[0].getMap("geometry"), events[1].getMap("geometry"))
  }

  @Test fun elementResizeCoalescesBeforeAFrameAndReportsLaterFloatingChanges() {
    val scene = createScene()
    observer.bindElementResize("resize", 12, 14, JavaOnlyArray.of(12, 14))
    measure()
    scene.reference.layout(10, 15, 60, 45)
    scene.floating.layout(30, 40, 90, 60)
    advanceMainThread(64)
    assertEquals(1, events.size)
    assertEquals(60.0, snapshot().getMap("floating")!!.getDouble("width"), 0.01)

    scene.floating.layout(30, 40, 110, 60)
    advanceMainThread(64)
    assertEquals(2, events.size)
    assertEquals(80.0, snapshot().getMap("floating")!!.getDouble("width"), 0.01)
  }

  @Test fun aQueuedFrameDoesNotEmitWhileInvalidationCleanupIsWaiting() {
    val scene = createScene()
    observer.bindElementResize("resize", 12, 14, JavaOnlyArray.of(14))
    measure()
    scene.floating.layout(30, 40, 90, 60)

    // A React thread can invalidate the module while the UI frame is queued.
    lateinit var cleanup: Runnable
    Mockito.doAnswer {
      cleanup = it.getArgument(0)
      null
    }.doAnswer {
      it.getArgument<Runnable>(0).run()
      null
    }.`when`(context).runOnUiQueueThread(Mockito.any(Runnable::class.java))
    observer.invalidate()
    try {
      advanceMainThread(40)
      assertTrue(events.isEmpty())
    } finally {
      cleanup.run()
    }
    scene.floating.layout(30, 40, 110, 60)
    advanceMainThread(40)
    assertTrue(events.isEmpty())
  }

  @Test fun floatingResizeIsStillDeliveredWhenAPauseCancelsTheReferenceResizeFrame() {
    val scene = createScene()
    observer.bindElementResize("resize", 12, 14, JavaOnlyArray.of(12, 14))
    measure()
    scene.reference.layout(10, 15, 60, 45)
    observer.onHostPause()
    advanceMainThread(64)
    observer.onHostResume()
    advanceMainThread(64)
    assertEquals(1, events.size)
    assertEquals(40.0, snapshot().getMap("floating")!!.getDouble("width"), 0.01)

    scene.floating.layout(30, 40, 110, 60)
    advanceMainThread(64)
    assertEquals(2, events.size)
    assertEquals(80.0, snapshot().getMap("floating")!!.getDouble("width"), 0.01)
  }

  @Test fun layoutShiftTracksDirectLayoutOffsetsBeforeDrawing() {
    val scene = createScene()
    val initialY = measure().getMap("reference")!!.getDouble("y")
    observer.bindLayoutShift("move", 12, 14)

    scene.reference.offsetTopAndBottom(40)
    assertEquals(initialY + 40, measure().getMap("reference")!!.getDouble("y"), 0.01)
    scene.reference.viewTreeObserver.dispatchOnPreDraw()
    advanceMainThread(64)
    assertEquals(listOf("move"), events.map { it.getString("id") })

    scene.reference.viewTreeObserver.dispatchOnPreDraw()
    advanceMainThread(64)
    assertEquals(1, events.size)
  }

  @Test fun layoutShiftTracksClippingWithAnUnchangedReferenceRect() {
    val scene = createScene()
    val initial = measure().getMap("reference")
    observer.bindLayoutShift("move", 12, 14)
    scene.referenceParent.translationY = 60f
    scene.reference.translationY = -60f
    assertEquals(initial, measure().getMap("reference"))
    scene.reference.viewTreeObserver.dispatchOnPreDraw()
    advanceMainThread(64)
    assertEquals(listOf("move"), events.map { it.getString("id") })
  }

  @Test fun layoutShiftTracksTransformsWithoutFramePolling() {
    val scene = createScene()
    val initialX = measure().getMap("reference")!!.getDouble("x")
    observer.bindLayoutShift("move", 12, 14)
    val tree = scene.reference.viewTreeObserver
    fun draw() {
      tree.dispatchOnPreDraw()
      advanceMainThread(40)
    }
    draw()
    assertTrue(events.isEmpty())

    scene.reference.translationX = 40f
    assertEquals(initialX + 40, measure().getMap("reference")!!.getDouble("x"), 0.01)
    draw()
    assertEquals("move", events.single().getString("id"))
    assertEquals(initialX + 40, snapshot().getMap("reference")!!.getDouble("x"), 0.01)

    scene.referenceParent.translationX = 20f
    draw()
    assertEquals(2, events.size)
    assertEquals(initialX + 60, snapshot().getMap("reference")!!.getDouble("x"), 0.01)

    scene.floating.translationX = 60f
    draw()
    assertEquals(2, events.size)

    observer.unbindGroup("move")
    scene.reference.translationX = 0f
    draw()
    assertEquals(2, events.size)
  }

  @Test fun layoutShiftTracksAncestorMovementAndResizeTracksOnlyTargets() {
    val scene = createScene()
    observer.bindLayoutShift("move", 12, 14)
    measure()
    observer.bindAncestorResize("ancestor", 12, 14)
    observer.bindElementResize("element", 12, 14, JavaOnlyArray.of(14))
    scene.referenceParent.layout(30, 10, 130, 110)
    advanceMainThread(40)
    assertEquals(listOf("move"), events.map { it.getString("id") })
    events.clear()
    scene.floating.layout(30, 40, 90, 60)
    advanceMainThread(40)
    assertEquals(listOf("element"), events.map { it.getString("id") })
    assertEquals(60.0, snapshot().getMap("floating")!!.getDouble("width"), 0.01)
  }

  @Test fun layoutShiftTracksFloatingPositioningOriginWithoutReferenceMovement() {
    val scene = createScene()
    observer.bindLayoutShift("move", 12, 14)
    val initial = measure()
    observer.bindAncestorResize("resize", 12, 14)
    assertTrue(events.isEmpty())

    scene.floatingParent.offsetLeftAndRight(25)
    // Dispatch the normal layout signal even though the reference rect is unchanged.
    scene.floatingParent.viewTreeObserver.dispatchOnGlobalLayout()
    advanceMainThread(40)

    assertEquals(listOf("move"), events.map { it.getString("id") })
    assertEquals(initial.getMap("reference"), snapshot().getMap("reference"))
    assertEquals(initial.getMap("origin")!!.getDouble("x") + 25,
      snapshot().getMap("origin")!!.getDouble("x"), 0.01)

    scene.floating.translationX += 12f
    scene.floatingParent.viewTreeObserver.dispatchOnGlobalLayout()
    advanceMainThread(40)
    assertEquals(1, events.size)
  }

  @Test fun layoutShiftTracksFloatingOriginWithoutAReferenceHost() {
    val scene = createScene()
    observer.bindLayoutShift("virtual", 0, 14)
    val initial = measure(reference = 0).getMap("origin")!!.getDouble("x")
    scene.floatingParent.offsetLeftAndRight(25)
    scene.floatingParent.viewTreeObserver.dispatchOnGlobalLayout()
    advanceMainThread(40)
    assertEquals("virtual", events.single().getString("id"))
    assertEquals(initial + 25, snapshot().getMap("origin")!!.getDouble("x"), 0.01)

    events.clear()
    scene.floatingParent.scrollTo(10, 0)
    val tree = scene.floatingParent.viewTreeObserver
    tree.javaClass.getDeclaredMethod("dispatchOnScrollChanged").apply { isAccessible = true }.invoke(tree)
    advanceMainThread(40)
    assertEquals("virtual", events.single().getString("id"))
    assertEquals(initial + 15, snapshot().getMap("origin")!!.getDouble("x"), 0.01)
  }

  @Test fun oneUnbindRemovesEverySourceInTheGroup() {
    val scene = createScene()
    observer.bindLayoutShift("first", 12, 14)
    observer.bindElementResize("first", 12, 14, JavaOnlyArray.of(14))
    observer.bindLayoutShift("second", 12, 14)

    scene.referenceParent.layout(30, 10, 130, 110)
    advanceMainThread(40)
    assertEquals(listOf("first", "second"), events.mapNotNull { it.getString("id") }.sorted())
    events.clear()
    scene.floating.layout(30, 40, 90, 60)
    advanceMainThread(40)
    assertEquals(listOf("first"), events.map { it.getString("id") })

    events.clear()
    scene.floating.layout(30, 40, 100, 60)
    observer.unbindGroup("first")
    scene.referenceParent.layout(50, 10, 150, 110)
    advanceMainThread(40)
    assertEquals(listOf("second"), events.map { it.getString("id") })
  }

  @Test fun imeInsetsUseStationaryWindowBoundsWhenAndroidPansTheContent() {
    val scene = createScene()
    activity.window.setSoftInputMode(android.view.WindowManager.LayoutParams.SOFT_INPUT_ADJUST_PAN)
    val root = scene.reference.rootView
    val platform = FloatingGeometry()
    val rootParent = root.parent
    val scrollY = rootParent.javaClass.getDeclaredField("mCurScrollY").apply { isAccessible = true }
    val referenceBeforePan = platform.getBoundingClientRect(scene.reference)
    val imeInsets = WindowInsetsCompat.Builder()
      .setInsets(WindowInsetsCompat.Type.statusBars(), Insets.of(0, 24, 0, 0))
      .setVisible(WindowInsetsCompat.Type.statusBars(), true)
      .setInsets(WindowInsetsCompat.Type.navigationBars(), Insets.of(0, 0, 0, 16))
      .setVisible(WindowInsetsCompat.Type.navigationBars(), true)
      .setInsets(WindowInsetsCompat.Type.ime(), Insets.of(0, 0, 0, 240))
      .setVisible(WindowInsetsCompat.Type.ime(), true)
      .build()
    Mockito.mockStatic(ViewCompat::class.java).use { insets ->
      insets.`when`<WindowInsetsCompat> { ViewCompat.getRootWindowInsets(root) }.thenReturn(imeInsets)
      val viewports = platform.getClippingGeometry(root, false).viewports
      assertEquals(RectF(0f, 24f, 400f, 360f), viewports.visual)
      assertEquals(RectF(0f, 24f, 400f, 584f), viewports.layout)

      scrollY.setInt(rootParent, 100)
      assertEquals(referenceBeforePan.top - 100, platform.getBoundingClientRect(scene.reference).top, 0.01f)
      assertEquals(viewports, platform.getViewports(root))
    }
  }

  @Test fun layoutViewportChangesTriggerUpdatesEvenWhenImeKeepsVisualViewportFixed() {
    val scene = createScene()
    val root = scene.reference.rootView
    val navigationBars = WindowInsetsCompat.Type.navigationBars()
    val ime = WindowInsetsCompat.Type.ime()
    fun insets(bottom: Int) = WindowInsetsCompat.Builder()
      .setInsets(navigationBars, Insets.of(0, 0, 0, bottom))
      .setVisible(navigationBars, true)
      .setInsets(ime, Insets.of(0, 0, 0, 240))
      .setVisible(ime, true)
      .build()

    Mockito.mockStatic(ViewCompat::class.java).use { viewCompat ->
      var currentInsets = insets(16)
      viewCompat.`when`<WindowInsetsCompat> { ViewCompat.getRootWindowInsets(root) }
        .thenAnswer { currentInsets }
      observer.bindLayoutShift("move", 12, 14)
      val before = FloatingGeometry().getViewports(root)

      currentInsets = insets(32)
      val after = FloatingGeometry().getViewports(root)
      assertEquals(before.visual, after.visual)
      assertFalse(before.layout == after.layout)
      root.viewTreeObserver.dispatchOnGlobalLayout()
      advanceMainThread(40)
      assertEquals("move", events.single().getString("id"))
    }
  }

  @Config(sdk = [29, 30, 33], qualifiers = "w400dp-h600dp-mdpi")
  @Test fun layoutViewportKeepsAvailableWindowHeightWhenImeResizesTheDecor() {
    assertLayoutViewportKeepsAvailableWindowHeight(LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
  }

  @Config(sdk = [30], qualifiers = "w400dp-h600dp-mdpi", shadows = [CountingWindowMetrics::class])
  @Test fun layoutViewportStaysStableWhenImeFitsButCutoutDoesNot() {
    assertLayoutViewportWithCutout(LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS,
      width = 400, height = 600, implicitTopInset = 0)
  }

  @Config(sdk = [30], qualifiers = "w400dp-h600dp-port-mdpi", shadows = [CountingWindowMetrics::class])
  @Test fun layoutViewportIncludesShortEdgeCutoutInPortrait() {
    assertLayoutViewportWithCutout(LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES,
      width = 400, height = 600, implicitTopInset = 0)
  }

  @Config(sdk = [30], qualifiers = "w600dp-h400dp-land-mdpi", shadows = [CountingWindowMetrics::class])
  @Test fun layoutViewportExcludesLongEdgeCutoutInLandscape() {
    assertLayoutViewportWithCutout(LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES,
      width = 600, height = 400, implicitTopInset = 24)
  }

  private fun assertLayoutViewportWithCutout(cutoutMode: Int, width: Int, height: Int, implicitTopInset: Int) {
    activity.window.apply {
      addFlags(LayoutParams.FLAG_FULLSCREEN)
      setLayout(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT)
    }
    val root = createScene().reference.rootView
    val params = (root.layoutParams as LayoutParams).apply {
      // Isolate the cutout modes from the in-screen system bar exception.
      @Suppress("DEPRECATION")
      val layoutInsetDecor = LayoutParams.FLAG_LAYOUT_INSET_DECOR
      flags = flags and layoutInsetDecor.inv()
      fitInsetsTypes = WindowInsets.Type.ime()
      fitInsetsSides = WindowInsets.Side.all()
      layoutInDisplayCutoutMode = cutoutMode
    }
    CountingWindowMetrics.cutoutOnly = true
    try {
      Mockito.mockStatic(ViewCompat::class.java).use { mock ->
        mock.`when`<WindowInsetsCompat> { ViewCompat.getRootWindowInsets(root) }
          .thenReturn(WindowInsetsCompat.Builder()
            .setInsets(WindowInsetsCompat.Type.displayCutout(), Insets.of(0, 24, 0, 0)).build())
        fun assertStableLayout(topInset: Int) {
          val layoutHeight = height - topInset
          root.layout(0, 0, width, layoutHeight)
          val before = read { observer.getClippingGeometry(12, 14, "floating", false, it) }
          assertEquals(layoutHeight.toDouble(), before.getMap("layoutViewport")!!.getDouble("height"), 0.01)

          val resizedHeight = layoutHeight - 240
          root.layout(0, 0, width, resizedHeight)
          val after = read { observer.getClippingGeometry(12, 14, "floating", false, it) }
          assertEquals(resizedHeight.toDouble(), after.getMap("viewport")!!.getDouble("height"), 0.01)
          assertEquals(before.getMap("layoutViewport"), after.getMap("layoutViewport"))
        }

        assertStableLayout(implicitTopInset)
        params.fitInsetsTypes = WindowInsets.Type.ime() or WindowInsets.Type.displayCutout()
        assertStableLayout(24)
      }
    } finally {
      CountingWindowMetrics.cutoutOnly = false
    }
  }

  @Config(sdk = [32, 33, 34])
  @Test fun layoutViewportUsesHiddenStatusBarHeightForTopCutoutOnlyOnAndroid13() {
    // Android 13's WindowLayout uses the larger of the cutout and the status bar frame.
    val top = if (Build.VERSION.SDK_INT == Build.VERSION_CODES.TIRAMISU) 32 else 24
    assertLayoutViewportWithStatusBar(LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_NEVER,
      topCutout = 24, expectedTop = top)
    assertLayoutViewportWithStatusBar(LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_DEFAULT,
      topCutout = 24, expectedTop = top)
  }

  @Config(sdk = [33])
  @Test fun layoutViewportDoesNotReserveHiddenStatusBarWithoutATopCutoutConstraint() {
    assertLayoutViewportWithStatusBar(LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_NEVER,
      topCutout = 0, expectedTop = 0)
    assertLayoutViewportWithStatusBar(LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS,
      topCutout = 24, expectedTop = 0)
  }

  @Config(sdk = [30, 31, 32, 33, 34, 35])
  @Test fun layoutViewportUsesActualTopEdgeForInScreenDecor() {
    val mode = LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_DEFAULT
    val constrainedTop = if (Build.VERSION.SDK_INT == Build.VERSION_CODES.TIRAMISU) 32 else 24
    assertLayoutViewportWithStatusBar(mode, topCutout = 24, expectedTop = constrainedTop, inScreenDecor = true)
    // The window policy can relax the cutout before the requested status bar becomes visible.
    assertLayoutViewportWithStatusBar(mode, topCutout = 24, expectedTop = 0, inScreenDecor = true,
      statusBarRequested = true)
    assertLayoutViewportWithStatusBar(mode, topCutout = 24, expectedTop = 32, inScreenDecor = true,
      statusBarVisible = true)
  }

  @Config(sdk = [30, 31, 32, 33, 34, 35])
  @Suppress("DEPRECATION")
  @Test fun layoutViewportPreservesBottomCutoutDecisionWhenImeShortensInScreenDecor() {
    val bounds = Rect(0, 40, 400, 640)
    val navigationBars = WindowInsets.Type.navigationBars()
    val cutout = WindowInsets.Type.displayCutout()
    val manager = Mockito.mock(WindowManager::class.java)
    val hostContext = object : ContextWrapper(activity) {
      override fun getSystemService(name: String): Any? =
        if (name == Context.WINDOW_SERVICE) manager else super.getSystemService(name)
    }
    val decor = object : FrameLayout(hostContext) {
      var pan = 0

      override fun getLocationInWindow(outLocation: IntArray) {
        outLocation[0] = 0
        outLocation[1] = pan
      }

      override fun getLocationOnScreen(outLocation: IntArray) {
        getLocationInWindow(outLocation)
        outLocation[1] += bounds.top
      }
    }
    val params = LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT,
      LayoutParams.TYPE_BASE_APPLICATION, LayoutParams.FLAG_LAYOUT_IN_SCREEN or LayoutParams.FLAG_LAYOUT_INSET_DECOR,
      -1)
    decor.layoutParams = params

    Mockito.mockStatic(ViewCompat::class.java).use { mock ->
      for (barHeight in listOf(16, 24, 32)) {
        fun viewports(geometry: FloatingGeometry, decorHeight: Int, barVisible: Boolean, keyboardOpen: Boolean): ViewportRects {
          val visibleBarHeight = if (barVisible) barHeight else 0
          val ime = WindowInsets.Type.ime()
          val metricsInsets = WindowInsets.Builder()
            .setInsets(cutout, android.graphics.Insets.of(0, 0, 0, 24))
            .setVisible(cutout, true)
            .setInsets(navigationBars, android.graphics.Insets.of(0, 0, 0, visibleBarHeight))
            .setInsetsIgnoringVisibility(navigationBars, android.graphics.Insets.of(0, 0, 0, barHeight))
            .setVisible(navigationBars, barVisible)
            .setInsets(ime, android.graphics.Insets.of(0, 0, 0, if (keyboardOpen) 240 else 0))
            .setVisible(ime, keyboardOpen)
            .build()
          Mockito.`when`(manager.currentWindowMetrics).thenReturn(WindowMetrics(bounds, metricsInsets))
          val rootBarHeight = maxOf(0, visibleBarHeight - (bounds.height() - decorHeight))
          mock.`when`<WindowInsetsCompat> { ViewCompat.getRootWindowInsets(decor) }
            .thenReturn(WindowInsetsCompat.Builder()
              .setInsets(WindowInsetsCompat.Type.navigationBars(), Insets.of(0, 0, 0, rootBarHeight)).build())
          decor.pan = if (keyboardOpen) -20 else 0
          decor.layout(0, 0, 400, decorHeight)
          return geometry.getViewports(decor)
        }

        val requestedBarFrame = if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM || barHeight >= 24)
          600 else 576
        val geometry = FloatingGeometry()
        params.fitInsetsTypes = WindowInsets.Type.ime()
        val hidden = viewports(geometry, 576, barVisible = false, keyboardOpen = false)
        assertEquals(RectF(0f, 0f, 400f, 576f), hidden.layout)
        // The keyboard can force the bar visible while the app still requests it hidden.
        val forced = viewports(geometry, 360, barVisible = true, keyboardOpen = true)
        assertEquals(RectF(0f, 0f, 400f, (minOf(576, 600 - barHeight)).toFloat()), forced.layout)
        assertEquals(hidden, viewports(geometry, 576, barVisible = false, keyboardOpen = false))

        // The frame can enter the cutout as soon as the app requests the bar.
        val requested = viewports(geometry, requestedBarFrame, barVisible = false, keyboardOpen = false)
        assertEquals(RectF(0f, 0f, 400f, requestedBarFrame.toFloat()), requested.layout)
        val opened = viewports(geometry, 360, barVisible = false, keyboardOpen = true)
        assertEquals("hidden requested bar of ${barHeight}px", requested.layout, opened.layout)
        assertEquals(RectF(0f, 0f, 400f, 360f), opened.visual)
        assertEquals(requested, viewports(geometry, requestedBarFrame, barVisible = false, keyboardOpen = false))

        // Record the frame edge even when the visible bar covers the cutout.
        val initiallyVisible = FloatingGeometry()
        val shown = viewports(initiallyVisible, requestedBarFrame, barVisible = true, keyboardOpen = false)
        assertEquals(RectF(0f, 0f, 400f, minOf(requestedBarFrame, 600 - barHeight).toFloat()), shown.layout)
        assertEquals(requested.layout, viewports(initiallyVisible, 360, barVisible = false, keyboardOpen = true).layout)

        val firstRead = viewports(FloatingGeometry(), 360, barVisible = true, keyboardOpen = true)
        assertEquals(shown.layout, firstRead.layout)
        val firstReadWithBarHidden = viewports(FloatingGeometry(), 360, barVisible = false, keyboardOpen = true)
        assertEquals(hidden.layout, firstReadWithBarHidden.layout)

        params.fitInsetsTypes = WindowInsets.Type.ime() or cutout
        val explicitlyFitted = FloatingGeometry()
        val fitted = viewports(explicitlyFitted, 576, barVisible = false, keyboardOpen = false)
        assertEquals(hidden.layout, fitted.layout)
        assertEquals(fitted.layout, viewports(explicitlyFitted, 360, barVisible = false, keyboardOpen = true).layout)
      }
    }
  }

  @Suppress("DEPRECATION")
  private fun assertLayoutViewportWithStatusBar(cutoutMode: Int, topCutout: Int, expectedTop: Int,
    inScreenDecor: Boolean = false, statusBarVisible: Boolean = false,
    statusBarRequested: Boolean = statusBarVisible) {
    val statusBarHeight = 32
    val statusBarType = WindowInsets.Type.statusBars()
    val visibleStatusBarTop = if (statusBarVisible) statusBarHeight else 0
    val metricsInsets = WindowInsets.Builder()
      .setInsets(WindowInsets.Type.displayCutout(), android.graphics.Insets.of(0, topCutout, 0, 0))
      .setVisible(WindowInsets.Type.displayCutout(), topCutout > 0)
      .setInsets(statusBarType, android.graphics.Insets.of(0, visibleStatusBarTop, 0, 0))
      .setInsetsIgnoringVisibility(statusBarType, android.graphics.Insets.of(0, statusBarHeight, 0, 0))
      .setVisible(statusBarType, statusBarVisible)
      .build()
    val metricsBounds = Rect(0, 40, 400, 640)
    val manager = Mockito.mock(WindowManager::class.java)
    Mockito.`when`(manager.currentWindowMetrics).thenReturn(WindowMetrics(metricsBounds, metricsInsets))
    val hostContext = object : ContextWrapper(activity) {
      override fun getSystemService(name: String): Any? =
        if (name == Context.WINDOW_SERVICE) manager else super.getSystemService(name)
    }
    val decorTop = expectedTop - visibleStatusBarTop
    val decor = object : FrameLayout(hostContext) {
      var windowY = 0

      override fun getLocationInWindow(outLocation: IntArray) {
        outLocation[0] = 0
        outLocation[1] = windowY
      }

      override fun getLocationOnScreen(outLocation: IntArray) {
        getLocationInWindow(outLocation)
        outLocation[1] += metricsBounds.top + decorTop
      }
    }.apply {
      layoutParams = LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT,
        LayoutParams.TYPE_BASE_APPLICATION, 0, -1).apply {
        if (!statusBarRequested) flags = LayoutParams.FLAG_FULLSCREEN
        if (inScreenDecor) flags = flags or LayoutParams.FLAG_LAYOUT_IN_SCREEN or LayoutParams.FLAG_LAYOUT_INSET_DECOR
        layoutInDisplayCutoutMode = cutoutMode
        fitInsetsTypes = WindowInsets.Type.ime()
        fitInsetsSides = WindowInsets.Side.all()
      }
    }
    Mockito.mockStatic(ViewCompat::class.java).use { mock ->
      mock.`when`<WindowInsetsCompat> { ViewCompat.getRootWindowInsets(decor) }
        .thenReturn(WindowInsetsCompat.Builder()
          .setInsets(WindowInsetsCompat.Type.statusBars(), Insets.of(0, visibleStatusBarTop, 0, 0)).build())
      val geometry = FloatingGeometry()
      decor.layout(0, 0, 400, 600 - decorTop)
      val before = geometry.getViewports(decor)
      decor.windowY = -20
      decor.layout(0, 0, 400, 360 - decorTop)
      val after = geometry.getViewports(decor)

      assertEquals(RectF(0f, visibleStatusBarTop.toFloat(), 400f, (600 - decorTop).toFloat()), before.layout)
      assertEquals(before.layout, after.layout)
      assertEquals(RectF(0f, visibleStatusBarTop.toFloat(), 400f, (360 - decorTop).toFloat()), after.visual)
    }
  }

  @Config(sdk = [33], qualifiers = "w400dp-h600dp-mdpi")
  @Test fun layoutViewportRestoresImeShortenedFullscreenWindowWithCompatFit() {
    val dialog = Dialog(activity, android.R.style.Theme_Material_Light_Dialog)
    try {
      val root = FrameLayout(activity)
      val reference = View(activity).apply { id = 12 }
      val floating = View(activity).apply { id = 14 }
      register(reference, floating)
      root.addView(reference)
      root.addView(floating)
      val window = dialog.window!!
      window.addFlags(LayoutParams.FLAG_FULLSCREEN)
      window.setSoftInputMode(LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
      dialog.setContentView(root)
      window.setLayout(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT)
      dialog.show()
      advanceMainThread(20)
      val decor = window.decorView
      val params = decor.layoutParams as LayoutParams
      assertEquals(0, params.flags and LayoutParams.FLAG_LAYOUT_IN_SCREEN)
      assertTrue(params.flags and LayoutParams.FLAG_FULLSCREEN != 0)
      assertEquals(WindowInsets.Type.systemBars(), params.fitInsetsTypes)
      val adjusted = LayoutParams().apply { copyFrom(params) }
      decor.parent.javaClass.getDeclaredMethod("adjustLayoutParamsForCompatibility", LayoutParams::class.java)
        .invoke(null, adjusted)
      assertTrue(adjusted.fitInsetsTypes and WindowInsets.Type.ime() != 0)
      decor.layout(0, 0, 400, 600)
      Mockito.mockStatic(ViewCompat::class.java).use { mock ->
        mock.`when`<WindowInsetsCompat> { ViewCompat.getRootWindowInsets(decor) }
          .thenReturn(WindowInsetsCompat.Builder().build())
        val before = read { observer.getClippingGeometry(12, 14, "floating", false, it) }
        assertEquals(600.0, before.getMap("layoutViewport")!!.getDouble("height"), 0.01)
        decor.layout(0, 0, 400, 360)
        val after = read { observer.getClippingGeometry(12, 14, "floating", false, it) }
        assertEquals(360.0, after.getMap("viewport")!!.getDouble("height"), 0.01)
        assertEquals(before.getMap("layoutViewport"), after.getMap("layoutViewport"))
      }
    } finally {
      dialog.dismiss()
    }
  }

  @Config(sdk = [30], qualifiers = "w400dp-h600dp-mdpi", shadows = [CountingWindowMetrics::class])
  @Test fun layoutViewportRespectsReservedHiddenNavigationBar() {
    val window = activity.window
    window.clearFlags(LayoutParams.FLAG_LAYOUT_IN_SCREEN)
    window.setLayout(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT)
    val root = createScene().reference.rootView
    val params = root.layoutParams as LayoutParams
    params.apply {
      fitInsetsTypes = WindowInsets.Type.systemBars()
      fitInsetsSides = WindowInsets.Side.all()
      isFitInsetsIgnoringVisibility = true
    }
    root.layout(0, 0, 400, 528)

    Mockito.mockStatic(ViewCompat::class.java).use { viewCompat ->
      viewCompat.`when`<WindowInsetsCompat> { ViewCompat.getRootWindowInsets(root) }
        .thenReturn(WindowInsetsCompat.Builder().build())
      val initial = read { observer.getClippingGeometry(12, 14, "floating", false, it) }
      assertEquals(528.0, initial.getMap("viewport")!!.getDouble("height"), 0.01)
      assertEquals(528.0, initial.getMap("layoutViewport")!!.getDouble("height"), 0.01)

      // If only the top is fitted, the hidden navigation bar no longer limits the layout viewport.
      params.fitInsetsSides = WindowInsets.Side.TOP
      val topOnly = read { observer.getClippingGeometry(12, 14, "floating", false, it) }
      assertEquals(576.0, topOnly.getMap("layoutViewport")!!.getDouble("height"), 0.01)

      params.apply {
        fitInsetsSides = WindowInsets.Side.all()
        isFitInsetsIgnoringVisibility = false
      }
      val visibleOnly = read { observer.getClippingGeometry(12, 14, "floating", false, it) }
      assertEquals(576.0, visibleOnly.getMap("layoutViewport")!!.getDouble("height"), 0.01)
    }
  }

  @Config(sdk = [30], qualifiers = "w400dp-h600dp-mdpi", shadows = [CountingWindowMetrics::class])
  @Test fun viewportObserversShareWindowMetricsAndRefreshAfterResize() {
    activity.window.clearFlags(LayoutParams.FLAG_LAYOUT_IN_SCREEN)
    activity.window.setLayout(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT)
    val scene = createScene()
    val root = scene.reference.rootView
    scene.referenceParent.id = 22
    scene.floatingParent.id = 24
    register(scene.referenceParent, scene.floatingParent)

    Mockito.mockStatic(ViewCompat::class.java).use { viewCompat ->
      viewCompat.`when`<WindowInsetsCompat> { ViewCompat.getRootWindowInsets(root) }
        .thenReturn(WindowInsetsCompat.Builder().build())
      observer.bindLayoutShift("first", 12, 14)
      observer.bindAncestorResize("first", 12, 14)
      observer.bindLayoutShift("second", 22, 24)
      observer.bindAncestorResize("second", 22, 24)
      read { observer.getClippingGeometry(12, 14, "floating", false, it) }
      read { observer.getClippingGeometry(22, 24, "floating", false, it) }
      advanceMainThread(40)
      events.clear()

      CountingWindowMetrics.requests = 0
      root.viewTreeObserver.dispatchOnGlobalLayout()
      advanceMainThread(40)
      assertEquals(0, CountingWindowMetrics.requests)
      assertTrue(events.isEmpty())

      root.layout(0, 0, 400, 420)
      root.viewTreeObserver.dispatchOnGlobalLayout()
      advanceMainThread(40)
      assertEquals(1, CountingWindowMetrics.requests)
      assertEquals(listOf("first", "second"), events.map { it.getString("id") }.sortedBy { it })
      for (event in events) {
        val clipping = event.getMap("geometry")!!.getMap("floatingClipping")!!
        assertEquals(420.0, clipping.getMap("viewport")!!.getDouble("height"), 0.01)
        assertEquals(576.0, clipping.getMap("layoutViewport")!!.getDouble("height"), 0.01)
      }
    }
  }

  @Config(sdk = [29], qualifiers = "w400dp-h600dp-mdpi")
  @Test fun layoutViewportKeepsAvailableWindowHeightWhenAndroidChoosesResize() {
    assertLayoutViewportKeepsAvailableWindowHeight(LayoutParams.SOFT_INPUT_ADJUST_UNSPECIFIED)
  }

  @Config(sdk = [29], qualifiers = "w400dp-h600dp-mdpi")
  @Test fun layoutViewportKeepsAvailableWindowHeightWhenWindowFitsImeWithAdjustPan() {
    assertLayoutViewportKeepsAvailableWindowHeight(LayoutParams.SOFT_INPUT_ADJUST_PAN)
  }

  @Config(sdk = [29], qualifiers = "w400dp-h600dp-mdpi")
  @Test fun layoutViewportKeepsAvailableWindowHeightWhenWindowFitsImeWithAdjustNothing() {
    assertLayoutViewportKeepsAvailableWindowHeight(LayoutParams.SOFT_INPUT_ADJUST_NOTHING)
  }

  private fun assertLayoutViewportKeepsAvailableWindowHeight(softInputMode: Int) {
    val window = activity.window
    window.clearFlags(LayoutParams.FLAG_LAYOUT_IN_SCREEN)
    window.setLayout(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT)
    window.setSoftInputMode(softInputMode)
    val scene = createScene()
    val root = scene.reference.rootView
    val insets = WindowInsetsCompat.Builder().build()

    Mockito.mockStatic(ViewCompat::class.java).use { viewCompat ->
      viewCompat.`when`<WindowInsetsCompat> { ViewCompat.getRootWindowInsets(root) }.thenReturn(insets)
      observer.bindLayoutShift("move", 12, 14)
      val before = read { observer.getClippingGeometry(12, 14, "floating", false, it) }
      assertEquals(600.0, before.getMap("layoutViewport")!!.getDouble("height"), 0.01)

      // The window manager can resize the decor to fit above the IME, leaving no IME inset inside it.
      root.layout(0, 0, 400, 360)
      root.viewTreeObserver.dispatchOnGlobalLayout()
      advanceMainThread(40)
      val clipping = snapshot().getMap("floatingClipping")!!
      assertEquals(360.0, clipping.getMap("viewport")!!.getDouble("height"), 0.01)
      assertEquals(600.0, clipping.getMap("layoutViewport")!!.getDouble("height"), 0.01)
    }
  }

  @Test fun viewportResizeCoalescesWithinTheGroup() {
    val scene = createScene()
    observer.bindAncestorResize("group", 12, 14)
    observer.bindLayoutShift("group", 12, 14)
    observer.bindAncestorScroll("group", 12, 14)
    observer.bindLayoutShift("move", 12, 14)
    val root = scene.reference.rootView
    val tree = root.viewTreeObserver
    val scroll = tree.javaClass.getDeclaredMethod("dispatchOnScrollChanged").apply { isAccessible = true }
    root.layout(root.left, root.top, root.right - 20, root.bottom)
    scene.referenceParent.scrollTo(10, 0)
    scroll.invoke(tree)
    scene.reference.translationX = 20f
    tree.dispatchOnPreDraw()
    advanceMainThread(40)
    assertEquals(listOf("group", "group", "move"), events.mapNotNull { it.getString("id") }.sorted())

    events.clear()
    tree.dispatchOnGlobalLayout()
    advanceMainThread(40)
    assertTrue(events.isEmpty())
  }

  @Test fun groupedPreDrawChecksSharedClippingOncePerDraw() {
    val shared = ClipReadLayout(activity)
    val scene = createScene(root = shared)
    observer.bindLayoutShift("both", 12, 14)
    observer.bindAncestorResize("both", 12, 14)
    val tree = scene.reference.viewTreeObserver
    fun draw() {
      tree.dispatchOnPreDraw()
      advanceMainThread(40)
    }

    shared.clipReads = 0
    tree.dispatchOnPreDraw()
    assertEquals(1, shared.clipReads)
    advanceMainThread(40)
    assertTrue(events.isEmpty())

    // A shared ancestor change also changes the visible reference rect.
    shared.clipBounds = Rect(20, 30, 200, 200)
    draw()
    assertEquals("both", events.single().getString("id"))
    events.clear()

    // Floating-only clipping is outside layoutShift's ancestor scope.
    scene.floatingParent.clipBounds = Rect(0, 0, 70, 80)
    draw()
    assertEquals("both", events.single().getString("id"))
    events.clear()
    observer.unbindGroup("both")
    shared.clipReads = 0
    draw()
    assertEquals(0, shared.clipReads)
    assertTrue(events.isEmpty())
  }

  @Test fun sharedClippingDeliversOneSnapshotPerGroupInTheSameFrame() {
    val shared = ClipReadLayout(activity)
    val scene = createScene(root = shared)
    observer.bindLayoutShift("both", 12, 14)
    observer.bindAncestorResize("both", 12, 14)
    observer.bindLayoutShift("move", 12, 14)
    measure()
    val tree = scene.reference.viewTreeObserver
    val frame = RNPortsFloatingUIObserver::class.java.getDeclaredField("frameCallback").apply {
      isAccessible = true
    }.get(observer) as Choreographer.FrameCallback

    shared.clipBounds = Rect(20, 30, 200, 200)
    tree.dispatchOnPreDraw()
    frame.doFrame(0L)
    assertEquals(listOf("both", "move"), events.mapNotNull { it.getString("id") }.sorted())
    assertTrue(events.all { it.hasKey("geometry") })
    assertEquals(events[0].getMap("geometry"), events[1].getMap("geometry"))

    events.clear()
    tree.dispatchOnPreDraw()
    frame.doFrame(16_000_000L)
    assertTrue(events.isEmpty())

    shared.clipBounds = Rect(25, 35, 210, 210)
    tree.dispatchOnPreDraw()
    frame.doFrame(32_000_000L)
    assertEquals(listOf("both", "move"), events.mapNotNull { it.getString("id") }.sorted())
  }

  @Test fun layoutShiftKeepsViewportResizeWhenGlobalLayoutAlsoRuns() {
    val scene = createScene()
    observer.bindLayoutShift("move", 12, 14)
    val root = scene.reference.rootView
    root.layout(root.left, root.top, root.right - 20, root.bottom)
    root.viewTreeObserver.dispatchOnGlobalLayout()
    advanceMainThread(40)
    assertEquals("move", events.single().getString("id"))
  }

  @Test fun ancestorResizeDetectsClipChangesWithoutLayoutAndIgnoresUnchangedFrames() {
    val scene = createScene()
    observer.bindAncestorResize("resize", 12, 14)
    val tree = scene.floating.viewTreeObserver
    fun draw() {
      tree.dispatchOnPreDraw()
      advanceMainThread(40)
    }
    draw()
    assertTrue(events.isEmpty())

    scene.floatingParent.clipBounds = Rect(3, 4, 70, 80)
    draw()
    assertEquals("resize", events.single().getString("id"))
    draw()
    assertEquals(1, events.size)

    scene.floatingParent.clipBounds = Rect(3, 4, 75, 80)
    draw()
    assertEquals(2, events.size)
    scene.floatingParent.clipBounds = null
    draw()
    assertEquals(3, events.size)
    draw()
    assertEquals(3, events.size)
  }

  @Test fun groupedAncestorSignalsFollowReparentWithoutWindowDetach() {
    val scene = createScene()
    val container = scene.floatingParent.parent as FrameLayout
    // Isolate the layout listener from the independent pre-draw clip-size signal.
    container.clipChildren = false
    val original = ReparentableLayout(activity)
    val replacement = ReparentableLayout(activity)
    container.addView(original)
    container.addView(replacement)
    scene.floatingParent.removeView(scene.floating)
    original.addView(scene.floating)
    advanceMainThread(40)
    original.layout(0, 0, 100, 100)
    replacement.layout(0, 0, 100, 100)
    observer.bindAncestorResize("resize", 12, 14)
    observer.bindAncestorScroll("resize", 12, 14)
    observer.bindLayoutShift("resize", 12, 14)

    original.moveChildTo(scene.floating, replacement)
    assertTrue(scene.floating.isAttachedToWindow)
    container.viewTreeObserver.dispatchOnPreDraw()
    advanceMainThread(40)
    assertEquals(listOf("resize"), events.map { it.getString("id") })
    events.clear()

    original.layout(0, 0, 120, 100)
    advanceMainThread(40)
    assertTrue(events.isEmpty())
    replacement.layout(0, 0, 120, 100)
    advanceMainThread(40)
    assertTrue(events.isNotEmpty())
    assertTrue(events.all { it.getString("id") == "resize" })
  }

  @Test fun reparentAndElementResizeShareOneUpdatePerGroup() {
    val scene = createScene()
    val container = scene.floatingParent.parent as FrameLayout
    container.clipChildren = false
    val original = ReparentableLayout(activity)
    val replacement = ReparentableLayout(activity)
    container.addView(original)
    container.addView(replacement)
    scene.floatingParent.removeView(scene.floating)
    original.addView(scene.floating)
    advanceMainThread(40)
    original.layout(0, 0, 100, 100)
    replacement.layout(45, 0, 145, 100)
    // Check both insertion orders, plus an independent resize-only subscription.
    observer.bindAncestorScroll("ancestor-first", 12, 14)
    observer.bindElementResize("ancestor-first", 12, 14, JavaOnlyArray.of(14))
    observer.bindElementResize("element-first", 12, 14, JavaOnlyArray.of(14))
    observer.bindAncestorScroll("element-first", 12, 14)
    observer.bindElementResize("element-only", 12, 14, JavaOnlyArray.of(14))
    measure()

    original.moveChildTo(scene.floating, replacement)
    assertTrue(scene.floating.isAttachedToWindow)
    scene.floating.layout(0, 0, 90, 30)
    container.viewTreeObserver.dispatchOnPreDraw()
    advanceMainThread(40)
    assertEquals(listOf("ancestor-first", "element-first", "element-only"), events.map { it.getString("id")!! }.sorted())
    val finalOrigin = measure().getMap("origin")!!.getDouble("x")
    assertEquals(45.0, finalOrigin, 0.01)
    for (event in events) {
      val geometry = event.getMap("geometry")!!
      assertEquals(finalOrigin, geometry.getMap("origin")!!.getDouble("x"), 0.01)
      assertEquals(90.0, geometry.getMap("floating")!!.getDouble("width"), 0.01)
    }

    events.clear()
    scene.floating.layout(0, 0, 100, 30)
    advanceMainThread(40)
    assertEquals(listOf("ancestor-first", "element-first", "element-only"), events.map { it.getString("id")!! }.sorted())
  }

  @Test fun lateHostRecoversOnlyActiveSubscriptions() {
    val scene = createScene()
    registeredViews.remove(14)
    observer.bindElementResize("late", 12, 14, JavaOnlyArray.of(14))
    observer.bindAncestorScroll("late", 12, 14)
    observer.bindElementResize("cancelled", 12, 14, JavaOnlyArray.of(14))
    advanceMainThread(650)
    observer.unbindGroup("cancelled")
    assertTrue(events.isEmpty())

    register(scene.floating)
    advanceMainThread(200)
    assertEquals("late", events.single().getString("id"))
    events.clear()

    scene.floating.layout(30, 40, 90, 60)
    advanceMainThread(40)
    assertEquals("late", events.single().getString("id"))
  }

  @Test fun emptyResizeTargetsRecoverAttachmentWithoutTrackingSize() {
    val scene = createScene()
    val parent = scene.floating.parent as ViewGroup
    parent.removeView(scene.floating)
    observer.bindElementResize("attachment", 0, 14, JavaOnlyArray.of())
    advanceMainThread(650)
    assertTrue(events.isEmpty())

    parent.addView(scene.floating)
    advanceMainThread(200)
    assertEquals("attachment", events.single().getString("id"))
    assertFalse(events.single().hasKey("detached"))

    scene.floating.layout(30, 40, 90, 60)
    advanceMainThread(40)
    assertEquals(1, events.size)
    parent.removeView(scene.floating)
    advanceMainThread(40)
    assertEquals(2, events.size)
    assertTrue(events.last().getBoolean("detached"))

    observer.unbindGroup("attachment")
    parent.addView(scene.floating)
    advanceMainThread(700)
    assertEquals(2, events.size)
  }

  @Test fun frameTracksReferenceButDoesNotPublishUnchangedRects() {
    val scene = createScene()
    observer.bindAnimationFrame("frame", 12, 14)
    val initial = measure().getMap("reference")!!.getDouble("x")
    val mapsBeforeFrames = bridgeMapsCreated
    val frame = RNPortsFloatingUIObserver::class.java.getDeclaredField("frameCallback").apply {
      isAccessible = true
    }.get(observer) as Choreographer.FrameCallback
    frame.doFrame(0L)
    assertEquals(mapsBeforeFrames, bridgeMapsCreated)
    scene.reference.translationX = 15f
    frame.doFrame(16_000_000L)
    assertEquals("frame", events.single().getString("id"))
    assertEquals(initial + 15, snapshot().getMap("reference")!!.getDouble("x"), 0.01)
    observer.unbindGroup("frame")
    scene.reference.translationX = 20f
    frame.doFrame(32_000_000L)
    assertEquals(1, events.size)
  }

  @Test fun directReadsMatchLayoutAndDoNotRequireAnObserver() {
    val scene = createScene()
    scene.reference.scaleX = 2f
    val transformed = measure()
    assertEquals(60.0, transformed.getMap("reference")!!.getDouble("width"), 0.01)
    assertEquals(30.0, read { observer.getDimensions(12, 14, "reference", it) }.getDouble("width"), 0.01)
    assertEquals(400.0, measure(reference = 0).getMap("reference")!!.getDouble("width"), 0.01)
    scene.floating.layout(30, 40, 70, 90)
    assertEquals(50.0, read { observer.getDimensions(12, 14, "floating", it) }.getDouble("height"), 0.01)
    assertTrue(events.isEmpty())
  }

  @Test fun auxiliaryHostDimensionsResolveLayoutSizeAndRejectMissingHosts() {
    val scene = createScene()
    val arrow = View(activity).apply { id = 16 }
    scene.floatingParent.addView(arrow)
    register(arrow)
    arrow.layout(0, 0, 0, 8)
    arrow.scaleY = 2f
    val size = read { observer.getElementDimensions(16, it) }
    assertEquals(0.0, size.getDouble("width"), 0.01)
    assertEquals(8.0, size.getDouble("height"), 0.01)

    scene.floatingParent.removeView(arrow)
    for (tag in listOf(16, 18)) {
      val missing = Mockito.mock(Promise::class.java)
      observer.getElementDimensions(tag, missing)
      advanceMainThread(40)
      Mockito.verify(missing).reject("E_VIEW_NOT_FOUND", "Measured view is not attached to a window")
    }
    assertTrue(events.isEmpty())
  }

  @Test fun transformOriginIsStableUnderScaledParent() {
    val scene = createScene()
    scene.floatingParent.scaleX = 0.8f
    scene.floatingParent.scaleY = 0.5f
    val origin = measure().getMap("origin")!!
    scene.floating.translationX += 100f
    scene.floating.translationY += 50f
    assertEquals(origin, measure().getMap("origin"))
    assertEquals(0.8, origin.getDouble("scaleX"), 0.001)
    assertEquals(0.5, origin.getDouble("scaleY"), 0.001)
  }

  @Config(sdk = [29, 35])
  @Test fun sameDialogViewsUseTheirOwnWindow() {
    val dialog = Dialog(activity, android.R.style.Theme_Material_Light_NoActionBar)
    try {
      val root = FrameLayout(activity)
      val reference = View(activity).apply { id = 12 }
      val floating = View(activity).apply { id = 14 }
      register(reference, floating)
      root.addView(reference)
      root.addView(floating)
      dialog.setContentView(root)
      val window = dialog.window!!
      window.setLayout(240, 300)
      window.setSoftInputMode(LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
      dialog.show()
      advanceMainThread(20)
      window.decorView.layout(0, 0, 240, 300)
      reference.layout(20, 30, 60, 50)
      floating.layout(0, 0, 80, 30)
      assertTrue(measure().hasKey("reference"))
      val clipping = read { observer.getClippingGeometry(12, 14, "floating", false, it) }
      assertEquals(240.0, clipping.getMap("viewport")!!.getDouble("width"), 0.01)
      assertEquals(240.0, clipping.getMap("layoutViewport")!!.getDouble("width"), 0.01)
      assertEquals(300.0, clipping.getMap("layoutViewport")!!.getDouble("height"), 0.01)

      val activityReference = View(activity).apply { id = 16 }
      (activity.window.decorView as android.view.ViewGroup).addView(activityReference)
      register(activityReference)
      val promise = Mockito.mock(Promise::class.java)
      observer.measure(16, 14, promise)
      Mockito.verify(promise).reject("E_VIEW_NOT_FOUND", "Floating views are not attached to the same window")
    } finally {
      dialog.dismiss()
    }
  }

  @Test fun resumeNotifiesOnceForEachGroup() {
    val scene = createScene()
    observer.bindAncestorScroll("default", 12, 14)
    observer.bindAncestorResize("default", 12, 14)
    observer.bindElementResize("default", 12, 14, JavaOnlyArray.of(12, 14))
    observer.bindLayoutShift("default", 12, 14)
    observer.bindLayoutShift("independent", 12, 14)
    measure()
    observer.onHostPause()
    scene.floating.layout(30, 40, 90, 60)
    advanceMainThread(40)
    assertTrue(events.isEmpty())

    observer.onHostResume()
    advanceMainThread(40)
    assertEquals(listOf("default", "independent"), events.map { it.getString("id")!! }.sorted())
    assertTrue(events.all { it.getMap("geometry")!!.getMap("floating")!!.getDouble("width") == 60.0 })
  }

  @Test fun pauseDetachesListenersAndResumeMeasuresCurrentGeometry() {
    val scene = createScene()
    observer.bindElementResize("size", 12, 14, JavaOnlyArray.of(14))
    measure()
    observer.onHostPause()
    scene.floating.layout(30, 40, 90, 60)
    advanceMainThread(40)
    assertTrue(events.isEmpty())
    observer.onHostResume()
    advanceMainThread(40)
    assertEquals(60.0, snapshot().getMap("floating")!!.getDouble("width"), 0.01)
  }

  @Test fun resumeNotifiesOnceWhenAPreviouslyAttachedHostIsMissing() {
    val scene = createScene()
    observer.bindElementResize("size", 12, 14, JavaOnlyArray.of(14))
    measure()
    observer.onHostPause()
    scene.floatingParent.removeView(scene.floating)
    observer.bindElementResize("new", 12, 14, JavaOnlyArray.of(14))
    advanceMainThread(40)
    assertTrue(events.isEmpty())

    observer.onHostResume()
    advanceMainThread(650)
    assertEquals("size", events.single().getString("id"))
    assertTrue(events.single().getBoolean("detached"))
    assertFalse(events.single().hasKey("geometry"))

    scene.floatingParent.addView(scene.floating, FrameLayout.LayoutParams(80, 30))
    scene.floating.layout(0, 0, 80, 30)
    advanceMainThread(150)
    assertEquals(setOf("size", "new"), events.drop(1).map { it.getString("id") }.toSet())
    assertEquals(3, events.size)
    assertTrue(events.drop(1).all { !it.hasKey("detached") && it.hasKey("geometry") })
  }

  @Test fun groupedSignalsReportDetachmentOncePerGroup() {
    val scene = createScene()
    observer.bindAncestorScroll("default", 12, 14)
    observer.bindAncestorResize("default", 12, 14)
    observer.bindElementResize("default", 12, 14, JavaOnlyArray.of(12, 14))
    observer.bindLayoutShift("default", 12, 14)
    observer.bindLayoutShift("independent", 12, 14)
    measure()
    advanceMainThread(40)

    for (paused in listOf(false, true)) {
      events.clear()
      if (paused) observer.onHostPause()
      scene.floatingParent.removeView(scene.floating)
      if (paused) observer.onHostResume()
      advanceMainThread(650)
      assertEquals(listOf("default", "independent"), events.map { it.getString("id")!! }.sorted())
      assertTrue(events.all { it.getBoolean("detached") && !it.hasKey("geometry") })

      events.clear()
      scene.floatingParent.addView(scene.floating, FrameLayout.LayoutParams(80, 30))
      scene.floating.layout(0, 0, 80, 30)
      advanceMainThread(150)
      assertEquals(listOf("default", "independent"), events.map { it.getString("id")!! }.sorted())
      assertTrue(events.all { !it.hasKey("detached") && it.hasKey("geometry") })
    }
  }

  @Test fun onlyTheLastUnbindClearsDemandForTheHostPair() {
    val scene = createScene()
    observer.bindElementResize("old", 12, 14, JavaOnlyArray.of(14))
    observer.bindLayoutShift("old", 12, 14)
    observer.bindElementResize("shared", 12, 14, JavaOnlyArray.of(14))
    read { observer.getClippingGeometry(12, 14, "floating", true, it) }
    observer.unbindGroup("old")
    scene.floating.layout(0, 0, 100, 30)
    advanceMainThread(40)
    assertEquals("shared", events.single().getString("id"))
    assertTrue(snapshot().hasKey("floatingClipping"))

    observer.unbindGroup("shared")
    observer.bindElementResize("new", 12, 14, JavaOnlyArray.of(14))
    measure()
    events.clear()
    scene.floating.layout(0, 0, 120, 30)
    advanceMainThread(40)
    assertEquals("new", events.single().getString("id"))
    assertFalse(snapshot().hasKey("floatingClipping"))
  }

  @Test fun layoutShiftResumesWithARecoveryEvent() {
    val scene = createScene()
    observer.bindLayoutShift("move", 12, 14)
    observer.onHostPause()
    scene.reference.translationX = 20f
    advanceMainThread(40)
    assertTrue(events.isEmpty())

    observer.onHostResume()
    advanceMainThread(40)

    val event = events.single()
    assertEquals("move", event.getString("id"))
  }

  @Test fun clipToPaddingClipsWithClipChildrenDisabled() {
    val scene = createScene()
    scene.floatingParent.clipChildren = false
    scene.floatingParent.clipToPadding = true
    scene.floatingParent.setPadding(10, 15, 20, 25)
    (scene.floatingParent.parent as FrameLayout).clipChildren = false
    val promise = Mockito.mock(Promise::class.java)

    observer.getClippingGeometry(12, 14, "floating", true, promise)

    val clip = clippingAncestor(promise)
    val location = IntArray(2)
    scene.floatingParent.getLocationInWindow(location)
    assertEquals((location[0] + 10).toDouble(), clip.getDouble("x"), 0.01)
    assertEquals((location[1] + 15).toDouble(), clip.getDouble("y"), 0.01)
    assertEquals(170.0, clip.getDouble("width"), 0.01)
    assertEquals(160.0, clip.getDouble("height"), 0.01)
  }

  @Test fun nativeAncestorClipBoundsClipWithoutReactOverflow() {
    val scene = createScene()
    scene.floatingParent.clipChildren = false
    scene.floatingParent.clipBounds = Rect(3, 4, 70, 80)
    val promise = Mockito.mock(Promise::class.java)

    observer.getClippingGeometry(12, 14, "floating", true, promise)

    val clip = clippingAncestor(promise)
    val location = IntArray(2)
    scene.floatingParent.getLocationInWindow(location)
    assertEquals((location[0] + 3).toDouble(), clip.getDouble("x"), 0.01)
    assertEquals((location[1] + 4).toDouble(), clip.getDouble("y"), 0.01)
    assertEquals(67.0, clip.getDouble("width"), 0.01)
    assertEquals(76.0, clip.getDouble("height"), 0.01)
  }

  @Test fun overflowClipBoundsAreConvertedToWindowClipping() {
    val scene = createScene(overflow = "hidden")
    scene.floatingParent.clipBounds = Rect(3, 4, 70, 80)
    val promise = Mockito.mock(Promise::class.java)
    observer.getClippingGeometry(12, 14, "floating", true, promise)
    val clip = clippingAncestor(promise)
    val parentLocation = IntArray(2)
    scene.floatingParent.getLocationInWindow(parentLocation)
    assertEquals((parentLocation[0] + 3).toDouble(), clip.getDouble("x"), 0.01)
    assertEquals((parentLocation[1] + 4).toDouble(), clip.getDouble("y"), 0.01)
    assertEquals(67.0, clip.getDouble("width"), 0.01)
    assertEquals(76.0, clip.getDouble("height"), 0.01)
  }

  @Test fun nativeClipBoundsAndReactOverflowBothConstrainClipping() {
    val scene = createScene(overflow = "hidden")
    DisplayMetricsHolder.initDisplayMetricsIfNotInitialized(activity)
    BackgroundStyleApplicator.setBorderWidth(scene.floatingParent, LogicalEdge.ALL, 4f)
    scene.floatingParent.clipBounds = Rect(0, 10, 200, 190)
    val location = IntArray(2)
    scene.floatingParent.getLocationInWindow(location)

    val clips = FloatingGeometry().getClippingGeometry(scene.floating).ancestors
    assertTrue(clips.any { it.left == location[0] + 4f && it.width() == 192f })
    assertTrue(clips.any { it.top == location[1] + 10f && it.height() == 180f })
  }

  @Test fun filterWithVisibleOverflowClipsAtThePaddingBoxAndNotifiesOnChange() {
    val scene = createScene()
    scene.floatingParent.clipChildren = false
    ReactNativeFeatureFlagsForTests.setUp()
    val filtered = ReactViewGroup(activity)
    scene.floatingParent.removeView(scene.floating)
    filtered.addView(scene.floating)
    scene.floatingParent.addView(filtered, FrameLayout.LayoutParams(100, 80))
    val tree = scene.floating.viewTreeObserver
    val manager = ReactViewManager()
    DisplayMetricsHolder.initDisplayMetricsIfNotInitialized(activity)
    BackgroundStyleApplicator.setBorderWidth(filtered, LogicalEdge.ALL, 4f)
    advanceMainThread(40)
    val location = IntArray(2)
    filtered.getLocationInWindow(location)
    val paddingBox = RectF(location[0] + 4f, location[1] + 4f, location[0] + 96f, location[1] + 76f)
    fun ancestors() = FloatingGeometry().getClippingGeometry(scene.floating).ancestors
    fun draw() {
      tree.dispatchOnPreDraw()
      advanceMainThread(40)
    }
    observer.bindAncestorResize("filter", 12, 14)
    observer.getClippingGeometry(12, 14, "floating", true, Mockito.mock(Promise::class.java))
    assertFalse(paddingBox in ancestors())

    manager.setFilter(filtered, JavaOnlyArray.of(JavaOnlyMap.of("brightness", 1.0)))
    assertEquals("visible", filtered.overflow)
    assertTrue("A filter clips even with overflow visible", paddingBox in ancestors())
    draw()
    assertEquals("filter", events.single().getString("id"))
    val clips = snapshot().getMap("floatingClipping")!!.getArray("ancestors")!!
    assertTrue((0 until clips.size()).any { index ->
      val rect = clips.getMap(index)!!
      rect.getDouble("x") == paddingBox.left.toDouble() && rect.getDouble("y") == paddingBox.top.toDouble() &&
        rect.getDouble("width") == 92.0 && rect.getDouble("height") == 72.0
    })
    events.clear()
    draw()
    assertTrue(events.isEmpty())

    // Fabric can send an empty array when JS removes the filter. RN still
    // clips while the tag is non-null, even if the array has no filter effects.
    manager.setFilter(filtered, JavaOnlyArray())
    assertTrue(paddingBox in ancestors())
    draw()
    assertTrue(events.isEmpty())

    manager.setFilter(filtered, null)
    assertFalse(paddingBox in ancestors())
    draw()
    assertEquals("filter", events.single().getString("id"))
  }

  @Test fun overflowWithoutClipBoundsExcludesBorder() {
    val scene = createScene(overflow = "scroll")
    DisplayMetricsHolder.initDisplayMetricsIfNotInitialized(activity)
    BackgroundStyleApplicator.setBorderWidth(scene.floatingParent, LogicalEdge.ALL, 2f)
    val promise = Mockito.mock(Promise::class.java)
    observer.getClippingGeometry(12, 14, "floating", true, promise)
    val clip = clippingAncestor(promise)
    val parentLocation = IntArray(2)
    scene.floatingParent.getLocationInWindow(parentLocation)
    assertEquals((parentLocation[0] + 2).toDouble(), clip.getDouble("x"), 0.01)
    assertEquals((parentLocation[1] + 2).toDouble(), clip.getDouble("y"), 0.01)
    assertEquals(196.0, clip.getDouble("width"), 0.01)
    assertEquals(196.0, clip.getDouble("height"), 0.01)
  }

  @Test fun overflowWithoutBordersKeepsItsFullPaddingBox() {
    val scene = createScene(overflow = "hidden")
    val promise = Mockito.mock(Promise::class.java)
    observer.getClippingGeometry(12, 14, "floating", true, promise)
    val clip = clippingAncestor(promise)
    val parentLocation = IntArray(2)
    scene.floatingParent.getLocationInWindow(parentLocation)
    assertEquals(parentLocation[0].toDouble(), clip.getDouble("x"), 0.01)
    assertEquals(200.0, clip.getDouble("width"), 0.01)
  }

  @Test fun verticalAxisBorderReducesOverflowClip() {
    val scene = createScene(overflow = "hidden")
    DisplayMetricsHolder.initDisplayMetricsIfNotInitialized(activity)
    BackgroundStyleApplicator.setBorderWidth(scene.floatingParent, LogicalEdge.VERTICAL, 4f)
    val promise = Mockito.mock(Promise::class.java)

    observer.getClippingGeometry(12, 14, "floating", true, promise)

    val clip = clippingAncestor(promise)
    val location = IntArray(2)
    scene.floatingParent.getLocationInWindow(location)
    assertEquals((location[1] + 4).toDouble(), clip.getDouble("y"), 0.01)
    assertEquals(192.0, clip.getDouble("height"), 0.01)
  }

  @Test fun ancestorWithoutChildClippingLeavesWindowClipAvailable() {
    val scene = createScene()
    scene.floatingParent.clipChildren = false
    val root = scene.floatingParent.parent as FrameLayout
    root.clipChildren = false
    val promise = Mockito.mock(Promise::class.java)

    observer.getClippingGeometry(12, 14, "floating", true, promise)

    val clipping = resolvedMap(promise)
    val ancestors = clipping.getArray("ancestors")!!
    assertTrue((0 until ancestors.size()).all {
      ancestors.getMap(it)!!.getDouble("width") > scene.floatingParent.width
    })
    assertTrue(clipping.getMap("viewport")!!.getDouble("width") > scene.floatingParent.width)
  }

  @Test fun clipChildrenUsesParentsFlagForEachChildBounds() {
    val scene = createScene()
    val root = scene.referenceParent.parent as FrameLayout
    root.clipChildren = false
    scene.referenceParent.clipChildren = true
    scene.reference.layout(85, 15, 115, 45)
    val visible = Rect()
    val location = IntArray(2)
    scene.reference.getLocationInWindow(location)
    fun visibleWidthFromPositioning(): Float {
      val positioning = FloatingGeometry().getClippingGeometry(scene.reference)
      val right = positioning.ancestors.fold(positioning.viewports.visual.right) { x, r -> minOf(x, r.right) }
      return minOf(right - location[0], scene.reference.width.toFloat())
    }
    assertTrue(scene.reference.getGlobalVisibleRect(visible))
    assertEquals(30, visible.width())
    assertEquals(visible.width().toFloat(), visibleWidthFromPositioning(), 0.01f)

    root.clipChildren = true
    scene.referenceParent.clipChildren = false
    assertTrue(scene.reference.getGlobalVisibleRect(visible))
    assertEquals(15, visible.width())
    assertEquals(visible.width().toFloat(), visibleWidthFromPositioning(), 0.01f)
  }

  @Test fun overflowPaddingBoxMatchesRendererLogicalBorderPrecedence() {
    activity.applicationInfo.flags = activity.applicationInfo.flags or ApplicationInfo.FLAG_SUPPORTS_RTL
    val scene = createScene(overflow = "hidden")
    val parent = scene.floatingParent
    DisplayMetricsHolder.initDisplayMetricsIfNotInitialized(activity)
    val previousSwap = I18nUtil.instance.doLeftAndRightSwapInRTL(activity)
    try {
      BackgroundStyleApplicator.setBorderWidth(parent, LogicalEdge.LEFT, 2f)
      BackgroundStyleApplicator.setBorderWidth(parent, LogicalEdge.RIGHT, 3f)
      BackgroundStyleApplicator.setBorderWidth(parent, LogicalEdge.START, 20f)
      BackgroundStyleApplicator.setBorderWidth(parent, LogicalEdge.TOP, 4f)
      BackgroundStyleApplicator.setBorderWidth(parent, LogicalEdge.VERTICAL, 5f)
      BackgroundStyleApplicator.setBorderWidth(parent, LogicalEdge.BLOCK, 6f)
      BackgroundStyleApplicator.setBorderWidth(parent, LogicalEdge.BLOCK_START, 7f)
      val rendererPaddingBox = BackgroundStyleApplicator::class.java.declaredMethods
        .single { it.name.startsWith("getPaddingBoxRect") }
      val location = IntArray(2)
      parent.getLocationInWindow(location)
      fun check(direction: Int, swap: Boolean, left: Int, right: Int) {
        parent.layoutDirection = direction
        I18nUtil.instance.swapLeftAndRightInRTL(activity, swap)
        val rnClip = Rect()
        rendererPaddingBox.invoke(BackgroundStyleApplicator, parent, rnClip)
        assertEquals(Rect(left, 7, parent.width - right, parent.height - 6), rnClip)
        val nativeClip = FloatingGeometry().getClippingGeometry(scene.floating).ancestors.first()
        rnClip.offset(location[0], location[1])
        assertEquals(RectF(rnClip), nativeClip)
      }
      check(View.LAYOUT_DIRECTION_LTR, true, left = 20, right = 3)
      check(View.LAYOUT_DIRECTION_RTL, true, left = 3, right = 20)
      check(View.LAYOUT_DIRECTION_RTL, false, left = 2, right = 20)
    } finally {
      I18nUtil.instance.swapLeftAndRightInRTL(activity, previousSwap)
    }
  }

  @Test fun rtlLogicalAndAxisBordersReduceOverflowClip() {
    activity.applicationInfo.flags = activity.applicationInfo.flags or ApplicationInfo.FLAG_SUPPORTS_RTL
    val scene = createScene(overflow = "hidden")
    DisplayMetricsHolder.initDisplayMetricsIfNotInitialized(activity)
    BackgroundStyleApplicator.setBorderWidth(scene.floatingParent, LogicalEdge.START, 3f)
    BackgroundStyleApplicator.setBorderWidth(scene.floatingParent, LogicalEdge.HORIZONTAL, 2f)
    scene.floatingParent.layoutDirection = View.LAYOUT_DIRECTION_RTL
    assertEquals(View.LAYOUT_DIRECTION_RTL, scene.floatingParent.layoutDirection)
    val promise = Mockito.mock(Promise::class.java)

    observer.getClippingGeometry(12, 14, "floating", true, promise)

    val clip = clippingAncestor(promise)
    val location = IntArray(2)
    scene.floatingParent.getLocationInWindow(location)
    assertEquals((location[0] + 2).toDouble(), clip.getDouble("x"), 0.01)
    assertEquals(195.0, clip.getDouble("width"), 0.01)
  }

  @Test fun offscreenAncestorKeepsItsEdgesInClippingGeometry() {
    val scene = createScene()
    scene.floatingParent.layout(500, 120, 700, 320)
    val promise = Mockito.mock(Promise::class.java)
    observer.getClippingGeometry(12, 14, "floating", true, promise)
    val clip = clippingAncestor(promise)
    assertEquals(500.0, clip.getDouble("x"), 0.01)
    assertEquals(200.0, clip.getDouble("width"), 0.01)
  }

  @Test fun reactPackageRegistersTheObserverModule() {
    val floatingPackage = RNPortsFloatingUIPackage()
    val module = floatingPackage.createNativeModules(context).single()
    assertEquals("RNPortsFloatingUIObserver", module.name)
    assertTrue(floatingPackage.createViewManagers(context).isEmpty())
    assertNull(floatingPackage.getModule("RNPortsFloatingUIObserver", context))
    module.invalidate()
  }

  private fun resolvedMap(promise: Promise): ReadableMap {
    val capture = org.mockito.ArgumentCaptor.forClass(Any::class.java)
    Mockito.verify(promise).resolve(capture.capture())
    return capture.value as ReadableMap
  }

  private fun clippingAncestor(promise: Promise): ReadableMap =
    resolvedMap(promise).getArray("ancestors")!!.getMap(0)!!

  private fun advanceMainThread(milliseconds: Long) {
    Shadows.shadowOf(Looper.getMainLooper()).idleFor(milliseconds, TimeUnit.MILLISECONDS)
  }

  private data class Scene(
    val referenceParent: FrameLayout,
    val floatingParent: FrameLayout,
    val reference: View,
    val floating: View,
  )

  private fun register(vararg views: View) {
    for (view in views) registeredViews[view.id] = view
  }

  private fun createScene(overflow: String? = null, root: FrameLayout = FrameLayout(activity)): Scene {
    val referenceParent = FrameLayout(activity)
    val floatingParent = if (overflow == null) FrameLayout(activity)
      else OverflowLayout(activity, overflow)
    val reference = View(activity)
    val floating = View(activity)
    reference.id = 12
    floating.id = 14
    register(reference, floating)
    root.addView(referenceParent)
    root.addView(floatingParent)
    referenceParent.addView(reference)
    floatingParent.addView(floating)
    activity.setContentView(root)
    advanceMainThread(40)
    activity.window.decorView.layout(0, 0, 400, 600)
    root.layout(0, 0, 400, 600)
    referenceParent.layout(5, 10, 105, 110)
    floatingParent.layout(80, 120, 280, 320)
    reference.layout(10, 15, 40, 45)
    floating.layout(30, 40, 70, 60)
    floating.translationX = 7f
    floating.translationY = 11f
    return Scene(referenceParent, floatingParent, reference, floating)
  }

  private class ClipReadLayout(activity: Activity) : FrameLayout(activity) {
    var clipReads = 0

    override fun getClipBounds(outRect: Rect): Boolean {
      clipReads++
      return super.getClipBounds(outRect)
    }
  }

  private class OverflowLayout(activity: Activity, override val overflow: String) :
    FrameLayout(activity), ReactOverflowView

  private class ReparentableLayout(activity: Activity) : FrameLayout(activity) {
    // The test lays out the child explicitly and then moves only its ancestor.
    override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) = Unit

    fun moveChildTo(child: View, target: ReparentableLayout) {
      // The Portal fast path moves children without a window detach/attach event.
      detachViewFromParent(child)
      target.attachViewToParent(child, 0, child.layoutParams)
    }
  }
}

@Implements(className = "android.view.WindowManagerImpl", isInAndroidSdk = false)
class CountingWindowMetrics : ShadowWindowManagerImpl() {
  companion object {
    var requests = 0
    var cutoutOnly = false
  }

  @Implementation
  override fun getWindowInsetsFromServer(attributes: LayoutParams, bounds: Rect): WindowInsets {
    requests++
    if (cutoutOnly) {
      return WindowInsets.Builder()
        .setInsets(WindowInsets.Type.displayCutout(), android.graphics.Insets.of(0, 24, 0, 0))
        .setVisible(WindowInsets.Type.displayCutout(), true)
        .build()
    }
    val statusBar = android.graphics.Insets.of(0, 24, 0, 0)
    val navigationBar = android.graphics.Insets.of(0, 0, 0, 48)
    return WindowInsets.Builder()
      .setInsets(WindowInsets.Type.statusBars(), statusBar)
      .setInsetsIgnoringVisibility(WindowInsets.Type.statusBars(), statusBar)
      .setVisible(WindowInsets.Type.statusBars(), true)
      .setInsetsIgnoringVisibility(WindowInsets.Type.navigationBars(), navigationBar)
      .setVisible(WindowInsets.Type.navigationBars(), false)
      .build()
  }
}
