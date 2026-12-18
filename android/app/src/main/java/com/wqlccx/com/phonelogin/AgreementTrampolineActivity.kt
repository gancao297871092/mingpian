package com.wqlccx.com.phonelogin

import android.app.Activity
import android.os.Bundle

/**
 * 一键登录授权页协议点击的中转 Activity（透明、无 UI）。
 *
 * 阿里云 SDK 通过 setProtocolAction 把协议点击以 Intent 形式发到这里：
 * Intent 只有 action（无 data），协议 URL 在 extra "url" 中
 * （lccx://agreement?type=userSure / privates，或运营商协议 http URL）。
 * 与 iOS 行为对齐：含 "privates" 视为隐私政策，其余（含运营商协议）按用户协议处理，
 * 关闭授权页并交给 PhoneLoginModule 以 OPEN_AGREEMENT 结束 open()，由 JS 打开 App 内协议页。
 */
class AgreementTrampolineActivity : Activity() {

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    try {
      val url = intent?.getStringExtra("url") ?: intent?.data?.toString().orEmpty()
      val type = if (url.contains("privates")) "privates" else "userSure"
      PhoneLoginModule.shared?.notifyAgreement(type)
    } catch (e: Exception) {
      // ignore
    }
    finish()
  }
}
