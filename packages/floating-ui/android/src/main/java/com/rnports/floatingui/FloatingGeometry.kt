package com.rnports.floatingui

import android.content.res.Configuration
import android.graphics.Matrix
import android.graphics.Point
import android.graphics.Rect
import android.graphics.RectF
import android.os.Build
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import android.view.WindowInsets
import android.view.WindowManager
import android.view.WindowManager.LayoutParams
import androidx.annotation.RequiresApi
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.facebook.react.R
import com.facebook.react.modules.i18nmanager.I18nUtil
import com.facebook.react.uimanager.BackgroundStyleApplicator
import com.facebook.react.uimanager.ReactOverflowView
import com.facebook.react.uimanager.style.LogicalEdge
import com.facebook.react.views.view.ReactViewGroup
import java.lang.ref.WeakReference
import java.util.WeakHashMap
import kotlin.math.roundToInt

internal data class ElementRects(
  val reference: RectF,
  val floatingWidth: Int,
  val floatingHeight: Int,
  val space: PositioningSpace,
  val isRTL: Boolean,
)

internal data class ViewportRects(val visual: RectF, val layout: RectF)

internal data class ClippingGeometry(val viewports: ViewportRects, val ancestors: List<RectF>)

internal data class PositioningSpace(
  val x: Float,
  val y: Float,
  val scaleX: Float,
  val scaleY: Float,
)

private class WindowMetricsSample(
  val tree: WeakReference<ViewTreeObserver>,
  val configuration: Configuration,
  val decorWidth: Int,
  val decorHeight: Int,
  val rootInsets: WindowInsets?,
  val bounds: Rect,
  val insets: WindowInsets,
  var fitsBottomCutout: Boolean? = null,
)

