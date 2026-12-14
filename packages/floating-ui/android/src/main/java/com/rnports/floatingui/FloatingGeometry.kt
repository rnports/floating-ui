package com.rnports.floatingui

import android.graphics.Matrix
import android.graphics.Rect
import android.graphics.RectF
import android.view.View
import android.view.ViewGroup
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.facebook.react.R
import com.facebook.react.modules.i18nmanager.I18nUtil
import com.facebook.react.uimanager.BackgroundStyleApplicator
import com.facebook.react.uimanager.ReactOverflowView
import com.facebook.react.uimanager.style.LogicalEdge
import com.facebook.react.views.view.ReactViewGroup

internal data class ElementRects(
  val reference: RectF,
  val floatingWidth: Int,
  val floatingHeight: Int,
  val space: PositioningSpace,
  val isRTL: Boolean,
)

internal data class ClippingGeometry(val viewport: RectF, val ancestors: List<RectF>)

internal data class PositioningSpace(
  val x: Float,
  val y: Float,
  val scaleX: Float,
  val scaleY: Float,
)

internal class FloatingGeometry {
  private val windowMatrix = Matrix()
  private val matrixValues = FloatArray(9)
  private val windowLocation = IntArray(2)

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/utils/getViewportRect.ts#L17 */
  // WindowInsetsCompat supplies system-bar and IME limits in place of visualViewport.
  fun getWindowInsets(view: View): Insets? = ViewCompat.getRootWindowInsets(view)?.getInsets(
    WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime())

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
  // Measure the decor window’s visible area with system-bar and IME insets.
  fun getViewportRect(view: View): RectF {
    val root = view.rootView
    val insets = getWindowInsets(root)
    // Insets are relative to the fixed decor window. ViewRoot's IME pan moves
    // content in that window and is already reflected in the host rectangles.
    val x = insets?.left ?: 0
    val y = insets?.top ?: 0
    return RectF(x.toFloat(), y.toFloat(), maxOf(x, root.width - (insets?.right ?: 0)).toFloat(),
      maxOf(y, root.height - (insets?.bottom ?: 0)).toFloat())
  }

  /** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/platform/getClippingRect.ts#L143-L164 */
  // Resolve each clipping ancestor into window coordinates. JS applies the shared edge intersection.
  fun getClippingGeometry(view: View, includeAncestors: Boolean = true): ClippingGeometry {
    val viewport = getViewportRect(view)
    val ancestors = buildList {
      if (includeAncestors) {
        forEachClippingAncestor(view) { add(RectF(it)) }
      }
    }
    return ClippingGeometry(viewport, ancestors)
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
    val visible = getViewportRect(view)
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
