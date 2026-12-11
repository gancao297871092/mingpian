import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, BackHandler, Modal, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { type BottomSheetModal } from '@gorhom/bottom-sheet';
import Toast from 'react-native-toast-message';
import Svg, { Path } from 'react-native-svg';
import { API } from '@/api';
import AppBottomSheet from '@/components/AppBottomSheet';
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
 * - 运营号之间互切：先切回个人号再链式切入目标（同一用户的个人号 token 才有权调 switchAccount）。
 *
 * 实现要点（iOS 真机修复）：弹层采用**懒挂载**——visible 时才渲染 BottomSheetModal，
 * 挂载完成下一帧再 present。App 启动期常驻挂载的根级 gorhom 弹层在 iOS 真机上
 * 初始化时容器 layout 未就绪，后续 present 位置异常不可见（页面内弹层运行时挂载无此问题）。
 *
 * 全局仅需在 App 根节点挂一个 <SwitchAccountSheetHost />，各处通过 openSwitchAccount() 唤起。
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
  const sheetRef = useRef<BottomSheetModal>(null);
  /** 弹层是否挂载（懒挂载：visible→挂载→下一帧 present；dismiss 完成→卸载） */
  const [mounted, setMounted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [switching, setSwitching] = useState<number | null>(null);

  const token = useUserStore(s => s.token);
  const personalToken = useUserStore(s => s.personalToken);
  const personalUserInfo = useUserStore(s => s.personalUserInfo);
  const operatorSessionExpired = useUserStore(s => s.operatorSessionExpired);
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

  // 安卓系统返回优先关闭切号弹窗，消费事件以避免底层页面返回。
  useEffect(() => {
    if (Platform.OS !== 'android' || !visible) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      close();
      return true;
    });
    return () => subscription.remove();
  }, [visible, close]);

  // visible → 挂载/关闭；挂载完成后的下一帧 present（BottomSheetModal 需先向 provider 注册）
  useEffect(() => {
    if (visible) {
      setMounted(true);
    } else {
      sheetRef.current?.dismiss();
    }
  }, [visible]);
  useEffect(() => {
    if (!mounted) return;
    const raf = requestAnimationFrame(() => sheetRef.current?.present());
    return () => cancelAnimationFrame(raf);
  }, [mounted]);

  /** 弹层关闭完成（下拉/遮罩/关闭按钮/切号成功）：卸载并同步状态 */
  const onSheetDismiss = useCallback(() => {
    setMounted(false);
    if (snapshot.visible) close();
  }, [close]);

  // 始终用个人号凭证刷新，失效的运营号不能继续沿用旧列表。
  useEffect(() => {
    const authToken = currentAccount === 'personal' ? token : personalToken;
    if (!visible) return;
    if (!authToken) {
      setSwitchList([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setSwitchList([]);
    API.auth.switchList(authToken)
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
  }, [visible, token, personalToken, currentAccount, setSwitchList, close]);

  /** 切号后公共收尾：刷新用户信息 + 重绑推送 */
  const afterSwitch = useCallback(
    async (toastText: string) => {
      try {
        const res = await API.user.info();
        if (res.data) setUserInfo(res.data);
      } catch {
        // 静默：各页面 focus 时会自行刷新
      }
      // 请求期间若新身份也被判定失效，不提示切换成功。
      if (!useUserStore.getState().token) return;
      bindPush();
      resetToHome();
      Toast.show({ type: 'success', text1: toastText });
      close();
    },
    [setUserInfo, close],
  );

  /** 切回个人号（不调接口，直接换 token） */
  const onSwitchToPersonal = useCallback(async () => {
    if (currentAccount === 'personal' || switching !== null) return;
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
      setSwitching(null);
    }
  }, [currentAccount, switching, switchToPersonal, afterSwitch, close]);

  /** 切入运营号（运营号身份下点其他运营号时，先切回个人号再链式切入） */
  const onSwitchToOperator = useCallback(
    async (account: OperatorAccount) => {
      if (switching !== null) return;
      if (!operatorSessionExpired && currentAccount === 'operator' && operatorAccount?.targetUserId === account.targetUserId) return;
      setSwitching(account.targetUserId);
      try {
        if (useUserStore.getState().currentAccount === 'operator') {
          switchToPersonal();
        }
        const res = await API.auth.switchAccount({ targetUserId: account.targetUserId });
        const operatorToken = res.data?.token;
        if (!operatorToken) throw new Error('no token');
        switchToOperator(account, operatorToken);
        await afterSwitch(`已切换至「${account.nickname ?? account.realName ?? '运营号'}」`);
      } catch {
        // 失败文案由拦截器 toast；身份状态未变更
      } finally {
        setSwitching(null);
      }
    },
    [switching, currentAccount, operatorAccount, operatorSessionExpired, switchToPersonal, switchToOperator, afterSwitch],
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
      disabled={opts.rowSwitching}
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

  // 懒挂载：visible 时才渲染 BottomSheetModal（iOS 真机根级常驻挂载的 gorhom 弹层不可见，见文件头说明）
  if (!mounted) return null;

  return (
    <AppBottomSheet ref={sheetRef} onClose={onSheetDismiss} backgroundColor="#F6F7FB">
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
    </AppBottomSheet>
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
    paddingTop: scaleSizeH(8),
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
    top: scaleSizeH(8),
    padding: scaleSizeW(6),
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