internal class FloatingGeometry {
  private val windowMatrix = Matrix()
  private val matrixValues = FloatArray(9)
  private val windowLocation = IntArray(2)
  private val windowMetrics = WeakHashMap<View, WindowMetricsSample>()

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/utils/getBoundingClientRect.ts#L16 */
  // RN only: accumulate View matrices, ancestor scroll and the decor window origin in one conversion.
  private fun transformToWindow(view: View): Matrix {
    windowMatrix.reset()
    var current = view
    while (true) {
      if (!current.matrix.isIdentity) windowMatrix.postConcat(current.matrix)
      val parent = current.parent as? View ?: break
      windowMatrix.postTranslate((current.left - parent.scrollX).toFloat(),
        (current.top - parent.scrollY).toFloat())
      current = parent
    }
    // Anchor the matrix at Android's window origin, including any ViewRoot pan.
    current.getLocationInWindow(windowLocation)
    current.matrix.getValues(matrixValues)
    windowMatrix.postTranslate(windowLocation[0] - matrixValues[Matrix.MTRANS_X],
      windowLocation[1] - matrixValues[Matrix.MTRANS_Y])
    return windowMatrix
  }

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/utils/getBoundingClientRect.ts#L16 */
  // Matrix.mapRect produces the transformed axis-aligned window rect.
  fun getBoundingClientRect(view: View, rect: RectF = RectF(0f, 0f, view.width.toFloat(), view.height.toFloat())): RectF {
    transformToWindow(view).mapRect(rect)
    return rect
  }

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/platform/getOffsetParent.ts#L48 */
  // Use the committed Yoga layout origin and its enclosing View’s scale as the positioning space.
  fun getOffsetParent(floating: View): PositioningSpace? {
    val parent = floating.parent as? View ?: return null
    val matrix = transformToWindow(parent)
    matrix.getValues(matrixValues)
    val scaleX = matrixValues[Matrix.MSCALE_X]
    val scaleY = matrixValues[Matrix.MSCALE_Y]
    if (!scaleX.isFinite() || !scaleY.isFinite() || scaleX <= 0 || scaleY <= 0 ||
      kotlin.math.abs(matrixValues[Matrix.MSKEW_X]) > 0.000001f ||
      kotlin.math.abs(matrixValues[Matrix.MSKEW_Y]) > 0.000001f || (matrixValues[Matrix.MPERSP_0] != 0f || matrixValues[Matrix.MPERSP_1] != 0f ||
        matrixValues[Matrix.MPERSP_2] != 1f)) return null
    // Yoga commits the layout origin before RN applies the positioning transform.
    matrix.preTranslate((floating.left - parent.scrollX).toFloat(),
      (floating.top - parent.scrollY).toFloat())
    matrix.getValues(matrixValues)
    return PositioningSpace(matrixValues[Matrix.MTRANS_X], matrixValues[Matrix.MTRANS_Y], scaleX, scaleY)
  }

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/platform/getClippingRect.ts#L34-L49 */
  // RN only: mirror BorderInsets.resolve via the public width API. The renderer’s padding-box helper is internal.
  private fun borderWidth(view: View, logical: LogicalEdge, physical: LogicalEdge,
    axis: LogicalEdge, block: LogicalEdge? = null): Float {
    val width = BackgroundStyleApplicator.getBorderWidth(view, logical)
      ?: BackgroundStyleApplicator.getBorderWidth(view, physical)
      ?: block?.let { BackgroundStyleApplicator.getBorderWidth(view, it) }
      ?: BackgroundStyleApplicator.getBorderWidth(view, axis)
      ?: BackgroundStyleApplicator.getBorderWidth(view, LogicalEdge.ALL)
      ?: 0f
    return width * view.resources.displayMetrics.density
  }

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/platform/getClippingRect.ts#L34-L49 */
  // Subtract RN borders from the border box to recover the equivalent of DOM client dimensions.
  private fun localPaddingBox(view: View, bounds: RectF) {
    val rtl = view.layoutDirection == View.LAYOUT_DIRECTION_RTL
    val swap = rtl && I18nUtil.instance.doLeftAndRightSwapInRTL(view.context)
    val left = borderWidth(view, if (rtl) LogicalEdge.END else LogicalEdge.START,
      if (swap) LogicalEdge.RIGHT else LogicalEdge.LEFT, LogicalEdge.HORIZONTAL)
    val right = borderWidth(view, if (rtl) LogicalEdge.START else LogicalEdge.END,
      if (swap) LogicalEdge.LEFT else LogicalEdge.RIGHT, LogicalEdge.HORIZONTAL)
    val top = borderWidth(view, LogicalEdge.BLOCK_START, LogicalEdge.TOP,
      LogicalEdge.VERTICAL, LogicalEdge.BLOCK)
    val bottom = borderWidth(view, LogicalEdge.BLOCK_END, LogicalEdge.BOTTOM,
      LogicalEdge.VERTICAL, LogicalEdge.BLOCK)
    bounds.set(left, top, view.width - right, view.height - bottom)
  }

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/platform/getClippingRect.ts#L87-L138 */
  // Walk native parents and use actual ViewGroup and RN overflow clipping flags in place of computed CSS overflow.
  internal inline fun forEachClippingBound(ancestor: ViewGroup, clipBounds: Rect, bounds: RectF, visit: (RectF) -> Unit) {
    // ViewGroup clipping flags describe the actual renderer's clipping, the
    // analogue of computed overflow. RN overflow uses the padding box.
    if (ancestor.getClipBounds(clipBounds)) {
      bounds.set(clipBounds)
      visit(bounds)
    }
    val clipsOverflow = ancestor is ReactOverflowView &&
      (ancestor.overflow == "hidden" || ancestor.overflow == "scroll")
    // ReactViewGroup clips filtered children even with overflow visible.
    // @see https://github.com/facebook/react-native/blob/c30b7f86850d47422637a64c70508e7411dbd8ea/packages/react-native/ReactAndroid/src/main/java/com/facebook/react/views/view/ReactViewGroup.kt#L911-L916
    if (clipsOverflow || (ancestor is ReactViewGroup && ancestor.getTag(R.id.filter) != null)) {
      localPaddingBox(ancestor, bounds)
      visit(bounds)
    }
    // Android applies clipChildren to each direct child's own bounds.
    if ((ancestor.parent as? ViewGroup)?.clipChildren == true) {
      bounds.set(0f, 0f, ancestor.width.toFloat(), ancestor.height.toFloat())
      visit(bounds)
    }
    if (ancestor.clipToPadding && (ancestor.paddingLeft != 0 || ancestor.paddingTop != 0 ||
        ancestor.paddingRight != 0 || ancestor.paddingBottom != 0)) {
      bounds.set(ancestor.paddingLeft.toFloat(), ancestor.paddingTop.toFloat(),
        (ancestor.width - ancestor.paddingRight).toFloat(),
        (ancestor.height - ancestor.paddingBottom).toFloat())
      visit(bounds)
    }
  }

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/utils/getViewportRect.ts#L17 */
  // Both viewports exclude system bars. Only the visual viewport excludes the IME.
  fun getViewports(view: View): ViewportRects {
    val root = view.rootView
    val insets = ViewCompat.getRootWindowInsets(root)
    return ViewportRects(
      visual = getVisualViewport(root, insets),
      layout = getLayoutViewport(root, insets),
    )
  }

