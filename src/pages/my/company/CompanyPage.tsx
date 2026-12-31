import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  PanResponder,
  Platform,
  RefreshControl,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
  type NativeSyntheticEvent,
  type TextLayoutEventData,
} from 'react-native';
import AppImage from '@/components/AppImage';
import Svg, { Path } from 'react-native-svg';
import Reanimated, {
  Extrapolation,
  interpolate,
  runOnJS,
  useAnimatedReaction,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { useFocusEffect, useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import SafeView from '@/components/SafeView';
import { API } from '@/api';
import { storageUtils } from '@/utils/storage';
import { scaleSizeH, scaleSizeW, setSpText } from '@/utils/screenUtils';
import type { RootStackParamList } from '@/route/map';
import type { TabHandle } from '../tabs/common';
import { BackArrowIcon, ChatBubbleIcon } from '../myIcons';
import { type BottomSheetModal } from '@gorhom/bottom-sheet';
import { CompanyVBadge } from '@/components/badge/UserBadge';
import { CertCompanySheet } from '@/components/badge/CertSheets';
import CompanyPostList from './CompanyPostList';
import CompanyGallery from './CompanyGallery';
import { mediaThumb, openNavigation } from '@/pages/company/website/common';
import { ChevronDownIcon, ShareIcon } from '@/pages/company/website/icons';
import ShareSheet, { type ShareSheetHandle } from '@/components/ShareSheet';

const STICKY_NICK_H = 46;
/** 简介默认最大行数：超过 2 行才显示「展开/收起」 */
const INTRO_MAX_LINES = 2;
/** 收起态第二行末尾内联后缀（省略号保留正文色，「展开/收起」用主题蓝突出可点击；右侧另预留小箭头宽度） */
const INTRO_SUFFIX = '... 展开';
const INTRO_CHEVRON_SIZE = scaleSizeW(10);
const INTRO_CHEVRON_RESERVE = scaleSizeW(14);

type TabKey = 'post' | 'gallery';
const TAB_KEYS: TabKey[] = ['post', 'gallery'];
const TABS: { key: TabKey; label: string }[] = [
  { key: 'post', label: '最新动态' },
  { key: 'gallery', label: '可信档案' },
];

/** 各页统一的滚动句柄（ScrollView ref 与瀑布流 handle 都适配成 scrollTo({y})） */
interface PageScrollRef {
  scrollTo: (opts: { y: number; animated?: boolean }) => void;
}

/** 地址定位小图标（figma 企业主页 2330:5993） */
function LocationIcon() {
  return (
    <Svg width={scaleSizeW(8)} height={scaleSizeW(10)} viewBox="0 0 8 10" fill="none">
      <Path
        d="M4 0C1.79 0 0 1.79 0 4c0 3 4 6 4 6s4-3 4-6c0-2.21-1.79-4-4-4zm0 5.5A1.5 1.5 0 1 1 4 2.5a1.5 1.5 0 0 1 0 3z"
        fill="#999999"
      />
    </Svg>
  );
}

/** 单个 tab 页的滚动上下文（对齐官网 WebsiteFree：各页自滚动，当前页驱动共享头部，各页偏移记到 JS 镜像） */
interface PageScrollCtx {
  index: number;
  tabKey: TabKey;
  activeIndexSV: SharedValue<number>;
  scrollY: SharedValue<number>;
  onScrollJS: (key: TabKey, y: number) => void;
  onContentSize: (key: TabKey, height: number) => void;
}

function usePageScrollHandler(ctx: PageScrollCtx) {
  const { index, tabKey, activeIndexSV, scrollY, onScrollJS } = ctx;
  return useAnimatedScrollHandler({
    onScroll: (e) => {
      if (activeIndexSV.value === index) scrollY.value = e.contentOffset.y;
      runOnJS(onScrollJS)(tabKey, e.contentOffset.y);
    },
  });
}

/** 最新动态 tab 页：瀑布流自滚动（内部分页），滚动监听接入头部联动 */
function PostScrollPage({
  ctx,
  width,
  padTop,
  minHeight,
  registerRef,
  handleRef,
  cpId,
  active,
  refreshing,
  onRefresh,
}: {
  ctx: PageScrollCtx;
  width: number;
  padTop: number;
  minHeight: number;
  registerRef: (key: TabKey, ref: PageScrollRef | null) => void;
  /** 数据句柄（下拉刷新时调 onRefresh） */
  handleRef: React.MutableRefObject<TabHandle | null>;
  cpId: number | string;
  active: boolean;
  refreshing: boolean;
  onRefresh: () => void;
}) {
  const handler = usePageScrollHandler(ctx);
  return (
    <View style={{ width }}>
      <CompanyPostList
        ref={(h: TabHandle | null) => {
          handleRef.current = h;
          registerRef(ctx.tabKey, h ? { scrollTo: (opts) => h.scrollTo?.(opts.y) } : null);
        }}
        cpId={cpId}
        active={active}
        selfScroll
        contentPadTop={padTop + scaleSizeH(10)}
        contentMinHeight={minHeight}
        onScroll={handler}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      />
    </View>
  );
}

/** 可信档案 tab 页：内层自滚动，paddingTop 让出头部+tab 栏，minHeight 保证短内容也能滚到吸顶点 */
function GalleryScrollPage({
  ctx,
  width,
  padTop,
  minHeight,
  registerRef,
  main,
  groups,
  groupsLoaded,
  refreshing,
  onRefresh,
}: {
  ctx: PageScrollCtx;
  width: number;
  padTop: number;
  minHeight: number;
  registerRef: (key: TabKey, ref: PageScrollRef | null) => void;
  main: any;
  groups: any[];
  groupsLoaded: boolean;
  refreshing: boolean;
  onRefresh: () => void;
}) {
  const handler = usePageScrollHandler(ctx);
  return (
    <Reanimated.ScrollView
      ref={(r: any) => registerRef(ctx.tabKey, r)}
      style={{ width }}
      contentContainerStyle={{ paddingTop: padTop, paddingBottom: scaleSizeH(20), minHeight }}
      onScroll={handler}
      onContentSizeChange={(_w, h) => ctx.onContentSize(ctx.tabKey, h)}
      scrollEventThrottle={16}
      showsVerticalScrollIndicator={false}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
    >
      {/* 白底内容体：flexGrow 撑满 minHeight，空档案缺省图时下方不露灰底 */}
      <View style={styles.galleryPageBody}>
        <CompanyGallery main={main} groups={groups} groupsLoaded={groupsLoaded} />
      </View>
    </Reanimated.ScrollView>
  );
}

/** 企业简介（内联展开/收起）：默认最多 2 行；超过 2 行在第二行末尾内联「... 展开 ⌄」，展开后末尾显示「收起 ⌃」 */
const IntroExpandable = React.memo(function IntroExpandableInner({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false);
  const [boxWidth, setBoxWidth] = useState(0);
  /** 全文未限行时的总行数（0 = 尚未测出） */
  const [fullLines, setFullLines] = useState(0);
  /** 收起态截断长度的二分查找区间；null 表示查找结束 */
  const [cutRange, setCutRange] = useState<{ low: number; high: number; best: number } | null>(null);
  /** 收起态正文保留的字符数（null = 测量中，先按 numberOfLines=2 原生截断展示，高度稳定为 2 行） */
  const [cut, setCut] = useState<number | null>(null);
  /** 可见 Text 末行布局（相对 Text 左上角），用于在行尾文字后放置小箭头（Svg 不能直接嵌进 Text） */
  const [tail, setTail] = useState<{ x: number; y: number; w: number; h: number } | null>(null);

  const needsToggle = fullLines > INTRO_MAX_LINES;
  const showToggle = needsToggle && (expanded || cut !== null);

  const onFullMeasureLayout = (e: NativeSyntheticEvent<TextLayoutEventData>) => {
    const lines = e.nativeEvent.lines;
    const n = lines.length;
    setFullLines(n);
    if (n <= INTRO_MAX_LINES) {
      setCut(text.length);
      return;
    }
    // 用前两行实际排下的总字数收窄二分上界（末尾还要放「... 展开」，必然比前两行原文短）
    const twoLineChars = lines
      .slice(0, INTRO_MAX_LINES)
      .reduce((sum, l) => sum + l.text.length, 0);
    const high = Math.max(0, Math.min(text.length - 1, twoLineChars));
    setCutRange({ low: 0, high, best: 0 });
  };

  const onCutMeasureLayout = (e: NativeSyntheticEvent<TextLayoutEventData>) => {
    if (!cutRange || boxWidth <= 0) return;
    const lines = e.nativeEvent.lines;
    const last = lines[lines.length - 1];
    const fits =
      lines.length <= INTRO_MAX_LINES &&
      !!last &&
      last.x + last.width + INTRO_CHEVRON_RESERVE <= boxWidth;
    const mid = Math.floor((cutRange.low + cutRange.high) / 2);
    const next = fits
      ? { low: mid + 1, high: cutRange.high, best: mid }
      : { low: cutRange.low, high: mid - 1, best: cutRange.best };
    if (next.low > next.high) {
      setCutRange(null);
      setCut(next.best);
    } else {
      setCutRange(next);
    }
  };

  const onVisibleLayout = (e: NativeSyntheticEvent<TextLayoutEventData>) => {
    if (!showToggle) return;
    const lines = e.nativeEvent.lines;
    const last = lines[lines.length - 1];
    if (!last) return;
    setTail(prev =>
      prev && prev.x === last.x && prev.y === last.y && prev.w === last.width && prev.h === last.height
        ? prev
        : { x: last.x, y: last.y, w: last.width, h: last.height },
    );
  };

  const toggle = () => {
    setTail(null);
    setExpanded(v => !v);
  };

  // 隐藏测量文本内容：先测全文行数，再二分测「slice(0, mid) + 后缀」能否放进 2 行并给小箭头留位
  let measureContent: string | null = null;
  if (boxWidth > 0 && cut === null) {
    if (fullLines === 0) measureContent = text;
    else if (cutRange) {
      measureContent =
        text.slice(0, Math.floor((cutRange.low + cutRange.high) / 2)) + INTRO_SUFFIX;
    }
  }

  return (
    <View
      style={styles.introWrap}
      onLayout={e => {
        const w = e.nativeEvent.layout.width;
        setBoxWidth(prev => (prev === w ? prev : w));
      }}
    >
      {cut === null ? (
        <Text style={styles.intro} numberOfLines={INTRO_MAX_LINES}>
          {text}
        </Text>
      ) : (
        <Text
          style={styles.intro}
          suppressHighlighting
          onPress={showToggle ? toggle : undefined}
          onTextLayout={onVisibleLayout}
        >
          {expanded || !needsToggle ? text : text.slice(0, cut)}
          {showToggle &&
            (expanded ? (
              <>
                {' '}
                <Text style={styles.introToggleText}>收起</Text>
              </>
            ) : (
              <>
                {'... '}
                <Text style={styles.introToggleText}>展开</Text>
              </>
            ))}
        </Text>
      )}
      {showToggle && tail && (
        <View
          pointerEvents="none"
          style={[
            styles.introChevron,
            {
              left: tail.x + tail.w + scaleSizeW(2),
              top: tail.y + (tail.h - INTRO_CHEVRON_SIZE) / 2,
            },
          ]}
        >
          <View style={expanded && styles.introChevronUp}>
            <ChevronDownIcon size={10} color="#2962D4" />
          </View>
        </View>
      )}
      {measureContent != null && (
        <Text
          pointerEvents="none"
          style={[styles.intro, styles.introMeasureText]}
          onTextLayout={fullLines === 0 ? onFullMeasureLayout : onCutMeasureLayout}
        >
          {measureContent}
        </Text>
      )}
    </View>
  );
});

/** 企业主页（figma 2330:5857 / 企业主页2 1205:4838；架构对齐企业官网 WebsiteFree：
 *  各 tab 内容独立滚动并记住位置；头部+tab 栏为悬浮层，随当前 tab 滚动 1:1 平移吸顶；
 *  切 tab 时若已吸顶，目标页补滚到吸顶点（头部状态共享、不跳变）） */
export default function CompanyPage() {
  const route = useRoute<RouteProp<RootStackParamList, 'companyPage'>>();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const cpId = route.params.id;
  const routeUserId = route.params.userId;

  const [data, setData] = useState<any>(null);
  const [groups, setGroups] = useState<any[]>([]);
  const [groupsLoaded, setGroupsLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  // ---- 吸顶/滑动交互状态（对齐官网 WebsiteFree，动画全程 UI 线程） ----
  const [pageIndex, setPageIndex] = useState(0);
  const [headerH, setHeaderH] = useState(0);
  const [contentH, setContentH] = useState(0);
  const [tabBarH, setTabBarH] = useState(0);
  const [tabLayouts, setTabLayouts] = useState<{ x: number; w: number }[]>([]);
  const scrollY = useSharedValue(0);
  const headerPull = useSharedValue(0);
  const stickyYSV = useSharedValue(0);
  const activeIndexSV = useSharedValue(0);
  const scrollX = useRef(new Animated.Value(0)).current;
  /** JS 镜像：文字颜色插值等 JS 侧动画用（scrollX 是 native driver，仅供 transform + listener） */
  const scrollXJS = useRef(new Animated.Value(0)).current;
  const swiperRef = useRef<any>(null);
  const [barDark, setBarDark] = useState(false);
  const barDarkRef = useRef(false);
  const pageIndexRef = useRef(pageIndex);
  pageIndexRef.current = pageIndex;
  const activeIndexRef = useRef(0);
  const pageRefs = useRef<Record<TabKey, PageScrollRef | null>>({ post: null, gallery: null });
  /** 各 tab 滚动位置记忆（JS 镜像） */
  const pageYsRef = useRef<Record<TabKey, number>>({ post: 0, gallery: 0 });
  /** 各 tab 内容尺寸对应的最大滚动偏移（切 tab 补滚时夹紧） */
  const pageMaxYRef = useRef<Partial<Record<TabKey, number>>>({});
  const viewportHRef = useRef(0);
  const postHandleRef = useRef<TabHandle | null>(null);
  /** 横滑预调整记录：已预调整过的目标 index（-1 表示无） */
  const preparedRef = useRef(-1);
  const dragStartY = useRef(0);

  const bannerH = scaleSizeW(302);
  /** 吸顶名称栏总高（状态栏占位 + 46 名称行） */
  const nickTotal = insets.top + STICKY_NICK_H;
  /** 吸顶偏移量：头部滚出到 tab 栏钉在名称栏下方时的滚动距离（对齐官网 stickyY） */
  const stickyY = Math.max(headerH - nickTotal, 0);
  /** 内层页顶部留白 = 头部 + tab 栏；minHeight 保证短内容也能滚到吸顶点 */
  const padTop = headerH + tabBarH;
  const pageMinHeight = contentH > 0 ? contentH + stickyY : 0;

  useEffect(() => {
    stickyYSV.value = stickyY;
  }, [stickyY, stickyYSV]);

  // 状态栏：封面上白色图标，吸顶后恢复黑色（对齐 UserHome）
  useFocusEffect(
    useCallback(() => {
      barDarkRef.current = false;
      setBarDark(false);
      StatusBar.setBarStyle('light-content');
      return () => StatusBar.setBarStyle('dark-content');
    }, []),
  );

  const fetchBasicInfo = useCallback(() => {
    return API.company
      .infoBasic({ cpId })
      .then((res) => {
        if (res.code === '200' && res.data) setData(res.data);
      })
      .catch(() => {});
  }, [cpId]);

  const fetchGallery = useCallback(() => {
    // 可信档案图片分组随主页一并请求，切 tab 不再等待
    return API.company
      .gallery({ cpId })
      .then((res) => {
        if (res.code === '200') setGroups(res.data?.groups || []);
      })
      .catch(() => {})
      .finally(() => setGroupsLoaded(true));
  }, [cpId]);

  useEffect(() => {
    fetchBasicInfo();
    fetchGallery();
  }, [fetchBasicInfo, fetchGallery]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    const tasks: Promise<unknown>[] = [fetchBasicInfo(), fetchGallery()];
    const p = postHandleRef.current?.onRefresh();
    if (p) tasks.push(p);
    Promise.all(tasks).finally(() => setRefreshing(false));
  }, [fetchBasicInfo, fetchGallery]);

  // ---- 各 tab 滚动位置记忆与内容尺寸（对齐官网 onScrollJS/onPageContentSize） ----
  const onScrollJS = useCallback((key: TabKey, y: number) => {
    pageYsRef.current[key] = y;
  }, []);
  const onContentSize = useCallback((key: TabKey, h: number) => {
    pageMaxYRef.current[key] = Math.max(h - (viewportHRef.current || 0), 0);
  }, []);
  const registerRef = useCallback((key: TabKey, ref: PageScrollRef | null) => {
    pageRefs.current[key] = ref;
  }, []);

  /** 切 tab 时目标页补滚（夹紧到内容可滚动上限） */
  const scrollPageTo = useCallback(
    (key: TabKey, y: number) => {
      const ref = pageRefs.current[key];
      if (!ref) return;
      const maxY = pageMaxYRef.current[key];
      ref.scrollTo({ y: maxY == null ? y : Math.min(y, maxY), animated: false });
    },
    [],
  );

  /**
   * 目标页应滚到的位置：头部位置完全共享（h = min(当前y, 吸顶点)，当前在顶部时目标页也在顶部），
   * 各 tab 内容只记忆「吸顶之后多滚的部分」（extra = max(记忆y − 吸顶点, 0)）
   */
  const resolveTargetY = useCallback(
    (savedY: number, curY: number) => {
      const h = Math.min(Math.max(curY, 0), stickyY);
      const extra = Math.max(savedY - stickyY, 0);
      return h + extra;
    },
    [stickyY],
  );

  /** 切 tab：按共享头部语义调整目标页滚动位置；头部随目标位置平滑过渡（瞬时赋值会像「跳到吸顶」） */
  const switchTab = useCallback(
    (key: TabKey, index: number) => {
      const oldY = pageYsRef.current[TAB_KEYS[activeIndexRef.current]] || 0;
      const saved = pageYsRef.current[key] || 0;
      const y = resolveTargetY(saved, oldY);
      if (Math.abs(y - saved) > 0.5) {
        pageYsRef.current[key] = y;
        scrollPageTo(key, y);
      }
      activeIndexSV.value = index;
      activeIndexRef.current = index;
      scrollY.value = Math.abs(y - oldY) > 0.5 ? withTiming(y, { duration: 180 }) : y;
      setPageIndex(index);
    },
    [resolveTargetY, scrollPageTo, activeIndexSV, scrollY],
  );

  /** 横滑一开始就预先把目标页调整到共享位置，避免新页滑入时露出头部留白再跳上去 */
  useEffect(() => {
    const id = scrollX.addListener(({ value }) => {
      scrollXJS.setValue(value);
      const cur = activeIndexRef.current;
      const dx = value - cur * windowWidth;
      // 文字选中态过半翻转（纯视觉）
      const i = Math.round(value / windowWidth);
      if (i >= 0 && i < TAB_KEYS.length && i !== pageIndexRef.current) {
        setPageIndex(i);
      }
      if (Math.abs(dx) < 1) {
        preparedRef.current = -1;
        return;
      }
      const target = cur + (dx > 0 ? 1 : -1);
      if (target < 0 || target >= TAB_KEYS.length || preparedRef.current === target) return;
      preparedRef.current = target;
      const curY = pageYsRef.current[TAB_KEYS[cur]] || 0;
      const tKey = TAB_KEYS[target];
      const saved = pageYsRef.current[tKey] || 0;
      const y = resolveTargetY(saved, curY);
      if (Math.abs(y - saved) > 0.5) {
        pageYsRef.current[tKey] = y;
        scrollPageTo(tKey, y);
      }
    });
    return () => scrollX.removeListener(id);
  }, [scrollX, scrollXJS, windowWidth, resolveTargetY, scrollPageTo]);

  /** 横滑结束：落到整页后切换 tab（对齐官网 onSwipeEnd；取消时目标页停留在共享位置，无需回退） */
  const onSwipeEnd = useCallback(
    (e: { nativeEvent: { contentOffset: { x: number } } }) => {
      const i = Math.round(e.nativeEvent.contentOffset.x / windowWidth);
      const key = TAB_KEYS[i];
      if (key && i !== activeIndexRef.current) switchTab(key, i);
    },
    [switchTab, windowWidth],
  );

  /** 点 tab：pager 滚动到目标页 + 切换 */
  const onTabPress = useCallback(
    (i: number) => {
      swiperRef.current?.scrollToOffset({ offset: i * windowWidth, animated: true });
      switchTab(TAB_KEYS[i], i);
    },
    [switchTab, windowWidth],
  );

  /** 吸顶状态切换：状态栏图标 + 返回按钮配色（UI 线程监听当前 tab 的 scrollY） */
  const onStickyChange = useCallback((dark: boolean) => {
    setBarDark(dark);
    StatusBar.setBarStyle(dark ? 'dark-content' : 'light-content');
  }, []);
  useAnimatedReaction(
    () => stickyYSV.value > 0 && scrollY.value >= stickyYSV.value,
    (dark) => {
      if (dark !== barDarkRef.current) {
        barDarkRef.current = dark;
        runOnJS(onStickyChange)(dark);
      }
    },
    [onStickyChange],
  );

  // iOS 的 scrollTo 在页顶会被截到 0，超出部分只做视觉回弹，不写入各 tab 的滚动位置。
  const releaseHeaderPull = () => {
    if (Platform.OS === 'ios') {
      headerPull.value = withSpring(0, { stiffness: 260, damping: 30, overshootClamping: true });
    }
  };
  const pullStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: headerPull.value }],
  }));

  /** 头部悬浮层手势：纵向拖动转发给当前 tab 页滚动（带动头部收起）；横向留给 banner 轮播/pager */
  const headerPan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dy) > 5 && Math.abs(g.dy) > Math.abs(g.dx),
      onPanResponderGrant: () => {
        dragStartY.current = Math.max(pageYsRef.current[TAB_KEYS[activeIndexRef.current]], 0);
      },
      onPanResponderMove: (_e, g) => {
        const ref = pageRefs.current[TAB_KEYS[activeIndexRef.current]];
        const y = dragStartY.current - g.dy;
        if (Platform.OS === 'ios') {
          const distance = Math.max(-y, 0) * 0.55;
          headerPull.value = bannerH * distance / (bannerH + distance);
        }
        ref?.scrollTo({ y: Math.max(y, 0), animated: false });
      },
      onPanResponderRelease: releaseHeaderPull,
      onPanResponderTerminate: releaseHeaderPull,
    }),
  ).current;

  // banner 下拉回弹拉伸（原生驱动之外用 Reanimated 共享值）
  const bannerStretch = useAnimatedStyle(() => {
    const stretch = Math.min(Math.max(-scrollY.value, 0) + headerPull.value, bannerH);
    return { transform: [{ translateY: -stretch / 2 }, { scale: 1 + stretch / bannerH }] };
  });

  /** 头部+tab 栏悬浮层：随当前 tab 滚动 1:1 平移，吸顶后 tab 栏钉在名称栏下方（对齐官网 collapseStyle） */
  const headerFloatStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -Math.min(scrollY.value, Math.max(stickyYSV.value, 0)) }],
  }));
  /** 吸顶名称栏：到达吸顶点瞬间从顶部滑入（1px 阈值，对齐官网 nickStyle） */
  const nickOverlayStyle = useAnimatedStyle(() => {
    const sy = Math.max(stickyYSV.value, 1);
    return {
      transform: [
        {
          translateY: interpolate(scrollY.value, [sy - 1, sy], [-nickTotal, 0], Extrapolation.CLAMP),
        },
      ],
    };
  });

  const position = Animated.divide(scrollX, windowWidth);
  const indicatorTranslate =
    tabLayouts.length === TAB_KEYS.length
      ? position.interpolate({
          inputRange: TAB_KEYS.map((_, i) => i),
          outputRange: tabLayouts.map((l) => l.x + (l.w - scaleSizeW(24)) / 2),
          extrapolate: 'clamp',
        })
      : 0;

  // ---- 业务数据派生 ----
  // 视频条目 mdUrl 是 .mp4 播放地址，直接喂 AppImage 在 iOS 上显示不出来；用 mediaThumb 取视频截帧封面（图片原图直出）
  const medias: string[] = (data?.mediaLinkList || [])
    .map((o: any) => mediaThumb(o))
    .filter(Boolean);
  const tags: string[] = (data?.propertyTags || '').split(',').filter(Boolean);
  /** 企业认证类型 code 列表（与小程序/官网页同口径） */
  const auths: string[] = (data?.authTypeList || []).map((o: any) => o?.authTypeCode);
  /** 金V判定：已通过实地核查（authTypeList 含 LOCATION）；「认证企业」弹窗 */
  const locationVerified = auths.includes('LOCATION');
  const certSheetRef = useRef<BottomSheetModal>(null);
  const shareSheetRef = useRef<ShareSheetHandle>(null);

  /** 分享链接：小程序卡片直达小程序企业主页（companyHome），朋友圈/复制链接走 Universal Link（未装 App 落 H5 引导） */
  const shareUserId =
    routeUserId !== undefined && routeUserId !== null && String(routeUserId) !== ''
      ? routeUserId
      : data?.userId;
  const shareParamsQuery = [
    `id=${encodeURIComponent(String(cpId ?? ''))}`,
    ...(shareUserId !== undefined && shareUserId !== null && String(shareUserId) !== ''
      ? [`userId=${encodeURIComponent(String(shareUserId))}`]
      : []),
  ].join('&');
  const shareUrl = `https://cp.cqwqjl.com/companyPage?${shareParamsQuery}`;
  const shareMiniProgramPath = `pages/home/companyHome/companyHome?${shareParamsQuery}`;
  const browseCount = data?.countBrowse ?? data?.viewCount ?? 0;
  const intro = (data?.desTxt || (data?.des || '').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim()) ?? '';
  const shareDescription =
    intro.length > 60 ? `${intro.slice(0, 60)}…` : intro || '邀您查看企业主页';

  /** 发私信目标：优先路由参数 userId（来源列表已知企业联系人），否则取企业详情接口返回的企业主账号 */
  const targetUserId = Number(routeUserId ?? data?.userId) || 0;
  const onSendMessage = () => {
    if (!storageUtils.getString('token')) {
      navigation.navigate('login');
      return;
    }
    if (!targetUserId) return;
    navigation.navigate('messageDetail', { userId: targetUserId, name: data?.name, avatar: data?.avatar });
  };

  const [bannerPage, setBannerPage] = useState(0);

  const renderPage = useCallback(
    ({ item, index }: { item: TabKey; index: number }) => {
      const ctx: PageScrollCtx = {
        index,
        tabKey: item,
        activeIndexSV,
        scrollY,
        onScrollJS,
        onContentSize,
      };
      if (item === 'post') {
        return (
          <PostScrollPage
            ctx={ctx}
            width={windowWidth}
            padTop={padTop}
            minHeight={pageMinHeight}
            registerRef={registerRef}
            handleRef={postHandleRef}
            cpId={cpId}
            active={pageIndex === 0}
            refreshing={refreshing}
            onRefresh={onRefresh}
          />
        );
      }
      return (
        <GalleryScrollPage
          ctx={ctx}
          width={windowWidth}
          padTop={padTop}
          minHeight={pageMinHeight}
          registerRef={registerRef}
          main={data}
          groups={groups}
          groupsLoaded={groupsLoaded}
          refreshing={refreshing}
          onRefresh={onRefresh}
        />
      );
    },
    [
      activeIndexSV,
      scrollY,
      onScrollJS,
      onContentSize,
      windowWidth,
      padTop,
      pageMinHeight,
      registerRef,
      cpId,
      pageIndex,
      refreshing,
      onRefresh,
      data,
      groups,
      groupsLoaded,
    ],
  );

  return (
    <SafeView backgroundColor="#F6F7FB">
      <Reanimated.View
        style={[styles.flex1, pullStyle]}
        onLayout={(e) => {
          viewportHRef.current = e.nativeEvent.layout.height;
          setContentH(e.nativeEvent.layout.height);
        }}
      >
        {/* tab 内容：左右滑动切换（横向 FlatList pager，对齐官网），各页内层自滚动 */}
        <Animated.FlatList
          ref={swiperRef}
          style={styles.flex1}
          horizontal
          pagingEnabled
          bounces={false}
          overScrollMode="never"
          showsHorizontalScrollIndicator={false}
          data={TAB_KEYS}
          keyExtractor={(t: TabKey) => t}
          getItemLayout={(_data, i) => ({ length: windowWidth, offset: windowWidth * i, index: i })}
          onScroll={Animated.event([{ nativeEvent: { contentOffset: { x: scrollX } } }], { useNativeDriver: true })}
          onMomentumScrollEnd={onSwipeEnd}
          scrollEventThrottle={16}
          renderItem={renderPage}
        />

        {/* 头部 + tab 栏悬浮层：随当前 tab 滚动 1:1 平移，吸顶后 tab 栏钉住（对齐官网 headerOverlay） */}
        <Reanimated.View style={[styles.headerFloat, headerFloatStyle]} pointerEvents="box-none">
          <View onLayout={(e) => setHeaderH(e.nativeEvent.layout.height)} {...headerPan.panHandlers}>
            {/* 顶部 banner 轮播（mediaLinkList）；下拉回弹时向上拉伸 */}
            <View style={{ height: bannerH }}>
              <Reanimated.View style={[StyleSheet.absoluteFill, bannerStretch]}>
                {medias.length > 0 ? (
                  <Animated.ScrollView
                    horizontal
                    pagingEnabled
                    showsHorizontalScrollIndicator={false}
                    onMomentumScrollEnd={(e) =>
                      setBannerPage(Math.round(e.nativeEvent.contentOffset.x / windowWidth))
                    }
                  >
                    {medias.map((url, ix) => (
                      <AppImage
                        key={ix}
                        source={{ uri: url }}
                        recyclingKey={url}
                        style={{ width: windowWidth, height: bannerH }}
                        contentFit="cover"
                        transition={150}
                        cachePolicy="memory-disk"
                      />
                    ))}
                  </Animated.ScrollView>
                ) : (
                  <View style={[styles.swiperEmpty, { width: windowWidth, height: bannerH }]} />
                )}
              </Reanimated.View>
              {medias.length > 1 && (
                <View style={styles.dots} pointerEvents="none">
                  {medias.map((_, ix) => (
                    <View key={ix} style={[styles.dot, ix === bannerPage && styles.dotActive]} />
                  ))}
                </View>
              )}
            </View>

            {/* 白色企业信息面板（上叠 banner） */}
            <View style={styles.panel}>
              <View style={styles.logoRow}>
                {data?.avatar ? (
                  <AppImage
                    source={{ uri: data.avatar }}
                    recyclingKey={data.avatar}
                    style={styles.logo}
                    contentFit="cover"
                    transition={150}
                  />
                ) : (
                  <View style={[styles.logo, styles.logoEmpty]} />
                )}
                <View style={styles.nameCol}>
                  {/* 企业名后 V 标（金=实地核查/蓝=基础认证），点击弹「认证企业」（金=高级实地认证/蓝=基础认证） */}
                  <TouchableOpacity
                    style={styles.nameRow}
                    activeOpacity={0.7}
                    onPress={() => certSheetRef.current?.present()}
                    accessibilityRole="button"
                    accessibilityLabel="查看企业认证信息"
                  >
                    <Text style={styles.name} numberOfLines={1}>
                      {data?.name || ''}
                    </Text>
                    <CompanyVBadge gold={locationVerified} size={16} />
                  </TouchableOpacity>
                </View>
              </View>
              {!!intro && <IntroExpandable key={intro} text={intro} />}
              {tags.length > 0 && (
                <View style={styles.tagsRow}>
                  {tags.map((t) => (
                    <View key={t} style={styles.tagChip}>
                      <Text style={styles.tagChipText}>{t}</Text>
                    </View>
                  ))}
                </View>
              )}
              <View style={styles.metaRow}>
                {!!data?.address && (
                  <TouchableOpacity
                    activeOpacity={0.7}
                    style={styles.metaChip}
                    onPress={() => openNavigation(data)}
                  >
                    <LocationIcon />
                    <Text style={styles.metaChipText} numberOfLines={1}>
                      {data.address}
                    </Text>
                  </TouchableOpacity>
                )}
                <View style={styles.metaChip}>
                  <Text style={styles.metaChipText}>
                    浏览 <Text style={styles.metaChipNum}>{Number(browseCount).toLocaleString()}</Text>
                  </Text>
                </View>
              </View>
              <View style={styles.btnRow}>
                <TouchableOpacity
                  activeOpacity={0.8}
                  style={styles.siteBtn}
                  onPress={() => navigation.navigate('companyWebsite', { id: cpId })}
                >
                  <Text style={styles.siteBtnText}>企业官网</Text>
                </TouchableOpacity>
                <TouchableOpacity activeOpacity={0.8} style={styles.chatBtn} onPress={onSendMessage}>
                  <ChatBubbleIcon size={18} color="#000000" />
                  <Text style={styles.chatBtnText}>发私信</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>

          {/* tab 栏：白卡 + 指示器 + 底部分隔线（悬浮层一部分，随头部一起平移） */}
          <Animated.View
            style={styles.tabCard}
            onLayout={(e) => setTabBarH(e.nativeEvent.layout.height)}
            {...headerPan.panHandlers}
          >
            <View style={styles.tabBar}>
              {TABS.map((t, i) => {
                const textColor = scrollXJS.interpolate({
                  inputRange: [i - 1, i, i + 1],
                  outputRange: ['#6C6C6C', '#000000', '#6C6C6C'],
                  extrapolate: 'clamp',
                });
                return (
                  <TouchableOpacity
                    key={t.key}
                    activeOpacity={0.7}
                    style={styles.tabItem}
                    onLayout={(e) => {
                      const { x, width } = e.nativeEvent.layout;
                      setTabLayouts((prev) => {
                        if (prev[i] && prev[i].x === x && prev[i].w === width) return prev;
                        const next = [...prev];
                        next[i] = { x, w: width };
                        return next;
                      });
                    }}
                    onPress={() => onTabPress(i)}
                  >
                    <Animated.Text
                      style={[styles.tabText, { color: textColor }, pageIndex === i && styles.tabTextActive]}
                    >
                      {t.label}
                    </Animated.Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            {tabLayouts.length === TAB_KEYS.length && (
              <Animated.View style={[styles.tabIndicator, { transform: [{ translateX: indicatorTranslate }] }]} />
            )}
            <View style={styles.tabsDivider} />
          </Animated.View>
        </Reanimated.View>
      </Reanimated.View>

      {/* 吸顶名称栏独立于下拉位移，避免隐藏的白底被拖入屏幕。 */}
      <Reanimated.View style={[styles.nickOverlay, nickOverlayStyle]} pointerEvents="none">
        <View style={{ height: insets.top }} />
        <View style={styles.stickyNickInner}>
          <Text style={styles.stickyName} numberOfLines={1}>
            {data?.name || ''}
          </Text>
        </View>
      </Reanimated.View>

      {/* 返回和分享按钮固定在屏幕顶部，不跟随页面下拉。 */}
      <View pointerEvents="box-none" style={[styles.navOverlay, { paddingTop: insets.top }]}>
        <View style={styles.navOverlayRow} pointerEvents="box-none">
          <TouchableOpacity
            activeOpacity={0.7}
            hitSlop={8}
            style={[styles.backCircle, barDark && styles.backCircleOnSticky]}
            onPress={() => navigation.goBack()}
          >
            <BackArrowIcon size={20} color={barDark ? '#000000' : '#1A1A1A'} />
          </TouchableOpacity>
          <TouchableOpacity
            activeOpacity={0.7}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="分享企业主页"
            style={[styles.backCircle, barDark && styles.backCircleOnSticky]}
            onPress={() => shareSheetRef.current?.present()}
          >
            <ShareIcon size={18} color="#1A1A1A" />
          </TouchableOpacity>
        </View>
      </View>
      {/* 「认证企业」弹窗：金V=高级实地认证（时间=实地认证通过时间）/ 蓝V=基础认证（时间=企业认证通过 checkTime）；空则该行隐藏 */}
      <CertCompanySheet
        ref={certSheetRef}
        gold={locationVerified}
        since={locationVerified ? data?.locationAuthTime : data?.checkTime}
      />
      <ShareSheet
        ref={shareSheetRef}
        url={shareUrl}
        miniProgramPath={shareMiniProgramPath}
        title={data?.name || '企业主页'}
        description={shareDescription}
        coverUrl={data?.avatar}
      />
    </SafeView>
  );
}

const styles = StyleSheet.create({
  flex1: {
    flex: 1,
  },
  swiperEmpty: {
    backgroundColor: '#E5E5E5',
  },
  dots: {
    position: 'absolute',
    bottom: scaleSizeW(30),
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'center',
    gap: scaleSizeW(5),
  },
  dot: {
    width: scaleSizeW(4),
    height: scaleSizeW(4),
    borderRadius: scaleSizeW(2),
    backgroundColor: 'rgba(255,255,255,0.5)',
  },
  dotActive: {
    width: scaleSizeW(15),
    backgroundColor: '#FFFFFF',
  },
  panel: {
    marginTop: scaleSizeW(-20),
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: scaleSizeW(20),
    borderTopRightRadius: scaleSizeW(20),
    paddingHorizontal: scaleSizeW(16),
    paddingTop: scaleSizeW(20),
    paddingBottom: scaleSizeH(20),
  },
  logoRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  logo: {
    width: scaleSizeW(70),
    height: scaleSizeW(70),
    borderRadius: scaleSizeW(35),
    borderWidth: 2,
    borderColor: '#EEEEEE',
    backgroundColor: '#FFFFFF',
  },
  logoEmpty: {
    backgroundColor: '#F5F5F5',
  },
  nameCol: {
    flex: 1,
    marginLeft: scaleSizeW(10),
    gap: scaleSizeH(4),
    alignItems: 'flex-start',
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(6),
  },
  name: {
    fontSize: setSpText(20),
    fontWeight: '500',
    color: '#000000',
    flexShrink: 1,
  },
  introWrap: {
    marginTop: scaleSizeH(10),
  },
  intro: {
    fontSize: setSpText(14),
    lineHeight: setSpText(24),
    letterSpacing: -0.4,
    color: '#000000',
  },
  introToggleText: {
    color: '#2962D4',
  },
  introChevron: {
    position: 'absolute',
    width: INTRO_CHEVRON_SIZE,
    height: INTRO_CHEVRON_SIZE,
  },
  introChevronUp: {
    transform: [{ rotate: '180deg' }],
  },
  introMeasureText: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    opacity: 0,
  },
  tagsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: scaleSizeW(5),
    marginTop: scaleSizeH(10),
  },
  tagChip: {
    backgroundColor: '#F2F6FF',
    borderRadius: scaleSizeW(5),
    paddingHorizontal: scaleSizeW(5),
    height: scaleSizeH(20),
    justifyContent: 'center',
  },
  tagChipText: {
    fontSize: setSpText(12),
    lineHeight: setSpText(19),
    color: '#2962D4',
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(5),
    marginTop: scaleSizeH(10),
  },
  metaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(3),
    backgroundColor: '#F3F3F1',
    borderRadius: scaleSizeW(5),
    paddingHorizontal: scaleSizeW(5),
    height: scaleSizeH(20),
  },
  metaChipText: {
    fontSize: setSpText(12),
    lineHeight: setSpText(20),
    color: '#6C6C6C',
  },
  metaChipNum: {
    color: '#000000',
  },
  btnRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: scaleSizeH(20),
  },
  siteBtn: {
    width: scaleSizeW(180),
    height: scaleSizeH(40),
    borderRadius: scaleSizeW(5),
    backgroundColor: '#2962D4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  siteBtnText: {
    fontSize: setSpText(14),
    color: '#FFFFFF',
  },
  chatBtn: {
    width: scaleSizeW(180),
    height: scaleSizeH(40),
    borderRadius: scaleSizeW(5),
    backgroundColor: '#F3F3F1',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: scaleSizeW(5),
  },
  chatBtnText: {
    fontSize: setSpText(14),
    color: '#000000',
  },
  /** 头部+tab 栏悬浮层（对齐官网 headerOverlay） */
  headerFloat: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 5,
  },
  tabCard: {
    backgroundColor: '#FFFFFF',
    overflow: 'hidden',
  },
  tabBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(34),
    paddingHorizontal: scaleSizeW(16),
  },
  tabItem: {
    paddingVertical: scaleSizeH(12),
  },
  tabText: {
    fontSize: setSpText(15),
    color: '#6C6C6C',
  },
  tabTextActive: {
    fontWeight: '500',
    color: '#000000',
  },
  tabIndicator: {
    position: 'absolute',
    bottom: 1,
    left: 0,
    width: scaleSizeW(24),
    height: 2,
    borderRadius: 2,
    backgroundColor: '#2962D4',
  },
  tabsDivider: {
    height: 1,
    backgroundColor: '#EBEBEB',
  },
  /** 吸顶名称栏悬浮层（对齐官网 nickOverlay）：白底盖住状态栏区域 */
  nickOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    backgroundColor: '#FFFFFF',
    zIndex: 6,
  },
  /** 吸顶栏企业名称行（左右留白避开返回键） */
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
  navOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 7,
  },
  navOverlayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: scaleSizeW(16),
    paddingTop: scaleSizeH(8),
  },
  backCircle: {
    width: scaleSizeW(32),
    height: scaleSizeW(32),
    borderRadius: scaleSizeW(16),
    backgroundColor: 'rgba(255,255,255,0.9)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  backCircleOnSticky: {
    backgroundColor: 'transparent',
  },
  /** 可信档案页白底内容体：撑满 minHeight，空档案缺省图下方不露灰底 */
  galleryPageBody: {
    flexGrow: 1,
    backgroundColor: '#FFFFFF',
  },
});
