import React, { useEffect, useRef, useState } from 'react';
import { Animated, AppState, Image, Linking, Platform, StatusBar, StyleSheet, TurboModuleRegistry } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { BottomSheetModalProvider } from '@gorhom/bottom-sheet';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import BootSplash from 'react-native-bootsplash';
import Toast, { type ToastConfig, type ToastConfigParams } from 'react-native-toast-message';
import { Text, View } from 'react-native';
import { ThemeProvider, useTheme } from '@/theme';
import RootNavigator from '@/route';
import { AppAlertHost } from '@/components/AppAlert';
import { BindPhoneSheetHost } from '@/components/BindPhoneSheet';
import { OperatorSessionExpiredHost, SwitchAccountSheetHost } from '@/components/SwitchAccountSheet';
import { PushBannerHost } from '@/components/PushBanner';
import { AppUpdateDialogHost } from '@/components/AppUpdateDialog';
import { BbsLinkPromptHost, checkClipboardBbsLink } from '@/components/BbsLinkPromptDialog';
import { extractBbsId, isClipPromptEnabled, markBbsLinkOpened } from '@/utils/clipboardLink';
import { checkAppUpdate } from '@/utils/appUpdate';
import { initWechat } from '@/utils/wechat';
import { initPhoneLogin } from '@/native/PhoneLogin';
import { reportActivation } from '@/utils/activation';
import { setupPush } from '@/utils/push';
import PrivacyConsentGate from '@/components/PrivacyConsentGate';
import { hasPrivacyConsent, setPrivacyConsent } from '@/utils/privacyConsent';
import { useUserStore } from '@/store/user';
import { storageUtils } from '@/utils/storage';
import { API } from '@/api';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 30 * 1000,
    },
  },
});

/** 启动画面最短展示时长（小红书约 0.4s，先按产品要求试 0.8s；从 JS 包加载完成起计，不足补齐、超出立即隐藏） */
const LAUNCH_MIN_MS = 800;
const appStartedAt = Date.now();
/** 距离最短展示时长还剩多少毫秒 */
const launchRemaining = () => Math.max(0, LAUNCH_MIN_MS - (Date.now() - appStartedAt));

/**
 * Android 原生 RNBootSplashView 挂在 decorView（整屏含状态栏/导航栏），JS overlay 在非 edge-to-edge
 * （Android 14 及以下）位于 content 内（不含状态栏/导航栏）。读取 RNBootSplash 原生常量做负边距补偿，
 * 使 JS overlay 边界与 decorView 完全一致，BootSplash.hide(fade:false) 切换瞬间元素零位移。
 *（与 react-native-bootsplash 自带 useHideAnimation 的补偿逻辑一致）
 */
type BootSplashConstants = { statusBarHeight?: number; navigationBarHeight?: number };
const getLaunchInsetCompensation = () => {
  if (Platform.OS !== 'android') return undefined;
  let statusBarHeight = StatusBar.currentHeight ?? 0;
  let navigationBarHeight = 0;
  let edgeToEdge = Number(Platform.Version) >= 35;
  try {
    const bs = TurboModuleRegistry.get<{ getConstants: () => BootSplashConstants }>('RNBootSplash');
    const c = bs?.getConstants();
    if (c?.statusBarHeight != null) statusBarHeight = c.statusBarHeight;
    if (c?.navigationBarHeight != null) navigationBarHeight = c.navigationBarHeight;
  } catch {
    // 读取失败时用 StatusBar.currentHeight 兜底
  }
  try {
    const di = TurboModuleRegistry.get<{ getConstants: () => { isEdgeToEdge?: boolean } }>('DeviceInfo');
    const v = di?.getConstants?.()?.isEdgeToEdge;
    if (typeof v === 'boolean') edgeToEdge = v;
  } catch {
    // 读取失败时按 API 版本判断
  }
  if (edgeToEdge) return undefined;
  return { marginTop: -statusBarHeight, marginBottom: -navigationBarHeight };
};
const launchInsetCompensation = getLaunchInsetCompensation();

/** 全站统一暗色胶囊提示（对齐原型「验证码已发送」样式），success/error/info 视觉一致 */
const AppToast = (props: ToastConfigParams<any>) => props.isVisible ? (
  <View pointerEvents="none" style={toastStyles.wrap}>
    <Text style={toastStyles.text}>{props.text1}</Text>
  </View>
) : null;

