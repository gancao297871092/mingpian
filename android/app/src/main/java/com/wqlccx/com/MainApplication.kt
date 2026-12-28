package com.wqlccx.com

import android.app.Application
import android.content.res.Configuration
import cn.jiguang.api.utils.JCollectionAuth
import com.facebook.react.PackageList
import com.wqlccx.com.appchannel.AppChannelPackage
import com.wqlccx.com.faceverify.FaceVerifyPackage
import com.wqlccx.com.phonelogin.PhoneLoginPackage
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import expo.modules.ApplicationLifecycleDispatcher
import expo.modules.ExpoReactHostFactory

class MainApplication : Application(), ReactApplication {

  override val reactHost: ReactHost by lazy {
    ExpoReactHostFactory.getDefaultReactHost(
      context = applicationContext,
      packageList =
        PackageList(this).packages.apply {
          // Packages that cannot be autolinked yet can be added manually here, for example:
          // add(MyReactNativePackage())
          add(PhoneLoginPackage())
          add(AppChannelPackage())
          add(FaceVerifyPackage())
        },
    )
  }

  override fun onCreate() {
    super.onCreate()
    // Debug 包 dev server 固定 8082（与 iOS / npm start 统一；RN DevInternalSettings 读默认 SharedPreferences 的 debug_http_host）
    if (BuildConfig.DEBUG) {
      getSharedPreferences("${packageName}_preferences", MODE_PRIVATE)
        .edit()
        .putString("debug_http_host", "localhost:8082")
        .apply()
    }
    // 隐私合规：默认关闭极光 SDK 数据采集，用户在首启隐私弹窗同意后由 JS 调 JCore.setAuth(true) 再 init
    JCollectionAuth.setAuth(this, false)
    loadReactNative(this)
    ApplicationLifecycleDispatcher.onApplicationCreate(this)
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    ApplicationLifecycleDispatcher.onConfigurationChanged(this, newConfig)
  }
}
