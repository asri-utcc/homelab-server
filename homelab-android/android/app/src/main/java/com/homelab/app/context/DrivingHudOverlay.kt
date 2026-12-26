package com.homelab.app.context

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.MotionEvent
import android.view.ViewConfiguration
import android.view.WindowManager
import android.widget.LinearLayout
import android.widget.TextView
import com.homelab.app.MainActivity
import com.homelab.app.core.DrivingModeManager
import com.homelab.app.core.NotificationHelper
import com.homelab.app.core.SecureVault
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.launch
import kotlin.math.abs

object DrivingHudOverlay {

    private var collectJob: Job? = null
    private var windowManager: WindowManager? = null
    private var rootView: LinearLayout? = null
    private var speedTextView: TextView? = null
    private var alertTextView: TextView? = null
    private var layoutParams: WindowManager.LayoutParams? = null
    private var isAdded: Boolean = false

    fun attach(ctx: Context, scope: CoroutineScope, vault: SecureVault) {
        val appCtx = ctx.applicationContext
        collectJob?.cancel()
        collectJob = scope.launch(Dispatchers.Main) {
            flow {
                while (true) {
                    emit(DrivingModeManager.uiState)
                    delay(1000L)
                }
            }.collect { state ->
                val canOverlay = Settings.canDrawOverlays(appCtx)
                val shouldShow = state.active &&
                    vault.drivingHudEnabled &&
                    vault.drivingHudAutoShow &&
                    canOverlay
                if (shouldShow) {
                    show(appCtx, vault, state)
                } else {
                    hide()
                }
            }
        }
    }

    fun detach() {
        collectJob?.cancel()
        collectJob = null
        if (Looper.myLooper() == Looper.getMainLooper()) {
            hide()
        } else {
            Handler(Looper.getMainLooper()).post { hide() }
        }
    }

    @SuppressLint("ClickableViewAccessibility")
    private fun show(
        appCtx: Context,
        vault: SecureVault,
        state: DrivingModeManager.DrivingUiState
    ) {
        if (!Settings.canDrawOverlays(appCtx)) {
            hide()
            return
        }

        val wm = (windowManager ?: (appCtx.getSystemService(Context.WINDOW_SERVICE) as? WindowManager))
            ?: return
        windowManager = wm

        var container = rootView
        var params = layoutParams

        if (container == null || params == null) {
            val bg = GradientDrawable().apply {
                shape = GradientDrawable.RECTANGLE
                cornerRadius = dp(appCtx, 16f)
                setColor(Color.argb(220, 15, 23, 42))
                setStroke(dp(appCtx, 1f).toInt().coerceAtLeast(1), Color.argb(90, 255, 255, 255))
            }

            val speedTv = TextView(appCtx).apply {
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 22f)
                setTypeface(Typeface.DEFAULT_BOLD)
                setTextColor(Color.WHITE)
            }

            val alertTv = TextView(appCtx).apply {
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                setTextColor(Color.rgb(203, 213, 225))
                maxLines = 2
                ellipsize = TextUtils.TruncateAt.END
            }

            val padH = dp(appCtx, 16f).toInt()
            val padV = dp(appCtx, 10f).toInt()
            container = LinearLayout(appCtx).apply {
                orientation = LinearLayout.VERTICAL
                background = bg
                setPadding(padH, padV, padH, padV)
                addView(speedTv)
                addView(alertTv)
            }

            params = WindowManager.LayoutParams(
                WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                    WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
                PixelFormat.TRANSLUCENT
            ).apply {
                gravity = Gravity.TOP or Gravity.START
                x = dp(appCtx, 16f).toInt()
                y = dp(appCtx, 96f).toInt()
            }

            val touchSlop = ViewConfiguration.get(appCtx).scaledTouchSlop
            var initialX = 0
            var initialY = 0
            var downRawX = 0f
            var downRawY = 0f
            var moved = false

            container.setOnTouchListener { v, event ->
                val lp = layoutParams ?: return@setOnTouchListener false
                when (event.actionMasked) {
                    MotionEvent.ACTION_DOWN -> {
                        initialX = lp.x
                        initialY = lp.y
                        downRawX = event.rawX
                        downRawY = event.rawY
                        moved = false
                        true
                    }
                    MotionEvent.ACTION_MOVE -> {
                        val dx = (event.rawX - downRawX).toInt()
                        val dy = (event.rawY - downRawY).toInt()
                        if (abs(dx) > touchSlop || abs(dy) > touchSlop) {
                            moved = true
                        }
                        if (moved) {
                            lp.x = initialX + dx
                            lp.y = initialY + dy
                            runCatching { wm.updateViewLayout(v, lp) }
                        }
                        true
                    }
                    MotionEvent.ACTION_UP -> {
                        if (!moved) {
                            v.performClick()
                            val openMap = Intent(appCtx, MainActivity::class.java).apply {
                                putExtra(NotificationHelper.EXTRA_OPEN_PATH, "/map")
                                addFlags(
                                    Intent.FLAG_ACTIVITY_NEW_TASK or
                                        Intent.FLAG_ACTIVITY_CLEAR_TOP or
                                        Intent.FLAG_ACTIVITY_SINGLE_TOP
                                )
                            }
                            runCatching { appCtx.startActivity(openMap) }
                        }
                        true
                    }
                    else -> false
                }
            }

            rootView = container
            speedTextView = speedTv
            alertTextView = alertTv
            layoutParams = params
        }

        val opacity = vault.drivingHudOpacity.coerceIn(0.2f, 1.0f)
        container.alpha = opacity

        val speedKmh = state.lastSpeedKmh ?: 0
        speedTextView?.text = "$speedKmh กม./ชม."
        alertTextView?.text = when {
            state.lastError.isNotBlank() -> "แจ้งเตือน: ${state.lastError}"
            state.reason.isNotBlank() -> "เฝ้าระวังกล้อง/ด่าน (${state.reason}) · ส่ง ${state.sent} จุด"
            else -> "เฝ้าระวังกล้อง/ด่านล่วงหน้า · ส่ง ${state.sent} จุด"
        }

        if (!isAdded) {
            runCatching {
                wm.addView(container, params)
                isAdded = true
            }
        } else {
            runCatching {
                wm.updateViewLayout(container, params)
            }
        }
    }

    private fun hide() {
        val wm = windowManager
        val view = rootView
        if (isAdded && wm != null && view != null) {
            runCatching { wm.removeView(view) }
        }
        isAdded = false
        rootView = null
        speedTextView = null
        alertTextView = null
        layoutParams = null
    }

    private fun dp(ctx: Context, value: Float): Float {
        return TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value,
            ctx.resources.displayMetrics
        )
    }
}