  private fun getLayoutViewport(root: View, insets: WindowInsetsCompat?): RectF {
    val layout = getInsetViewportRect(root, insets?.getInsets(WindowInsetsCompat.Type.systemBars()))
    val params = root.layoutParams as? LayoutParams ?: return layout
    val fillsAppWindow = params.width == LayoutParams.MATCH_PARENT && params.height == LayoutParams.MATCH_PARENT &&
      (params.type == LayoutParams.TYPE_BASE_APPLICATION || params.type == LayoutParams.TYPE_APPLICATION) &&
      params.x == 0 && params.y == 0 && params.horizontalMargin == 0f && params.verticalMargin == 0f
    if (!fillsAppWindow) return layout

    @Suppress("DEPRECATION")
    val fitsSystemBars = params.flags and (LayoutParams.FLAG_LAYOUT_IN_SCREEN or LayoutParams.FLAG_FULLSCREEN) == 0
    if (!fitsSystemBars && (Build.VERSION.SDK_INT < Build.VERSION_CODES.R || !canFitIme(root, params))) return layout

    // WindowManager can fit the decor above the IME before Android dispatches view insets.
    val appHeight = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      val metrics = getWindowMetrics(root, insets?.toWindowInsets()) ?: return layout
      getUsableWindowHeight(root, metrics, params)
    } else {
      // On older releases the configuration reports the app area's height inside the system bars.
      val resources = root.resources
      (resources.configuration.screenHeightDp * resources.displayMetrics.density).roundToInt()
    }
    layout.bottom = maxOf(layout.bottom, layout.top + appHeight)
    return layout
  }

  @RequiresApi(Build.VERSION_CODES.R)
  @Suppress("DEPRECATION")
  private fun canFitIme(root: View, params: LayoutParams): Boolean {
    val types = params.fitInsetsTypes
    if (types and WindowInsets.Type.ime() != 0) return true

    // ViewRootImpl can add IME fitting to a copy of the window params. FLAG_FULLSCREEN hides
    // the status bar without removing it from the fit mask used by that compatibility path.
    val layoutFlags = LayoutParams.FLAG_LAYOUT_IN_SCREEN or LayoutParams.FLAG_TRANSLUCENT_STATUS or
      LayoutParams.FLAG_TRANSLUCENT_NAVIGATION
    val layoutVisibility = View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
    val systemBars = WindowInsets.Type.systemBars()
    return types and systemBars == systemBars && params.flags and layoutFlags == 0 &&
      (params.systemUiVisibility or root.systemUiVisibility) and layoutVisibility == 0
  }

  @RequiresApi(Build.VERSION_CODES.R)
  private fun getWindowMetrics(root: View, rootInsets: WindowInsets?): WindowMetricsSample? {
    val tree = root.viewTreeObserver
    val configuration = root.resources.configuration
    val previous = windowMetrics[root]
      ?.takeIf { it.tree.get() === tree && it.configuration == configuration }
    if (previous != null && previous.decorWidth == root.width && previous.decorHeight == root.height &&
        previous.rootInsets == rootInsets) {
      return previous
    }

    // The system inset read can query WindowManager synchronously. Share it across this decor's
    // observations and clipping reads until the local window state changes.
    val manager = root.context.getSystemService(WindowManager::class.java) ?: return null
    val metrics = manager.currentWindowMetrics
    val bounds = metrics.bounds
    val insets = metrics.windowInsets
    val cutout = WindowInsets.Type.displayCutout()
    val systemBars = WindowInsets.Type.systemBars()
    // The IME can change bar visibility while obscuring the frame edge. Carry the
    // observed constraint across that change when the window and inset sizes match.
    val fitsBottomCutout = previous?.takeIf {
      it.fitsBottomCutout != null && it.bounds == bounds &&
        it.insets.getInsets(cutout).bottom == insets.getInsets(cutout).bottom &&
        it.insets.getInsetsIgnoringVisibility(systemBars).bottom == insets.getInsetsIgnoringVisibility(systemBars).bottom
    }?.fitsBottomCutout
    return WindowMetricsSample(WeakReference(tree), Configuration(configuration), root.width, root.height,
      rootInsets, Rect(bounds), insets, fitsBottomCutout).also { windowMetrics[root] = it }
  }

  /**
   * @see https://github.com/aosp-mirror/platform_frameworks_base/blob/34a1b9c951c38537ab96b69bc308f6e0884823f5/services/core/java/com/android/server/wm/DisplayPolicy.java#L2389-L2449
   * @see https://github.com/aosp-mirror/platform_frameworks_base/blob/cf4b54771d1781281377ef64bb6f609842f376ba/services/core/java/com/android/server/wm/DisplayPolicy.java#L1784-L1837
   * @see https://github.com/aosp-mirror/platform_frameworks_base/blob/0d3ff311e6e80dee7fe88a2a2cfa272ce231c3c6/core/java/android/view/WindowLayout.java#L102-L147
   * @see https://github.com/aosp-mirror/platform_frameworks_base/blob/4e43ad12e1b211f15152e9c5b16b0fe88e6b93f3/core/java/android/view/WindowLayout.java#L121-L139
   */
  @RequiresApi(Build.VERSION_CODES.R)
  private fun getUsableWindowHeight(root: View, metrics: WindowMetricsSample, params: LayoutParams): Int {
    // WindowLayout lifts the vertical cutout constraint in ALWAYS mode and when the display's
    // top and bottom are its short edges. The display size is independent of the IME-resized decor.
    val cutout = WindowInsets.Type.displayCutout()
    val mode = params.layoutInDisplayCutoutMode
    val fitsCutout = when (mode) {
      LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS -> false
      LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES -> {
        val displaySize = Point()
        @Suppress("DEPRECATION")
        root.display?.getRealSize(displaySize)
        displaySize.x >= displaySize.y
      }
      else -> true
    }
    val bars = metrics.insets.getInsets(WindowInsets.Type.systemBars())
    val cutoutInsets = if (fitsCutout) metrics.insets.getInsets(cutout) else android.graphics.Insets.NONE
    @Suppress("DEPRECATION")
    val inScreenDecor = LayoutParams.FLAG_LAYOUT_IN_SCREEN or LayoutParams.FLAG_LAYOUT_INSET_DECOR
    val canRelaxCutout = (mode == LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_DEFAULT ||
      mode == LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES) && params.flags and inScreenDecor == inScreenDecor
    val cutoutTop = if (Build.VERSION.SDK_INT == Build.VERSION_CODES.TIRAMISU && cutoutInsets.top > 0) {
      val statusBarTop = metrics.insets.getInsetsIgnoringVisibility(WindowInsets.Type.statusBars()).top
      maxOf(cutoutInsets.top, statusBarTop)
    } else cutoutInsets.top
    // The window policy uses requested bar visibility. The decor can enter the cutout before
    // the bar becomes visible, so use the actual frame to read this constraint.
    val frameTop = if (canRelaxCutout && cutoutTop > bars.top)
      getDecorTopInset(root, metrics.bounds).coerceIn(0, cutoutTop)
    else cutoutTop
    val visibleTop = maxOf(bars.top, frameTop)
    // Match WindowLayout's fitted edges, including hidden bars when the window reserves their area.
    val fittedTypes = params.fitInsetsTypes and WindowInsets.Type.ime().inv()
    val fitted = if (params.isFitInsetsIgnoringVisibility) metrics.insets.getInsetsIgnoringVisibility(fittedTypes)
      else metrics.insets.getInsets(fittedTypes)
    val top = if (params.fitInsetsSides and WindowInsets.Side.TOP != 0) maxOf(visibleTop, fitted.top) else visibleTop
    val fittedBottom = if (params.fitInsetsSides and WindowInsets.Side.BOTTOM != 0) fitted.bottom else 0
    val bottomCutout = cutoutInsets.bottom
    val frameCutoutBottom = if (canRelaxCutout && bottomCutout > 0) {
      val frameBottomInset = metrics.bounds.height() - getDecorTopInset(root, metrics.bounds) - root.height
      val imeBottom = metrics.insets.getInsets(WindowInsets.Type.ime()).bottom
      // The IME or a fitted inset can obscure the cutout edge. Read it whenever the frame
      // reveals it, even if a visible bar already covers it in the viewport calculation.
      when {
        frameBottomInset < bottomCutout -> metrics.fitsBottomCutout = false
        frameBottomInset == bottomCutout && maxOf(fittedBottom, imeBottom) < bottomCutout ->
          metrics.fitsBottomCutout = true
      }
      // Until the frame reveals the cutout edge, use actual bar visibility to estimate
      // requested visibility. Starting in Android 15 the bar must cover the whole inset.
      val barRelaxesCutout = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM)
        bars.bottom >= bottomCutout else bars.bottom > 0
      if (metrics.fitsBottomCutout ?: !barRelaxesCutout) bottomCutout else 0
    } else bottomCutout
    val bottom = maxOf(bars.bottom, fittedBottom, frameCutoutBottom)
    return metrics.bounds.height() - top - bottom
  }

  private fun getDecorTopInset(root: View, bounds: Rect): Int {
    // Subtract the local position to cancel IME pan.
    root.getLocationInWindow(windowLocation)
    val localY = windowLocation[1]
    root.getLocationOnScreen(windowLocation)
    return windowLocation[1] - localY - bounds.top
  }

  private fun getVisualViewport(root: View, insets: WindowInsetsCompat?): RectF =
    getInsetViewportRect(root, insets?.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime()))

  private fun getInsetViewportRect(root: View, insets: Insets?): RectF {
    // Insets are relative to the decor window. ViewRoot's IME pan moves
    // content in that window and is already reflected in the host rectangles.
    val x = insets?.left ?: 0
    val y = insets?.top ?: 0
    return RectF(x.toFloat(), y.toFloat(), maxOf(x, root.width - (insets?.right ?: 0)).toFloat(),
      maxOf(y, root.height - (insets?.bottom ?: 0)).toFloat())
  }

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/platform/getClippingRect.ts#L143-L164 */
  // Resolve each clipping ancestor into window coordinates. JS applies the shared edge intersection.
  fun getClippingGeometry(view: View, includeAncestors: Boolean = true): ClippingGeometry {
    val viewports = getViewports(view)
    val ancestors = buildList {
      if (includeAncestors) {
        forEachClippingAncestor(view) { add(RectF(it)) }
      }
    }
    return ClippingGeometry(viewports, ancestors)
  }

  private inline fun forEachClippingAncestor(view: View, visit: (RectF) -> Unit) {
    val clipBounds = Rect()
    val bounds = RectF()
    val root = view.rootView
    var ancestor = view.parent
    while (ancestor is ViewGroup && ancestor !== root) {
      forEachClippingBound(ancestor, clipBounds, bounds) {
        // Preserve empty axes before mapping through the ancestor transform.
        bounds.right = maxOf(bounds.left, bounds.right)
        bounds.bottom = maxOf(bounds.top, bounds.bottom)
        visit(getBoundingClientRect(ancestor, bounds))
      }
      ancestor = ancestor.parent
    }
  }

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/autoUpdate.ts#L89-L101 */
  // Model the visible part of a stationary reference without a DOM IntersectionObserver.
  fun visibleReferenceRect(view: View, rect: RectF): RectF? {
    val root = view.rootView
    val visible = getVisualViewport(root, ViewCompat.getRootWindowInsets(root))
    if (!visible.intersect(rect)) return null
    forEachClippingAncestor(view) { if (!visible.intersect(it)) return null }
    return visible
  }

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/platform/getElementRects.ts#L5 */
  // Return the native inputs to Core’s adapter, including layout dimensions and window coordinates.
  fun getElementRects(reference: View?, floating: View): ElementRects? {
    val offsetParent = getOffsetParent(floating) ?: return null
    return ElementRects(
      // RN only: use the window as a measuring proxy for a virtual anchor without a host.
      reference = getBoundingClientRect(reference ?: floating.rootView),
      floatingWidth = floating.width,
      floatingHeight = floating.height,
      space = offsetParent,
      isRTL = floating.layoutDirection == View.LAYOUT_DIRECTION_RTL,
    )
  }
}
