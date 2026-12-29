import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  ActivityIndicator,
  Animated,
  BackHandler,
  Dimensions,
  Easing,
  type LayoutChangeEvent,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Toast from 'react-native-toast-message';
import Svg, { Path } from 'react-native-svg';
import { API } from '@/api';
import AppImage from '@/components/AppImage';
import { bindPush } from '@/utils/push';
import { resetAfterAccountSwitch, resetToLogin } from '@/route/navigationRef';
import { useUserStore, type OperatorAccount } from '@/store/user';
import { scaleSizeH, scaleSizeW, setSpText } from '@/utils/screenUtils';

/**
 * 切换账号底部弹层（企业运营号体系 V3.0）。
 *
 * - 数据源：个人号身份下打开时调 /auth/switchList 刷新；list 为空则入口方不展示本弹窗入口。
 * - 切入运营号：/auth/switchAccount 换影子号 token（个人号 token 暂存 store，切回时直接恢复）。
 * - 切回个人号：不调接口，直接换回本号 token。
 * - 切号成功后：刷新 /user/base/info、重绑推送（设备关联到新身份 userId）。
 * - 运营号之间互切：直接携带暂存的 personalToken 调 /auth/switchAccount 切入目标，不经过 switchToPersonal 避免身份来回闪。
 *
 * 实现要点：
 * - 不用原生 <Modal>（Android 上它会创建独立 WindowManager Dialog 窗口），也不用 gorhom BottomSheetModal；
 *   AppAlert / 运营号失效提示同样改为普通 View，消除频繁开关原生 Dialog 窗口竞态。
 * - 灰蒙层残留的另一主因在页面转场：旧 afterSwitch 等接口返回后才调 resetToHome（强制跳广场 tab），
 *   触发 react-native-screens 450ms 转场（安卓 13+ alpha 0→1 fillAfter=true），连切打断动画会把半透明 alpha 冻结在 Fragment 上。
 *   现改为切号当下调用 resetAfterAccountSwitch()：保留当前 tab、无动画（animation:'none'）同步重置栈。
 * - 改为根节点普通绝对定位 View + Animated 原生驱动：随 React 卸载同步从父容器移除，不可能残留原生窗口；
 *   切号请求进行中锁定关闭（返回键/遮罩/X 均不可打断），避免半截关闭动画与重开交错。
 * - 全局仅需在 App 根节点挂一个 <SwitchAccountSheetHost />，各处通过 openSwitchAccount() 唤起。
 */

interface SheetSnapshot {
  visible: boolean;
}

let snapshot: SheetSnapshot = { visible: false };
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(l => l());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const getSnapshot = () => snapshot;
const WINDOW_HEIGHT = Dimensions.get('window').height;

/** 打开切号弹窗（「我的」页头部 / 设置页「切换账号」入口调用） */
export function openSwitchAccount() {
  snapshot = { visible: true };
  emit();
}

