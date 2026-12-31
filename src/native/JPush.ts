import { Platform } from 'react-native';
import JPush from 'jpush-react-native';
import JCore from 'jcore-react-native';

/**
 * 极光推送 RN 桥（jpush-react-native 3.x / jcore-react-native 2.x）。
 *
 * 合规链路（重要）：原生 MainApplication 已 JCollectionAuth.setAuth(false)，
 * 必须在用户同意隐私政策后：setPushAuth(true) → initPush() → getRegistrationId() → 后端 /common/push/bind。
 *
 * 说明：
 * - Android 的 appKey 走 build.gradle manifestPlaceholders（JPUSH_APPKEY）；iOS 走 init 参数；
 * - iOS 需 Xcode 推送能力（entitlements 的 aps-environment）+ AppDelegate 桥接（didRegister/JPUSHRegisterDelegate）；
 * - 通知点击回调 extras 结构见后端 PUSH-JUMP-MAPPING.md（自定义参数在 params 节点，msgCode 需 trim）。
 */

/** 与后端 application-*.yml 的 jpush.app-key 一致（dev/prod 同应用） */
export const JPUSH_APPKEY = '36761347ae1f17b420e5cb49';

/** 双端均已启用推送（后端 JpushService 推 android+ios） */
export const pushSupported = Platform.OS === 'android' || Platform.OS === 'ios';

export interface JPushNotificationEvent {
  messageID?: string;
  title?: string;
  content?: string;
  /** 自定义附加字段（后端 extras；自定义参数在其 params 子节点） */
  extras?: Record<string, any>;
  /** notificationArrived（到达）/ notificationOpened（点击） */
  notificationEventType?: string;
}

/** 隐私合规授权开关：同意隐私政策后调 true（原生默认 false），授权后先关闭非必需扩展采集再 init */
export function setPushAuth(auth: boolean): void {
  if (!pushSupported) return;
  JCore.setAuth(auth);
  if (auth) configureMinimalCollection();
}

/**
 * 极光最小必要采集配置（须在 setAuth(true) 之后、JPush.init() 之前调用）：
 * 关闭默认开启的用户分群推送、应用自启动唤醒、链路合并、用户洞察扩展功能，
 * 以及 IMEI/IMSI/MAC/WiFi/基站等可选信息采集，仅保留基础推送必需的设备标识（AndroidID/OAID 等）与网络状态。
 */
function configureMinimalCollection(): void {
  if (Platform.OS !== 'android') return;
  try {
    JCore.enableAutoWakeup(false);
  } catch {
    // ignore
  }
  try {
    JPush.setSmartPushEnable(false);
    JPush.setDataInsightsEnable(false);
    (JPush as any).setLinkMergeEnable?.(false);
    const optionalCollect = { imei: false, imsi: false, mac: false, wifi: false, bssid: false, ssid: false, cell: false };
    JPush.setCollectControl(optionalCollect);
  } catch {
    // ignore
  }
}

/** 初始化推送服务（须在 setPushAuth(true) 之后） */
export function initPush(channel: string): void {
  if (!pushSupported) return;
  JPush.setLoggerEnable(__DEV__);
  JPush.init({ appKey: JPUSH_APPKEY, channel, production: !__DEV__ });
  // 渠道动态覆盖（用于极光后台按商店渠道看送达统计；失败不影响主流程）
  try {
    (JPush as any).setChannel?.({ channel });
  } catch {
    // ignore
  }
}

/** 获取 registrationId（init 成功后异步注册完成才有值，空调用方负责重试） */
export function getRegistrationId(): Promise<string> {
  return new Promise((resolve) => {
    if (!pushSupported) return resolve('');
    try {
      JPush.getRegistrationID(({ registerID }) => resolve(registerID || ''));
    } catch {
      resolve('');
    }
  });
}

/** 通知到达/点击监听（点击冷启动场景插件会缓存事件，init 后尽早注册） */
export function addPushNotificationListener(cb: (e: JPushNotificationEvent) => void): void {
  if (!pushSupported) return;
  JPush.addNotificationListener(cb as any);
}

/**
 * 设置桌面角标（本地即时生效，0 清除）。
 * iOS：appBadge 设图标数字，badge 同步极光服务端（服务端推送的绝对角标以此为准，防漂移）；
 * Android：走极光厂商通道角标（badge_set_num 同键值）。
 */
export function setIconBadge(count: number): void {
  if (!pushSupported) return;
  const badge = Math.max(0, Math.min(99, Math.floor(count)));
  try {
    JPush.setBadge({ badge, appBadge: badge });
  } catch {
    // ignore
  }
}

/**
 * Android 自定义消息（透传）监听：后端 badgeSync 静默校准走这个通道（iOS 静默推送的角标由系统直接应用）。
 * 收到后只需重新拉取未读，不要弹窗/响铃/跳页。
 */
export function addCustomPushMessageListener(
  cb: (e: { content?: string; extras?: Record<string, any> }) => void,
): void {
  if (!pushSupported) return;
  (JPush as any).addCustomMessageListener?.(cb);
}

/** 查询系统通知开关是否开启（双端；Android 返回 0/1 归一为 boolean，查询失败按已开启处理避免误弹引导） */
export function isPushNotificationEnabled(): Promise<boolean> {
  return new Promise(resolve => {
    if (!pushSupported) return resolve(true);
    try {
      JPush.isNotificationEnabled((enabled: boolean | number) => resolve(!!enabled));
    } catch {
      resolve(true);
    }
  });
}

/** Android 13+ 通知运行时权限 */
export function requestPushPermission(): void {
  if (Platform.OS === 'android' && Number(Platform.Version) >= 33) {
    JPush.requestPermission();
  }
}

/**
 * 清空系统通知栏中本应用的全部通知（仅 Android）。
 * 用途：前台收到推送时改弹应用内横幅（PushBanner），清掉 JPush 同时发到通知栏的那条，避免双份。
 */
export function clearTrayNotifications(): void {
  if (Platform.OS !== 'android') return;
  try {
    JPush.clearAllNotifications();
  } catch {
    // ignore
  }
}