const toastConfig: ToastConfig = {
  success: AppToast,
  error: AppToast,
  info: AppToast,
};

function Root() {
  const [showLaunch, setShowLaunch] = useState(Platform.OS === 'android');
  /** 启动屏（Android overlay / iOS 原生 BootSplash）是否已完全消失；隐私弹窗必须等它消失后再弹，否则被遮挡点不到 */
  const [splashHidden, setSplashHidden] = useState(false);
  const launchOpacity = useRef(new Animated.Value(1)).current;
  const launchStarted = useRef(false);
  const theme = useTheme();
  const { setToken, setUserInfo } = useUserStore();

  // 隐私政策是否已同意（MMKV 同步读取，无闪烁）；同意前不初始化三方 SDK、不上报任何数据（工信部合规）
  const [consented, setConsented] = useState(hasPrivacyConsent());

  useEffect(() => {
    if (!consented) return;
    initWechat();
    initPhoneLogin();
    // 渠道激活上报（免登录、幂等、失败静默）
    reportActivation();
    // 版本更新静默检查（有新版才弹；普通更新当天「暂不更新」后不再弹）
    checkAppUpdate(false);
    // 极光推送：合规授权 + 初始化 + rid 绑定 + 通知点击路由（后端当前仅推 Android）
    setupPush();
    // 对齐小程序 main.js：启动时从 storage 恢复 token 和用户信息
    const token = storageUtils.getString('token');
    const userInfoStr = storageUtils.getString('userInfo');
    if (token) {
      setToken(token);
    }
    if (userInfoStr) {
      try {
        setUserInfo(JSON.parse(userInfoStr));
      } catch {
        // ignore
      }
    }
    // 如果有 token，刷新用户信息（对齐小程序 onShow）
    if (token) {
      API.user.info().then(res => {
        if (res.code === '200') {
          setUserInfo(res.data);
          storageUtils.set('userInfo', JSON.stringify(res.data));
        }
      }).catch(() => {
        // ignore
      });
    }
  }, [consented, setToken, setUserInfo]);

  // 回到前台校验运营号；后台被收回后无需等用户点击某个业务入口才发现失效。
  useEffect(() => {
    if (!consented) return;
    const subscription = AppState.addEventListener('change', state => {
      const identity = useUserStore.getState();
      if (state !== 'active' || identity.currentAccount !== 'operator' || !identity.token) return;
      API.user.info().then(res => {
        if (res.data) useUserStore.getState().setUserInfo(res.data);
      }).catch(() => {});
    });
    return () => subscription.remove();
  }, [consented]);

  // 规则4 + 链接直达互斥：App 经链接（深链/universal link）唤起时，
  // 登记该动态 id 不再重复弹，且屏蔽本次启动的剪贴板检测（避免刚进详情页头顶又盖同内容弹窗）
  const coldStartViaLink = useRef(false);
  const [initialUrlChecked, setInitialUrlChecked] = useState(false);
  useEffect(() => {
    if (!consented) return;
    const markFromUrl = (url?: string | null) => {
      const id = extractBbsId(url);
      if (id) markBbsLinkOpened(id);
    };
    Linking.getInitialURL()
      .then(url => {
        if (url) coldStartViaLink.current = true;
        markFromUrl(url);
      })
      .catch(() => {})
      .finally(() => setInitialUrlChecked(true));
    const subscription = Linking.addEventListener('url', ({ url }) => markFromUrl(url));
    return () => subscription.remove();
  }, [consented]);

  // 剪贴板动态识别（规则5：启动屏消失即首页已就绪后再提示，不在启动页弹）：
  // 启动检测一次 + 每次回前台检测（iOS 先 URL 预检，内容变化才真正校验，同内容零开销）
  useEffect(() => {
    console.log('[clipLink] 检测挂载 consented=' + consented + ' splashHidden=' + splashHidden + ' initialUrlChecked=' + initialUrlChecked);
    if (!consented || !splashHidden || !initialUrlChecked) return;
    if (!isClipPromptEnabled()) return;
    // 本次系链接直达唤起：跳过启动检测（后续回前台仍正常检测）
    if (coldStartViaLink.current) {
      console.log('[clipLink] 跳过本次启动检测（链接直达唤起互斥）');
      coldStartViaLink.current = false;
    } else {
      checkClipboardBbsLink();
    }
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active') return;
      // Android 10+ 回前台瞬间窗口未获焦会读到空：延迟 300ms 再读（小红书 100ms 轮询的 JS 近似）
      if (Platform.OS === 'android') {
        setTimeout(() => checkClipboardBbsLink(), 300);
      } else {
        checkClipboardBbsLink();
      }
    });
    return () => subscription.remove();
  }, [consented, splashHidden, initialUrlChecked]);

  // iOS：原生启动屏独立隐藏，不能依赖 consented——首次启动未同意时若启动屏不消失，会一直盖住隐私弹窗导致协议点不到
  useEffect(() => {
    if (Platform.OS === 'android') return;
    const timer = setTimeout(() => {
      BootSplash.hide({ fade: true }).finally(() => setSplashHidden(true));
    }, launchRemaining());
    return () => clearTimeout(timer);
  }, []);

  // 默认状态栏样式只在主题变化时命令式设置一次：声明式 <StatusBar> 会在 App 每次重渲染时
  // 覆盖各页面（我的/方向详情等）命令式设置的白色图标（Android 上表现为白底渐变上黑图标）
  useEffect(() => {
    StatusBar.setBarStyle(theme.dark ? 'light-content' : 'dark-content');
  }, [theme.dark]);

  return (
    <QueryClientProvider client={queryClient}>
      <RootNavigator />
      <View style={styles.globalOverlayHost} pointerEvents="box-none">
        <AppAlertHost />
        <SwitchAccountSheetHost />
        <OperatorSessionExpiredHost />
      </View>
      <BindPhoneSheetHost />
      <Toast config={toastConfig} topOffset={80} />
      <PushBannerHost />
      <AppUpdateDialogHost />
      <BbsLinkPromptHost />
      {!consented && splashHidden && (
        <PrivacyConsentGate
          onAgree={() => {
            setPrivacyConsent();
            setConsented(true);
          }}
        />
      )}
      {showLaunch && (
        <Animated.View
          style={[styles.launch, launchInsetCompensation, { opacity: launchOpacity }]}
          onLayout={() => {
            if (launchStarted.current) return;
            launchStarted.current = true;
            // 纯透明度淡出（小红书同款）：overlay 与原生 splash 像素级一致，无位移动画、无缩放；
            // 启动画面至少展示 LAUNCH_MIN_MS 再淡出
            setTimeout(() => {
              BootSplash.hide({ fade: false }).then(() => {
                Animated.timing(launchOpacity, {
                  toValue: 0,
                  duration: 300,
                  useNativeDriver: true,
                }).start(() => {
                  setShowLaunch(false);
                  setSplashHidden(true);
                });
              });
            }, launchRemaining());
          }}
        >
          <Image source={{ uri: 'splash_bg' }} style={styles.launchBg} resizeMode="stretch" fadeDuration={0} />
          <Image source={{ uri: 'splash_slogan' }} style={styles.launchSlogan} resizeMode="stretch" fadeDuration={0} />
          <Image source={{ uri: 'splash_brand' }} style={styles.launchBrand} resizeMode="stretch" fadeDuration={0} />
        </Animated.View>
      )}
    </QueryClientProvider>
  );
}

