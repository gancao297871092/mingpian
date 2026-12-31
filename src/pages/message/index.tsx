import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  FlatList,
  PermissionsAndroid,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import AppImage from '@/components/AppImage';
import { UserIdentityBadges } from '@/components/badge/UserBadge';
import Svg, { Path } from 'react-native-svg';
import { useIsFocused, useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Toast from 'react-native-toast-message';
import SafeView from '@/components/SafeView';
import EmptyState from '@/components/EmptyState';
import { useMessageUnreadStore } from '@/store/message';
import {
  messageOwner, onPrivateRefresh, privateConversations, reconcileReceipts, useLocalThreads,
  type PrivateConversation, type PrivateRow,
} from '@/store/privateMessages';
import { messageNow } from '@/utils/messageClock';
import { useUserStore } from '@/store/user';
import { isPushNotificationEnabled } from '@/native/JPush';
import { openNotificationSettings } from '@/utils/permission';
import { storageUtils } from '@/utils/storage';
import { API } from '@/api';
import { scaleSizeH, scaleSizeW, setSpText, SCREEN_WIDTH } from '@/utils/screenUtils';
import type { MainTabParamList, RootStackParamList } from '@/route/map';
import {
  ChevronRight,
  DIVIDER,
  FOLLOW_GREEN,
  LIKE_RED,
  MsgAvatar,
  PRIMARY,
  RED,
  SendFailureIcon,
  TEXT_DESC,
  TEXT_MAIN,
  TEXT_SUB,
  UnreadBadge,
  formatListTime,
  sysSenderOf,
} from './common';

type TabKey = 'private' | 'interaction' | 'system';

/** 互动 tab 关注入口图标（白色「人+」，绿色圆底；资产库无对应 PNG，用 SVG 实现） */
function FollowEntryIcon() {
  const s = scaleSizeW(23);
  return (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM3.6 20.2c.9-3.9 4.2-6.2 8.4-6.2 1.6 0 3.1.4 4.4 1.1"
        stroke="#FFFFFF"
        strokeWidth={1.8}
        strokeLinecap="round"
      />
      <Path d="M18.2 14.5v6M15.2 17.5h6" stroke="#FFFFFF" strokeWidth={1.8} strokeLinecap="round" />
    </Svg>
  );
}

const TABS: { key: TabKey; label: string }[] = [
  { key: 'private', label: '私信' },
  { key: 'interaction', label: '互动' },
  { key: 'system', label: '系统' },
];

/** 推送引导横幅关闭冷却：点关闭后 14 天内不再出现（figma 批注 2） */
const PUSH_BANNER_DISMISS_KEY = 'message.pushBannerDismissAt';
const PUSH_BANNER_COOLDOWN = 14 * 24 * 60 * 60 * 1000;

/** 29.消息（私信/互动/系统）：自定义头部压在渐变上，上滑时头部变白底（figma 29.页面上画效果） */
export default function MessagePage() {
  const owner = useUserStore(messageOwner);
  return <MessageCenter key={owner} owner={owner} />;
}

function MessageCenter({ owner }: { owner: string }) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const insets = useSafeAreaInsets();
  const isFocused = useIsFocused();
  const myId = useUserStore(s => s.userInfo?.wqUser?.id);

  // 支持推送点击跳转指定初始子 tab（如互动通知 → interaction），后续参数变化也响应
  const route = useRoute<RouteProp<MainTabParamList, 'message'>>();
  const [tab, setTab] = useState<TabKey>(route.params?.tab ?? 'private');
  useEffect(() => {
    const t = route.params?.tab;
    if (t) setTab(t);
  }, [route.params?.tab]);
  /** 列表上滑后头部变白底 + 底部细线 */
  const [scrolled, setScrolled] = useState(false);
  /** 推送通知横幅（可关闭，关闭后白色容器上移，figma 31 为关闭态） */
  const [bannerVisible, setBannerVisible] = useState(false);

  /**
   * 横幅显示条件（figma 批注 2）：每次进入消息 tab 时检查，
   * 同时满足「app 系统通知关闭」且「关闭冷却已过」才显示；系统通知已开启则隐藏
   */
  const checkPushBanner = useCallback(async () => {
    const enabled = await isPushNotificationEnabled();
    if (enabled) {
      setBannerVisible(false);
      return;
    }
    const dismissAt = storageUtils.getNumber(PUSH_BANNER_DISMISS_KEY) ?? 0;
    setBannerVisible(Date.now() - dismissAt >= PUSH_BANNER_COOLDOWN);
  }, []);

  useEffect(() => {
    if (isFocused) checkPushBanner();
  }, [isFocused, checkPushBanner]);

  // 从系统通知设置页返回 App 时重检（开启后横幅立即消失）
  useEffect(() => {
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active' && isFocused) checkPushBanner();
    });
    return () => sub.remove();
  }, [isFocused, checkPushBanner]);

  /** 点关闭：立刻隐藏，14 天后冷却结束才再出现 */
  const onCloseBanner = useCallback(() => {
    setBannerVisible(false);
    storageUtils.set(PUSH_BANNER_DISMISS_KEY, Date.now());
  }, []);

  /**
   * 点「去开启」（figma 批注 2：跳转 app 系统通知设置页）：
   * Android 13+ 优先弹系统运行时权限框（还能弹时用户一键允许，允许后横幅立即消失）；
   * 已拒绝/其他平台则跳系统通知设置页，返回 App 后由 AppState 监听重检权限
   */
  const onEnablePush = useCallback(async () => {
    if (Platform.OS === 'android' && Number(Platform.Version) >= 33) {
      try {
        const granted = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
        if (!granted) {
          const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
          if (result === PermissionsAndroid.RESULTS.GRANTED) {
            setBannerVisible(false);
            return;
          }
        }
      } catch {
        // 降级走系统设置页
      }
    }
    openNotificationSettings();
  }, []);

  const [privateRows, setPrivateRows] = useState<PrivateRow[]>([]);
  const threads = useLocalThreads(owner);
  const privateList = useMemo(() => privateConversations(privateRows, threads, myId), [privateRows, threads, myId]);
  const privateRequest = useRef<symbol | null>(null);
  const [privateLoaded, setPrivateLoaded] = useState(false);
  const [summary, setSummary] = useState<Awaited<ReturnType<typeof API.message.interactionSummary>>['data'] | null>(null);
  const [sysList, setSysList] = useState<API.message.SysMessage[]>([]);
  const [sysCount, setSysCount] = useState(0);
  const [sysLoaded, setSysLoaded] = useState(false);
  const [sysPageNum, setSysPageNum] = useState(1);
  const [sysPages, setSysPages] = useState(1);
  const [refreshing, setRefreshing] = useState(false);

  // ===== 数据加载 =====
  const loadPrivate = useCallback(async () => {
    if (!owner) {
      setPrivateLoaded(true);
      return;
    }
    const seq = Symbol();
    privateRequest.current = seq;
    const current = () => privateRequest.current === seq && messageOwner(useUserStore.getState()) === owner;
    try {
      // 先展示第一页，再补齐历史会话。草稿可能属于后续页，未读合计也要包含它们。
      let rows: PrivateRow[] = [];
      for (let pageNum = 1; current(); pageNum++) {
        const { data } = await API.message.list({ pageNum, pageSize: 50 });
        if (!current()) return;
        const page = data?.list ?? [];
        for (const row of page) {
          if (row.clientMsgId) reconcileReceipts(owner, row, [row]);
        }
        rows = rows.concat(page);
        const done = !page.length || rows.length >= (data?.total ?? 0);
        if (done) setPrivateRows(rows);
        else if (pageNum === 1) setPrivateRows(prev => page.concat(prev.slice(50)));
        if (done) break;
      }
    } catch {
      // 拦截器已提示
    } finally {
      if (current()) setPrivateLoaded(true);
    }
  }, [owner]);

  useEffect(() => {
    if (!isFocused) return;
    const unsubscribe = onPrivateRefresh(loadPrivate);
    const app = AppState.addEventListener('change', state => {
      if (state === 'active') loadPrivate();
    });
    return () => {
      privateRequest.current = null;
      unsubscribe();
      app.remove();
    };
  }, [isFocused, loadPrivate]);

  const loadSummary = useCallback(async () => {
    try {
      const res = await API.message.interactionSummary();
      setSummary(res.data ?? null);
    } catch {
      // 后端改造项未上线时静默降级：仅不显示角标/摘要
    }
  }, []);

  const loadSys = useCallback(async (pageNum: number, append: boolean) => {
    try {
      const res = await API.message.sysPage({ pageNum, pageSize: 20 });
      const list = res.data?.list ?? [];
      setSysList(prev => (append ? [...prev, ...list] : list));
      setSysPageNum(res.data?.pageNum ?? pageNum);
      setSysPages(res.data?.pages ?? 1);
    } catch {
      // 拦截器已提示
    } finally {
      setSysLoaded(true);
    }
  }, []);

  const loadSysCount = useCallback(async () => {
    try {
      const res = await API.message.sys();
      setSysCount(Number(res.data?.sysCount ?? 0));
    } catch {
      // 静默
    }
  }, []);

  const loadAll = useCallback(async () => {
    await Promise.allSettled([loadPrivate(), loadSummary(), loadSys(1, false), loadSysCount()]);
    // 同步底部 tab 红点（私信+系统+互动 总未读）
    useMessageUnreadStore.getState().fetchUnread();
  }, [loadPrivate, loadSummary, loadSys, loadSysCount]);

  /** 每次聚焦刷新（从 38/39/系统详情返回后角标需同步） */
  useEffect(() => {
    if (isFocused) loadAll();
  }, [isFocused, loadAll]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadAll();
    setRefreshing(false);
  }, [loadAll]);

  // 上滑白底头效果暂停用（listProps 中 onScroll 已注释），保留以便恢复
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const onScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    setScrolled(e.nativeEvent.contentOffset.y > 10);
  }, []);

  // ===== 未读角标 =====
  const privateUnread = useMemo(
    () => privateList.reduce((sum, it) => sum + (Number(it.noReadCount) || 0), 0),
    [privateList],
  );
  const interactionUnread = (summary?.commentUnread ?? 0) + (summary?.likeUnread ?? 0) + (summary?.followUnread ?? 0);

  // ===== 全部已读（按当前 tab 走对应接口） =====
  const onReadAll = useCallback(async () => {
    try {
      if (tab === 'private') {
        await API.message.readAllPrivate();
        setPrivateRows(prev => prev.map(it => ({ ...it, noReadCount: 0 })));
        loadPrivate();
      } else if (tab === 'interaction') {
        await Promise.allSettled([
          API.message.interactionRead({ group: 'comment' }),
          API.message.interactionRead({ group: 'like' }),
          API.message.interactionRead({ group: 'follow' }),
        ]);
        setSummary(prev => (prev ? { ...prev, commentUnread: 0, likeUnread: 0, followUnread: 0 } : prev));
      } else {
        await API.message.sysReadAll();
        setSysCount(0);
        setSysList(prev => prev.map(it => ({ ...it, readStatus: 1 })));
      }
      Toast.show({ type: 'success', text1: '已全部已读' });
      // 同步底部 tab 红点
      useMessageUnreadStore.getState().fetchUnread();
    } catch {
      // 后端改造项未上线时静默
    }
  }, [tab, loadPrivate]);

  // ===== 私信 tab（figma 29）=====
  const renderPrivateItem = useCallback(
    ({ item }: { item: PrivateConversation }) => {
      // 私信列表展示用户昵称（优先昵称/姓名/用户名），不再优先企业名
      const name = item.sendUserNickname || item.sendUserRealName || item.sendUsername || '未知用户';
      return (
        <TouchableOpacity
          activeOpacity={0.7}
          style={[styles.row, item.pinned && styles.pinned]}
          onPress={() =>
            // 顺带传入列表已有的昵称/头像，聊天页头部首帧即可展示（接口返回后覆盖）
            navigation.navigate('messageDetail', {
              userId: item.jsUserId,
              msgNumber: item.msgNumber,
              name,
              avatar: item.sendUserAvatar,
            })
          }
        >
          <MsgAvatar uri={item.sendUserAvatar} name={name} />
          <View style={styles.rowBody}>
            {/* 昵称后身份标识（V标+企业Logo，后端会话接口 sendXxx 字段） */}
            <View style={styles.rowTitleRow}>
              <Text style={styles.rowTitle} numberOfLines={1}>
                {name}
              </Text>
              <UserIdentityBadges
                user={{
                  userType: item.sendUserType ?? null,
                  authRealCard: item.sendAuthRealCard ?? null,
                  cpId: item.sendCpId ?? null,
                  cpAvatar: item.sendCpAvatar ?? null,
                  cpLocationVerified: item.sendCpLocationVerified ?? null,
                }}
              />
            </View>
            <View style={styles.preview}>
              {item.kind === 'failed' && <SendFailureIcon />}
              <Text style={[styles.rowDesc, styles.previewText]} numberOfLines={1} ellipsizeMode="tail">
                {item.kind === 'draft' && <Text style={styles.draft}>[草稿] </Text>}
                {item.kind === 'read' && '已读 · '}{item.summary}
              </Text>
            </View>
          </View>
          <View style={styles.rowRight}>
            <Text style={styles.rowTime}>{formatListTime(item.activeAt, new Date(messageNow()))}</Text>
            <UnreadBadge count={item.noReadCount} />
          </View>
        </TouchableOpacity>
      );
    },
    [navigation],
  );

  // ===== 互动 tab（figma 30）=====
  const interactionEntries = useMemo(
    () => [
      {
        key: 'comment',
        title: '评论与回复',
        desc: summary?.commentLastContent || '查看收到的评论与回复',
        time: summary?.commentLastTime,
        unread: summary?.commentUnread ?? 0,
        bg: PRIMARY,
        icon: require('@/assets/message/icon_comment_white.png'),
        onPress: () => navigation.navigate('interactionComment'),
      },
      {
        key: 'like',
        title: '点赞与收藏',
        desc: summary?.likeLastContent || '查看收到的赞与收藏',
        time: summary?.likeLastTime,
        unread: summary?.likeUnread ?? 0,
        bg: LIKE_RED,
        icon: require('@/assets/message/icon_like_white.png'),
        onPress: () => navigation.navigate('interactionLike'),
      },
      {
        key: 'follow',
        title: '新增关注',
        desc: summary?.followLastContent || '查看新增关注',
        time: summary?.followLastTime,
        unread: summary?.followUnread ?? 0,
        bg: FOLLOW_GREEN,
        iconNode: <FollowEntryIcon />,
        onPress: () => navigation.navigate('interactionFollow'),
      },
    ],
    [summary, navigation],
  );

  // ===== 系统 tab（figma 31）=====
  const renderSysItem = useCallback(
    ({ item }: { item: API.message.SysMessage }) => {
      const sender = sysSenderOf(item);
      return (
        <View style={styles.sysCard}>
          <View style={styles.sysHeadRow}>
            <View style={[styles.sysIconBox, { backgroundColor: sender.bg }]}>
              <AppImage source={sender.icon} style={styles.sysIcon} contentFit="contain" />
            </View>
            <Text style={styles.sysSender}>{sender.label}</Text>
            {item.readStatus === 0 ? <View style={styles.sysDot} /> : null}
            <Text style={styles.sysTime}>{formatListTime(item.createTime || item.sendTime)}</Text>
          </View>
          <Text style={styles.sysTitle} numberOfLines={1}>
            {item.msgTitle || ''}
          </Text>
          <Text style={styles.sysContent} numberOfLines={2}>
            {item.msgContent || ''}
          </Text>
          <View style={styles.sysDivider} />
          <TouchableOpacity
            activeOpacity={0.7}
            style={styles.sysDetailRow}
            onPress={() => navigation.navigate('sysMessageDetail', { id: item.id, item })}
          >
            <Text style={styles.sysDetailText}>查看详情</Text>
            <ChevronRight />
          </TouchableOpacity>
        </View>
      );
    },
    [navigation],
  );

  const emptyNode = useCallback(
    (text: string) => <EmptyState variant="content" title={text} style={styles.emptyBox} />,
    [],
  );

  const listProps = {
    // onScroll,
    scrollEventThrottle: 16,
    showsVerticalScrollIndicator: false as const,
    refreshControl: <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />,
  };

  return (
    <SafeView backgroundColor="#F6F7FB">
      {/* 顶部渐变背景（figma 椭圆 1 拷贝 1，opacity 0.3） */}
      <AppImage
        source={require('@/assets/message/msg_top_bg-60d5a1.png')}
        style={styles.topBg}
        pointerEvents="none"
        contentFit="cover"
      />
      {/* 自定义头部：tab + 全部已读；上滑后白底（figma 29.页面上画效果） */}
      <View
        collapsable={false}
        style={[styles.header, { paddingTop: insets.top }, scrolled && styles.headerScrolled]}
      >
        <View style={styles.tabRow}>
          {TABS.map(t => {
            const active = tab === t.key;
            const badge =
              t.key === 'private' ? privateUnread : t.key === 'interaction' ? interactionUnread : sysCount;
            return (
              <Pressable
                key={t.key}
                style={({ pressed }) => [styles.tabButton, pressed && styles.tabButtonPressed]}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                onPress={() => setTab(t.key)}
              >
                <View style={styles.tabItem}>
                  <Text style={[styles.tabText, active && styles.tabTextActive]}>{t.label}</Text>
                  <UnreadBadge count={badge} style={styles.tabBadge} />
                </View>
                {active ? <View style={styles.tabIndicator} /> : <View style={styles.tabIndicatorHolder} />}
              </Pressable>
            );
          })}
          <View style={styles.headerFlex} />
          <TouchableOpacity activeOpacity={0.7} style={styles.readAllBtn} onPress={onReadAll}>
            <AppImage source={require('@/assets/message/icon_readall.png')} style={styles.readAllIcon} />
            <Text style={styles.readAllText}>全部已读</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* 推送通知横幅（可关闭，figma 29/30；31 为关闭态容器上移） */}
      {bannerVisible ? (
        <View style={styles.banner}>
          <AppImage
            source={require('@/assets/message/msg_hi_mascot-693729.png')}
            style={styles.bannerMascot}
            contentFit="contain"
          />
          <Text style={styles.bannerText} numberOfLines={1}>
            开启推送通知，重要消息不错过
          </Text>
          <TouchableOpacity activeOpacity={0.85} style={styles.bannerBtn} onPress={onEnablePush}>
            <Text style={styles.bannerBtnText}>去开启</Text>
          </TouchableOpacity>
          <TouchableOpacity
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            onPress={onCloseBanner}
          >
            <AppImage source={require('@/assets/message/icon_close_blue.png')} style={styles.bannerClose} />
          </TouchableOpacity>
        </View>
      ) : null}

      {/* 白色圆角容器 */}
      <View style={[styles.panel, bannerVisible ? styles.panelWithBanner : styles.panelNoBanner]}>
        {tab === 'private' ? (
          <FlatList
            key="private"
            data={privateList}
            keyExtractor={item => String(item.jsUserId)}
            renderItem={renderPrivateItem}
            ListEmptyComponent={
              privateLoaded ? emptyNode('暂无私信') : <ActivityIndicator style={styles.loading} color={PRIMARY} />
            }
            contentContainerStyle={styles.listContent}
            {...listProps}
          />
        ) : tab === 'interaction' ? (
          <FlatList
            key="interaction"
            data={interactionEntries}
            keyExtractor={item => item.key}
            renderItem={({ item }) => (
              <TouchableOpacity activeOpacity={0.7} style={styles.row} onPress={item.onPress}>
                <View style={[styles.entryIcon, { backgroundColor: item.bg }]}>
                  {item.iconNode ?? <AppImage source={item.icon} style={styles.entryIconImg} contentFit="contain" />}
                </View>
                <View style={styles.rowBody}>
                  <Text style={styles.rowTitle} numberOfLines={1}>
                    {item.title}
                  </Text>
                  <Text style={styles.rowDesc} numberOfLines={1}>
                    {item.desc}
                  </Text>
                </View>
                <View style={styles.rowRight}>
                  <Text style={styles.rowTime}>{formatListTime(item.time)}</Text>
                  <UnreadBadge count={item.unread} />
                </View>
              </TouchableOpacity>
            )}
            contentContainerStyle={styles.listContent}
            {...listProps}
          />
        ) : (
          <FlatList
            key="system"
            data={sysList}
            keyExtractor={item => String(item.id)}
            renderItem={renderSysItem}
            ListEmptyComponent={
              sysLoaded ? emptyNode('暂无系统消息') : <ActivityIndicator style={styles.loading} color={PRIMARY} />
            }
            contentContainerStyle={styles.listContent}
            onEndReachedThreshold={0.3}
            onEndReached={() => {
              if (sysLoaded && sysPageNum < sysPages) loadSys(sysPageNum + 1, true);
            }}
            {...listProps}
          />
        )}
      </View>
    </SafeView>
  );
}