function CheckMarkIcon() {
  return (
    <Svg width={scaleSizeW(18)} height={scaleSizeW(18)} viewBox="0 0 18 18" fill="none">
      <Path
        d="M3.5 9.5l3.5 3.5 7.5-8"
        stroke="#2962D4"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function SwitchAccountSheetHost() {
  const { visible } = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const insets = useSafeAreaInsets();
  const [loading, setLoading] = useState(false);
  const [switching, setSwitching] = useState<number | null>(null);
  /** 同步防连点锁：state 更新异步，快速连点同一 tick 内会穿透 `switching !== null` 判断 */
  const switchingRef = useRef<number | null>(null);
  const progress = useRef(new Animated.Value(0)).current;
  const [sheetHeight, setSheetHeight] = useState(0);
  /** 关闭动画结束后才真正从树中卸载 View；重开会递增 animSeqRef 使旧回调失效 */
  const [mounted, setMounted] = useState(false);
  const mountedRef = useRef(false);
  const animSeqRef = useRef(0);
  /** 切号轮次号：丢弃上一轮迟到的 switchAccount / userInfo 收尾（防止旧轮次关闭新弹层或乱 resetToHome） */
  const switchSeqRef = useRef(0);

  const personalUserInfo = useUserStore(s => s.personalUserInfo);
  const userInfo = useUserStore(s => s.userInfo);
  const currentAccount = useUserStore(s => s.currentAccount);
  const operatorAccount = useUserStore(s => s.operatorAccount);
  const switchList = useUserStore(s => s.switchList);
  const setSwitchList = useUserStore(s => s.setSwitchList);
  const setUserInfo = useUserStore(s => s.setUserInfo);
  const switchToOperator = useUserStore(s => s.switchToOperator);
  const switchToPersonal = useUserStore(s => s.switchToPersonal);

  /** force=true 供切号完成后的收尾主动关闭；用户侧关闭在切号进行中忽略，保持面板与 loading 稳定 */
  const close = useCallback((force = false) => {
    if (!force && switchingRef.current !== null) return;
    if (!snapshot.visible) return;
    snapshot = { visible: false };
    emit();
  }, []);

  const syncMounted = useCallback((next: boolean) => {
    mountedRef.current = next;
    setMounted(next);
  }, []);

  // 普通 View 挂载/卸载 + Animated 滑入滑出；无原生 Dialog 窗口动画竞态
  useEffect(() => {
    const seq = ++animSeqRef.current;
    progress.stopAnimation();
    if (visible) {
      syncMounted(true);
      progress.setValue(0);
      Animated.timing(progress, {
        toValue: 1,
        duration: 240,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
      return;
    }
    if (!mountedRef.current) return;
    Animated.timing(progress, {
      toValue: 0,
      duration: 180,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished && animSeqRef.current === seq) syncMounted(false);
    });
  }, [visible, progress, syncMounted]);

  // 普通 View 不拦截系统返回键，自行接管：弹层可见期间返回只关弹层（切号中只吞返回不动作）
  useEffect(() => {
    if (!visible) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      close();
      return true;
    });
    return () => sub.remove();
  }, [visible, close]);

  const translateY = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [sheetHeight || WINDOW_HEIGHT * 0.5, 0],
    extrapolate: 'clamp',
  });

  const onSheetLayout = (e: LayoutChangeEvent) => {
    setSheetHeight(e.nativeEvent.layout.height);
  };

  // 仅在弹层打开时拉取切号列表；不在依赖里放 token / currentAccount，
  // 否则切号过程中先切回个人号再切目标号会导致 token/身份连变，弹层关闭前列表被反复清空重拉。
  useEffect(() => {
    if (!visible) return;
    const { token, personalToken, currentAccount: account } = useUserStore.getState();
    const authToken = account === 'personal' ? token : personalToken;
    if (!authToken) {
      setSwitchList([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    API.auth
      .switchList(authToken)
      .then(res => { if (!cancelled) setSwitchList(res.data?.list ?? []); })
      .catch(error => {
        if (cancelled) return;
        const code = String(error?.response?.data?.code ?? error?.code ?? error?.response?.status ?? '');
        if (error?.response?.status === 401 || ['401', '10001', '10002', '10003'].includes(code)) {
          // 个人凭证也失效，不能继续选号，完整重新登录（草稿保留）。
          close(true);
          useUserStore.getState().logout();
          resetToLogin();
          Toast.show({ type: 'info', text1: '个人账号登录已过期，请重新登录' });
        }
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [visible, setSwitchList, close]);

  /** 切号后公共收尾：关弹层并无动画重置栈（留在当前 tab）→ 刷新用户信息 + 重绑推送；seq 过期则后续收尾作废 */
  const afterSwitch = useCallback(
    async (toastText: string, seq: number) => {
      close(true);
      // 在切号当下立即无动画重置（不再等接口返回后才异步触发页面跳转动画；保留当前 tab 不硬跳广场）
      resetAfterAccountSwitch();
      // 新身份与乐观资料快照已在 store 中原子就位；此处仅拉精确字段覆盖，期间页面不会空成未登录态
      const expectedToken = useUserStore.getState().token;
      try {
        const res = await API.user.info();
        if (seq !== switchSeqRef.current) return;
        // 防迟到响应覆盖：拉取期间若又切了账号，丢弃旧身份结果
        if (res.data && useUserStore.getState().token === expectedToken) setUserInfo(res.data);
      } catch {
        if (seq !== switchSeqRef.current) return;
        // 静默：保留乐观快照，各页面 focus 时会自行刷新
      }
      // 请求期间若新身份也被判定失效，不执行过时收尾
      if (seq !== switchSeqRef.current || !useUserStore.getState().token) return;
      bindPush();
      Toast.show({ type: 'success', text1: toastText });
    },
    [setUserInfo, close],
  );

  /** 切回个人号（不调接口，直接换 token） */
  const onSwitchToPersonal = useCallback(async () => {
    if (switchingRef.current !== null || useUserStore.getState().currentAccount === 'personal') return;
    switchingRef.current = -1;
    setSwitching(-1);
    const seq = ++switchSeqRef.current;
    try {
      switchToPersonal();
      if (!useUserStore.getState().token) {
        close(true);
        useUserStore.getState().logout();
        resetToLogin();
        return;
      }
      await afterSwitch('已切换至个人号', seq);
    } finally {
      if (switchSeqRef.current === seq) {
        switchingRef.current = null;
        setSwitching(null);
      }
    }
  }, [switchToPersonal, afterSwitch, close]);

  /** 切入运营号（运营号互切也直接携带暂存的 personalToken 调 switchAccount，不经过 switchToPersonal 避免身份来回跳） */
  const onSwitchToOperator = useCallback(
    async (account: OperatorAccount) => {
      const s = useUserStore.getState();
      if (switchingRef.current !== null) return;
      if (
        !s.operatorSessionExpired &&
        s.currentAccount === 'operator' &&
        s.operatorAccount?.targetUserId === account.targetUserId
      ) {
        return;
      }
      const personalToken = s.currentAccount === 'personal' ? s.token : s.personalToken;
      if (!personalToken) {
        close(true);
        useUserStore.getState().logout();
        resetToLogin();
        Toast.show({ type: 'info', text1: '个人账号登录已过期，请重新登录' });
        return;
      }
      switchingRef.current = account.targetUserId;
      setSwitching(account.targetUserId);
      const seq = ++switchSeqRef.current;
      try {
        const res = await API.auth.switchAccount({ targetUserId: account.targetUserId }, personalToken);
        if (seq !== switchSeqRef.current) return;
        const operatorToken = res.data?.token;
        if (!operatorToken) throw new Error('no token');
        switchToOperator(account, operatorToken);
        await afterSwitch(`已切换至「${account.nickname ?? account.realName ?? '运营号'}」`, seq);
      } catch (e: any) {
        // 非 401 业务错误已由拦截器弹窗（errorPresented）；运营号态下个人凭证 401 拦截器不清当前态也不弹窗，这里补提示
        const rawCode = e?.code ?? e?.response?.data?.code ?? e?.response?.status;
        if (seq === switchSeqRef.current && !e?.errorPresented && ['401', '10001', '10002', '10003'].includes(String(rawCode))) {
          Toast.show({ type: 'info', text1: '个人账号登录已失效，请重新登录后再切换' });
        }
      } finally {
        if (switchSeqRef.current === seq) {
          switchingRef.current = null;
          setSwitching(null);
        }
      }
    },
    [switchToOperator, afterSwitch, close],
  );

  const personalInfo = currentAccount === 'personal' ? userInfo : personalUserInfo;
  const personalName = personalInfo?.wqUser?.username || personalInfo?.wqUser?.nickname || personalInfo?.wqUser?.nameZh || '个人账号';
  const personalAvatar = personalInfo?.wqUser?.avatar;
  const personalSub = [personalInfo?.cpName, personalInfo?.position].filter(Boolean).join('·');

  const renderRow = (
    key: string,
    opts: {
      avatar?: string;
      name: string;
      tag?: string;
      /** 标签样式：personal=灰底灰字（个人号），operator=淡蓝底蓝字（运营号，默认） */
      tagVariant?: 'personal' | 'operator';
      /** 头像左下「超管」橙底角标（figma 4148:8140：超管运营号专属，名字标签仍是「运营号」） */
      master?: boolean;
      sub?: string;
      unread?: number;
      active: boolean;
      rowSwitching: boolean;
      onPress: () => void;
    },
  ) => (
    <TouchableOpacity
      key={key}
      style={[styles.row, opts.active && styles.rowActive]}
      activeOpacity={0.7}
      disabled={switching !== null}
      onPress={opts.onPress}
    >
      <View style={styles.avatarWrap}>
        {opts.avatar ? (
          <AppImage source={{ uri: opts.avatar }} style={styles.avatar} />
        ) : (
          <View style={[styles.avatar, styles.avatarFallback]}>
            <Text style={styles.avatarFallbackText}>{opts.name.slice(0, 1)}</Text>
          </View>
        )}
        {opts.master ? (
          <View style={styles.masterBadgeWrap} pointerEvents="none">
            <View style={styles.masterBadge}>
              <Text style={styles.masterBadgeText}>超管</Text>
            </View>
          </View>
        ) : null}
        {opts.unread ? (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{opts.unread > 99 ? '99+' : opts.unread}</Text>
          </View>
        ) : null}
      </View>
      <View style={styles.rowMain}>
        <View style={styles.nameRow}>
          <Text style={styles.name} numberOfLines={1}>
            {opts.name}
          </Text>
          {opts.tag ? (
            <View style={[styles.tag, opts.tagVariant === 'personal' && styles.tagPersonal]}>
              <Text style={[styles.tagText, opts.tagVariant === 'personal' && styles.tagPersonalText]}>{opts.tag}</Text>
            </View>
          ) : null}
        </View>
        {opts.sub ? (
          <Text style={styles.sub} numberOfLines={1}>
            {opts.sub}
          </Text>
        ) : null}
      </View>
      {opts.rowSwitching ? (
        <ActivityIndicator size="small" color="#2962D4" />
      ) : opts.active ? (
        <CheckMarkIcon />
      ) : null}
    </TouchableOpacity>
  );

  if (!mounted) return null;

  return (
    <View style={styles.overlay} pointerEvents="auto">
      <Animated.View style={[StyleSheet.absoluteFill, styles.maskBg, { opacity: progress }]} pointerEvents="auto">
        <TouchableOpacity
          style={StyleSheet.absoluteFill}
          activeOpacity={1}
          onPress={() => close()}
          accessible={false}
        />
      </Animated.View>
      <Animated.View style={{ transform: [{ translateY }] }} onLayout={onSheetLayout}>
        <View style={[styles.sheet, { paddingBottom: insets.bottom }]}>
          <View style={styles.handleWrap}>
            <View style={styles.handleBar} />
          </View>
          <View style={styles.header}>
            <Text style={styles.title}>切换账号</Text>
            <TouchableOpacity style={styles.closeBtn} activeOpacity={0.7} onPress={() => close()} accessibilityLabel="关闭">
              <Svg width={scaleSizeW(14)} height={scaleSizeW(14)} viewBox="0 0 14 14" fill="none">
                <Path d="M2 2l10 10M12 2L2 12" stroke="#333333" strokeWidth={1.5} strokeLinecap="round" />
              </Svg>
            </TouchableOpacity>
          </View>
          <View style={styles.list}>
            {renderRow('personal', {
              avatar: personalAvatar,
              name: personalName,
              tag: '个人号',
              tagVariant: 'personal',
              sub: personalSub || undefined,
              active: currentAccount === 'personal',
              rowSwitching: switching === -1,
              onPress: onSwitchToPersonal,
            })}
            {switchList.map(acc =>
              renderRow(`op-${acc.targetUserId}`, {
                avatar: acc.avatar,
                name: acc.nickname || acc.realName || '运营号',
                tag: '运营号',
                master: acc.role === 2,
                sub: [acc.companyName, ...(acc.positions ?? [])].filter(Boolean).join('·'),
                unread: acc.unreadCount,
                active: currentAccount === 'operator' && operatorAccount?.targetUserId === acc.targetUserId,
                rowSwitching: switching === acc.targetUserId,
                onPress: () => onSwitchToOperator(acc),
              }),
            )}
            {loading ? <ActivityIndicator style={styles.loading} size="small" color="#2962D4" /> : null}
          </View>
        </View>
      </Animated.View>
    </View>
  );
}

/** 运营号凭证失效时强制确认；关闭选账号弹层后仍需处理失效身份（普通 View 渲染，无原生 Dialog 窗口）。 */
export function OperatorSessionExpiredHost() {
  const expired = useUserStore(s => s.operatorSessionExpired);
  const { visible: sheetVisible } = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const show = expired && !sheetVisible;

  useEffect(() => {
    if (!show) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => sub.remove();
  }, [show]);

  if (!show) return null;
  return (
    <View style={[StyleSheet.absoluteFill, styles.expiredOverlay]} pointerEvents="auto">
      <View style={styles.expiredMask}>
        <View style={styles.expiredCard} accessibilityViewIsModal>
          <Text style={styles.expiredTitle}>运营号登录已失效</Text>
          <Text style={styles.expiredMessage}>当前运营号已无法继续使用，请切换至个人号或其他可用账号。</Text>
          <TouchableOpacity style={styles.expiredButton} activeOpacity={0.8} onPress={openSwitchAccount}>
            <Text style={styles.expiredButtonText}>切换账号</Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 1000,
    elevation: 10,
    justifyContent: 'flex-end',
    overflow: 'hidden',
  },
  maskBg: {
    backgroundColor: 'rgba(0, 0, 0, 0.3)',
  },
  expiredOverlay: {
    zIndex: 1100,
    elevation: 11,
  },
  sheet: {
    backgroundColor: '#F6F7FB',
    borderTopLeftRadius: scaleSizeW(20),
    borderTopRightRadius: scaleSizeW(20),
    overflow: 'hidden',
  },
  handleWrap: {
    alignItems: 'center',
    paddingTop: scaleSizeH(8),
    paddingBottom: scaleSizeH(4),
  },
  handleBar: {
    width: scaleSizeW(34),
    height: scaleSizeH(4),
    borderRadius: scaleSizeW(10),
    backgroundColor: '#D4D7DE',
  },
  expiredMask: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.4)' },
  expiredCard: { width: scaleSizeW(300), padding: scaleSizeW(20), borderRadius: scaleSizeW(20), backgroundColor: '#FFFFFF' },
  expiredTitle: { fontSize: setSpText(17), fontWeight: '600', color: '#000000', textAlign: 'center' },
  expiredMessage: { marginTop: scaleSizeH(14), fontSize: setSpText(14), lineHeight: setSpText(22), color: '#6C6C6C' },
  expiredButton: { marginTop: scaleSizeH(24), height: scaleSizeH(44), borderRadius: scaleSizeW(22), backgroundColor: '#2962D4', justifyContent: 'center', alignItems: 'center' },
  expiredButtonText: { fontSize: setSpText(15), color: '#FFFFFF', fontWeight: '500' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: scaleSizeH(6),
    paddingBottom: scaleSizeH(12),
  },
  title: {
    fontSize: setSpText(16),
    fontWeight: '600',
    color: '#1A1A1A',
  },
  closeBtn: {
    position: 'absolute',
    right: scaleSizeW(16),
    top: scaleSizeH(2),
    padding: scaleSizeW(10),
  },
  list: {
    paddingHorizontal: scaleSizeW(16),
    paddingBottom: scaleSizeH(16),
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: scaleSizeW(12),
    paddingHorizontal: scaleSizeW(12),
    paddingVertical: scaleSizeH(12),
    marginBottom: scaleSizeH(10),
  },
  rowActive: {
    borderWidth: 1,
    borderColor: '#2962D4',
  },
  avatarWrap: {
    marginRight: scaleSizeW(10),
  },
  avatar: {
    width: scaleSizeW(44),
    height: scaleSizeW(44),
    borderRadius: scaleSizeW(22),
  },
  avatarFallback: {
    backgroundColor: '#E8EDF7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarFallbackText: {
    fontSize: setSpText(16),
    color: '#2962D4',
    fontWeight: '500',
  },
  badge: {
    position: 'absolute',
    top: -scaleSizeH(2),
    right: -scaleSizeW(4),
    minWidth: scaleSizeW(16),
    height: scaleSizeW(16),
    borderRadius: scaleSizeW(8),
    backgroundColor: '#EF4444',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: scaleSizeW(4),
  },
  badgeText: {
    fontSize: setSpText(9),
    color: '#FFFFFF',
    fontWeight: '600',
  },
  rowMain: {
    flex: 1,
    marginRight: scaleSizeW(8),
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  name: {
    fontSize: setSpText(15),
    fontWeight: '500',
    color: '#1A1A1A',
    flexShrink: 1,
  },
  /** 名字右侧标签（figma：容器 padding 2×5 圆角90，文字 10px lh14；运营号=淡蓝底蓝字，个人号=灰底灰字） */
  tag: {
    marginLeft: scaleSizeW(5),
    paddingHorizontal: scaleSizeW(5),
    paddingVertical: scaleSizeH(2),
    borderRadius: scaleSizeW(90),
    backgroundColor: '#F2F6FF',
  },
  tagText: {
    fontSize: setSpText(10),
    lineHeight: setSpText(14),
    color: '#2962D4',
  },
  /** 「个人号」标签（figma 4148:8117：灰底 #F6F7FB + 灰字 #6C6C6C） */
  tagPersonal: {
    backgroundColor: '#F6F7FB',
  },
  tagPersonalText: {
    color: '#6C6C6C',
  },
  /** 头像左下「超管」角标（figma 4148:8140：橙底 #F2722C 圆角90 高16 padding 0×10，白字 10px Medium，贴头像下沿） */
  masterBadgeWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: -scaleSizeH(4),
    alignItems: 'center',
  },
  masterBadge: {
    height: scaleSizeH(16),
    paddingHorizontal: scaleSizeW(10),
    borderRadius: scaleSizeW(90),
    backgroundColor: '#F2722C',
    alignItems: 'center',
    justifyContent: 'center',
  },
  masterBadgeText: {
    fontSize: setSpText(10),
    color: '#FFFFFF',
    fontWeight: '500',
  },
  sub: {
    marginTop: scaleSizeH(3),
    fontSize: setSpText(12),
    color: '#6C6C6C',
  },
  loading: {
    marginVertical: scaleSizeH(8),
  },
});
