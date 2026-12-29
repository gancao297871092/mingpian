import { CommonActions, createNavigationContainerRef } from '@react-navigation/native';
import { useUserStore } from '@/store/user';
import type { RootStackParamList } from './map';

export const navigationRef = createNavigationContainerRef<RootStackParamList>();

export function resetToLogin() {
  if (!navigationRef.isReady()) return;
  if (navigationRef.getCurrentRoute()?.name === 'login') return;
  navigationRef.dispatch(
    CommonActions.reset({
      index: 0,
      routes: [{ name: 'login' }],
    }),
  );
}

/** 重置到首页（广场 tab）：注销账号成功等「清空栈回首页」场景 */
export function resetToHome() {
  if (!navigationRef.isReady()) return;
  navigationRef.dispatch(
    CommonActions.reset({
      index: 0,
      routes: [{ name: 'MainTabs', params: { screen: 'home' } }],
    }),
  );
}

let silentNavigation = false;
let silentNavTimer: ReturnType<typeof setTimeout> | null = null;
const silentNavListeners = new Set<() => void>();

/** 供 RootNavigator 订阅：为 true 期间原生栈动画置为 'none' */
export const subscribeSilentNavigation = (listener: () => void) => {
  silentNavListeners.add(listener);
  return () => {
    silentNavListeners.delete(listener);
  };
};

export const getSilentNavigation = () => silentNavigation;

const MAIN_TAB_NAMES = ['home', 'link', 'message', 'my'] as const;

/**
 * 账号切换后的栈重置：
 * - 旧做法在 /user/base/info 返回后才调 resetToHome（强制跳广场 tab），触发 450ms Fragment 转场动画
 *   （安卓 13+ anim-v33 默认 enter_in 为 alpha 0→1 且 fillAfter=true，频繁连切打断动画会把半透明 alpha 冻结在页面上）；
 * - 这里在切号当下同步执行，保留当前 tab（如「我的」切完仍留在「我的」），仍重建 MainTabs 让各列表用新 token 拉取；
 * - 重置前后 600ms 窗口内 Stack.Navigator animation='none'（对应 rns_no_animation_20，alpha 恒为 1.0，不留半透明残影）。
 */
export function resetAfterAccountSwitch() {
  if (!navigationRef.isReady()) return;
  const rootState = navigationRef.getRootState();
  const mainTabsRoute = rootState?.routes?.find(r => r.name === 'MainTabs');
  const tabState = mainTabsRoute?.state as { index?: number; routes?: Array<{ name?: string }> } | undefined;
  const activeTab = tabState?.routes?.[tabState.index ?? 0]?.name;
  const screen = (MAIN_TAB_NAMES as readonly string[]).includes(activeTab ?? '') ? activeTab : 'home';

  if (silentNavTimer) clearTimeout(silentNavTimer);
  silentNavigation = true;
  silentNavListeners.forEach(l => l());
  navigationRef.dispatch(
    CommonActions.reset({
      index: 0,
      routes: [{ name: 'MainTabs', params: { screen: screen as (typeof MAIN_TAB_NAMES)[number] } }],
    }),
  );
  silentNavTimer = setTimeout(() => {
    silentNavTimer = null;
    silentNavigation = false;
    silentNavListeners.forEach(l => l());
  }, 600);
}

/** 跳转用户主页：是自己则重置到「我的」tab（对齐小程序 main.js goUserPath），否则进他人主页 */
export function goUserHome(userId?: string | number) {
  if (!navigationRef.isReady()) return;
  const myId = useUserStore.getState().userInfo?.wqUser?.id;
  if (myId && userId && String(myId) === String(userId)) {
    navigationRef.dispatch(
      CommonActions.reset({
        index: 0,
        routes: [{ name: 'MainTabs', params: { screen: 'my' } }],
      }),
    );
  } else {
    navigationRef.navigate('userHome', { userId: userId ? Number(userId) : undefined });
  }
}
