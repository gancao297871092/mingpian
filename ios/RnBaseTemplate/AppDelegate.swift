internal import Expo
import React
import React_RCTAppDelegate
import ReactAppDependencyProvider
import RNBootSplash
import UserNotifications
// JPUSHService / JPUSHRegisterDelegate 经 Bridging-Header 引入（JPush 为静态库，无 Swift module）

@main
class AppDelegate: ExpoAppDelegate {
  var window: UIWindow?

  var reactNativeDelegate: ReactNativeDelegate?
  var reactNativeFactory: ExpoReactNativeFactory?

  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    let delegate = ReactNativeDelegate()
    let factory = ExpoReactNativeFactory(delegate: delegate)
    delegate.dependencyProvider = RCTAppDependencyProvider()

    reactNativeDelegate = delegate
    reactNativeFactory = factory

    // iOS 27 起 UIKit 强制 Scene 生命周期（TN3187），window 创建与
    // RN 根视图挂载移至 SceneDelegate.scene(_:willConnectTo:options:)
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  override func application(
    _ app: UIApplication,
    open url: URL,
    options: [UIApplication.OpenURLOptionsKey: Any] = [:]
  ) -> Bool {
    RCTLinkingManager.application(app, open: url, options: options)
    return super.application(app, open: url, options: options)
  }

  override func application(
    _ application: UIApplication,
    continue userActivity: NSUserActivity,
    restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void
  ) -> Bool {
    RCTLinkingManager.application(
      application,
      continue: userActivity,
      restorationHandler: restorationHandler
    )
    return super.application(
      application,
      continue: userActivity,
      restorationHandler: restorationHandler
    )
  }

  // MARK: - 极光推送：APNs deviceToken 上报

  override func application(
    _ application: UIApplication,
    didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data
  ) {
    JPUSHService.registerDeviceToken(deviceToken)
    super.application(application, didRegisterForRemoteNotificationsWithDeviceToken: deviceToken)
  }
}

// MARK: - Scene 生命周期（iOS 27 强制，TN3187）
/// window 必须用 windowScene 初始化，RN 根视图挂载移到此处；
/// AppDelegate.didFinishLaunchingWithOptions 只保留工厂创建与 App 级配置。
class SceneDelegate: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?

  func scene(
    _ scene: UIScene,
    willConnectTo session: UISceneSession,
    options connectionOptions: UIScene.ConnectionOptions
  ) {
    guard let windowScene = scene as? UIWindowScene else { return }

    let window = UIWindow(windowScene: windowScene)
    self.window = window

    guard let appDelegate = UIApplication.shared.delegate as? AppDelegate else { return }
    // 保留 delegate.window 引用，兼容习惯读 delegate.window 的第三方 SDK
    appDelegate.window = window
    appDelegate.reactNativeFactory?.startReactNative(
      withModuleName: "RnBaseTemplate",
      in: window,
      launchOptions: makeLaunchOptions(from: connectionOptions)
    )
  }

  // 启用 Scene 后，系统把 URL Scheme 与 Universal Link 回调投递到 SceneDelegate 而非 AppDelegate，
  // 必须在此转发给 AppDelegate（内部调用 RCTLinkingManager 发 RCTOpenURLNotification），
  // 否则微信登录/分享返回（native-wechat 只监听 RCTOpenURLNotification）和深链都会丢回调。
  func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
    guard let appDelegate = UIApplication.shared.delegate as? AppDelegate else { return }
    for context in URLContexts {
      appDelegate.application(
        UIApplication.shared,
        open: context.url,
        options: makeOpenURLOptions(from: context.options)
      )
    }
  }

  func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
    guard let appDelegate = UIApplication.shared.delegate as? AppDelegate else { return }
    appDelegate.application(
      UIApplication.shared,
      continue: userActivity,
      restorationHandler: { _ in }
    )
  }

  /// 将冷启动 Scene.ConnectionOptions 转成 UIKit 非 Scene 模式同构的 launchOptions，
  /// 供 Linking.getInitialURL()（React Navigation 深链、App.tsx 链接直达标记）读取。
  private func makeLaunchOptions(from connectionOptions: UIScene.ConnectionOptions) -> [AnyHashable: Any]? {
    if let context = connectionOptions.urlContexts.first {
      return ["UIApplicationLaunchOptionsURLKey": context.url]
    }
    if let activity = connectionOptions.userActivities.first,
       activity.activityType == NSUserActivityTypeBrowsingWeb {
      return [
        "UIApplicationLaunchOptionsUserActivityDictionaryKey": [
          "UIApplicationLaunchOptionsUserActivityTypeKey": activity.activityType,
          "UIApplicationLaunchOptionsUserActivityKey": activity
        ]
      ]
    }
    return nil
  }

  private func makeOpenURLOptions(
    from sceneOptions: UIScene.OpenURLOptions
  ) -> [UIApplication.OpenURLOptionsKey: Any] {
    var options: [UIApplication.OpenURLOptionsKey: Any] = [:]
    if let sourceApplication = sceneOptions.sourceApplication {
      options[.sourceApplication] = sourceApplication
    }
    if let annotation = sceneOptions.annotation {
      options[.annotation] = annotation
    }
    return options
  }
}

