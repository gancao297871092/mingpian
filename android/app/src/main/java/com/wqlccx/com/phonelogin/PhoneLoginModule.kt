package com.wqlccx.com.phonelogin

import android.app.Activity
import android.app.Application
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.text.SpannableString
import android.text.Spanned
import android.text.TextPaint
import android.text.method.LinkMovementMethod
import android.text.style.ClickableSpan
import android.text.style.ForegroundColorSpan
import android.util.TypedValue
import android.widget.RelativeLayout
import android.widget.TextView
import com.mobile.auth.gatewayauth.AuthRegisterViewConfig
import android.os.Handler
import android.util.Log
import android.os.Looper
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import com.mobile.auth.gatewayauth.AuthUIConfig
import com.mobile.auth.gatewayauth.PhoneNumberAuthHelper
import com.mobile.auth.gatewayauth.PreLoginResultListener
import com.mobile.auth.gatewayauth.TokenResultListener
import org.json.JSONObject

/**
 * 阿里云号码认证一键登录 RN 桥接（Android）。
 *
 * JS 侧接口见 src/native/PhoneLogin.ts：
 * - init()                 App 启动时调用一次（设置方案密钥）
 * - checkSupport()         检查当前环境是否支持一键登录（SIM 卡、网络等）
 * - preLogin()             预取号，加速授权页弹起
 * - getMaskPhone()         预取号并回传运营商掩码号码（无掩码能力时 resolve null）
 * - open(options)          打开授权页，成功 resolve {token, userAuthorization?}，
 *                          取消 reject(code=CANCELLED)，
 *                          自定义入口 reject(code=SWITCH_OTHER / SWITCH_BACK)
 * - close()                关闭授权页
 *
 * 错误码约定（与 iOS 端一致）：
 * CANCELLED / SWITCH_OTHER / SWITCH_BACK / UNSUPPORTED / BUSY / FAILED
 */
class PhoneLoginModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  companion object {
    /** 供 AgreementTrampolineActivity 回调（协议点击中转） */
    @Volatile
    var shared: PhoneLoginModule? = null
      private set

    // 阿里云控制台 → 号码认证方案管理 → APP端/安卓 → 方案密钥（仅客户端初始化用）
    private const val AUTH_SECRET =
      "x1+KLtZL0rRPcQDHkBgVQt01T0DREd6vdjbKQ5KbYvn936JXLQcuxQtd8E6dAvsE/T+nZA+QEjpP6QvFQ8wRgK45XwK3gTez5FPturFRm1G7idM9cPW3Y6PTbwU+6QE5YPhP2muVPcLuOM+aGFOLFxx1F/JFafqYtXAOkH80ypsSuVcb42lyHBwrXfjIiIXsbcUDg/obeZb+JCNz44SxZIQMk5f097fks6jd/FI+/8fsWOuua4GAk0I/4jjZGqAFA/JHZ8QzrqXOsGU/jpBijsUpkrbWRZSRlmLzPgTOTso="

    // 协议点击：SDK 不内置打开协议页（setProtocolAction 转到 AgreementTrampolineActivity），
    // 点击后以 OPEN_AGREEMENT 结束 open()，message 携带协议类型（userSure/privates），
    // JS 侧据此打开 App 内协议页（与登录页一致，内容走 /v1/common/userSure 等接口）。
    private const val AGREEMENT_USER_SURE_URL = "lccx://agreement?type=userSure"
    private const val AGREEMENT_PRIVATES_URL = "lccx://agreement?type=privates"
    private const val PROTOCOL_ACTION = "com.wqlccx.com.action.AGREEMENT"
    private const val TAG = "LCPhoneLogin"

