package com.wqlccx.com.appchannel

import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule

/**
 * 原生版本信息 RN 桥（Android）：从安装包 PackageInfo 读取 versionName/versionCode，
 * 供「关于我们」展示与版本更新检查（JS 侧见 src/utils/version.ts）。
 * constantsToExport 同步可读，无需异步调用。
 */
class AppVersionModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName() = "AppVersion"

  override fun getConstants(): Map<String, Any> {
    return try {
      val info = reactContext.packageManager.getPackageInfo(reactContext.packageName, 0)
      mapOf(
        "nativeVersion" to (info.versionName ?: ""),
        "nativeBuild" to info.longVersionCode.toString()
      )
    } catch (e: Exception) {
      emptyMap()
    }
  }
}
