import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Image,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { FlashList, type FlashListRef } from '@shopify/flash-list';
import AppImage from '@/components/AppImage';

import { useNavigation, useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import Svg, { Path } from 'react-native-svg';
import SafeView from '@/components/SafeView';
import EmptyState from '@/components/EmptyState';
import ListFooter from '@/components/ListFooter';
import PermissionButton from '@/components/PermissionButton';
import WaterfallCard, { type WaterfallItem } from '@/components/WaterfallCard';
import { CompanyVBadge, UserIdentityBadges, badgeUserFromVo, type BadgeUser } from '@/components/badge/UserBadge';
import { NavBackButton } from '@/components/NavHeader';
import { API } from '@/api';
import { isLongFormBbs } from '@/utils/bbsContent';
import { useAndroidBackClose } from '@/utils/modalBack';
import { formatLcNo, userSearchKeyword } from '@/utils/lcNo';
import { setFollow } from '@/store/follow';
import { useBbsInteractionStore } from '@/store/bbsInteraction';
import { useUserStore } from '@/store/user';
import { scaleSizeH, scaleSizeW, setSpText } from '@/utils/screenUtils';
import { storageUtils } from '@/utils/storage';
import { goUserHome } from '@/route/navigationRef';
import type { RootStackParamList } from '@/route/map';
import { SearchEyeIcon, SearchLocationIcon } from './searchIcons';
import RegionFilterPanel from './RegionFilterPanel';
import TreeFilterPanel, { useFilterTrees, type TreeFilterResult } from './TreeFilterPanel';

const BLUE = '#2962D4';
const TEXT_SUB = '#6C6C6C';
const HISTORY_KEY = 'square_search_history';
const HISTORY_LIMIT = 10;
const HOT_WORDS = ['设备集成', '工业连接器', '智能制造', '数控机床'];
const PAGE_SIZE = 10;
/** 用户搜索每页 20 条 */
const USER_PAGE_SIZE = 20;
/** 相关动态横滑卡片：宽 194、图片高 237，卡片高度随内容自适应（保证每张卡 图→标题→头像→底 视觉留白均为10px） */
const BBS_STRIP_WIDTH = scaleSizeW(194);
const BBS_STRIP_IMG_H = scaleSizeH(237);
// 2行标题卡的最大总高（仅用于末端「查看全部」提示垂直居中）：paddingTop 6 + 2行标题 42 + marginTop 19/3 + 头像行 19 + paddingBottom 10
const BBS_STRIP_CARD_H = BBS_STRIP_IMG_H + scaleSizeH(6) + scaleSizeH(42) + scaleSizeW(19) / 3 + scaleSizeW(19) + scaleSizeH(10);
/** 横滑条卡片间距（bbsRow gap；自然末端偏移计算需同步） */
const BBS_ROW_GAP = scaleSizeW(10);
/** 横滑条末端「继续划查看全部动态」交互：提示宽 56，拖过自然末端 40 松手即跳动态分类 */
const BBS_END_HINT_W = scaleSizeW(56);
const BBS_END_TRIGGER = scaleSizeW(40);

type PanelState = { type: 'region' } | { type: 'tree'; tab: number } | null;

type SearchType = 'all' | 'company' | 'bbs' | 'user';

const CATEGORY_TYPE: Record<string, SearchType> = {
  综合: 'all',
  企业: 'company',
  动态: 'bbs',
  用户: 'user',
};

interface CompanyItem {
  id: string;
  logo: string;
  name: string;
  verified: boolean;
  honors: string[];
  tags: string[];
  /** authTypeList 含 LOCATION：显示「企核·实地核查」渐变标 */
  hasLocationAuth: boolean;
  browse: number;
  des: string;
  address: string;
  km: number | null;
  keUserId?: number;
  /** 企业来源：AUTH_SUCCESS=已认证（高级版）；bs_company_info_collect/AUTH_NONE=未录入；wq_company=普通版 */
  cpSource?: string;
}

interface UserItem {
  id: string;
  avatar: string;
  name: string;
  lcNo: string;
  official: boolean;
  fansCount: number;
  isFollow: boolean;
  /** 昵称后身份标识（V标+企业Logo） */
  badgeUser?: BadgeUser;
}

function ChevronDown({ up, color = '#6C6C6C' }: { up?: boolean; color?: string }) {
  return (
    <Svg
      width={scaleSizeW(10)}
      height={scaleSizeW(6)}
      viewBox="0 0 10 6"
      style={up ? styles.chevronUp : undefined}
    >
      <Path d="M1 1L5 5L9 1" stroke={color} strokeWidth={1.2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function CloseIcon({ color = '#999999', size = 10 }: { color?: string; size?: number }) {
  return (
    <Svg width={scaleSizeW(size)} height={scaleSizeW(size)} viewBox="0 0 10 10">
      <Path d="M1 1L9 9M9 1L1 9" stroke={color} strokeWidth={1.2} strokeLinecap="round" />
    </Svg>
  );
}

/** 筛选下拉三角（figma 搜索结果：6×6 实心圆角三角，面板展开时翻转朝上） */
function TriangleDown({ up, color = TEXT_SUB }: { up?: boolean; color?: string }) {
  return (
    <Svg
      width={scaleSizeW(6)}
      height={scaleSizeW(6)}
      viewBox="0 0 6 6"
      style={up ? styles.chevronUp : undefined}
    >
      <Path
        d="M5.85889 1.93306L3.30244 4.72856C3.22627 4.81528 3.11612 4.86509 3.0001 4.86509C2.88467 4.86509 2.77451 4.81528 2.69776 4.72856L0.141311 1.93306C0.0165067 1.80122 -0.0221652 1.60903 0.0428739 1.43911C0.107913 1.26919 0.263186 1.15083 0.444241 1.13501H5.55479C5.73643 1.15024 5.89287 1.26802 5.95733 1.43853C6.02237 1.60903 5.98369 1.80005 5.85889 1.93306Z"
        fill={color}
      />
    </Svg>
  );
}

function FilterIcon({ color }: { color: string }) {
  return (
    <Svg width={scaleSizeW(14)} height={scaleSizeW(14)} viewBox="0 0 14 14" fill="none">
      <Path
        d="M1.75 2.625H12.25L8.75 6.70833V11.0833L5.25 12.25V6.70833L1.75 2.625Z"
        stroke={color}
        strokeWidth={1.2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function EyeIcon() {
  return <SearchEyeIcon size={11} />;
}

function LocationIcon() {
  return <SearchLocationIcon size={14} />;
}

function ossVideoSnapshot(videoUrl: string): string {
  if (!videoUrl) return '';
  return `${videoUrl}?x-oss-process=video/snapshot,t_0,f_jpg,w_388,h_640,m_fast`;
}

/** 后端返回可能是数组或 PageInfo（{list, pages}），统一取出；综合模式企业分页信息在 data.pageInfo */
function pickList(data: any, key: string): { list: any[]; pages: number } {
  const v = data?.[key];
  if (Array.isArray(v?.list)) return { list: v.list, pages: v.pages ?? 1 };
  if (Array.isArray(v)) {
    const pages = key === 'cpList' ? data?.pageInfo?.pages ?? 1 : 1;
    return { list: v, pages };
  }
  if (Array.isArray(data?.list)) return { list: data.list, pages: data.pages ?? 1 };
  return { list: [], pages: 1 };
}

function mapCompany(c: any): CompanyItem {
  let honors: string[] = [];
  try {
    const h = JSON.parse(c.cpHonor || '{}');
    honors = (h.records ?? []).map((r: any) => r?.honorName).filter(Boolean);
  } catch {}
  const authTypeList: string[] = Array.isArray(c.authTypeList)
    ? c.authTypeList.map((o: any) => o?.authTypeCode).filter(Boolean)
    : [];
  return {
    id: String(c.cpId ?? Math.random()),
    logo: c.cpLogo || '',
    name: c.cpName || '',
    verified: c.cpSource === 'AUTH_SUCCESS',
    honors,
    tags: String(c.propertyTags || '').split(',').map(s => s.trim()).filter(Boolean),
    hasLocationAuth: authTypeList.includes('LOCATION'),
    browse: Number(c.cpBrowse ?? 0),
    des: String(c.cpDesTxt || c.cpDes || '').replace(/<[^>]*>/g, ''),
    address: c.cpAddress || '',
    km: typeof c.km === 'number' ? c.km : null,
    keUserId: c.keUserId,
    cpSource: c.cpSource,
  };
}

function mapUser(u: any): UserItem {
  return {
    id: String(u.userId ?? u.id ?? Math.random()),
    avatar: u.avatar || '',
    name: u.nickname || u.username || '',
    lcNo: formatLcNo(u.lcNo),
    official: Number(u.userType) === 1,
    fansCount: Number(u.fansCount ?? 0),
    isFollow: Number(u.currentUserIsFollow ?? u.isFollow ?? 0) === 1,
    badgeUser: badgeUserFromVo(u),
  };
}

function mapBbs(bbs: any): WaterfallItem {
  const media = bbs.mediaLinkList?.[0]?.media;
  const isVideo = media?.fileType === 'video';
  const useLongCover = isLongFormBbs(bbs) && !!bbs.coverUrl;
  const imageUrl = useLongCover
    ? bbs.coverUrl
    : isVideo
      ? (bbs.posterUrl || bbs.poster || bbs.coverUrl || ossVideoSnapshot(media?.mdUrl || ''))
      : (media?.mdUrl || bbs.posterUrl || bbs.poster || bbs.coverUrl || '');
  // 独立封面没有宽高信息，不使用正文首图的尺寸。
  const w = !useLongCover && media?.width ? parseInt(media.width, 10) : 194;
  const h = !useLongCover && media?.height ? parseInt(media.height, 10) : 237;
  return {
    id: String(bbs.bbsId ?? bbs.id ?? Math.random()),
    imageUrl,
    imageHeight: Math.min(Math.round((194 * h) / w), 320),
    title: bbs.title || (bbs.content || '').replace(/<[^>]*>/g, '').slice(0, 50),
    avatarUrl: bbs.avatar || bbs.userInfoVo?.avatar || '',
    userName: bbs.nickname || bbs.username || bbs.userInfoVo?.nickname || bbs.userInfoVo?.username || '',
    badgeUser: badgeUserFromVo(bbs.userInfoVo ?? bbs),
    likeCount: bbs.countLike || 0,
    isLiked: Number(bbs.userIsZan) === 1,
    hasVideo: isVideo,
    raw: bbs,
  };
}

function CompanySeparator() {
  return <View style={styles.cpDivider} />;
}

function UserSeparator() {
  return <View style={styles.userGap} />;
}

export default function SearchPage() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<RootStackParamList, 'search'>>();
  const token = useUserStore(s => s.token);
  const [keyword, setKeyword] = useState('');
  // 是否已执行搜索：搜索前筛选置灰、展示历史/热门；搜索后展示结果区与筛选下拉
  const [searched, setSearched] = useState(false);
  const [filterVisible, setFilterVisible] = useState(false);
  const [history, setHistory] = useState<string[]>(
    () => storageUtils.getObject<string[]>(HISTORY_KEY) ?? [],
  );
  const [editing, setEditing] = useState(false);
  const [panel, setPanel] = useState<PanelState>(null);
  const closePanel = useCallback(() => setPanel(null), []);
  // 安卓返回键优先关闭搜索筛选下拉面板，不退出搜索页
  useAndroidBackClose(panel !== null, closePanel);
  const [regionLabel, setRegionLabel] = useState('地区');
  const [regionNames, setRegionNames] = useState<string[]>([]);
  const [regionCodes, setRegionCodes] = useState<string[]>([]);
  const [treeValue, setTreeValue] = useState<TreeFilterResult>({});
  const [filterRowH, setFilterRowH] = useState(0);

  const searchType: SearchType = CATEGORY_TYPE[treeValue.category ?? '综合'] ?? 'all';
  // 行业/荣誉筛选数据：页面挂载即预取（对齐小程序 mounted 加载时机，模块级缓存）
  const filterTrees = useFilterTrees();
  const [companies, setCompanies] = useState<CompanyItem[]>([]);
  const [bbsItems, setBbsItems] = useState<WaterfallItem[]>([]);
  const [users, setUsers] = useState<UserItem[]>([]);
  const [pageInfo, setPageInfo] = useState({ page: 0, pages: 1 });
  const [loadingPage, setLoadingPage] = useState<number | null>(null);
  const [loaded, setLoaded] = useState(false);
  const loading = loadingPage !== null;
  // 第一页重载使用顶部刷新动画，后续分页只使用底部加载动画。
  const refreshing = loadingPage === 1 && loaded;
  const loadingMore = loadingPage !== null && loadingPage > 1;
  const keywordRef = useRef('');
  const loadingRef = useRef(false);
  /** 第一页请求序号：重搜/切筛选后旧请求的迟到响应直接丢弃，不覆盖新搜索结果 */
  const searchSeqRef = useRef(0);
  /** 结果纵向列表（综合/企业/动态/用户同一时刻只挂载其中一个） */
  const resultListRef = useRef<FlashListRef<any>>(null);
  /** 相关动态横滑条 */
  const bbsStripRef = useRef<ScrollView>(null);
  /** 拖过自然末端的距离（驱动末端提示的透明度/缩放；不走 setState 避免拖动中重渲染） */
  const stripOver = useRef(new Animated.Value(0)).current;

  const persistHistory = useCallback((list: string[]) => {
    setHistory(list);
    storageUtils.setObject(HISTORY_KEY, list);
  }, []);

  const runSearch = useCallback(
    async (pageNum: number) => {
      const kw = keywordRef.current;
      // 加载更多不并发；第一页重搜允许打断在途请求，以最新一次搜索为准
      if (!kw || (pageNum > 1 && loadingRef.current)) return;
      const seq = pageNum === 1 ? ++searchSeqRef.current : searchSeqRef.current;
      loadingRef.current = true;
      setLoadingPage(pageNum);
      try {
        const res = await API.square.search({
          keyword: searchType === 'user' ? userSearchKeyword(kw) : kw,
          searchType,
          industry: treeValue.industry,
          honors: treeValue.honor,
          cityStr: regionNames.length ? regionNames.join(',') : undefined,
          pageNum,
          pageSize: searchType === 'user' ? USER_PAGE_SIZE : PAGE_SIZE,
        });
        if (seq !== searchSeqRef.current) return;
        const d = res.data ?? {};
        const cpPick = pickList(d, 'cpList');
        const bbsPick = pickList(d, 'bbsList');
        const userPick = pickList(d, 'userList');
        setPageInfo({ page: pageNum, pages: Math.max(cpPick.pages, bbsPick.pages, userPick.pages, 1) });
        if (searchType === 'all' || searchType === 'company') {
          const list = cpPick.list.map(mapCompany);
          setCompanies(prev => (pageNum === 1 ? list : [...prev, ...list]));
        }
        if (searchType === 'all' || searchType === 'bbs') {
          const list = bbsPick.list.map(mapBbs);
          // 综合模式动态区只展示第一页（小程序同样仅首次拉 8 条），分类动态才追加分页
          setBbsItems(prev => (pageNum === 1 ? list : searchType === 'bbs' ? [...prev, ...list] : prev));
        }
        if (searchType === 'user') {
          const list = userPick.list.map(mapUser);
          setUsers(prev => {
            if (pageNum === 1) return list;
            // 完整万企号命中时，接口会在每一页置顶同一个用户。
            const seen = new Set(prev.map(user => user.id));
            return [...prev, ...list.filter(user => !seen.has(user.id))];
          });
        }
        setLoaded(true);
      } catch {
        if (seq === searchSeqRef.current) setLoaded(true);
      } finally {
        if (seq === searchSeqRef.current) {
          loadingRef.current = false;
          setLoadingPage(null);
        }
      }
    },
    [searchType, treeValue.industry, treeValue.honor, regionNames],
  );

  /** 搜索/筛选刷新第一页：结果列表滚动回顶部，相关动态横滑条回到最左起始位置 */
  const resetResultPosition = useCallback(() => {
    resultListRef.current?.scrollToOffset({ offset: 0, animated: false });
    bbsStripRef.current?.scrollTo({ x: 0, animated: false });
    stripOver.setValue(0);
  }, [stripOver]);

  // 已搜索状态下：首次搜索/分类/筛选变更自动重新搜索第一页，并刷新位置回到顶部
  useEffect(() => {
    if (!searched) return;
    resetResultPosition();
    runSearch(1);
  }, [searched, runSearch, resetResultPosition]);

  // 记录历史并执行搜索（与小程序一致：关键词去重后插到最新）
  const doSearch = useCallback(
    (word: string) => {
      const kw = word.trim();
      if (!kw) return;
      persistHistory([kw, ...history.filter(h => h !== kw)].slice(0, HISTORY_LIMIT));
      keywordRef.current = kw;
      setKeyword(kw);
      setFilterVisible(true);
      Keyboard.dismiss();
      // 立即把页面位置滚回顶部；首次搜索由 searched 置位触发 effect；再次搜索直接请求
      resetResultPosition();
      if (searched) runSearch(1);
      else setSearched(true);
    },
    [history, persistHistory, searched, runSearch, resetResultPosition],
  );

  // 外部带关键词进入（如动态详情点话题）：进页面直接按该关键词搜索一次
  const didInitSearchRef = useRef(false);
  useEffect(() => {
    if (didInitSearchRef.current) return;
    didInitSearchRef.current = true;
    const kw = route.params?.initialKeyword;
    if (kw) doSearch(kw);
  }, [doSearch, route.params]);

  const onLoadMore = useCallback(() => {
    if (!loading && loaded && pageInfo.page < pageInfo.pages) runSearch(pageInfo.page + 1);
  }, [loading, loaded, pageInfo, runSearch]);

  // 下拉刷新：重拉第一页（小程序 ScrollViews _reload 同样刷新动态区）
  const onRefresh = useCallback(() => {
    runSearch(1);
  }, [runSearch]);

  const removeHistory = useCallback(
    (word: string) => persistHistory(history.filter(h => h !== word)),
    [history, persistHistory],
  );

  const togglePanel = useCallback((next: PanelState) => {
    Keyboard.dismiss();
    setPanel(prev => (JSON.stringify(prev) === JSON.stringify(next) ? null : next));
  }, []);

  // 动态点赞：乐观更新，失败回滚（对齐广场首页）
  const onToggleBbsLike = useCallback((id: string) => {
    if (!token) {
      navigation.navigate('login');
      return;
    }
    let next = false;
    let likeCount = 0;
    setBbsItems(prev =>
      prev.map(item => {
        if (item.id !== id) return item;
        next = !item.isLiked;
        likeCount = item.likeCount + (next ? 1 : -1);
        return { ...item, isLiked: next, likeCount };
      }),
    );
    API.bbs
      .like({ bbsId: Number(id), status: next ? 1 : 0 })
      .then(() => useBbsInteractionStore.getState().setLike(id, { isLiked: next, likeCount }))
      .catch(() => {
        setBbsItems(prev =>
          prev.map(item => (item.id === id ? { ...item, isLiked: !next, likeCount: item.likeCount + (next ? -1 : 1) } : item)),
        );
      });
  }, [token, navigation]);

  // 用户关注/取关（对齐小程序 user.vue：/user/follow/operate 成功后本地切换）
  const onToggleFollowUser = useCallback((item: UserItem) => {
    const next = !item.isFollow;
    API.user
      .followOperate({ targetUserId: Number(item.id), isFollow: next ? 1 : 0 })
      .then(() => {
        setFollow(Number(item.id), next);
        setUsers(prev => prev.map(u => (u.id === item.id ? { ...u, isFollow: next } : u)));
      })
      .catch(() => {});
  }, []);

  /** 切到「动态」分类（继承当前关键词与筛选条件；「查看更多」与横滑末端继续划共用） */
  const goBbsCategory = useCallback(() => {
    setTreeValue(prev => ({ ...prev, category: '动态' }));
  }, []);

  /** 相关动态横滑条：滑到末端后继续划 → 越过阈值松手即交互式跳转到动态分类结果 */
  const stripJumpedRef = useRef(false);
  // 跳到动态分类后横滑区卸载；切回综合时重置，允许再次触发
  useEffect(() => {
    if (searchType === 'all') stripJumpedRef.current = false;
  }, [searchType]);

  /** 自然最大偏移：不含末端提示（提示平时藏在屏外，继续划才显露；内容不足一屏时 <=0 不启用触发） */
  const stripNaturalMax = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentSize, layoutMeasurement } = e.nativeEvent;
    return contentSize.width - layoutMeasurement.width - (BBS_END_HINT_W + BBS_ROW_GAP);
  }, []);

  const onStripScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const natural = stripNaturalMax(e);
      stripOver.setValue(natural > 0 ? Math.max(0, e.nativeEvent.contentOffset.x - natural) : 0);
    },
    [stripNaturalMax, stripOver],
  );

  const onStripDragEnd = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const natural = stripNaturalMax(e);
      if (natural <= 0) return;
      const over = e.nativeEvent.contentOffset.x - natural;
      if (over >= BBS_END_TRIGGER) {
        if (stripJumpedRef.current) return;
        stripJumpedRef.current = true;
        goBbsCategory();
        return;
      }
      // 未达触发阈值：静止松手直接弹回末端；带惯性滑行交给 onMomentumScrollEnd 收口
      if (over > 0 && Math.abs(e.nativeEvent.velocity?.x ?? 0) < 0.3) {
        bbsStripRef.current?.scrollTo({ x: natural, animated: true });
      }
    },
    [stripNaturalMax, goBbsCategory],
  );

  const onStripMomentumEnd = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (stripJumpedRef.current) return;
      const natural = stripNaturalMax(e);
      if (natural > 0 && e.nativeEvent.contentOffset.x > natural) {
        bbsStripRef.current?.scrollTo({ x: natural, animated: true });
      }
    },
    [stripNaturalMax],
  );

  const stripHintOpacity = stripOver.interpolate({
    inputRange: [0, BBS_END_TRIGGER],
    outputRange: [0.2, 1],
    extrapolate: 'clamp',
  });
  const stripHintScale = stripOver.interpolate({
    inputRange: [0, BBS_END_TRIGGER],
    outputRange: [0.85, 1],
    extrapolate: 'clamp',
  });

  const filterTabs: { key: string; label: string; active: boolean; onPress: () => void }[] = [
    {
      key: 'region',
      label: regionLabel,
      active: panel?.type === 'region',
      onPress: () => togglePanel({ type: 'region' }),
    },
    {
      key: 'industry',
      label: treeValue.industry ?? '行业',
      active: panel?.type === 'tree' && panel.tab === 0,
      onPress: () => togglePanel({ type: 'tree', tab: 0 }),
    },
    {
      key: 'honor',
      label: treeValue.honor ?? '荣誉',
      active: panel?.type === 'tree' && panel.tab === 1,
      onPress: () => togglePanel({ type: 'tree', tab: 1 }),
    },
    {
      key: 'category',
      label: treeValue.category ?? '综合',
      active: panel?.type === 'tree' && panel.tab === 2,
      onPress: () => togglePanel({ type: 'tree', tab: 2 }),
    },
  ];

  const renderTag = (word: string, onPress: () => void, closable = false) => (
    <TouchableOpacity key={word} activeOpacity={0.7} style={styles.tag} onPress={onPress}>
      <Text style={styles.tagText} numberOfLines={1}>
        {word}
      </Text>
      {closable && (
        <View style={styles.tagClose}>
          <CloseIcon />
        </View>
      )}
    </TouchableOpacity>
  );

  /** 综合结果：相关动态横滑区（查看更多 / 滑到末端继续划 → 切到动态分类） */
  const bbsSection =
    searchType === 'all' && bbsItems.length > 0 ? (
      <View style={styles.bbsSection}>
        <View style={styles.bbsSectionHead}>
          <Text style={styles.bbsSectionTitle}>“{keyword}”相关动态</Text>
          <TouchableOpacity
            activeOpacity={0.7}
            style={styles.moreBtn}
            onPress={goBbsCategory}
          >
            <Text style={styles.moreText}>查看更多</Text>
            <Text style={styles.moreChevron}>›</Text>
          </TouchableOpacity>
        </View>
        <ScrollView
          ref={bbsStripRef}
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.bbsRow}
          scrollEventThrottle={16}
          onScroll={onStripScroll}
          onScrollEndDrag={onStripDragEnd}
          onMomentumScrollEnd={onStripMomentumEnd}
        >
          {bbsItems.map(item => (
            <View key={item.id} style={styles.bbsCardWrap}>
              <WaterfallCard
                item={item}
                imageHeightPx={BBS_STRIP_IMG_H}
                onToggleLike={onToggleBbsLike}
                onPress={id => navigation.navigate('bbsDetail', { id })}
              />
            </View>
          ))}
          {/* 末端交互提示：继续划随拖动显露，松手超阈值跳动态分类；也可直接点按（内容不足一屏时的兜底入口） */}
          <Animated.View
            style={[
              styles.bbsEndHint,
              { opacity: stripHintOpacity, transform: [{ scale: stripHintScale }] },
            ]}
          >
            <TouchableOpacity activeOpacity={0.7} style={styles.bbsEndTouch} onPress={goBbsCategory}>
              <View style={styles.bbsEndCircle}>
                <View style={styles.chevronRight}>
                  <ChevronDown color={BLUE} />
                </View>
              </View>
              <Text style={styles.bbsEndText}>查看全部</Text>
            </TouchableOpacity>
          </Animated.View>
        </ScrollView>
      </View>
    ) : null;

  /** 综合模式混排（对齐小程序 company.vue）：前 2 个企业 → 相关动态区 → 剩余企业 */
  type MixedItem =
    | { kind: 'company'; key: string; item: CompanyItem }
    | { kind: 'bbs'; key: string };
  const mixedItems = useMemo<MixedItem[]>(() => {
    const rows: MixedItem[] = companies.map(item => ({ kind: 'company', key: `cp-${item.id}`, item }));
    if (searchType === 'all' && bbsItems.length > 0) {
      rows.splice(Math.min(2, rows.length), 0, { kind: 'bbs', key: 'bbs-section' });
    }
    return rows;
  }, [companies, bbsItems, searchType]);

  const renderMixedRow = ({ item, index }: { item: MixedItem; index: number }) => {
    if (item.kind === 'bbs') return bbsSection;
    // 分割线只在相邻企业之间（动态区前后不加，对齐小程序：仅动态区下方有边框）
    const next = mixedItems[index + 1];
    return (
      <View>
        {renderCompanyRow({ item: item.item })}
        {next?.kind === 'company' && <CompanySeparator />}
      </View>
    );
  };

  /** 企业搜索结果跳转：按企业来源区分高级版/普通版/未录入版本（对齐小程序 search/components/company.vue） */
  const onCompanyPress = useCallback(
    (item: CompanyItem) => {
      const source = item.cpSource || '';
      if (source === 'AUTH_SUCCESS') {
        navigation.navigate('companyAdvancedInfo', { id: item.id, userId: item.keUserId });
        return;
      }
      if (source === 'wq_company') {
        navigation.navigate('companyNormalInfo', { id: item.id, name: item.name });
        return;
      }
      navigation.navigate('unjoinedCompanyInfo', { id: item.id, source: 'collect' });
    },
    [navigation],
  );

  const renderCompanyRow = ({ item }: { item: CompanyItem }) => (
    <TouchableOpacity
      activeOpacity={0.8}
      style={styles.cpRow}
      onPress={() => onCompanyPress(item)}
    >
      {item.logo ? (
        <AppImage source={{ uri: item.logo }} style={styles.cpLogo} contentFit="cover" transition={150} />
      ) : (
        <View style={[styles.cpLogo, styles.logoPlaceholder]} />
      )}
      <View style={styles.cpBody}>
        <View style={styles.cpNameRow}>
          <Text style={styles.cpName} numberOfLines={1}>{item.name}</Text>
          {/* 企业名后 V 标：实地核查金V > 基础认证蓝V；未认证企业无标（取代原写死蓝标与「企核·实地核查」标签） */}
          {item.hasLocationAuth ? <CompanyVBadge gold /> : item.verified ? <CompanyVBadge /> : null}
          <View style={styles.cpBrowseRow}>
            <EyeIcon />
            <Text style={styles.cpBrowseText}>{item.browse}</Text>
          </View>
        </View>
        {(item.honors.length > 0 || item.tags.length > 0) && (
          <View style={styles.cpChipsRow}>
            {item.honors.map(h => (
              <View key={`h-${h}`} style={styles.cpChip}>
                <Text style={styles.cpChipText} numberOfLines={1}>{h}</Text>
              </View>
            ))}
            {item.tags.map(t => (
              <View key={`t-${t}`} style={styles.cpChip}>
                <Text style={styles.cpChipText} numberOfLines={1}>{t}</Text>
              </View>
            ))}
          </View>
        )}
        {!!item.des && <Text style={styles.cpDes} numberOfLines={2}>“{item.des}”</Text>}
        {(!!item.address || item.km != null) && (
          <View style={styles.cpAddrRow}>
            <LocationIcon />
            <Text style={styles.cpAddr} numberOfLines={1}>{item.address}</Text>
            {item.km != null && <Text style={styles.cpKm}>{item.km < 0 ? '未知' : `${item.km.toFixed(2)}km`}</Text>}
          </View>
        )}
      </View>
    </TouchableOpacity>
  );

  const renderUserRow = ({ item }: { item: UserItem }) => (
    <TouchableOpacity
      activeOpacity={0.8}
      style={styles.userRow}
      onPress={() => goUserHome(Number(item.id))}
    >
      {item.avatar ? (
        <AppImage source={{ uri: item.avatar }} style={styles.userAvatar} contentFit="cover" transition={150} />
      ) : (
        <View style={[styles.userAvatar, styles.logoPlaceholder]} />
      )}
      <View style={styles.userBody}>
        {/* 身份标识：「（官方账号）」文字后缀由 蓝V+Logo 取代 */}
        <View style={styles.userNameRow}>
          <Text style={styles.userName} numberOfLines={1}>
            {item.name}
          </Text>
          <UserIdentityBadges user={item.badgeUser} />
        </View>
        <Text style={styles.userMeta}>粉丝 {item.fansCount}</Text>
        {!!item.lcNo && <Text style={styles.userMeta} numberOfLines={1}>万企号：{item.lcNo}</Text>}
      </View>
      <PermissionButton
        activeOpacity={0.8}
        style={[styles.followBtn, item.isFollow && styles.followBtnDone]}
        onPress={() => onToggleFollowUser(item)}
      >
        <Text style={[styles.followBtnText, item.isFollow && styles.followBtnTextDone]}>
          {item.isFollow ? '已关注' : '关注'}
        </Text>
      </PermissionButton>
    </TouchableOpacity>
  );

  const emptyResult = loaded && !loading ? (
    searchType === 'all' && bbsItems.length > 0 ? (
      bbsSection
    ) : (
      <EmptyState variant="search" title="暂无搜索结果" style={styles.resultEmpty} />
    )
  ) : null;

  const renderResult = () => {
    if (!loaded && loading) {
      return <ActivityIndicator style={styles.loading} color={BLUE} />;
    }
    if (searchType === 'bbs') {
      return (
        <FlashList
          ref={resultListRef}
          data={bbsItems}
          keyExtractor={(item: WaterfallItem) => item.id}
          masonry
          numColumns={2}
          renderItem={({ item }: { item: WaterfallItem }) => (
            <WaterfallCard
              item={item}
              onToggleLike={onToggleBbsLike}
              onPress={id => navigation.navigate('bbsDetail', { id })}
            />
          )}
          showsVerticalScrollIndicator={false}
          style={styles.flex1}
          refreshing={refreshing}
          onRefresh={onRefresh}
          onEndReached={onLoadMore}
          onEndReachedThreshold={0.3}
          ListEmptyComponent={emptyResult}
          ListFooterComponent={
            <ListFooter fetching={loadingMore} isLastPage={pageInfo.page >= pageInfo.pages} listLength={bbsItems.length} />
          }
          contentContainerStyle={[
            styles.bbsListContent,
            // 空数据时不铺瀑布流灰底，直接露出页面白底（避免空态下方露出一截白色分界）
            bbsItems.length === 0 && styles.bbsListEmptyContent,
          ]}
        />
      );
    }
    if (searchType === 'user') {
      return (
        <FlashList
          ref={resultListRef}
          data={users}
          keyExtractor={(item: UserItem) => item.id}
          renderItem={renderUserRow}
          showsVerticalScrollIndicator={false}
          style={styles.flex1}
          refreshing={refreshing}
          onRefresh={onRefresh}
          contentContainerStyle={styles.listContent}
          ItemSeparatorComponent={UserSeparator}
          onEndReached={onLoadMore}
          onEndReachedThreshold={0.3}
          ListEmptyComponent={emptyResult}
          ListFooterComponent={
            <ListFooter fetching={loadingMore} isLastPage={pageInfo.page >= pageInfo.pages} listLength={users.length} />
          }
        />
      );
    }
    return (
      <FlashList
        ref={resultListRef}
        data={searchType === 'all' ? mixedItems : (companies as any[])}
        keyExtractor={(item: any) => item.key ?? item.id}
        renderItem={searchType === 'all' ? renderMixedRow : (renderCompanyRow as any)}
        showsVerticalScrollIndicator={false}
        style={styles.flex1}
        refreshing={refreshing}
        onRefresh={onRefresh}
        contentContainerStyle={styles.listContent}
        ItemSeparatorComponent={searchType === 'company' ? CompanySeparator : undefined}
        onEndReached={onLoadMore}
        onEndReachedThreshold={0.3}
        ListEmptyComponent={emptyResult}
        ListFooterComponent={
          <ListFooter fetching={loadingMore} isLastPage={pageInfo.page >= pageInfo.pages} listLength={companies.length} />
        }
      />
    );
  };

  return (
    <SafeView backgroundColor="#FFFFFF" disableTop={false}>
      <View style={styles.header}>
        <NavBackButton onPress={() => navigation.goBack()} />
        <View style={styles.searchBar}>
          <Image
            source={require('@/assets/tab-icons/search-icon.png')}
            style={styles.searchIcon}
            resizeMode="contain"
          />
          <TextInput
            style={styles.searchInput}
            placeholder="搜企业、机会、经验"
            placeholderTextColor="#999999"
            value={keyword}
            onChangeText={setKeyword}
            returnKeyType="search"
            onSubmitEditing={() => doSearch(keyword)}
          />
          {keyword.length > 0 && (
            <TouchableOpacity
              activeOpacity={0.7}
              hitSlop={6}
              style={styles.clearBtn}
              onPress={() => setKeyword('')}
            >
              <CloseIcon color="#999999" size={8} />
            </TouchableOpacity>
          )}
          <TouchableOpacity activeOpacity={0.7} style={styles.searchBtn} onPress={() => doSearch(keyword)}>
            <Text style={styles.searchBtnText}>搜索</Text>
          </TouchableOpacity>
        </View>
        <TouchableOpacity
          activeOpacity={0.7}
          disabled={!searched}
          style={[styles.filterBtn, !searched && styles.filterBtnDisabled]}
          onPress={() => {
            Keyboard.dismiss();
            setFilterVisible(true);
            setPanel(prev => (prev?.type === 'tree' && prev.tab === 0 ? null : { type: 'tree', tab: 0 }));
          }}
        >
          <FilterIcon color={searched ? '#000000' : '#999999'} />
          <Text style={[styles.filterBtnText, !searched && styles.filterBtnTextDisabled]}>筛选</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.body}>
        {searched && filterVisible && (
          <View
            style={styles.filterRow}
            onLayout={e => setFilterRowH(e.nativeEvent.layout.height)}
          >
            {filterTabs.map(t => (
              <TouchableOpacity
                key={t.key}
                activeOpacity={0.7}
                style={styles.filterTab}
                onPress={t.onPress}
              >
                <Text style={[styles.filterText, t.active && styles.filterTextActive]} numberOfLines={1}>
                  {t.label}
                </Text>
                <TriangleDown up={t.active} />
              </TouchableOpacity>
            ))}
          </View>
        )}

        {searched ? (
          <View style={styles.flex1}>{renderResult()}</View>
        ) : (
          <ScrollView style={styles.flex1} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            {history.length > 0 && (
              <View style={styles.section}>
                <View style={styles.sectionHeader}>
                  <Text style={styles.sectionTitle}>历史记录</Text>
                  {!editing ? (
                    <TouchableOpacity activeOpacity={0.7} hitSlop={6} onPress={() => setEditing(true)}>
                      <Text style={styles.sectionActionText}>编辑</Text>
                    </TouchableOpacity>
                  ) : (
                    <View style={styles.sectionActions}>
                      <TouchableOpacity
                        activeOpacity={0.7}
                        hitSlop={6}
                        onPress={() => {
                          persistHistory([]);
                          setEditing(false);
                        }}
                      >
                        <Text style={styles.sectionActionText}>全部删除</Text>
                      </TouchableOpacity>
                      <Text style={styles.sectionActionText}>  |  </Text>
                      <TouchableOpacity activeOpacity={0.7} hitSlop={6} onPress={() => setEditing(false)}>
                        <Text style={styles.sectionDoneText}>完成</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
                <View style={styles.tagWrap}>
                  {history.map(w =>
                    renderTag(w, () => (editing ? removeHistory(w) : doSearch(w)), editing),
                  )}
                </View>
              </View>
            )}

            <View style={styles.section}>
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>热门搜索</Text>
              </View>
              <View style={styles.tagWrap}>{HOT_WORDS.map(w => renderTag(w, () => doSearch(w)))}</View>
            </View>
          </ScrollView>
        )}

        {panel && (
          <View style={[styles.panelOverlay, { top: filterRowH }]}>
            <Pressable style={styles.panelBackdrop} onPress={() => setPanel(null)} />
            {panel.type === 'region' ? (
              <RegionFilterPanel
                onClose={() => setPanel(null)}
                selectedCodes={regionCodes}
                onConfirm={(_label, names, codes) => {
                  // 回显对齐小程序：地区(选中数量)，未选恢复默认
                  setRegionLabel(names.length > 0 ? `地区(${names.length})` : '地区');
                  setRegionNames(names);
                  setRegionCodes(codes);
                }}
              />
            ) : (
              <TreeFilterPanel
                initialTab={panel.tab}
                value={treeValue}
                industryData={filterTrees.industry}
                honorData={filterTrees.honor}
                onClose={() => setPanel(null)}
                onConfirm={setTreeValue}
              />
            )}
          </View>
        )}
      </View>
    </SafeView>
  );
}