const styles = StyleSheet.create({
  topBg: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: SCREEN_WIDTH,
    height: scaleSizeH(218),
    opacity: 0.3,
  },
  header: {
    // 与绝对定位的 ExpoImage 背景建立明确的原生叠层，保证整个 tab 区域可命中。
    zIndex: 1,
    paddingHorizontal: scaleSizeW(16),
  },
  headerScrolled: {
    backgroundColor: '#FFFFFF',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#E6E6E6',
  },
  tabRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: scaleSizeH(10),
  },
  // 固定点击区域，未读角标刷新时不移动后续 tab；按压反馈不创建原生动画节点。
  tabButton: {
    width: scaleSizeW(76),
    minHeight: scaleSizeH(44),
    justifyContent: 'center',
  },
  tabButtonPressed: {
    opacity: 0.7,
  },
  tabItem: {
    alignSelf: 'flex-start',
  },
  tabText: {
    fontSize: setSpText(17),
    fontWeight: '400',
    color: TEXT_DESC,
  },
  tabTextActive: {
    color: TEXT_MAIN,
    fontWeight: '500',
  },
  tabBadge: {
    position: 'absolute',
    left: setSpText(34),
    top: scaleSizeH(-4),
    marginLeft: scaleSizeW(2),
  },
  tabIndicator: {
    width: scaleSizeW(34),
    height: scaleSizeH(2),
    borderRadius: 2,
    backgroundColor: PRIMARY,
    marginTop: scaleSizeH(6),
  },
  tabIndicatorHolder: {
    height: scaleSizeH(2),
    marginTop: scaleSizeH(6),
  },
  headerFlex: {
    flex: 1,
  },
  readAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(3),
    paddingBottom: scaleSizeH(2),
  },
  readAllIcon: {
    width: scaleSizeW(14),
    height: scaleSizeW(14),
  },
  readAllText: {
    fontSize: setSpText(12),
    lineHeight: setSpText(14),
    color: TEXT_DESC,
  },
  // 推送横幅
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    height: scaleSizeH(48),
    marginHorizontal: scaleSizeW(16),
    marginTop: scaleSizeH(10),
    paddingLeft: scaleSizeW(66),
    paddingRight: scaleSizeW(10),
    backgroundColor: '#E0EAFF',
    borderRadius: scaleSizeW(24),
    // 安卓不会因为父级 borderRadius 裁剪子视图，吉祥物左侧会盖住圆角，需裁剪出胶囊形
    overflow: 'hidden',
  },
  bannerMascot: {
    position: 'absolute',
    left: 0,
    top: scaleSizeH(12),
    width: scaleSizeW(62),
    height: scaleSizeW(36),
  },
  bannerText: {
    flex: 1,
    fontSize: setSpText(12),
    fontWeight: '500',
    color: PRIMARY,
  },
  bannerBtn: {
    paddingHorizontal: scaleSizeW(10),
    paddingVertical: scaleSizeH(5),
    borderRadius: scaleSizeW(90),
    backgroundColor: PRIMARY,
    marginRight: scaleSizeW(12),
  },
  bannerBtnText: {
    fontSize: setSpText(12),
    fontWeight: '500',
    lineHeight: setSpText(14),
    color: '#FFFFFF',
  },
  bannerClose: {
    width: scaleSizeW(10),
    height: scaleSizeW(10),
    opacity: 0.5,
  },
  // 白色容器
  panel: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: scaleSizeW(20),
    borderTopRightRadius: scaleSizeW(20),
    overflow: 'hidden',
  },
  panelWithBanner: {
    marginTop: scaleSizeH(15),
  },
  panelNoBanner: {
    marginTop: scaleSizeH(20),
  },
  listContent: {
    paddingTop: scaleSizeH(20),
    // 避开底部悬浮 tabbar（LiquidGlassTabBar 高 scaleSizeH(80)），再留 24 间距
    paddingBottom: scaleSizeH(104),
    flexGrow: 1,
  },
  loading: {
    marginTop: scaleSizeH(60),
  },
  emptyBox: {
    flex: 1,
    justifyContent: 'flex-start',
    paddingTop: scaleSizeH(80),
  },
  // 会话/入口行（figma 29/30）
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: scaleSizeW(16),
    marginBottom: scaleSizeH(24),
    gap: scaleSizeW(13),
  },
  rowBody: {
    flex: 1,
    gap: scaleSizeH(5),
  },
  rowTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  rowTitle: {
    fontSize: setSpText(14),
    color: TEXT_MAIN,
    flexShrink: 1,
  },
  pinned: { backgroundColor: '#F5F5F5' },
  preview: { flexDirection: 'row', alignItems: 'center', gap: scaleSizeW(4) },
  previewText: { flexShrink: 1 },
  draft: { color: RED },
  rowDesc: {
    fontSize: setSpText(14),
    lineHeight: setSpText(19),
    color: TEXT_SUB,
  },
  rowRight: {
    alignItems: 'flex-end',
    gap: scaleSizeH(8),
  },
  rowTime: {
    fontSize: setSpText(12),
    color: TEXT_SUB,
  },
  entryIcon: {
    width: scaleSizeW(48),
    height: scaleSizeW(48),
    borderRadius: scaleSizeW(24),
    alignItems: 'center',
    justifyContent: 'center',
  },
  entryIconImg: {
    width: scaleSizeW(23),
    height: scaleSizeW(23),
  },
  // 系统消息卡片（figma 31）
  sysCard: {
    marginHorizontal: scaleSizeW(16),
    marginBottom: scaleSizeH(20),
    paddingTop: scaleSizeH(14),
    backgroundColor: '#FFFFFF',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: DIVIDER,
    borderRadius: scaleSizeW(10),
  },
  sysHeadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: scaleSizeW(14),
    gap: scaleSizeW(5),
  },
  sysIconBox: {
    width: scaleSizeW(18),
    height: scaleSizeW(18),
    borderRadius: scaleSizeW(9),
    alignItems: 'center',
    justifyContent: 'center',
  },
  sysIcon: {
    width: scaleSizeW(10),
    height: scaleSizeW(10),
  },
  sysSender: {
    fontSize: setSpText(12),
    lineHeight: setSpText(20),
    color: TEXT_MAIN,
  },
  sysDot: {
    width: scaleSizeW(7),
    height: scaleSizeW(7),
    borderRadius: scaleSizeW(4),
    backgroundColor: RED,
  },
  sysTime: {
    marginLeft: 'auto',
    fontSize: setSpText(12),
    lineHeight: setSpText(20),
    color: TEXT_SUB,
  },
  sysTitle: {
    marginTop: scaleSizeH(16),
    paddingHorizontal: scaleSizeW(14),
    fontSize: setSpText(14),
    lineHeight: setSpText(20),
    color: TEXT_MAIN,
  },
  sysContent: {
    paddingHorizontal: scaleSizeW(14),
    fontSize: setSpText(12),
    lineHeight: setSpText(20),
    color: TEXT_DESC,
  },
  sysDivider: {
    height: 1,
    marginTop: scaleSizeH(14),
    marginHorizontal: scaleSizeW(14),
    backgroundColor: '#F6F7FB',
  },
  sysDetailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: scaleSizeW(14),
    paddingVertical: scaleSizeH(10),
  },
  sysDetailText: {
    fontSize: setSpText(14),
    color: TEXT_MAIN,
  },
});