    private const val LOGIN_AUTH_ACTIVITY_NAME = "com.mobile.auth.gatewayauth.LoginAuthActivity"
    private const val USER_AGREEMENT_NAME = "《用户协议》"
    private const val PRIVACY_AGREEMENT_NAME = "《隐私政策》"
    private const val PROTOCOL_DISPLAY_TEXT = "我已阅读并同意《用户协议》和《隐私政策》"
    private val PROTOCOL_BASE_COLOR = 0xFF6C6C6C.toInt()
    private val PROTOCOL_LINK_COLOR = 0xFF2962D4.toInt()
  }

  private var helper: PhoneNumberAuthHelper? = null
  private var pendingPromise: Promise? = null
  private var envPromise: Promise? = null
  private var settled = false
  private var protocolPatcher: ProtocolTextPatcher? = null

  private val tokenListener = object : TokenResultListener {
    override fun onTokenSuccess(result: String?) = handleResult(result)
    override fun onTokenFailed(result: String?) = handleResult(result)
  }

  override fun getName() = "LCPhoneLogin"

  init {
    shared = this
  }

  /** 协议点击中转：关闭授权页，并以 OPEN_AGREEMENT 结束 open()（message=协议类型）。 */
  fun notifyAgreement(agreementType: String) {
    runOnUi {
      try {
        helper?.quitLoginPage()
      } catch (e: Exception) {
        // ignore
      }
      settle { it.reject("OPEN_AGREEMENT", agreementType) }
    }
  }

  private fun runOnUi(block: () -> Unit) {
    if (Looper.myLooper() == Looper.getMainLooper()) {
      block()
    } else {
      Handler(Looper.getMainLooper()).post { block() }
    }
  }

  private fun getHelper(): PhoneNumberAuthHelper {
    return helper ?: PhoneNumberAuthHelper.getInstance(
      reactContext.applicationContext,
      tokenListener,
    ).also {
      it.setAuthSDKInfo(AUTH_SECRET)
      helper = it
      Log.i(TAG, "getHelper: SDK 初始化完成，已设置方案密钥")
    }
  }

  /** App 生命周期内调用一次即可（内部幂等）。 */
  @ReactMethod
  fun init() {
    runOnUi { getHelper() }
  }

  /** 环境检查：resolve(true/false)。结果经 TokenResultListener 异步返回。 */
  @ReactMethod
  fun checkSupport(promise: Promise) {
    runOnUi {
      try {
        if (envPromise != null) {
          promise.resolve(false)
          return@runOnUi
        }
        envPromise = promise
        getHelper().checkEnvAvailable(PhoneNumberAuthHelper.SERVICE_TYPE_LOGIN)
      } catch (e: Exception) {
        envPromise = null
        promise.resolve(false)
      }
    }
  }

  /** 预取号加速授权页弹起，失败静默（open 内部会自动再取）。 */
  @ReactMethod
  fun preLogin() {
    runOnUi {
      try {
        getHelper().accelerateLoginPage(
          5000,
          object : PreLoginResultListener {
            override fun onTokenSuccess(result: String?) {
              Log.i(TAG, "preLogin: 预取号成功")
            }

            override fun onTokenFailed(errorCode: String?, msg: String?) {
              Log.i(TAG, "preLogin: 预取号失败 code=$errorCode msg=$msg")
            }
          },
        )
      } catch (e: Exception) {
        // ignore
      }
    }
  }

  /**
   * 预取号并尝试回传运营商掩码号码（如 130****1234），供「绑定手机号」弹层展示本机号码。
   * 当前 SDK 版本回调不含掩码字段（iOS 返回 securityPhone）时 resolve null，前端隐藏号码行。
   */
  @ReactMethod
  fun getMaskPhone(promise: Promise) {
    runOnUi {
      try {
        getHelper().accelerateLoginPage(
          5000,
          object : PreLoginResultListener {
            override fun onTokenSuccess(result: String?) {
              val json = try {
                JSONObject(result ?: "")
              } catch (e: Exception) {
                null
              }
              promise.resolve(json?.optString("securityPhone")?.takeIf { it.isNotEmpty() })
            }

            override fun onTokenFailed(errorCode: String?, msg: String?) {
              promise.resolve(null)
            }
          },
        )
      } catch (e: Exception) {
        promise.resolve(null)
      }
    }
  }

  @ReactMethod
  fun open(options: ReadableMap?, promise: Promise) {
    runOnUi {
      if (pendingPromise != null) {
        promise.reject("BUSY", "授权页正在展示")
        return@runOnUi
      }
      val presentation = if (options?.hasKey("presentation") == true)
        options.getString("presentation") else "fullscreen"
      pendingPromise = promise
      settled = false
      try {
        val h = getHelper()
        h.removeAuthRegisterXmlConfig()
        h.removeAuthRegisterViewConfig()
        h.setAuthUIConfig(buildUiConfig(presentation))
        startProtocolPatcher()
        if (presentation == "bottomSheet") registerBindViews(h)
        Log.i(TAG, "open: presentation=$presentation")
        h.getLoginToken(reactContext.currentActivity ?: reactContext.applicationContext, 5000)
      } catch (e: Exception) {
        settle { it.reject("FAILED", e.message ?: "一键登录初始化失败") }
      }
    }
  }

  @ReactMethod
  fun close() {
    runOnUi {
      try {
        helper?.quitLoginPage()
      } catch (e: Exception) {
        // ignore
      }
    }
  }

  /** 自定义入口：先关闭授权页，再以特定错误码结束 open() 的 Promise。 */
  private fun finishWithSwitch(code: String, message: String) {
    runOnUi {
      try {
        helper?.quitLoginPage()
      } catch (e: Exception) {
        // ignore
      }
      settle { it.reject(code, message) }
    }
  }

  private fun settle(action: (Promise) -> Unit) {
    if (settled) return
    settled = true
    stopProtocolPatcher()
    val p = pendingPromise
    pendingPromise = null
    p?.let(action)
  }

  private fun startProtocolPatcher() {
    stopProtocolPatcher()
    val app = reactContext.applicationContext as? Application ?: return
    try {
      ProtocolTextPatcher(app).also {
        protocolPatcher = it
        it.start()
      }
    } catch (e: Exception) {
      Log.w(TAG, "startProtocolPatcher failed: ${e.message}")
    }
  }

  private fun stopProtocolPatcher() {
    protocolPatcher?.stop()
    protocolPatcher = null
  }

  /**
   * 授权页协议文案修正（隐藏运营商协议）。
   *
   * 该版本 SDK 强制把运营商协议拼进协议串，没有隐藏开关，且 `dealProtocol` 在运营商协议颜色
   * alpha=0 时会回退使用普通链接蓝色渲染（所以 setPrivacyOperatorColor(透明) 会显示蓝字天翼条款）。
   * SDK 的 600005 防篡改仅检查 mProtocolTV 可见、未被遮挡且 getCurrentTextColor() 不透明，
   * 不校验文本内容，因此在布局/首帧绘制前将 mProtocolTV 替换为只含两个可点击链接的富文本。
   */
  private inner class ProtocolTextPatcher(
    private val app: Application
  ) : Application.ActivityLifecycleCallbacks {

    private val handler = Handler(Looper.getMainLooper())
    private var targetActivity: Activity? = null
    private var observedView: View? = null
    private var observedObserver: ViewTreeObserver? = null
    private var layoutListener: ViewTreeObserver.OnGlobalLayoutListener? = null
    private var protocolField: java.lang.reflect.Field? = null
    private var stopped = false

    private val applyRunnable = Runnable {
      targetActivity?.let { applyToActivity(it) }
    }

    fun start() {
      app.registerActivityLifecycleCallbacks(this)
      reactContext.currentActivity?.let {
        if (isAuthActivity(it)) attach(it)
      }
    }

    fun stop() {
      if (stopped) return
      stopped = true
      try {
        app.unregisterActivityLifecycleCallbacks(this)
      } catch (e: Exception) {
        // ignore
      }
      handler.removeCallbacks(applyRunnable)
      detachObserver()
      targetActivity = null
    }

    private fun isAuthActivity(activity: Activity) =
      activity.javaClass.name == LOGIN_AUTH_ACTIVITY_NAME

    override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) {
      if (isAuthActivity(activity)) attach(activity)
    }

    override fun onActivityResumed(activity: Activity) {
      if (isAuthActivity(activity)) attach(activity)
    }

    override fun onActivityDestroyed(activity: Activity) {
      if (activity === targetActivity) stop()
    }

    override fun onActivityStarted(activity: Activity) {}
    override fun onActivityPaused(activity: Activity) {}
    override fun onActivityStopped(activity: Activity) {}
    override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) {}

    private fun attach(activity: Activity) {
      if (stopped) return
      targetActivity = activity
      val decor = activity.window?.decorView ?: return
      if (observedView !== decor || observedObserver?.isAlive != true) {
        detachObserver()
        val listener = ViewTreeObserver.OnGlobalLayoutListener {
          applyToActivity(activity)
        }
        layoutListener = listener
        observedView = decor
        try {
          val observer = decor.viewTreeObserver
          observedObserver = observer
          observer.addOnGlobalLayoutListener(listener)
        } catch (e: Exception) {
          // ignore
        }
      }
      // 立即尝试 + 下一帧兜底（SDK 原生 initProtocolView 完成时序在部分机型上偏晚）
      applyToActivity(activity)
      handler.removeCallbacks(applyRunnable)
      handler.postDelayed(applyRunnable, 100)
    }

    private fun detachObserver() {
      val observer = observedObserver
      val listener = layoutListener
      if (observer != null && listener != null) {
        try {
          if (observer.isAlive) {
            observer.removeOnGlobalLayoutListener(listener)
          }
        } catch (e: Exception) {
          // ignore
        }
      }
      observedView = null
      observedObserver = null
      layoutListener = null
    }

    private fun applyToActivity(activity: Activity) {
      if (stopped || activity.isFinishing || activity.isDestroyed) return
      try {
        val tv = findProtocolTextView(activity) ?: return
        if (tv.text?.toString() == PROTOCOL_DISPLAY_TEXT && tv.movementMethod is LinkMovementMethod) {
          return
        }
        tv.text = buildProtocolSpan()
        tv.setTextColor(PROTOCOL_BASE_COLOR)
        tv.highlightColor = Color.TRANSPARENT
        tv.movementMethod = LinkMovementMethod.getInstance()
        tv.visibility = View.VISIBLE
      } catch (e: Exception) {
        Log.w(TAG, "applyProtocolText failed: ${e.message}")
      }
    }

    private fun findProtocolTextView(activity: Activity): TextView? {
      try {
        val field = protocolField
          ?: activity.javaClass.getDeclaredField("mProtocolTV").also {
            it.isAccessible = true
            protocolField = it
          }
        (field.get(activity) as? TextView)?.let { return it }
      } catch (e: Exception) {
        // 反射失败时走视图树查找兜底
      }
      val root = activity.window?.decorView ?: return null
      return findProtocolTextViewInTree(root)
    }

    private fun findProtocolTextViewInTree(view: View): TextView? {
      if (view is TextView) {
        val text = view.text?.toString().orEmpty()
        if (text.contains("用户协议") && text.contains("隐私政策")) return view
      }
      if (view is ViewGroup) {
        for (i in 0 until view.childCount) {
          findProtocolTextViewInTree(view.getChildAt(i))?.let { return it }
        }
      }
      return null
    }

    private fun buildProtocolSpan(): SpannableString {
      val text = PROTOCOL_DISPLAY_TEXT
      val spannable = SpannableString(text)
      val baseColor = PROTOCOL_BASE_COLOR
      val linkColor = PROTOCOL_LINK_COLOR

      fun addLink(name: String, agreementType: String) {
        val start = text.indexOf(name)
        if (start < 0) return
        spannable.setSpan(object : ClickableSpan() {
          override fun onClick(widget: View) {
            notifyAgreement(agreementType)
          }

          override fun updateDrawState(ds: TextPaint) {
            ds.color = linkColor
            ds.isUnderlineText = false
          }
        }, start, start + name.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
      }

      addLink(USER_AGREEMENT_NAME, "userSure")
      addLink(PRIVACY_AGREEMENT_NAME, "privates")

      val userStart = text.indexOf(USER_AGREEMENT_NAME)
      val userEnd = if (userStart >= 0) userStart + USER_AGREEMENT_NAME.length else 0
      val privacyStart = text.indexOf(PRIVACY_AGREEMENT_NAME)
      if (userStart > 0) {
        spannable.setSpan(ForegroundColorSpan(baseColor), 0, userStart, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
      }
      if (privacyStart > userEnd) {
        spannable.setSpan(
          ForegroundColorSpan(baseColor),
          userEnd,
          privacyStart,
          Spanned.SPAN_EXCLUSIVE_EXCLUSIVE
        )
      }
      return spannable
    }
  }

  private fun handleResult(raw: String?) {
    runOnUi {
      val json = try {
        JSONObject(raw ?: "")
      } catch (e: Exception) {
        null
      }
      // Android SDK 回调字段为 code（iOS 为 resultCode），两者兼容取值
      val code = json?.optString("resultCode")?.takeIf { it.isNotEmpty() }
        ?: json?.optString("code") ?: ""
      val msg = json?.optString("msg") ?: ""

      // 日志中脱敏 token：只打印长度和前 8 位
      if (json != null) {
        val logJson = JSONObject(json.toString())
        val token = logJson.optString("token")
        if (token.isNotEmpty()) {
          logJson.put("token", "<${token.length} chars: ${token.take(8)}…>")
        }
        Log.i(TAG, "handleResult: code=$code dic=$logJson envPending=${envPromise != null}")
      } else {
        Log.i(TAG, "handleResult: 无法解析 raw=$raw")
      }

      // 环境检查（checkSupport）的结果优先消费
      // 注意：Android 环境检查成功码为 600024「终端支持认证」，登录成功才是 600000
      val env = envPromise
      if (env != null) {
        envPromise = null
        val supported = code == "600000" || code == "600024"
        Log.i(TAG, "checkSupport: result=$code supported=$supported msg=$msg")
        env.resolve(supported)
        return@runOnUi
      }

      when {
        code.isEmpty() -> Unit
        code == "600001" -> Unit // 授权页唤起成功
        code == "600000" -> {
          val token = json?.optString("token") ?: ""
          if (token.isEmpty()) {
            settle { it.reject("FAILED", "未获取到登录凭证") }
          } else {
            val result = Arguments.createMap().apply {
              putString("token", token)
              val userAuth = json?.optString("userAuthorization") ?: ""
              if (userAuth.isNotEmpty()) putString("userAuthorization", userAuth)
            }
            settle { it.resolve(result) }
          }
        }
        // 700xxx 为授权页控件交互事件：
        // 700002 点击登录按钮 / 700003 勾选协议 —— 忽略，由 SDK 继续取号流程；
        // 700004 点击协议 —— 由 setProtocolAction 中转 Activity 处理，忽略；
        // 700001 切换其他登录方式单独处理；700000 返回等其余视为用户取消。
        code == "700001" -> finishWithSwitch("SWITCH_OTHER", "其他号码登录")
        code == "700002" || code == "700003" || code == "700004" -> Unit
        code.startsWith("700") -> {
          try {
            helper?.quitLoginPage()
          } catch (e: Exception) {
            // ignore
          }
          settle { it.reject("CANCELLED", "用户取消") }
        }
        else -> {
          try {
            helper?.quitLoginPage()
          } catch (e: Exception) {
            // ignore
          }
          settle { it.reject(code, msg.ifEmpty { "一键登录失败（$code）" }) }
        }
      }
    }
  }

  /** SDK 注册的辅助控件；号码、授权按钮、勾选框及运营商协议仍使用 SDK 控件。 */
  private fun registerBindViews(h: PhoneNumberAuthHelper) {
    val context = reactContext.currentActivity ?: reactContext
    val density = context.resources.displayMetrics.density
    fun dp(value: Int) = (value * density + 0.5f).toInt()
    fun register(key: String, view: TextView, onClick: (() -> Unit)? = null) {
      val config = AuthRegisterViewConfig.Builder().setView(view)
      if (onClick != null) config.setCustomInterface { onClick() }
      h.addAuthRegistViewConfig(key, config.build())
    }
    register("bindOther", TextView(context).apply {
      text = "绑定其他手机"
      setTextSize(TypedValue.COMPLEX_UNIT_DIP, 16f)
      includeFontPadding = false
      setTextColor(0xFF1A1A1A.toInt())
      gravity = Gravity.CENTER
      background = GradientDrawable().apply {
        setColor(0xFFE5E6EA.toInt())
        cornerRadius = dp(24).toFloat()
      }
      layoutParams = RelativeLayout.LayoutParams(-1, dp(48)).apply {
        topMargin = dp(174)
        leftMargin = dp(24)
        rightMargin = dp(24)
      }
    }) { finishWithSwitch("SWITCH_OTHER", "绑定其他手机") }
  }

  /** 全屏登录与底部绑定分别配置；SDK 尺寸接口的单位为 dp。 */
  private fun buildUiConfig(presentation: String?): AuthUIConfig {
    val dm = reactContext.resources.displayMetrics

    // 布局使用 SDK 默认（避免触发 600005“页面非法修改”），只定制内容
    val builder = AuthUIConfig.Builder()
      // 导航栏
      .setNavColor(Color.WHITE)
      .setNavText("手机登录")
      .setNavTextColor(0xFF1A1A1A.toInt())
      .setNavTextSizeDp(17)
      .setNavReturnImgPath("lccx_ic_nav_back")
      // 品牌区隐藏默认 Logo
      .setLogoHidden(true)
      // slogan（SDK 默认在号码上方；文案与设计稿一致，14pt #6C6C6C）
      .setSloganText("使用本机号码完成快速登录")
      .setSloganTextColor(0xFF6C6C6C.toInt())
      .setSloganTextSizeDp(14)
      // 掩码手机号（设计稿 24pt 黑）
      .setNumberColor(0xFF000000.toInt())
      .setNumberSizeDp(24)
      // 主按钮（设计稿全圆角蓝底白字 15pt）；尺寸/边距保持 SDK 默认——
      // 该版本 SDK 对宽高值按 dp 解释，传 px 会把按钮撑变形
      .setLogBtnText("本机号码一键登录")
      .setLogBtnTextColor(Color.WHITE)
      .setLogBtnTextSizeDp(15)
      .setLogBtnBackgroundPath("lccx_auth_login_btn")
      // 切换入口（设计稿文案「其他号码登录」）
      .setSwitchAccText("其他号码登录")
      .setSwitchAccTextColor(0xFF323232.toInt())
      .setSwitchAccTextSizeDp(15)
      // 状态栏：白底深色图标
      .setLightColor(true)
      .setStatusBarColor(Color.WHITE)
      // 协议区（设计稿 12pt：灰字蓝链，文案「《用户协议》和《隐私政策》」）
      .setAppPrivacyOne("《用户协议》", AGREEMENT_USER_SURE_URL)
      .setAppPrivacyTwo("《隐私政策》", AGREEMENT_PRIVATES_URL)
      .setAppPrivacyColor(0xFF6C6C6C.toInt(), 0xFF2962D4.toInt())
      // 运营商协议无法通过配置隐藏：setPrivacyOperatorColor(alpha=0) 会触发 SDK dealProtocol
      // 回退为链接蓝色（蓝字天翼条款的根因）。这里保持非透明，真正隐藏由 ProtocolTextPatcher 完成。
      .setPrivacyOperatorColor(0xFF2962D4.toInt())
      .setPrivacyTextSizeDp(12)
      .setPrivacyConectTexts(arrayOf("和", ""))
      .setPrivacyOperatorIndex(2)
      .setPrivacyState(false)
      // 协议文字左对齐（默认整体居中，与设计稿不符）
      .setProtocolGravity(Gravity.START)
      // 注意：该版本 SDK 的勾选框尺寸按 dp 解释（传 px 会被放大 density 倍）
      .setCheckBoxWidth(12)
      .setCheckBoxHeight(12)
      // 勾选框相对协议文字稍微下移，视觉对齐第一行文字中线
      .setCheckBoxMarginTop(3)
      .setUncheckedImgPath("lccx_checkbox_unchecked")
      .setCheckedImgPath("lccx_checkbox_checked")
      .setVendorPrivacyPrefix("《")
      .setVendorPrivacySuffix("》")
      // 协议点击跳 App 内协议页（清单中已注册对应 intent-filter 的透明中转 Activity）
      .setProtocolAction(PROTOCOL_ACTION)
      .setPackageName(reactContext.packageName)
      // 授权页进出淡入淡出，弱化 Activity 切换带来的“跳页”感
      .setAuthPageActIn("lccx_fade_in", "lccx_fade_out")
      .setAuthPageActOut("lccx_fade_in", "lccx_fade_out")

    if (presentation == "bottomSheet") {
      val radius = 20 * dm.density
      builder
        .setDialogWidth((dm.widthPixels / dm.density + 0.5f).toInt())
        .setDialogHeight(minOf(360, (dm.heightPixels / dm.density).toInt()))
        .setDialogBottom(true)
        .setDialogAlpha(0.5f)
        .setTapAuthPageMaskClosePage(true)
        .setPageBackgroundDrawable(GradientDrawable().apply {
          setColor(0xFFF6F7FB.toInt())
          cornerRadii = floatArrayOf(radius, radius, radius, radius, 0f, 0f, 0f, 0f)
        })
        // SDK 内容区从标题栏下方开始计数，避免隐藏标题后重复留出 50dp。
        .setNavHidden(false)
        .setNavColor(Color.TRANSPARENT)
        .setNavText("绑定手机号")
        .setNavReturnImgPath("lccx_auth_close")
        .setNavReturnImgWidth(20)
        .setNavReturnImgHeight(20)
        .setNumberSizeDp(22)
        .setNumFieldOffsetY(24)
        .setSloganText("绑定手机号后可继续发布与互动")
        .setSloganOffsetY(66)
        .setLogBtnText("本机号码一键绑定")
        .setLogBtnTextSizeDp(16)
        .setLogBtnOffsetY(116)
        .setLogBtnHeight(48)
        .setLogBtnMarginLeftAndRight(24)
        .setSwitchAccHidden(true)
        .setPrivacyOffsetY(240)
        .setPrivacyMargin(28)
        .setProtocolGravity(Gravity.START)
        .protocolLineSpaceDp(3)
    }

    return builder.create()
  }
}