function App() {
  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <ThemeProvider>
          <BottomSheetModalProvider>
            <Root />
          </BottomSheetModalProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

/**
 * 与原生启动屏（Android drawable/compat_splash_screen.xml、iOS BootSplash.storyboard）同一套几何参数，
 * 底图用 resizeMode="stretch" 铺满整屏（同原生 gravity="fill" / scaleToFill）：
 * - Slogan：985x100 @3x → 328.3333 x 33.3333，水平居中，距整屏顶部 331；
 * - 品牌行：120 x 32，水平居中，距整屏底部 81。
 * 直接引用 drawable-nodpi 同名资源，与原生层共用同一份打包图片，零重复体积。
 */
const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  globalOverlayHost: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    zIndex: 100,
  },
  launch: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: '#ECF2FF',
  },
  launchBg: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
  },
  launchSlogan: {
    position: 'absolute',
    top: 331,
    left: '50%',
    width: 328.3333,
    height: 33.3333,
    marginLeft: -164.16665,
  },
  launchBrand: {
    position: 'absolute',
    bottom: 81,
    left: '50%',
    width: 120,
    height: 32,
    marginLeft: -60,
  },
});

const toastStyles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    top: '55%',
    alignSelf: 'center',
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: 'rgba(0, 0, 0, 0.8)',
  },
  text: {
    fontSize: 14,
    color: '#FFFFFF',
  },
});

export default App;