const styles = StyleSheet.create({
  flex1: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: scaleSizeW(16),
    paddingVertical: scaleSizeH(6),
    gap: scaleSizeW(10),
  },
  searchBar: {
    flex: 1,
    // 不写死高度：系统字体放大时（如 iPhone 12 开了大字体）搜索框随文字撑高，避免文字贴边/裁切
    minHeight: scaleSizeH(44),
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F5F5F5',
    borderRadius: scaleSizeW(90),
    paddingLeft: scaleSizeW(14),
    paddingRight: scaleSizeW(6),
  },
  searchIcon: {
    width: scaleSizeW(16),
    height: scaleSizeW(16),
  },
  searchInput: {
    flex: 1,
    marginLeft: scaleSizeW(7),
    padding: 0,
    fontSize: setSpText(14),
    color: '#000000',
  },
  clearBtn: {
    // figma 搜索结果：20×20 圆形浅灰底 + 8×8 × 图标
    width: scaleSizeW(20),
    height: scaleSizeW(20),
    borderRadius: scaleSizeW(10),
    backgroundColor: '#E9EBF1',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: scaleSizeW(12),
  },
  searchBtn: {
    paddingHorizontal: scaleSizeW(13),
    paddingVertical: scaleSizeH(6),
    backgroundColor: BLUE,
    borderRadius: scaleSizeW(90),
  },
  searchBtnText: {
    fontSize: setSpText(14),
    fontWeight: '500',
    color: '#FFFFFF',
  },
  filterBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(3),
  },
  filterBtnDisabled: {
    opacity: 0.8,
  },
  filterBtnText: {
    fontSize: setSpText(14),
    color: '#000000',
  },
  filterBtnTextDisabled: {
    color: '#999999',
  },
  resultEmpty: {
    marginTop: scaleSizeH(120),
  },
  loading: {
    marginTop: scaleSizeH(80),
  },
  body: {
    flex: 1,
  },
  filterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(20),
    paddingHorizontal: scaleSizeW(16),
    paddingVertical: scaleSizeH(12),
    backgroundColor: 'rgba(255,255,255,0.8)',
    borderBottomWidth: 1,
    borderBottomColor: '#EEEEEE',
  },
  filterTab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(3),
    maxWidth: scaleSizeW(120),
  },
  filterText: {
    fontSize: setSpText(13),
    color: TEXT_SUB,
  },
  filterTextActive: {
    color: '#000000',
  },
  chevronUp: {
    transform: [{ rotate: '180deg' }],
  },
  section: {
    marginTop: scaleSizeH(14),
    paddingHorizontal: scaleSizeW(16),
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitle: {
    fontSize: setSpText(14),
    fontWeight: '500',
    color: '#000000',
  },
  sectionActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  sectionActionText: {
    fontSize: setSpText(12),
    color: TEXT_SUB,
  },
  sectionDoneText: {
    fontSize: setSpText(12),
    color: '#000000',
  },
  tagWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: scaleSizeW(10),
    marginTop: scaleSizeH(12),
  },
  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(5),
    backgroundColor: '#F5F5F5',
    borderRadius: scaleSizeW(90),
    paddingHorizontal: scaleSizeW(12),
    paddingVertical: scaleSizeH(6),
    maxWidth: scaleSizeW(180),
  },
  tagText: {
    fontSize: setSpText(12),
    color: TEXT_SUB,
  },
  tagClose: {
    width: scaleSizeW(12),
    height: scaleSizeW(12),
    alignItems: 'center',
    justifyContent: 'center',
  },
  panelOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
  panelBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.25)',
  },
  listContent: {
    paddingTop: scaleSizeH(14),
    paddingBottom: scaleSizeH(30),
  },
  bbsListContent: {
    paddingHorizontal: scaleSizeW(5),
    paddingTop: scaleSizeH(5),
    paddingBottom: scaleSizeH(30),
    backgroundColor: '#F5F5F5',
  },
  bbsListEmptyContent: {
    backgroundColor: 'transparent',
  },
  cpRow: {
    flexDirection: 'row',
    paddingHorizontal: scaleSizeW(16),
    paddingVertical: scaleSizeH(12),
    gap: scaleSizeW(12),
  },
  cpLogo: {
    width: scaleSizeW(48),
    height: scaleSizeW(48),
    borderRadius: scaleSizeW(24),
    borderWidth: 1,
    borderColor: '#D9D9D9',
  },
  logoPlaceholder: {
    backgroundColor: '#F5F5F5',
  },
  cpBody: {
    flex: 1,
    gap: scaleSizeH(6),
  },
  cpNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(3),
  },
  cpName: {
    fontSize: setSpText(15),
    color: '#000000',
    flexShrink: 1,
  },
  cpBrowseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(2),
    marginLeft: 'auto',
  },
  cpBrowseText: {
    fontSize: setSpText(10),
    color: '#999999',
  },
  cpChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: scaleSizeW(5),
  },
  cpChip: {
    backgroundColor: '#F2F6FF',
    borderRadius: scaleSizeW(5),
    paddingHorizontal: scaleSizeW(5),
    paddingVertical: scaleSizeH(2),
  },
  cpChipText: {
    fontSize: setSpText(10),
    lineHeight: setSpText(14),
    color: BLUE,
  },
  cpDes: {
    fontSize: setSpText(12),
    lineHeight: setSpText(16),
    color: TEXT_SUB,
  },
  cpAddrRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(6),
  },
  cpAddr: {
    flex: 1,
    fontSize: setSpText(12),
    lineHeight: setSpText(16),
    color: '#999999',
  },
  cpKm: {
    fontSize: setSpText(10),
    color: '#999999',
  },
  cpDivider: {
    height: 1,
    backgroundColor: '#EBEBEB',
    marginLeft: scaleSizeW(76),
  },
  bbsSection: {
    backgroundColor: '#F6F7FB',
    marginTop: scaleSizeH(10),
    paddingTop: scaleSizeH(14),
    paddingBottom: scaleSizeH(14),
  },
  bbsSectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: scaleSizeW(16),
  },
  bbsSectionTitle: {
    fontSize: setSpText(15),
    fontWeight: '600',
    color: '#000000',
  },
  moreBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(3),
  },
  moreText: {
    fontSize: setSpText(12),
    color: TEXT_SUB,
  },
  moreChevron: {
    fontSize: setSpText(12),
    color: '#999999',
  },
  bbsRow: {
    paddingHorizontal: scaleSizeW(14),
    paddingTop: scaleSizeH(12),
    gap: BBS_ROW_GAP,
  },
  bbsCardWrap: {
    width: BBS_STRIP_WIDTH,
  },
  /** 横滑条末端「继续划查看全部」提示：与卡片同高垂直居中，平时藏在屏外 */
  bbsEndHint: {
    width: BBS_END_HINT_W,
    height: BBS_STRIP_CARD_H,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bbsEndTouch: {
    alignItems: 'center',
    gap: scaleSizeH(8),
  },
  bbsEndCircle: {
    width: scaleSizeW(40),
    height: scaleSizeW(40),
    borderRadius: scaleSizeW(20),
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOpacity: 0.1,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  chevronRight: {
    transform: [{ rotate: '-90deg' }],
  },
  bbsEndText: {
    fontSize: setSpText(11),
    color: TEXT_SUB,
  },
  userRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: scaleSizeW(16),
    gap: scaleSizeW(12),
  },
  userGap: {
    height: scaleSizeH(20),
  },
  userAvatar: {
    width: scaleSizeW(48),
    height: scaleSizeW(48),
    borderRadius: scaleSizeW(24),
    borderWidth: 1,
    borderColor: '#D9D9D9',
  },
  userBody: {
    flex: 1,
    gap: scaleSizeH(5),
  },
  userNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  userName: {
    fontSize: setSpText(15),
    color: '#000000',
    flexShrink: 1,
  },
  userMeta: {
    fontSize: setSpText(13),
    lineHeight: setSpText(19),
    color: TEXT_SUB,
  },
  followBtn: {
    minWidth: scaleSizeW(64),
    // 不写死高度：系统字体放大时按钮随文字撑高
    minHeight: scaleSizeH(28),
    borderRadius: scaleSizeW(90),
    borderWidth: 1,
    borderColor: BLUE,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: scaleSizeW(12),
  },
  followBtnDone: {
    borderColor: '#EDECEC',
  },
  followBtnText: {
    fontSize: setSpText(12),
    // 不写死 lineHeight：等于字号的行高在系统字体放大时会裁切文字
    color: BLUE,
  },
  followBtnTextDone: {
    color: '#000000',
  },
});