// MARK: - 极光推送：通知事件桥接（JPUSHRegisterDelegate）
// JPush RN 插件约定：App 侧把 APNs 事件以 NSNotification 形式转发，
// RCTJPushModule 监听 J_APNS_NOTIFICATION_ARRIVED_EVENT / J_APNS_NOTIFICATION_OPENED_EVENT 后发到 JS。
extension AppDelegate: JPUSHRegisterDelegate {

  /// 前台收到通知：转 JS（notificationArrived）由 JS 弹应用内横幅（PushBanner），
  /// 系统层只保留角标/声音、不再展示横幅（避免与 Android 侧一致的双份问题）
  func jpushNotificationCenter(
    _ center: UNUserNotificationCenter,
    willPresent notification: UNNotification,
    withCompletionHandler completionHandler: @escaping (Int) -> Void
  ) {
    NotificationCenter.default.post(
      name: NSNotification.Name("J_APNS_NOTIFICATION_ARRIVED_EVENT"),
      object: notification.request.content.userInfo
    )
    completionHandler(
      Int(UNNotificationPresentationOptions.badge.rawValue
        | UNNotificationPresentationOptions.sound.rawValue)
    )
  }

  /// 点击通知（含冷启动）：转 JS（notificationOpened）
  func jpushNotificationCenter(
    _ center: UNUserNotificationCenter,
    didReceive response: UNNotificationResponse,
    withCompletionHandler completionHandler: @escaping () -> Void
  ) {
    NotificationCenter.default.post(
      name: NSNotification.Name("J_APNS_NOTIFICATION_OPENED_EVENT"),
      object: response.notification.request.content.userInfo
    )
    completionHandler()
  }

  /// 协议必需方法（本项目未用到，空实现）
  func jpushNotificationCenter(
    _ center: UNUserNotificationCenter,
    openSettingsFor notification: UNNotification?
  ) {}

  /// 协议必需方法（授权状态变化，本项目未用到，空实现）
  func jpushNotificationAuthorization(
    _ status: JPAuthorizationStatus,
    withInfo info: [AnyHashable: Any]?
  ) {}
}

class ReactNativeDelegate: ExpoReactNativeFactoryDelegate {
  override func sourceURL(for bridge: RCTBridge) -> URL? {
    self.bundleURL()
  }

  override func bundleURL() -> URL? {
#if DEBUG
    // dev server 固定 8082（与 Android / npm start 统一）
    // 真机的 localhost 指向手机自身，用打包脚本写入 ip.txt 的 Mac 局域网 IP + 8082
    var devServerLocation = "localhost:8082"
#if !targetEnvironment(simulator)
    if let ipPath = Bundle.main.path(forResource: "ip", ofType: "txt"),
      let ip = try? String(contentsOfFile: ipPath, encoding: .utf8)
        .trimmingCharacters(in: .whitespacesAndNewlines),
      !ip.isEmpty
    {
      devServerLocation = "\(ip):8082"
    } else {
      devServerLocation = "192.168.110.44:8082"
    }
#endif
    RCTBundleURLProvider.sharedSettings().jsLocation = devServerLocation
    return RCTBundleURLProvider.sharedSettings().jsBundleURL(forBundleRoot: "index")
#else
    return Bundle.main.url(forResource: "main", withExtension: "jsbundle")
#endif
  }

  override func customize(_ rootView: UIView) {
    super.customize(rootView)
    RNBootSplash.initWithStoryboard("BootSplash", rootView: rootView)
  }
}
