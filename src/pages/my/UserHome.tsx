import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  RefreshControl,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import ProfileIdentity from './ProfileIdentity';
import { PROFILE_GRADIENT, PROFILE_HEAD } from './profileStyles';
import { ShareNodesIcon } from '@/pages/link/icons';
import Toast from 'react-native-toast-message';
import Reanimated, {
  Extrapolation,
  interpolate,
  interpolateColor,
  runOnJS,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';
import { useFocusEffect, useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import SafeView from '@/components/SafeView';
import ShareSheet, { type ShareSheetHandle } from '@/components/ShareSheet';
import { type BottomSheetModal } from '@gorhom/bottom-sheet';
import { UserIdentityBadges, identityOf, type BadgeUser } from '@/components/badge/UserBadge';
import { CertAccountSheet } from '@/components/badge/CertSheets';
import { API } from '@/api';
import { useUserStore, type UserInfo, type WqUser } from '@/store/user';
import { toggleFollow, useFollowStore, setFollow } from '@/store/follow';
import { scaleSizeH, scaleSizeW, setSpText } from '@/utils/screenUtils';
import { storageUtils } from '@/utils/storage';
import { getUserHomeCache, setUserHomeCache } from '@/utils/userHomeCache';
import { BackArrowIcon, ChatBubbleIcon, PlusIcon } from './myIcons';
import WaterfallTab from './tabs/WaterfallTab';
import CommentTab from './tabs/CommentTab';
import LikeTab from './tabs/LikeTab';
import LikesDialog from './LikesDialog';
import type { TabHandle } from './tabs/common';
import type { RootStackParamList } from '@/route/map';

const BLUE = '#2962D4';
const STICKY_NICK_H = 46;

type TabKey = 'post' | 'comment' | 'fav' | 'like';

// 评论列表功能暂时隐藏（代码保留，后续恢复时取消注释即可）
const TAB_KEYS: TabKey[] = ['post', /* 'comment', */ 'fav', 'like'];

const TABS: { key: TabKey; label: string }[] = [
  { key: 'post', label: '发布' },
  // { key: 'comment', label: '评论' },
  { key: 'fav', label: '收藏' },
  { key: 'like', label: '点赞' },
];

/** 66.预览主页：兼作他人主页（传 userId），相比「64.我的」去掉名片区与管理区 */
export default function UserHome() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<RootStackParamList, 'userHome'>>();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const { userInfo: selfInfo, setUserInfo, token } = useUserStore();
  const myId = selfInfo?.wqUser?.id ?? 0;
  const targetUserId = route.params?.userId;
  const isSelf = !targetUserId || targetUserId === myId;
  /** 预览模式：仅从编辑资料「预览」进入，显示「退出预览」；其余（含自己主页）显示返回键 */
  const isPreview = isSelf && route.params?.preview === true;

  const [otherInfo, setOtherInfo] = useState<UserInfo | null>(null);
  /** 关注状态走全局 follow store（key=userId），详情页等处变更后此处自动同步 */
  const followed = useFollowStore(s => (targetUserId != null ? s.map[String(targetUserId)] : undefined)) ?? false;
  const [followBusy, setFollowBusy] = useState(false);
  const otherInfoRef = useRef(otherInfo);
  otherInfoRef.current = otherInfo;

  const profile: UserInfo | null = isSelf ? selfInfo : otherInfo;
  const wqUser: WqUser | undefined = profile?.wqUser;
  /** 企业 ID 可能在 wqUser 或用户聚合信息顶层 */
  const companyCpId = wqUser?.cpId ?? profile?.cpId;
  /** 昵称后身份标识（V标+企业Logo）与「认证账号」弹窗 */
  const badgeUser: BadgeUser = {
    userType: wqUser?.userType ?? null,
    authRealCard: wqUser?.authRealCard ? 1 : null,
    cpId: companyCpId ?? null,
    cpAvatar: profile?.cpAvatar ?? null,
    cpLocationVerified: profile?.cpLocationVerified ?? null,
  };
  const certSheetRef = useRef<BottomSheetModal>(null);
  const listUserId = isSelf ? undefined : targetUserId;
  /** 分享落地页：H5 他人主页（与动态详情分享同域部署） */
  const shareUserId = targetUserId ?? myId;
  const shareUrl = `https://company.lccxin.com/user.html?userId=${shareUserId ?? ''}`;
  const shareName = wqUser?.username || wqUser?.nickname || '用户';

  /** 他人主页：收藏/点赞 tab 受对方隐私设置控制（0-不显示 1-显示，缺省按显示）；自己主页全部显示 */
  const tabKeys = useMemo<TabKey[]>(() => {
    if (isSelf) return TAB_KEYS;
    return TAB_KEYS.filter(k => {
      if (k === 'fav') return Number(wqUser?.isFavoritePrivate ?? 1) === 1;
      if (k === 'like') return Number(wqUser?.isLikePrivate ?? 1) === 1;
      return true;
    });
  }, [isSelf, wqUser?.isFavoritePrivate, wqUser?.isLikePrivate]);
  const tabs = useMemo(() => TABS.filter(t => tabKeys.includes(t.key)), [tabKeys]);

  const [pageIndex, setPageIndex] = useState(0);
  const [settledIndex, setSettledIndex] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [likesVisible, setLikesVisible] = useState(false);
  const shareSheetRef = useRef<ShareSheetHandle>(null);
  const [headerH, setHeaderH] = useState(0);
  const [contentH, setContentH] = useState(0);
  const [tabBarH, setTabBarH] = useState(0);
  const [tabLayouts, setTabLayouts] = useState<{ x: number; w: number }[]>([]);
  const [listHeights, setListHeights] = useState<Record<TabKey, number>>({
    post: 0,
    comment: 0,
    fav: 0,
    like: 0,
  });
  /** 垂直滚动：Reanimated 共享值，吸顶动画全程 UI 线程（对齐「我的」主页，避免 JS 线程布局抖动） */
  const scrollY = useSharedValue(0);
  /** headerH 的 UI 线程副本（吸顶插值区间依赖它） */
  const headerHSV = useSharedValue(0);
  const barDarkSV = useSharedValue(false);
  const scrollX = useRef(new Animated.Value(0)).current;
  const scrollXJS = useRef(new Animated.Value(0)).current;
  const swiperRef = useRef<any>(null);
  const barDarkRef = useRef(false);
  const [barDark, setBarDark] = useState(false);
  const pageIndexRef = useRef(pageIndex);
  pageIndexRef.current = pageIndex;
  const tabRefs = useRef<Record<TabKey, TabHandle | null>>({
    post: null,
    comment: null,
    fav: null,
    like: null,
  }).current;

  const activeTab = tabKeys[pageIndex] ?? 'post';
  const settledTab = tabKeys[settledIndex] ?? 'post';
  const scrollOffsetsRef = useRef<Record<TabKey, number>>({ post: 0, comment: 0, fav: 0, like: 0 }).current;
  const outerRef = useRef<any>(null);

  useEffect(() => {
    const id = scrollX.addListener(({ value }) => {
      scrollXJS.setValue(value);
      const i = Math.round(value / windowWidth);
      if (i >= 0 && i < tabKeys.length && i !== pageIndexRef.current) {
        setPageIndex(i);
      }
    });
    return () => scrollX.removeListener(id);
  }, [scrollX, scrollXJS, windowWidth, tabKeys.length]);

  // 隐私设置导致 tab 数量变化时：重置 tab 布局与当前页，避免越界
  useEffect(() => {
    setTabLayouts([]);
    if (pageIndexRef.current >= tabKeys.length) {
      setPageIndex(0);
      setSettledIndex(0);
      swiperRef.current?.scrollToOffset({ offset: 0, animated: false });
    }
  }, [tabKeys.length]);

  const fetchProfile = useCallback(() => {
    if (isSelf) {
      API.user.info()
        .then(res => res.data && setUserInfo(res.data))
        .catch(() => {});
    } else if (targetUserId) {
      API.user
        .homeInfo({ targetUserId })
        .then(res => {
          if (!res.data) return;
          const d = res.data;
          const ui = d.userInfo ?? {};
          const nextProfile = {
            ...ui,
            wqUser: ui.wqUser
              ? { ...ui.wqUser, cpName: ui.cpName, cpId: ui.wqUser.cpId ?? ui.cpId }
              : undefined,
            followCount: ui.followCount ?? d.followCount,
            fansCount: ui.fansCount ?? d.fansCount,
            bbsCount: ui.bbsCount ?? d.bbsCount,
          };
          const isFollowed = !!(d.isFollowed ?? ui.wqUser?.currentUserIsFollow);
          setOtherInfo(nextProfile);
          setFollow(targetUserId, isFollowed);
          // 刷新本地缓存，下次进入他人主页优先展示
          setUserHomeCache(targetUserId, { profile: nextProfile, isFollowed });
        })
        .catch(() => {});
    }
  }, [isSelf, targetUserId, setUserInfo]);

  // 他人主页：优先加载上次缓存的资料与关注状态，接口返回后再刷新（fetchProfile 由 useFocusEffect 触发）
  useEffect(() => {
    if (isSelf || !targetUserId) return;
    const cached = getUserHomeCache(targetUserId);
    if (cached) {
      setOtherInfo(cached.profile);
      setFollow(targetUserId, cached.isFollowed);
    }
  }, [isSelf, targetUserId]);

  useFocusEffect(
    useCallback(() => {
      fetchProfile();
    }, [fetchProfile]),
  );

  useFocusEffect(
    useCallback(() => {
      barDarkRef.current = false;
      barDarkSV.value = false;
      setBarDark(false);
      StatusBar.setBarStyle('light-content');
      return () => StatusBar.setBarStyle('dark-content');
    }, [barDarkSV]),
  );

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    const tasks: Promise<unknown>[] = [];
    const key = tabKeys[pageIndexRef.current];
    const handle = key ? tabRefs[key] : undefined;
    if (handle) tasks.push(handle.onRefresh());
    fetchProfile();
    Promise.all(tasks).finally(() => setRefreshing(false));
  }, [tabRefs, fetchProfile, tabKeys]);

  /** 记录各 tab 滚动位置（UI 线程每帧回调到 JS，仅写 ref） */
  const recordOffset = useCallback(
    (y: number) => {
      scrollOffsetsRef[TAB_KEYS[pageIndexRef.current]] = y;
    },
    [scrollOffsetsRef],
  );
  /** 吸顶状态切换：状态栏图标 + 返回按钮配色 */
  const onStickyChange = useCallback((dark: boolean) => {
    setBarDark(dark);
    StatusBar.setBarStyle(dark ? 'dark-content' : 'light-content');
  }, []);

  const scrollHandler = useAnimatedScrollHandler({
    onScroll: (e) => {
      const y = e.contentOffset.y;
      scrollY.value = y;
      runOnJS(recordOffset)(y);
      const dark = headerHSV.value > 0 && y >= headerHSV.value - STICKY_NICK_H;
      if (dark !== barDarkSV.value) {
        barDarkSV.value = dark;
        runOnJS(onStickyChange)(dark);
      }
    },
  });

  // headerH 同步给 UI 线程（吸顶插值区间依赖它）
  useEffect(() => {
    headerHSV.value = headerH;
  }, [headerH, headerHSV]);

  /** 未登录拦截：token 以 storage 实时值为准（401 后拦截器只清 storage 不清 zustand，store 旧值不算已登录）。
   *  返回 true 表示已拦截并跳转登录页 */
  const guardLogin = useCallback(() => {
    if (token && storageUtils.getString('token')) return false;
    navigation.navigate('login');
    return true;
  }, [token, navigation]);

  const onToggleFollow = useCallback(() => {
    if (guardLogin()) return;
    if (!targetUserId || followBusy) return;
    setFollowBusy(true);
    toggleFollow(targetUserId, followed).finally(() => {
      setFollowBusy(false);
      // 关注状态变更后同步主页缓存，避免下次进入闪回旧状态
      if (otherInfoRef.current) {
        const settled = useFollowStore.getState().map[String(targetUserId)] ?? followed;
        setUserHomeCache(targetUserId, { profile: otherInfoRef.current, isFollowed: settled });
      }
    });
  }, [guardLogin, targetUserId, followed, followBusy]);

  const onSendMessage = () => {
    if (guardLogin()) return;
    if (!targetUserId || isSelf) return;
    navigation.navigate('messageDetail', { userId: targetUserId });
  };

  const stats: { num: string | number; label: string; tab?: 'mutual' | 'follow' | 'fans'; onPress?: () => void }[] = [
    { num: profile?.likeCount ?? 0, label: '获赞', ...(isSelf ? { onPress: () => setLikesVisible(true) } : {}) },
    // { num: profile?.mutualCount ?? '-', label: '互关', ...(isSelf ? { tab: 'mutual' as const } : {}) },
    { num: profile?.followCount ?? 0, label: '关注', tab: 'follow' },
    { num: profile?.fansCount ?? 0, label: '粉丝', tab: 'fans' },
  ];

  const onShare = () => {
    if (!shareUserId) return;
    shareSheetRef.current?.present();
  };

  // ---- 吸顶动画：滚动经过头部时昵称栏展开（figma 101），全程 UI 线程 ----
  /** 昵称栏高度 0→46 跟随滚动（Reanimated height 动画在 UI 线程布局，不抖） */
  const nickStyle = useAnimatedStyle(() => ({
    height: interpolate(
      scrollY.value,
      [Math.max(headerHSV.value - STICKY_NICK_H, 0), Math.max(headerHSV.value, 1)],
      [0, STICKY_NICK_H],
      Extrapolation.CLAMP,
    ),
  }));
  const tabCornerRadius = scaleSizeW(20);
  // 昵称栏展开时同步收起标签栏圆角，吸顶后与导航栏连成完整白底。
  const tabCardStyle = useAnimatedStyle(() => {
    const radius = interpolate(
      scrollY.value,
      [Math.max(headerHSV.value - STICKY_NICK_H, 0), Math.max(headerHSV.value, 1)],
      [tabCornerRadius, 0],
      Extrapolation.CLAMP,
    );
    return { borderTopLeftRadius: radius, borderTopRightRadius: radius };
  });
  /** 吸顶途中背景由透明渐变为白色（状态栏占位 + 昵称栏共用） */
  const topBarStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(
      scrollY.value,
      [Math.max(headerHSV.value - STICKY_NICK_H, 0), Math.max(headerHSV.value, 1)],
      ['rgba(255,255,255,0)', '#FFFFFF'],
    ),
  }));

  // 新版头部（figma 分组12 4476:10283）：渐变只盖导航按钮区（固定高），下拉回弹时同步延伸。
  const headerBackgroundHeight = insets.top + scaleSizeH(PROFILE_HEAD.gradientOther);
  const headerBackgroundStyle = useAnimatedStyle(() => ({
    height: headerBackgroundHeight + Math.max(-scrollY.value, 0),
  }));

  const position = Animated.divide(scrollX, windowWidth);
  const onTabPress = (i: number) => {
    const key = tabKeys[i];
    if (!key) return;
    // 收藏/点赞 tab 需登录（点击入口）
    if ((key === 'fav' || key === 'like') && guardLogin()) return;
    tabRefs[key]?.ensureLoaded?.();
    swiperRef.current?.scrollToOffset({ offset: i * windowWidth, animated: true });
  };
  /** 指示器数据就绪：tab 布局按 tabKeys 下标逐个齐全。
   *  onLayout 乱序到达会产生稀疏数组（length 相等但有空洞），
   *  空洞会让 interpolate 的 outputRange 出现 undefined，解析出 undefined 的 translateX 直接渲染崩溃 */
  const indicatorReady =
    tabKeys.length > 1 &&
    tabLayouts.length === tabKeys.length &&
    tabKeys.every((_, i) => tabLayouts[i] != null);
  const indicatorTranslate = indicatorReady
    ? position.interpolate({
        inputRange: tabKeys.map((_, i) => i),
        outputRange: tabLayouts.map(l => l.x + (l.w - scaleSizeW(24)) / 2),
        extrapolate: 'clamp',
      })
    : 0;

  const onListHeight = useCallback(
    (tab: TabKey) => (h: number) => {
      setListHeights(prev => (prev[tab] === h ? prev : { ...prev, [tab]: h }));
    },
    [],
  );

  /** 内层列表不滚动，需保证内容够长让外层可滚动（吸顶才能触发）；
   *  减去 bottomPad，使短内容时外层滚动正好停在头部完全收起处，避免吸顶后还有一截空白滚动区 */
  const minPagerHeight = Math.max(contentH - insets.top - tabBarH - scaleSizeH(100), 0);
  const pagerHeightFor = useCallback(
    (tab: TabKey) => Math.max(listHeights[tab] || 0, tab === 'like' ? scaleSizeH(500) : minPagerHeight),
    [listHeights, minPagerHeight],
  );
  const pagerHeight = pagerHeightFor(settledTab);

  const onSwiperMomentumEnd = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const i = Math.round(e.nativeEvent.contentOffset.x / windowWidth);
      if (i < 0 || i >= tabKeys.length) return;
      const tab = tabKeys[i];
      tabRefs[tab]?.ensureLoaded?.();
      const saved = scrollOffsetsRef[tab] || 0;
      const viewportH = contentH - insets.top;
      const nextPagerH = pagerHeightFor(tab);
      const totalH = headerH + STICKY_NICK_H + tabBarH + nextPagerH + scaleSizeH(100);
      const maxOffset = Math.max(totalH - viewportH, 0);
      setSettledIndex(i);
      outerRef.current?.scrollToOffset({ offset: Math.min(saved, maxOffset), animated: false });
    },
    [windowWidth, tabRefs, scrollOffsetsRef, contentH, insets.top, pagerHeightFor, headerH, tabBarH, tabKeys],
  );

  const headerBtnsMT = isPreview
    ? Math.max(scaleSizeH(61) - insets.top, scaleSizeH(8))
    : Math.max(scaleSizeH(64) - insets.top, scaleSizeH(8));
  /** 吸顶过程中，覆盖层导航按钮平移到吸顶栏内（不跟随下拉） */
  const navStyle = useAnimatedStyle(() => ({
    transform: [
      {
        translateY: interpolate(
          scrollY.value,
          [Math.max(headerHSV.value - STICKY_NICK_H, 0), Math.max(headerHSV.value, 1)],
          [0, 1 - headerBtnsMT],
          Extrapolation.CLAMP,
        ),
      },
    ],
  }));

  const renderTabPage = (tab: TabKey) => (
    <View style={{ width: windowWidth, height: pagerHeight, backgroundColor: '#F6F7FB' }}>
      {tab === 'comment' ? (
        <CommentTab
          ref={h => { tabRefs.comment = h; }}
          targetUserId={listUserId}
          active={activeTab === 'comment'}
          onHeight={onListHeight('comment')}
        />
      ) : tab === 'like' ? (
        <LikeTab
          ref={h => { tabRefs.like = h; }}
          myId={myId}
          targetUserId={listUserId}
          active={activeTab === 'like'}
          onHeight={onListHeight('like')}
        />
      ) : (
        <WaterfallTab
          ref={h => { tabRefs[tab] = h; }}
          tab={tab}
          myId={myId}
          targetUserId={listUserId}
          active={activeTab === tab}
          draftCount={0}
          draftCover=""
          onHeight={onListHeight(tab)}
        />
      )}
    </View>
  );

  return (
    <SafeView backgroundColor="#F6F7FB">
      <View style={styles.flex1} onLayout={e => setContentH(e.nativeEvent.layout.height)}>
        <Reanimated.View pointerEvents="none" style={[styles.headerBackground, headerBackgroundStyle]}>
          <LinearGradient colors={PROFILE_GRADIENT} style={StyleSheet.absoluteFill} />
          {/* figma 4476:10469：渐变上叠 20% 黑 */}
          <View style={[StyleSheet.absoluteFill, styles.gradientShade]} />
        </Reanimated.View>
        <Reanimated.View style={[{ height: insets.top }, topBarStyle]} />
        <Reanimated.FlatList
          ref={outerRef}
          style={styles.flex1}
          data={[0, 1, 2]}
          keyExtractor={(i: number) => String(i)}
          stickyHeaderIndices={[1]}
          onScroll={scrollHandler}
          scrollEventThrottle={16}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
          onEndReached={() => {
            const key = tabKeys[pageIndexRef.current];
            if (key) tabRefs[key]?.onEndReached();
          }}
          onEndReachedThreshold={0.3}
          ListFooterComponent={<View style={styles.bottomPad} />}
          renderItem={({ index }: { index: number }) => index === 0 ? (
            <View onLayout={e => setHeaderH(e.nativeEvent.layout.height)}>
              {/* 头部占位高 = 渐变高（占位底即白区顶，头像负 margin 上跨渐变） */}
              <View style={{ height: scaleSizeH(PROFILE_HEAD.gradientOther) }} />
              {/* 新版头部（figma 分组12 4476:10283）：白区从渐变底开始，含头像行/资料/数据/关注按钮 */}
              <View style={styles.headWhite}>
                <ProfileIdentity
                  user={wqUser}
                  badgeUser={badgeUser}
                  onNamePress={() => certSheetRef.current?.present()}
                />
                <View style={styles.statsRow}>
                  {stats.map(s => (
                    <TouchableOpacity
                      key={s.label}
                      activeOpacity={s.tab || s.onPress ? 0.7 : 1}
                      style={styles.statItem}
                      disabled={!s.tab && !s.onPress}
                      onPress={() => {
                        if (s.tab) {
                          // 对方隐私锁定（isFollowShow/isFansShow 0-不公开）：禁止进入列表
                          if (!isSelf) {
                            const locked =
                              s.tab === 'follow'
                                ? Number(wqUser?.isFollowShow ?? 1) === 0
                                : Number(wqUser?.isFansShow ?? 1) === 0;
                            if (locked) {
                              Toast.show({ type: 'info', text1: '对方未公开' });
                              return;
                            }
                          }
                          navigation.navigate(
                            'follows',
                            isSelf
                              ? { tab: s.tab }
                              : {
                                  tab: s.tab,
                                  userId: targetUserId,
                                  nickname: wqUser?.username || wqUser?.nickname || '',
                                  followShow: wqUser?.isFollowShow,
                                  fansShow: wqUser?.isFansShow,
                                },
                          );
                        } else {
                          s.onPress?.();
                        }
                      }}
                    >
                      <Text style={styles.statNum}>{s.num}</Text>
                      <Text style={styles.statLabel}>{s.label}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                {!isSelf && (
                  <View style={styles.followRow}>
                    <TouchableOpacity
                      activeOpacity={0.8}
                      style={[styles.followBtn, followed && styles.followBtnDone]}
                      disabled={followBusy}
                      onPress={onToggleFollow}
                    >
                      {!followed && <PlusIcon size={14} />}
                      <Text style={[styles.followBtnText, followed && styles.followBtnTextDone]}>
                        {followed ? '已关注' : '关注'}
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity activeOpacity={0.8} style={styles.msgBtn} onPress={onSendMessage}>
                      <ChatBubbleIcon size={18} color="#000000" />
                      <Text style={styles.msgBtnText}>发私信</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            </View>
          ) : index === 1 ? (
            <Animated.View>
              <Reanimated.View style={[styles.stickyNick, nickStyle]}>
                <View style={styles.stickyNickInner}>
                  <Text style={styles.stickyName} numberOfLines={1}>
                    {wqUser?.username || wqUser?.nickname || ''}
                  </Text>
                  <UserIdentityBadges user={badgeUser} />
                </View>
              </Reanimated.View>
              <Reanimated.View
                style={[styles.tabCard, tabCardStyle]}
                onLayout={e => setTabBarH(e.nativeEvent.layout.height)}
              >
                <View style={styles.tabBar}>
                {tabs.map((t, i) => {
                  const textColor = scrollXJS.interpolate({
                    inputRange: [i - 1, i, i + 1],
                    outputRange: ['#6C6C6C', '#000000', '#6C6C6C'],
                    extrapolate: 'clamp',
                  });
                  return (
                    <TouchableOpacity
                      // key 带 tabKeys 构成：隐私设置致 tab 增减时强制重挂载，onLayout 全部重发，
                      // 保证 tabLayouts 重新收集齐全（不移动的 tab 不会重发 onLayout）
                      key={`${t.key}:${tabKeys.join(',')}`}
                      activeOpacity={0.7}
                      style={styles.tabItem}
                      onLayout={e => {
                        const { x, width } = e.nativeEvent.layout;
                        setTabLayouts(prev => {
                          if (prev[i] && prev[i].x === x && prev[i].w === width) return prev;
                          const next = [...prev];
                          next[i] = { x, w: width };
                          return next;
                        });
                      }}
                      onPress={() => onTabPress(i)}
                    >
                      <Animated.Text style={[styles.tabText, { color: textColor }, pageIndex === i && styles.tabTextActive]}>
                        {t.label}
                      </Animated.Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              {indicatorReady && (
                <Animated.View style={[styles.tabIndicator, { transform: [{ translateX: indicatorTranslate }] }]} />
              )}
              </Reanimated.View>
            </Animated.View>
          ) : (
            <Animated.FlatList
              ref={swiperRef}
              style={{ height: pagerHeight }}
              horizontal
              pagingEnabled
              bounces={false}
              overScrollMode="never"
              showsHorizontalScrollIndicator={false}
              data={tabKeys}
              keyExtractor={(t: TabKey) => t}
              getItemLayout={(_data, i) => ({ length: windowWidth, offset: windowWidth * i, index: i })}
              onScroll={Animated.event([{ nativeEvent: { contentOffset: { x: scrollX } } }], { useNativeDriver: true })}
              onMomentumScrollEnd={onSwiperMomentumEnd}
              scrollEventThrottle={16}
              renderItem={({ item }: { item: TabKey }) => renderTabPage(item)}
            />
          )}
        />
        <Reanimated.View
          pointerEvents="box-none"
          style={[
            styles.navOverlay,
            {
              paddingTop: insets.top,
              marginTop: headerBtnsMT,
            },
            navStyle,
          ]}
        >
          <View style={styles.navOverlayRow} pointerEvents="box-none">
            {!isPreview && (
              <TouchableOpacity
                activeOpacity={0.7}
                hitSlop={8}
                style={[styles.backCircle, barDark && styles.backCircleOnSticky]}
                onPress={() => navigation.goBack()}
              >
                <BackArrowIcon size={20} color="#1A1A1A" />
              </TouchableOpacity>
            )}
            {!isPreview && (
              <TouchableOpacity
                activeOpacity={0.7}
                style={[styles.backCircle, styles.shareButton, barDark && styles.backCircleOnSticky]}
                onPress={onShare}
                accessibilityLabel="分享主页"
              >
                <ShareNodesIcon size={22} color="#1A1A1A" />
              </TouchableOpacity>
            )}
            {isPreview && (
              <TouchableOpacity
                activeOpacity={0.8}
                style={[styles.exitBtn, barDark && styles.exitBtnOnSticky]}
                onPress={() => navigation.goBack()}
              >
                <Text style={styles.exitBtnText}>退出预览</Text>
              </TouchableOpacity>
            )}
          </View>
        </Reanimated.View>
      </View>
      <LikesDialog
        visible={likesVisible}
        nickname={wqUser?.username || wqUser?.nickname || ''}
        likeCount={profile?.likeCount ?? 0}
        bbsCount={profile?.bbsCount ?? 0}
        favoriteCount={profile?.favoriteCount ?? 0}
        onClose={() => setLikesVisible(false)}
      />
      <ShareSheet
        ref={shareSheetRef}
        url={shareUrl}
        title={`${shareName}的主页`}
        description={profile?.cpName || wqUser?.des || '来万企佳联查看 Ta 的动态'}
        coverUrl={wqUser?.avatar}
      />
      {/* 「认证账号」弹窗：预览/自己主页显示「前往认证中心」条；员工时间行用入企时间 */}
      <CertAccountSheet
        ref={certSheetRef}
        variant={identityOf(badgeUser) === 'none' ? 'realname' : (identityOf(badgeUser) as 'operator' | 'staff' | 'realname')}
        cpName={profile?.cpName || wqUser?.cpName}
        cpAvatar={badgeUser.cpAvatar}
        position={profile?.position || ''}
        since={identityOf(badgeUser) === 'staff' ? profile?.cpJoinTime : wqUser?.authRealTime}
        isSelf={isSelf}
        onPressCompany={companyCpId ? () => {
          certSheetRef.current?.dismiss();
          navigation.navigate('companyPage', { id: companyCpId, userId: targetUserId ?? myId });
        } : undefined}
        onPressCertCenter={() => {
          certSheetRef.current?.dismiss();
          navigation.navigate('certificationCenter');
        }}
      />
    </SafeView>
  );
}

const styles = StyleSheet.create({
  flex1: {
    flex: 1,
  },
  exitBtn: {
    width: scaleSizeW(85),
    height: scaleSizeH(44),
    borderRadius: scaleSizeW(22),
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 'auto',
  },
  exitBtnOnSticky: {
    backgroundColor: '#F3F3F1',
  },
  exitBtnText: {
    fontSize: setSpText(14),
    fontWeight: '600',
    color: '#000000',
  },
  navOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: scaleSizeW(15),
  },
  navOverlayRow: {
    height: scaleSizeH(44),
    flexDirection: 'row',
    alignItems: 'center',
  },
  backCircle: {
    width: scaleSizeW(44),
    height: scaleSizeW(44),
    borderRadius: scaleSizeW(22),
    backgroundColor: 'rgba(255,255,255,0.65)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  backCircleOnSticky: {
    backgroundColor: 'transparent',
  },
  shareButton: {
    marginLeft: 'auto',
  },
  headerBackground: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
  gradientShade: {
    backgroundColor: 'rgba(0,0,0,0.2)',
  },
  /** 新版头部白区（figma 4476:10283）：渐变底以下到 tab 行 */
  headWhite: {
    backgroundColor: '#FFFFFF',
    paddingBottom: scaleSizeH(30),
  },
  statsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(10),
    paddingHorizontal: scaleSizeW(16),
    marginTop: scaleSizeH(12),
  },
  statItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(5),
  },
  /** 数据行（figma 4476:10495）：数字主色蓝 500、标签灰 */
  statNum: {
    fontSize: setSpText(14),
    fontWeight: '500',
    color: BLUE,
    lineHeight: setSpText(20),
  },
  statLabel: {
    fontSize: setSpText(14),
    color: '#6C6C6C',
  },
  followRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: scaleSizeW(16),
    marginTop: scaleSizeH(20),
  },
  followBtn: {
    width: scaleSizeW(180),
    height: scaleSizeH(40),
    borderRadius: scaleSizeW(5),
    backgroundColor: BLUE,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: scaleSizeW(5),
  },
  followBtnDone: {
    backgroundColor: '#F3F3F1',
  },
  followBtnText: {
    fontSize: setSpText(14),
    color: '#FFFFFF',
  },
  followBtnTextDone: {
    color: '#000000',
  },
  msgBtn: {
    width: scaleSizeW(180),
    height: scaleSizeH(40),
    borderRadius: scaleSizeW(5),
    backgroundColor: '#F6F7FB',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: scaleSizeW(5),
  },
  msgBtnText: {
    fontSize: setSpText(14),
    color: '#000000',
  },
  stickyNick: {
    backgroundColor: '#FFFFFF',
    overflow: 'hidden',
  },
  stickyNickInner: {
    height: STICKY_NICK_H,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: scaleSizeW(85),
  },
  stickyName: {
    fontSize: setSpText(17),
    fontWeight: '500',
    color: '#000000',
    textAlign: 'center',
  },
  tabCard: {
    backgroundColor: '#fff',
    borderTopLeftRadius: scaleSizeW(20),
    borderTopRightRadius: scaleSizeW(20),
    overflow: 'hidden',
  },
  tabBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(34),
    paddingHorizontal: scaleSizeW(16),
  },
  tabItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: scaleSizeH(12),
  },
  tabText: {
    fontSize: setSpText(15),
    color: '#6C6C6C',
  },
  tabTextActive: {
    fontWeight: '500',
  },
  tabIndicator: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    width: scaleSizeW(24),
    height: 2,
    borderRadius: 2,
    backgroundColor: BLUE,
  },
  bottomPad: {
    width: '100%',
    height: scaleSizeH(100),
    backgroundColor: '#F6F7FB',
  },
});
