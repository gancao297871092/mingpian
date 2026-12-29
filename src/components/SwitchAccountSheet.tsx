import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  ActivityIndicator,
  Animated,
  Dimensions,
  Easing,
  type LayoutChangeEvent,
  Modal,
  Platform,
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
import { resetToHome, resetToLogin } from '@/route/navigationRef';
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
 * - 使用原生 <Modal> + Animated 面板滑入（对齐 AgreementSheet），不用 gorhom BottomSheetModal。
 *   此前真我 GT7 Pro（Android 15）频繁来回切号偶发「全屏蒙灰无面板」：根因是 lazy mounted / rAF present /
 *   dismiss 三套状态交错导致 gorhom Portal 的 backdrop 残留，且切号改 token 触发列表清空重拉、
 *   resetToHome 与弹层关闭同时进行。原生 Dialog 由窗口系统整体显隐，遮罩与面板同生共灭，不会残留孤儿蒙层。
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

  const personalUserInfo = useUserStore(s => s.personalUserInfo);
  const userInfo = useUserStore(s => s.userInfo);
  const currentAccount = useUserStore(s => s.currentAccount);
  const operatorAccount = useUserStore(s => s.operatorAccount);
  const switchList = useUserStore(s => s.switchList);
  const setSwitchList = useUserStore(s => s.setSwitchList);
  const setUserInfo = useUserStore(s => s.setUserInfo);
  const switchToOperator = useUserStore(s => s.switchToOperator);
  const switchToPersonal = useUserStore(s => s.switchToPersonal);

  const close = useCallback(() => {
    snapshot = { visible: false };
    emit();
  }, []);

  // 面板从底部滑出；关闭直接交由原生 Modal fade 收起（原生窗口整体淡出，无 JS 卸载竞态）
  useEffect(() => {
    if (!visible) return;
    progress.setValue(0);
    Animated.timing(progress, {
      toValue: 1,
      duration: 260,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [visible, progress]);

  const translateY = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [sheetHeight || WINDOW_HEIGHT * 0.5, 0],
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
          close();
          useUserStore.getState().logout();
          resetToLogin();
          Toast.show({ type: 'info', text1: '个人账号登录已过期，请重新登录' });
        }
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [visible, setSwitchList, close]);

  /** 切号后公共收尾：先关弹层再刷新用户信息 + 重绑推送 + 回首页，避免导航重置与弹层关闭抢跑 */
  const afterSwitch = useCallback(
    async (toastText: string) => {
      close();
      // 新身份与乐观资料快照已在 store 中原子就位；此处仅拉精确字段覆盖，期间页面不会空成未登录态
      const expectedToken = useUserStore.getState().token;
      try {
        const res = await API.user.info();
        // 防迟到响应覆盖：拉取期间若又切了账号，丢弃旧身份结果
        if (res.data && useUserStore.getState().token === expectedToken) setUserInfo(res.data);
      } catch {
        // 静默：保留乐观快照，各页面 focus 时会自行刷新
      }
      // 请求期间若新身份也被判定失效，不提示切换成功。
      if (!useUserStore.getState().token) return;
      bindPush();
      resetToHome();
      Toast.show({ type: 'success', text1: toastText });
    },
    [setUserInfo, close],
  );

  /** 切回个人号（不调接口，直接换 token） */
  const onSwitchToPersonal = useCallback(async () => {
    if (switchingRef.current !== null || useUserStore.getState().currentAccount === 'personal') return;
    switchingRef.current = -1;
    setSwitching(-1);
    try {
      switchToPersonal();
      if (!useUserStore.getState().token) {
        close();
        useUserStore.getState().logout();
        resetToLogin();
        return;
      }
      await afterSwitch('已切换至个人号');
    } finally {
      switchingRef.current = null;
      setSwitching(null);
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
        close();
        useUserStore.getState().logout();
        resetToLogin();
        Toast.show({ type: 'info', text1: '个人账号登录已过期，请重新登录' });
        return;
      }
      switchingRef.current = account.targetUserId;
      setSwitching(account.targetUserId);
      try {
        const res = await API.auth.switchAccount({ targetUserId: account.targetUserId }, personalToken);
        const operatorToken = res.data?.token;
        if (!operatorToken) throw new Error('no token');
        switchToOperator(account, operatorToken);
        await afterSwitch(`已切换至「${account.nickname ?? account.realName ?? '运营号'}」`);
      } catch (e: any) {
        // 非 401 业务错误已由拦截器弹窗（errorPresented）；运营号态下个人凭证 401 拦截器不清当前态也不弹窗，这里补提示
        const rawCode = e?.code ?? e?.response?.data?.code ?? e?.response?.status;
        if (!e?.errorPresented && ['401', '10001', '10002', '10003'].includes(String(rawCode))) {
          Toast.show({ type: 'info', text1: '个人账号登录已失效，请重新登录后再切换' });
        }
      } finally {
        switchingRef.current = null;
        setSwitching(null);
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

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={close}
    >
      <View style={styles.overlay}>
        <TouchableOpacity
          style={StyleSheet.absoluteFill}
          activeOpacity={1}
          onPress={close}
          accessible={false}
        />
        <Animated.View style={{ transform: [{ translateY }] }} onLayout={onSheetLayout}>
          <View style={[styles.sheet, { paddingBottom: insets.bottom }]}>
            <View style={styles.handleWrap}>
              <View style={styles.handleBar} />
            </View>
            <View style={styles.header}>
              <Text style={styles.title}>切换账号</Text>
              <TouchableOpacity style={styles.closeBtn} activeOpacity={0.7} onPress={close} accessibilityLabel="关闭">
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
    </Modal>
  );
}

/** 运营号凭证失效时强制确认；关闭选账号弹层后仍需处理失效身份。 */
export function OperatorSessionExpiredHost() {
  const expired = useUserStore(s => s.operatorSessionExpired);
  const { visible: sheetVisible } = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const [choosing, setChoosing] = useState(false);
  const openAfterDismiss = useRef(false);
  useEffect(() => {
    if (!sheetVisible) setChoosing(false);
  }, [sheetVisible, expired]);
  const choose = () => {
    setChoosing(true);
    if (Platform.OS === 'ios') openAfterDismiss.current = true;
    else requestAnimationFrame(openSwitchAccount);
  };
  return (
    <Modal
      visible={expired && !sheetVisible && !choosing}
      transparent
      statusBarTranslucent
      animationType="fade"
      onRequestClose={() => {}}
      onDismiss={() => {
        if (!openAfterDismiss.current) return;
        openAfterDismiss.current = false;
        openSwitchAccount();
      }}
    >
      <View style={styles.expiredMask}>
        <View style={styles.expiredCard} accessibilityViewIsModal>
          <Text style={styles.expiredTitle}>运营号登录已失效</Text>
          <Text style={styles.expiredMessage}>当前运营号已无法继续使用，请切换至个人号或其他可用账号。</Text>
          <TouchableOpacity style={styles.expiredButton} activeOpacity={0.8} onPress={choose}>
            <Text style={styles.expiredButtonText}>切换账号</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.3)',
    justifyContent: 'flex-end',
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
