import React, { useCallback, useEffect, useRef, useState } from 'react';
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
import Reanimated, {
  Extrapolation,
  interpolate,
  interpolateColor,
  runOnJS,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import SafeView from '@/components/SafeView';
import ShareSheet, { type ShareSheetHandle } from '@/components/ShareSheet';
import { type BottomSheetModal } from '@gorhom/bottom-sheet';
import { UserIdentityBadges, identityOf, type BadgeUser } from '@/components/badge/UserBadge';
import { CertAccountSheet } from '@/components/badge/CertSheets';
import { API } from '@/api';
import { openSwitchAccount } from '@/components/SwitchAccountSheet';
import { UnreadBadge } from '@/pages/message/common';
import { useMessageUnreadStore } from '@/store/message';
import { selectIsOperator, useUserStore } from '@/store/user';
import { selectCompanyPendingCount, useCompanyStore } from '@/store/company';
import { scaleSizeH, scaleSizeW, setSpText } from '@/utils/screenUtils';
import { listDrafts, selectDraftOwnerId } from '@/utils/draftStore';
import { syncIpCity } from '@/utils/ipCity';
import {
  CardBoxIcon,
  EntryCertIcon,
  EntryCompanyIcon,
  EntryHistoryIcon,
  EntryWorkbenchIcon,
  MyCardIcon,
  ServiceIcon,
  ShareProfileIcon,
  SwitchAccountIcon,
  TabCommentIcon,
  TabFavIcon,
  TabLikeIcon,
} from './myIcons';
import WaterfallTab from './tabs/WaterfallTab';
import CommentTab from './tabs/CommentTab';
import LikeTab from './tabs/LikeTab';
import LikesDialog from './LikesDialog';
import type { TabHandle } from './tabs/common';
import type { RootStackParamList } from '@/route/map';

const BLUE = '#2962D4';
/** 吸顶后顶部昵称栏高度（figma 101） */
const STICKY_NICK_H = 46;
/** 安全区由 insets.top 单独处理，工具栏额外留 10dp 呼吸空间。 */
const TOOLBAR_TOP_PADDING = scaleSizeH(2) + 10;

type TabKey = 'post' | 'comment' | 'fav' | 'like';

// 评论列表功能暂时隐藏（代码保留，后续恢复时取消注释即可）
const TAB_KEYS: TabKey[] = ['post', /* 'comment', */ 'fav', 'like'];

const TABS: { key: TabKey; label: string }[] = [
  { key: 'post', label: '发布' },
  // { key: 'comment', label: '评论' },
  { key: 'fav', label: '收藏' },
  { key: 'like', label: '点赞' },
];

export default function My() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const { token, userInfo, setUserInfo } = useUserStore();
  const isOperator = useUserStore(selectIsOperator);
  const draftOwnerId = useUserStore(selectDraftOwnerId);
  const switchList = useUserStore(s => s.switchList);
  const setSwitchList = useUserStore(s => s.setSwitchList);
  const wqUser = userInfo?.wqUser;
  const cpName = userInfo?.cpName || wqUser?.cpName;
  const cpId = userInfo?.cpId ?? wqUser?.cpId;
  const myId = wqUser?.id ?? 0;
  /** 昵称：身份标识体系后不再拼「@企业名」后缀（身份由 蓝V+企业Logo 表达，企业名收进「认证账号」弹窗） */
  const displayName = wqUser?.username || wqUser?.nickname || '未登录';
  /** 昵称后身份标识（V标+企业Logo） */
  const badgeUser: BadgeUser = {
    userType: wqUser?.userType ?? null,
    authRealCard: wqUser?.authRealCard ? 1 : null,
    cpId: cpId ?? null,
    cpAvatar: userInfo?.cpAvatar ?? null,
    cpLocationVerified: userInfo?.cpLocationVerified ?? null,
  };
  /** 「认证账号」弹窗 */
  const certSheetRef = useRef<BottomSheetModal>(null);
  const openCertSheet = () => certSheetRef.current?.present();
  /** 切号入口可见：运营号身份（切回个人号）或个人号有可切换运营号 */
  const canSwitchAccount = !!token && (isOperator || switchList.length > 0);
  /** 切号入口角标：账号组其余账号未读合计（/message/badge otherUnreadCount） */
  const otherUnreadCount = useMessageUnreadStore(s => s.otherUnreadCount);
  /** 分享主页：落地页与「他人主页」共用（H5 user.html），userId 为当前登录账号 */
  const shareSheetRef = useRef<ShareSheetHandle>(null);
  const shareUrl = `https://cp.cqwqjl.com/user.html?userId=${myId || ''}`;
  const shareName = wqUser?.username || wqUser?.nickname || '用户';
  const canShareHome = !!token && myId > 0;
  const onShareHome = () => {
    if (!canShareHome) return;
    shareSheetRef.current?.present();
  };

  /** 锁图标：tab 始终显示，仅锁样式受隐私字段控制（0-私密显示锁 1-公开不显示） */
  const favLocked = Number(wqUser?.isFavoritePrivate ?? 1) === 0;
  const likeLocked = Number(wqUser?.isLikePrivate ?? 1) === 0;
  const renderTabIcon = (key: TabKey, color: string): React.ReactNode => {
    if (key === 'comment') return <TabCommentIcon color={color} />;
    if (key === 'fav') return favLocked ? <TabFavIcon color={color} /> : null;
    if (key === 'like') return likeLocked ? <TabLikeIcon color={color} /> : null;
    return null;
  };

  const [pageIndex, setPageIndex] = useState(0);
  /** 横向滑动已停稳的页码：高度切换/位置恢复以它为准（滑动途中不动，避免跳变） */
  const [settledIndex, setSettledIndex] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [draftCount, setDraftCount] = useState(0);
  const [draftCover, setDraftCover] = useState('');
  const [likesVisible, setLikesVisible] = useState(false);
  const [headerH, setHeaderH] = useState(0);
  const [contentH, setContentH] = useState(0);
  const [tabBarH, setTabBarH] = useState(0);
  const [tabLayouts, setTabLayouts] = useState<{ x: number; w: number }[]>([]);
  /** 各 tab 列表内容高度（内层列表不滚动，由最外层 FlatList 统一滚动） */
  const [listHeights, setListHeights] = useState<Record<TabKey, number>>({
    post: 0,
    comment: 0,
    fav: 0,
    like: 0,
  });
  /** 垂直滚动：Reanimated 共享值，吸顶动画全程 UI 线程（RN Animated 的 height 动画走 JS 线程会抖动） */
  const scrollY = useSharedValue(0);
  /** headerH 的 UI 线程副本（吸顶插值区间依赖它） */
  const headerHSV = useSharedValue(0);
  const barDarkSV = useSharedValue(false);
  const scrollX = useRef(new Animated.Value(0)).current;
  /** JS 侧副本，驱动标签颜色/图标跟手渐变（原生驱动只用于下指示器位移） */
  const scrollXJS = useRef(new Animated.Value(0)).current;
  const swiperRef = useRef<any>(null);
  /** 入口角标与企业管理内部、底部「我的」红点共用 store。 */
  const workbenchTodo = useCompanyStore(s => s.workbenchTodo);
  const companyPendingCount = useCompanyStore(selectCompanyPendingCount);
  const barDarkRef = useRef(false);
  const pageIndexRef = useRef(pageIndex);
  pageIndexRef.current = pageIndex;
  /** 各 tab 列表的刷新/加载句柄（guideHome 同款 ref 转发） */
  const tabRefs = useRef<Record<TabKey, TabHandle | null>>({
    post: null,
    comment: null,
    fav: null,
    like: null,
  }).current;

  const activeTab = TAB_KEYS[pageIndex];
  const settledTab = TAB_KEYS[settledIndex];

  /** 各 tab 记住自己的垂直滚动位置 */
  const scrollOffsetsRef = useRef<Record<TabKey, number>>({ post: 0, comment: 0, fav: 0, like: 0 }).current;
  const outerRef = useRef<any>(null);

  // 左右滑动 -> 页码（驱动对应列表懒加载）
  useEffect(() => {
    const id = scrollX.addListener(({ value }) => {
      scrollXJS.setValue(value);
      const i = Math.round(value / windowWidth);
      if (i >= 0 && i < TAB_KEYS.length && i !== pageIndexRef.current) {
        setPageIndex(i);
      }
    });
    return () => scrollX.removeListener(id);
  }, [scrollX, scrollXJS, windowWidth]);

  // 每次进入页面刷新资料与草稿数
  useFocusEffect(
    useCallback(() => {
      const drafts = listDrafts(draftOwnerId);
      setDraftCount(drafts.length);
      const latest = drafts[0];
      setDraftCover(latest ? latest.videoCover || latest.cover || latest.images[0] || '' : '');
      if (token) {
        API.user.info()
          .then(res => {
            if (!res.data) return;
            setUserInfo(res.data);
            // 入口角标（企业管理审核数 + 工作台待触达）：与底部「我的」tab 红点同源统一拉取
            useCompanyStore.getState().fetchMineBadges();
          })
          .catch(() => { });
        // 切号弹窗数据源（仅个人号身份下有数据；运营号身份沿用缓存，空列表=隐藏切号入口）
        if (useUserStore.getState().currentAccount === 'personal') {
          API.auth
            .switchList()
            .then(res => setSwitchList(res.data?.list ?? []))
            .catch(() => {});
        }
        // IP 属地同步（24h 节流，城市变化时更新服务端并本地补丁）
        syncIpCity();
      }
    }, [token, draftOwnerId, setUserInfo, setSwitchList]),
  );

  // 无系统头：状态栏直接压在背景图上，需白色图标；吸顶后背景变白切回深色
  useFocusEffect(
    useCallback(() => {
      barDarkRef.current = false;
      barDarkSV.value = false;
      StatusBar.setBarStyle('light-content');
      return () => StatusBar.setBarStyle('dark-content');
    }, [barDarkSV]),
  );

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    const tasks: Promise<unknown>[] = [];
    const handle = tabRefs[TAB_KEYS[pageIndexRef.current]];
    if (handle) tasks.push(handle.onRefresh());
    if (token) {
      tasks.push(
        API.user.info()
          .then(res => res.data && setUserInfo(res.data))
          .catch(() => { }),
      );
    }
    Promise.all(tasks).finally(() => setRefreshing(false));
  }, [token, setUserInfo, tabRefs]);

  /** 记录各 tab 滚动位置（UI 线程每帧回调到 JS，仅写 ref） */
  const recordOffset = useCallback(
    (y: number) => {
      scrollOffsetsRef[TAB_KEYS[pageIndexRef.current]] = y;
    },
    [scrollOffsetsRef],
  );
  /** 吸顶状态切换：改状态栏图标颜色 */
  const onStickyChange = useCallback((dark: boolean) => {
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

  const onSettings = () => {
    navigation.navigate('settings');
  };

  const stats: { num: string | number; label: string; tab?: 'follow' | 'fans'; onPress?: () => void }[] = [
    { num: userInfo?.totalLikeCount ?? 0, label: '获赞', onPress: () => setLikesVisible(true) },
    { num: userInfo?.followCount ?? 0, label: '关注', tab: 'follow' },
    { num: userInfo?.fansCount ?? 0, label: '粉丝', tab: 'fans' },
  ];

  // 业务员工作台仅万企业务员可见（isYwy 1/2，对齐小程序 moreSets 展客管理 v-if="userInfo.isYwy"）
  // PRD V3.0：运营号身份隐藏「认证中心」「业务员工作台」；入口名个人号=「我的企业」、运营号=「企业管理」
  const entries: { label: string; icon: React.ReactNode; badge?: number; onPress: () => void }[] = [
    { label: isOperator ? '企业管理' : '我的企业', icon: <EntryCompanyIcon />, badge: companyPendingCount, onPress: () => navigation.navigate('companyManage') },
    ...(userInfo?.isYwy && !isOperator
      ? [{ label: '业务员工作台', icon: <EntryWorkbenchIcon />, badge: workbenchTodo, onPress: () => navigation.navigate('workbench') }]
      : []),
    ...(!isOperator
      ? [{ label: '认证中心', icon: <EntryCertIcon />, onPress: () => navigation.navigate('certificationCenter') }]
      : []),
    { label: '浏览记录', icon: <EntryHistoryIcon />, onPress: () => navigation.navigate('browseHistory') },
  ];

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
  /** 吸顶途中背景由透明渐变为白色（状态栏占位 + 昵称栏共用） */
  const topBarStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(
      scrollY.value,
      [Math.max(headerHSV.value - STICKY_NICK_H, 0), Math.max(headerHSV.value, 1)],
      ['rgba(255,255,255,0)', '#FFFFFF'],
    ),
  }));

  // 新版头部（figma 分组12 4439:8468）：渐变只盖工具栏区（固定高），下拉回弹时同步延伸。
  // 注意：worklet 内不能调 JS 函数，渐变高在 JS 侧算好再捕获。
  const gradientBgH = insets.top + scaleSizeH(PROFILE_HEAD.gradientMy);
  const headerBackgroundStyle = useAnimatedStyle(() => ({
    height: gradientBgH + Math.max(-scrollY.value, 0),
  }));

  // 工具栏独立覆盖在列表上：下拉固定，上滑仍按原来的距离移出顶部。
  const toolbarStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -Math.max(scrollY.value, 0) }],
  }));
  /** 头部占位高 = 渐变高（占位底即白区顶，头像负 margin 上跨渐变） */
  const toolbarHeight = scaleSizeH(PROFILE_HEAD.gradientMy);
  /** 工具栏覆盖层高（仅图标行，避免遮挡头像行触摸） */
  const toolbarOverlayH = TOOLBAR_TOP_PADDING + scaleSizeW(33) + scaleSizeH(2);

  // ---- 下指示器与标签颜色：跟随横向滚动（跟手） ----
  const position = Animated.divide(scrollX, windowWidth);
  const onTabPress = (i: number) => {
    // 点击即开始加载目标页数据，不等滑动结束
    tabRefs[TAB_KEYS[i]]?.ensureLoaded?.();
    swiperRef.current?.scrollToOffset({ offset: i * windowWidth, animated: true });
  };
  const indicatorTranslate =
    tabLayouts.length === TAB_KEYS.length
      ? position.interpolate({
        inputRange: TAB_KEYS.map((_, i) => i),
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
  /** 点赞 tab（figma 88 动态/评论子列表）内容常较短，用较小的下限避免整屏空白滚动区 */
  const pagerHeightFor = useCallback(
    (tab: TabKey) => Math.max(listHeights[tab] || 0, tab === 'like' ? scaleSizeH(500) : minPagerHeight),
    [listHeights, minPagerHeight],
  );
  /** 分页器高度跟随已停稳 tab 的内容高度（自己是自己的高度） */
  const pagerHeight = pagerHeightFor(settledTab);

  // 横向滑动停稳：切高度、恢复该 tab 自己的滚动位置（夹紧到当前内容最大滚动范围，避免空白）
  const onSwiperMomentumEnd = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const i = Math.round(e.nativeEvent.contentOffset.x / windowWidth);
      if (i < 0 || i >= TAB_KEYS.length) return;
      const tab = TAB_KEYS[i];
      tabRefs[tab]?.ensureLoaded?.();
      const saved = scrollOffsetsRef[tab] || 0;
      const viewportH = contentH - insets.top;
      const nextPagerH = pagerHeightFor(tab);
      const totalH = headerH + STICKY_NICK_H + tabBarH + nextPagerH + scaleSizeH(100);
      const maxOffset = Math.max(totalH - viewportH, 0);
      setSettledIndex(i);
      outerRef.current?.scrollToOffset({ offset: Math.min(saved, maxOffset), animated: false });
    },
    [windowWidth, tabRefs, scrollOffsetsRef, contentH, insets.top, pagerHeightFor, headerH, tabBarH],
  );

  const renderTabPage = (tab: TabKey) => (
    <View style={[styles.pagerPage, { width: windowWidth, height: pagerHeight }]}>
      {tab === 'comment' ? (
        <CommentTab
          ref={h => { tabRefs.comment = h; }}
          active={activeTab === 'comment'}
          onHeight={onListHeight('comment')}
        />
      ) : tab === 'like' ? (
        <LikeTab
          ref={h => { tabRefs.like = h; }}
          myId={myId}
          active={activeTab === 'like'}
          onHeight={onListHeight('like')}
        />
      ) : (
        <WaterfallTab
          ref={h => { tabRefs[tab] = h; }}
          tab={tab}
          myId={myId}
          active={activeTab === tab}
          draftCount={draftCount}
          draftCover={draftCover}
          onHeight={onListHeight(tab)}
        />
      )}
    </View>
  );

  const renderToolbar = () => (
    // 新版头部：工具栏只留右侧图标，「编辑主页」移到头像行右侧（黑底胶囊）
    <View style={styles.headerToolbar}>
      <View style={styles.headerIcons}>
        {canSwitchAccount && (
          <TouchableOpacity activeOpacity={0.7} style={styles.headerIconBtn} onPress={openSwitchAccount} accessibilityRole="button" accessibilityLabel="切换账号">
            <SwitchAccountIcon size={20} />
            <UnreadBadge count={otherUnreadCount} style={styles.switchBadge} />
          </TouchableOpacity>
        )}
        {canShareHome && (
          <TouchableOpacity activeOpacity={0.7} style={styles.headerIconBtn} onPress={onShareHome} accessibilityRole="button" accessibilityLabel="分享主页">
            <ShareProfileIcon size={20} />
          </TouchableOpacity>
        )}
        <TouchableOpacity activeOpacity={0.7} style={styles.headerIconBtn} onPress={onSettings} accessibilityRole="button" accessibilityLabel="设置">
          <ServiceIcon />
        </TouchableOpacity>
      </View>
    </View>
  );

  return (
    <SafeView backgroundColor="#F6F7FB">
      <View style={styles.flex1} onLayout={e => setContentH(e.nativeEvent.layout.height)}>
        <Reanimated.View pointerEvents="none" style={[styles.headerBackground, headerBackgroundStyle]}>
          <LinearGradient
            colors={PROFILE_GRADIENT}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
          {/* figma 4439:8474：渐变上叠 20% 黑 */}
          <View style={[StyleSheet.absoluteFill, styles.gradientShade]} />
        </Reanimated.View>
        <Reanimated.View style={[{ height: insets.top }, topBarStyle]} />
        <Reanimated.FlatList
          ref={outerRef}
          style={[styles.flex1]}
          data={[0, 1, 2]}
          keyExtractor={(i: number) => String(i)}
          stickyHeaderIndices={[1]}
          onScroll={scrollHandler}
          scrollEventThrottle={16}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
          onEndReached={() => tabRefs[TAB_KEYS[pageIndexRef.current]]?.onEndReached()}
          onEndReachedThreshold={0.3}
          ListFooterComponent={<View style={styles.bottomPad} />}
          renderItem={({ index }: { index: number }) => index === 0 ? (
            <View onLayout={e => setHeaderH(e.nativeEvent.layout.height)}>
              <View style={{ height: toolbarHeight }} />
              {/* 新版头部（figma 分组12 4439:8468）：白区从渐变底开始，含头像行/资料/数据/名片双卡/四入口 */}
              <View style={styles.headWhite}>
                <ProfileIdentity
                  user={wqUser}
                  displayName={displayName}
                  badgeUser={badgeUser}
                  onNamePress={openCertSheet}
                  rightSlot={
                    <TouchableOpacity activeOpacity={0.7} style={styles.editBtn} onPress={() => navigation.navigate('editProfile')}>
                      <Text style={styles.editBtnText}>编辑主页</Text>
                    </TouchableOpacity>
                  }
                />
                <View style={styles.statsRow}>
                  {stats.map(s => (
                    <TouchableOpacity
                      key={s.label}
                      activeOpacity={0.7}
                      style={styles.statItem}
                      onPress={() => (s.tab ? navigation.navigate('follows', { tab: s.tab }) : s.onPress?.())}
                    >
                      <Text style={styles.statNum}>{s.num}</Text>
                      <Text style={styles.statLabel}>{s.label}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <View style={styles.entryCards}>
                  <TouchableOpacity activeOpacity={0.8} style={styles.entryCard} onPress={() => navigation.navigate('myCard')}>
                    <View>
                      <View style={styles.entryCardHeading}>
                        <MyCardIcon color="#000000" />
                        <Text style={styles.entryCardTitle}>我的名片</Text>
                      </View>
                      <Text style={styles.entryCardSub}>
                        个人名片{userInfo?.cardCount ?? 0}/{userInfo?.cardMaxLimit ?? 0} · 企业名片
                      </Text>
                    </View>
                  </TouchableOpacity>
                  <TouchableOpacity activeOpacity={0.8} style={styles.entryCard} onPress={() => navigation.navigate('cardList')}>
                    <View>
                      <View style={styles.entryCardHeading}>
                        <CardBoxIcon color="#000000" />
                        <Text style={styles.entryCardTitle}>名片夹</Text>
                      </View>
                      <Text style={styles.entryCardSub}>已存{userInfo?.favoriteCardCount ?? 0}张名片</Text>
                    </View>
                  </TouchableOpacity>
                </View>
                <View style={styles.entriesRow}>
                  {entries.map(e => (
                    <TouchableOpacity key={e.label} activeOpacity={0.7} style={styles.entryItem} onPress={e.onPress}>
                      <View>
                        {e.icon}
                        {!!e.badge && (
                          <View style={styles.entryBadge}>
                            <Text style={styles.entryBadgeText}>{e.badge}</Text>
                          </View>
                        )}
                      </View>
                      <Text style={styles.entryText}>{e.label}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            </View>
          ) : index === 1 ? (
            /* 吸顶单元：昵称栏（吸顶时高度展开，UI 线程布局动画，figma 101）+ tab 行 */
            <Animated.View>
              <Reanimated.View style={[styles.stickyNick, nickStyle]}>
                <View style={styles.stickyNickInner}>
                  <View style={styles.stickyNameGroup}>
                    <Text style={styles.stickyName} numberOfLines={1}>
                      {displayName === '未登录' ? '' : displayName}
                    </Text>
                    {displayName !== '未登录' && <UserIdentityBadges user={badgeUser} />}
                  </View>
                  <View style={styles.stickyIcons}>
                    {canSwitchAccount && (
                      <TouchableOpacity activeOpacity={0.7} hitSlop={8} onPress={openSwitchAccount} accessibilityRole="button" accessibilityLabel="切换账号">
                        <SwitchAccountIcon size={20} color="#000000" />
                        <UnreadBadge count={otherUnreadCount} style={styles.switchBadge} />
                      </TouchableOpacity>
                    )}
                    {canShareHome && (
                      <TouchableOpacity activeOpacity={0.7} hitSlop={8} onPress={onShareHome} accessibilityRole="button" accessibilityLabel="分享主页">
                        <ShareProfileIcon size={20} color="#000000" />
                      </TouchableOpacity>
                    )}
                    <TouchableOpacity activeOpacity={0.7} hitSlop={8} onPress={onSettings} accessibilityRole="button" accessibilityLabel="设置">
                      <ServiceIcon color="#000000" />
                    </TouchableOpacity>
                  </View>
                </View>
              </Reanimated.View>
              <Animated.View
                style={styles.tabCard}
                onLayout={e => setTabBarH(e.nativeEvent.layout.height)}
              >
                <View style={styles.tabBar}>
                  {TABS.map((t, i) => {
                    const textColor = scrollXJS.interpolate({
                      inputRange: [i - 1, i, i + 1],
                      outputRange: ['#6C6C6C', '#000000', '#6C6C6C'],
                      extrapolate: 'clamp',
                    });
                    const iconBlack = scrollXJS.interpolate({
                      inputRange: [i - 1, i, i + 1],
                      outputRange: [0, 1, 0],
                      extrapolate: 'clamp',
                    });
                    return (
                      <TouchableOpacity
                        key={t.key}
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
                        <View style={styles.tabIconWrap}>
                          <Animated.View style={{ opacity: Animated.subtract(1, iconBlack) }}>
                            {renderTabIcon(t.key, '#6C6C6C')}
                          </Animated.View>
                          <Animated.View style={[styles.tabIconActive, { opacity: iconBlack }]}>
                            {renderTabIcon(t.key, '#000000')}
                          </Animated.View>
                        </View>
                        <Animated.Text style={[styles.tabText, { color: textColor }, pageIndex === i && styles.tabTextActive]}>
                          {t.label}
                        </Animated.Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
                {tabLayouts.length === TAB_KEYS.length && (
                  <Animated.View style={[styles.tabIndicator, { transform: [{ translateX: indicatorTranslate }] }]} />
                )}
              </Animated.View>
            </Animated.View>
          ) : (
            /* 横向翻页：发布 / 评论 / 收藏 / 点赞 */
            <Animated.FlatList
              ref={swiperRef}
              style={{ height: pagerHeight }}
              horizontal
              pagingEnabled
              bounces={false}
              overScrollMode="never"
              showsHorizontalScrollIndicator={false}
              data={TAB_KEYS}
              keyExtractor={(t: TabKey) => t}
              getItemLayout={(_data, i) => ({ length: windowWidth, offset: windowWidth * i, index: i })}
              onScroll={Animated.event([{ nativeEvent: { contentOffset: { x: scrollX } } }], { useNativeDriver: true })}
              onMomentumScrollEnd={onSwiperMomentumEnd}
              scrollEventThrottle={16}
              renderItem={({ item }: { item: TabKey }) => renderTabPage(item)}
            />
          )}
        />
        <View pointerEvents="box-none" style={[styles.toolbarOverlay, { top: insets.top, height: toolbarOverlayH }]}>
          <Reanimated.View pointerEvents="box-none" style={toolbarStyle}>
            {renderToolbar()}
          </Reanimated.View>
        </View>
      </View>
      <LikesDialog
        visible={likesVisible}
        nickname={wqUser?.username || wqUser?.nickname || ''}
        likeCount={userInfo?.totalLikeCount ?? 0}
        bbsCount={userInfo?.bbsTotalCount ?? 0}
        favoriteCount={userInfo?.totalFavoriteCount ?? 0}
        onClose={() => setLikesVisible(false)}
      />
      <ShareSheet
        ref={shareSheetRef}
        url={shareUrl}
        title={`${shareName}的主页`}
        description={cpName || wqUser?.des || '来万企佳连查看 Ta 的动态'}
        coverUrl={wqUser?.avatar}
      />
      {/* 「认证账号」弹窗：员工时间行用入企时间，实名用实名通过时间；运营号优先 authRealTime、空则兜底授权创建时间（cpJoinTime） */}
      <CertAccountSheet
        ref={certSheetRef}
        variant={identityOf(badgeUser) === 'none' ? 'realname' : (identityOf(badgeUser) as 'operator' | 'staff' | 'realname')}
        cpName={cpName}
        cpAvatar={badgeUser.cpAvatar}
        position={userInfo?.position || ''}
        since={identityOf(badgeUser) === 'staff' ? userInfo?.cpJoinTime : (wqUser?.authRealTime || (identityOf(badgeUser) === 'operator' ? userInfo?.cpJoinTime : undefined))}
        isSelf
        onPressCompany={cpId ? () => {
          certSheetRef.current?.dismiss();
          navigation.navigate('companyPage', { id: cpId, userId: myId });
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
  pagerPage: {
    backgroundColor: '#F6F7FB',
  },
  entryCardHeading: {
    flexDirection: 'row',
    alignItems: 'center',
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
  toolbarOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    overflow: 'hidden',
  },
  headerToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingHorizontal: scaleSizeW(16),
    paddingTop: TOOLBAR_TOP_PADDING,
  },
  headerIcons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(12),
  },
  headerIconBtn: {
    width: scaleSizeW(33),
    height: scaleSizeW(33),
    borderRadius: scaleSizeW(16.5),
    backgroundColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  /** 切号入口未读角标：吸在图标右上角 */
  switchBadge: {
    position: 'absolute',
    top: -4,
    right: -6,
  },

  /** 新版头部白区（figma 4439:8468）：渐变底以下到 tab 行。
   *  figma 工具行底→tab 文字顶 30，tabItem 自带 12 上 padding，此处补余量 18 */
  headWhite: {
    backgroundColor: '#FFFFFF',
    paddingBottom: scaleSizeH(18),
  },
  entryCards: {
    flexDirection: 'row',
    gap: scaleSizeW(10),
    paddingHorizontal: scaleSizeW(16),
    marginTop: scaleSizeH(13),
  },
  entryCard: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(10),
    height: scaleSizeH(53),
    borderRadius: scaleSizeW(10),
    backgroundColor: '#F6F7FB',
    paddingHorizontal: scaleSizeW(13),
  },
  entryCardTitle: {
    fontSize: setSpText(12),
    fontWeight: '500',
    color: '#000000',
    marginLeft: scaleSizeW(4),
  },
  entryCardSub: {
    fontSize: setSpText(10),
    color: 'rgba(0,0,0,0.5)',
    marginTop: scaleSizeH(4),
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
  /** 数据行（figma 4476:10272）：数字黑色 Demibold、标签灰 */
  statNum: {
    fontSize: setSpText(14),
    fontWeight: '500',
    color: '#000000',
    lineHeight: scaleSizeH(20),
  },
  statLabel: {
    fontSize: setSpText(14),
    color: '#6C6C6C',
    lineHeight: scaleSizeH(20),
  },
  /** 「编辑主页」黑底胶囊（figma 4439:8636）：头像行右侧，底与头像底对齐 */
  editBtn: {
    height: scaleSizeW(33),
    justifyContent: 'center',
    paddingHorizontal: scaleSizeW(20),
    borderRadius: scaleSizeW(90),
    backgroundColor: '#000000',
  },
  editBtnText: {
    fontSize: setSpText(15),
    fontWeight: '500',
    color: '#FFFFFF',
  },
  entriesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(28),
    paddingHorizontal: scaleSizeW(16),
    marginTop: scaleSizeH(25),
  },
  /** 入口项（figma 4439:8496）：图标 24 上、文字 12 下，纵向 gap 2，左对齐 hug */
  entryItem: {
    alignItems: 'center',
    gap: scaleSizeH(2),
  },
  entryText: {
    fontSize: setSpText(12),
    color: '#000000',
    lineHeight: scaleSizeH(20),
  },
  entryBadge: {
    position: 'absolute',
    top: -scaleSizeH(3),
    right: -scaleSizeW(8),
    height: scaleSizeH(14),
    minWidth: scaleSizeW(14),
    paddingHorizontal: scaleSizeW(4),
    borderRadius: scaleSizeW(7),
    backgroundColor: '#EF4444',
    alignItems: 'center',
    justifyContent: 'center',
  },
  entryBadgeText: {
    fontSize: setSpText(10),
    fontWeight: '500',
    color: '#FFFFFF',
  },
  stickyNick: {
    backgroundColor: '#FFFFFF',
    overflow: 'hidden',
  },
  stickyNickInner: {
    height: STICKY_NICK_H,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: scaleSizeW(16),
  },
  /** 吸顶栏左组：昵称 + 徽标紧跟（徽标不被图标组挤到右侧） */
  stickyNameGroup: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: scaleSizeW(12),
  },
  stickyName: {
    fontSize: setSpText(17),
    fontWeight: '500',
    color: '#000000',
    flexShrink: 1,
  },
  stickyIcons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(20),
  },
  tabCard: {
    backgroundColor: '#fff',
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
    gap: scaleSizeW(5),
    paddingVertical: scaleSizeH(12),
  },
  tabIconWrap: {
    justifyContent: 'center',
  },
  tabIconActive: {
    position: 'absolute',
    top: 0,
    left: 0,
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
