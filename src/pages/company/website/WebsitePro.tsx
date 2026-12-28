import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import AppImage from '@/components/AppImage';
import { GestureViewer } from 'react-native-gesture-image-viewer';
import { PreviewBadge, PreviewSaveButton } from '@/components/preview/ImagePreviewControls';
import Reanimated, {
  Extrapolation,
  interpolate,
  runOnJS,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Toast from 'react-native-toast-message';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { BottomSheetModal } from '@gorhom/bottom-sheet';
import { CompanyVBadge } from '@/components/badge/UserBadge';
import { CertCompanySheet } from '@/components/badge/CertSheets';
import SafeView from '@/components/SafeView';
import { scaleSizeH, scaleSizeW, setSpText } from '@/utils/screenUtils';
import type { RootStackParamList } from '@/route/map';
import CompanyPostList from '@/pages/my/company/CompanyPostList';
import ContactSheet from './ContactSheet';
import {
  AlbumItem,
  BackCircle,
  ContactPill,
  mediaUrl,
  ModuleHtml,
  NavPill,
  openNavigation,
  SectionLabel,
  SHOW_DYNAMICS_TAB,
  stripHtml,
  useCompanyMain,
  websiteCard,
  PRIMARY,
  isVideoMedia,
} from './common';
import { ChevronDownIcon } from './icons';

import WebsiteShare from './WebsiteShare';
import WebsiteGreenland from './WebsiteGreenland';



/** 升级版页面主题底色（全页统一：页面/头部/吸顶栏背景，改这里即可整体换肤） */
const PAGE_BG = '#F6F7FB';

interface WebsiteProProps {
  cpId: number | string;
  fromShare?: number | string;
}

/** 吸顶名称栏高度（对齐企业主页 UserHome/CompanyPage） */
const STICKY_NICK_H = 46;

interface PageScrollCtx {
  index: number;
  tabKey: string;
  activeIndexSV: SharedValue<number>;
  scrollY: SharedValue<number>;
  onScrollJS: (key: string, y: number) => void;
  /** 内容尺寸变化（用于计算该页可滚动上限，切换 tab 时夹紧目标偏移） */
  onContentSize: (key: string, height: number) => void;
}

/** 单个 tab 页的滚动监听：仅当前页驱动头部共享值；各页偏移记到 JS 镜像（切 tab 用） */
function usePageScrollHandler(ctx: PageScrollCtx) {
  const { index, tabKey, activeIndexSV, scrollY, onScrollJS } = ctx;
  return useAnimatedScrollHandler({
    onScroll: (e) => {
      if (activeIndexSV.value === index) scrollY.value = e.contentOffset.y;
      runOnJS(onScrollJS)(tabKey, e.contentOffset.y);
    },
  });
}

/** 富文本 tab 页：内层自滚动，paddingTop 让出头部+tab 栏，minHeight 保证短内容也能滚到吸顶点 */
function HtmlScrollPage({
  ctx,
  width,
  padTop,
  minHeight,
  registerRef,
  children,
}: {
  ctx: PageScrollCtx;
  width: number;
  padTop: number;
  minHeight: number;
  registerRef: (key: string, ref: any) => void;
  children: React.ReactNode;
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
    >
      {/* 白色内容体（figma 10 官网：tab 内容白卡），flexGrow 撑满 minHeight，头部区域露出页面灰底 */}
      <View style={styles.pageBody}>{children}</View>
    </Reanimated.ScrollView>
  );
}

/** 最新动态 tab 页：瀑布流自滚动（内部分页），滚动监听接入头部联动 */
function DynamicsScrollPage({
  ctx,
  width,
  padTop,
  minHeight,
  registerRef,
  cpId,
  active,
}: {
  ctx: PageScrollCtx;
  width: number;
  padTop: number;
  minHeight: number;
  registerRef: (key: string, ref: any) => void;
  cpId: number | string;
  active: boolean;
}) {
  const handler = usePageScrollHandler(ctx);
  const listRef = useRef<any>(null);
  return (
    <View style={[styles.pageBox, { width }]}>
      <CompanyPostList
        ref={(h) => {
          listRef.current = h;
          registerRef(ctx.tabKey, { scrollTo: (opts: { y: number }) => h?.scrollTo?.(opts.y) });
        }}
        cpId={cpId}
        active={active}
        selfScroll
        contentPadTop={padTop + scaleSizeH(10)}
        contentMinHeight={minHeight}
        onScroll={handler}
      />
    </View>
  );
}

interface MenuNode {
  id: number | string;
  menuName?: string;
  mdName?: string;
  menuType?: number;
  menuContent?: any;
  content?: any;
  children?: MenuNode[];
}

function hasChildren(node?: MenuNode | null): boolean {
  return !!node?.children?.length;
}

/** 一级 tab 是否为直接切内容的叶子 tab（对齐小程序 feeView.onNav 的 item.menuType === 1 分支） */
function isTopLeafTab(node?: MenuNode | null): boolean {
  if (!node) return true;
  return Number(node.menuType) === 1 || !hasChildren(node);
}

function nodeTitle(node?: MenuNode | null): string {
  if (!node) return '';
  return String(node.menuName || node.mdName || '');
}

/** 节点富文本内容（treeVOList 用 menuContent，moduleList 用 content；兼容字符串或 { content } 结构） */
function nodeHtml(node?: MenuNode | null): string {
  if (!node) return '';
  const c = node.menuContent ?? node.content;
  if (typeof c === 'string') return c;
  return c?.content || '';
}

/** 父菜单下默认展示的叶子：优先无子级的 menuType===1，避免命中「menuType=1 但带子级且内容为空」的脏数据导致正文空白 */
function findDefaultLeaf(top: MenuNode): MenuNode {
  if (isTopLeafTab(top)) return top;
  const pickLeaf = (nodes?: MenuNode[]): MenuNode | null => {
    if (!nodes?.length) return null;
    const direct = nodes.find((n) => Number(n.menuType) === 1 && !hasChildren(n));
    if (direct) return direct;
    for (const n of nodes) {
      if (hasChildren(n)) {
        const sub = pickLeaf(n.children);
        if (sub) return sub;
      }
    }
    return nodes.find((n) => !hasChildren(n)) || null;
  };
  return pickLeaf(top.children) || findFirstMenuType1(top.children) || top;
}

/** 对齐小程序 feeView.findFirstMenuType1：当前数组层优先找 menuType===1，找不到再逐节点向下递归 */
function findFirstMenuType1(tree?: MenuNode[] | null): MenuNode | null {
  if (!tree || !tree.length) return null;
  const level1 = tree.find((item) => Number(item.menuType) === 1);
  if (level1) return level1;
  for (const node of tree) {
    if (hasChildren(node)) {
      const childFound = findFirstMenuType1(node.children);
      if (childFound) return childFound;
    }
  }
  return null;
}

/** 在子树中查找目标节点的祖先链（含目标节点本身） */
function findNodePath(nodes: MenuNode[] | undefined, targetId: number | string, trail: MenuNode[] = []): MenuNode[] | null {
  for (const node of nodes || []) {
    const next = [...trail, node];
    if (String(node.id) === String(targetId)) return next;
    const sub = findNodePath(node.children, targetId, next);
    if (sub) return sub;
  }
  return null;
}

/** SelectTree 内部三态：首列选中下标 activeIndex、展开父链 selectedPath、右侧列高亮名称 selectIds */
interface CascadeState {
  activeIndex: number;
  selectedPath: MenuNode[];
  selectIds: (string | undefined)[];
}

/** SelectTree 会话内按首列下标缓存的展开/高亮（对应 selectedPaths / selectedIds，每次打开下拉时重置） */
interface CascadeCache {
  paths: MenuNode[][];
  ids: (string | undefined)[][];
}

/**
 * 对齐 selectTree.vue handleLevelClick：
 * 无子级（children.length === 0）且 isSelect=true -> 返回 confirmed（触发外层确认选中）；
 * 有子级（或 isSelect=false 回显中）-> 只更新 activeIndex / selectedPath / selectIds，不确认选中。
 */
function reduceCascadeClick(
  state: CascadeState,
  cache: CascadeCache,
  item: MenuNode,
  index: number,
  level: number,
  isSelect: boolean,
): { state: CascadeState; confirmed: MenuNode | null } {
  if (!hasChildren(item) && isSelect) {
    return { state, confirmed: item };
  }

  let activeIndex = state.activeIndex;
  let selectedPath = state.selectedPath;
  let selectIds = state.selectIds;

  if (level === 0) {
    selectIds = (cache.ids[index] || []).slice();
    cache.paths[activeIndex] = selectedPath.slice();
  }

  // 原实现先 selectedPath[level] = item 再 slice(0, -1)，净效果等价 slice(0, level)；仅非叶子进入 selectedPath 展开下一列
  selectedPath = hasChildren(item) ? [...selectedPath.slice(0, level), item] : selectedPath.slice(0, level);

  if (level === 0) {
    activeIndex = index;
    if (cache.paths[index] && cache.paths[index].length) {
      selectedPath = cache.paths[index].slice();
    }
  } else {
    selectIds = selectIds.slice(0, level);
    selectIds[level] = nodeTitle(item);
  }
  cache.ids[activeIndex] = selectIds.slice();

  return { state: { activeIndex, selectedPath, selectIds }, confirmed: null };
}

/** 对齐 SelectTree.show(0, selectItem)：首列为父菜单 children，按当前选中项 id 回显路径（不在该子树则定位首列第 0 项） */
function buildInitialCascade(top: MenuNode, currentLeafId: number | string | null, cache: CascadeCache): CascadeState {
  cache.paths = [];
  cache.ids = [];
  const options = top.children || [];
  let state: CascadeState = { activeIndex: 0, selectedPath: [], selectIds: ['综合'] };
  const path = currentLeafId != null ? findNodePath(options, currentLeafId) || [] : [];
  if (path.length > 0) {
    path.forEach((node, level) => {
      const index = level === 0 ? options.findIndex((o) => String(o.id) === String(node.id)) : 0;
      state = reduceCascadeClick(state, cache, node, Math.max(index, 0), level, false).state;
    });
  } else if (options[0]) {
    state = reduceCascadeClick(state, cache, options[0], 0, 0, false).state;
  }
  return state;
}

/**
 * 企业官网升级版（figma 10/企业官网升级版 2932:6699，浅色卡片化官网，对齐小程序 feeView）
 * 交互与免费版 WebsiteFree 统一：各 tab 内容独立滚动并记住位置；头部+tab 栏为悬浮层，随当前 tab 滚动 1:1 平移；
 * 切 tab 时若已吸顶，目标页补滚到吸顶点（头部状态共享、不跳），否则保持各自位置
 */
export default function WebsitePro({ cpId }: WebsiteProProps) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const { data } = useCompanyMain(cpId);
  const contactRef = useRef<BottomSheetModal>(null);
  /** 一级菜单 tab 列表：treeVOList 一级原样（menuType 3 保留父目录形态，点击弹下拉）+ moduleList + 可选最新动态 */
  const topTabs: MenuNode[] = useMemo(() => {
    if (!data) return [{ id: -2, menuName: '企业信息', menuType: 1 }];
    const tree: MenuNode[] = Array.isArray(data.treeVOList) ? data.treeVOList : [];
    const list = tree.filter((node) => isTopLeafTab(node) || hasChildren(node));
    const modules: MenuNode[] = (data.moduleList || []).map((o: any) => ({
      id: o.id,
      menuName: o.mdName,
      menuType: 1,
      content: o.content,
    }));
    // 「最新动态」tab 开关沿用 common.tsx 的 SHOW_DYNAMICS_TAB（当前隐藏）
    const dynamics: MenuNode[] = SHOW_DYNAMICS_TAB ? [{ id: -1, menuName: '最新动态', menuType: 1 }] : [];
    const all = [...list, ...modules, ...dynamics];
    return all.length ? all : [{ id: -2, menuName: '企业信息', menuType: 1 }];
  }, [data]);

  /** 初始选中：对齐小程序 findFirstMenuType1(treeVOList) || topTabs[0]，并定位其所属一级 tab */
  const initialSelection = useMemo(() => {
    const raw = findFirstMenuType1(topTabs) || topTabs[0];
    const foundIdx = topTabs.findIndex(
      (t) => String(t.id) === String(raw.id) || !!findNodePath(t.children, raw.id),
    );
    const topIndex = Math.max(foundIdx, 0);
    const top = topTabs[topIndex];
    const leaf = findDefaultLeaf(top);
    return { leaf, topIndex, topId: top.id };
  }, [topTabs]);

  /** 各一级 tab 各自记忆的选中子叶子（横向 pager 按一级页排列，每页展示该一级下当前选中的叶子内容） */
  const [selectedLeafMap, setSelectedLeafMap] = useState<Record<string, MenuNode>>(() => ({
    [String(initialSelection.topId)]: initialSelection.leaf,
  }));
  const getSelectedLeaf = useCallback(
    (top: MenuNode) => selectedLeafMap[String(top.id)] || findDefaultLeaf(top),
    [selectedLeafMap],
  );

  const [activeTab, setActiveTab] = useState<number | string>(initialSelection.topId);
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;

  /** 父菜单下拉：openParentId 仅代表哪个下拉正打开（对齐小程序 openedParentMenuId），不代表选中 */
  const [openParentId, setOpenParentId] = useState<number | string | null>(null);
  const [cascade, setCascade] = useState<CascadeState | null>(null);
  const cascadeCacheRef = useRef<CascadeCache>({ paths: [], ids: [] });
  const openParent = useMemo(
    () => topTabs.find((t) => String(t.id) === String(openParentId) && !isTopLeafTab(t)),
    [topTabs, openParentId],
  );
  const dropdownColumns = useMemo(() => {
    if (!openParent || !cascade) return [];
    return [openParent.children || [], ...cascade.selectedPath.map((n) => n.children || [])];
  }, [openParent, cascade]);
  const [expanded, setExpanded] = useState(false);
  /** 关于企业正文未截断时的行数（0 = 未测量）；>4 才显示展开/收起 */
  const [aboutLines, setAboutLines] = useState(0);
  const [preview, setPreview] = useState<{ urls: string[]; index: number } | null>(null);
  const [contentH, setContentH] = useState(0);
  const [headerH, setHeaderH] = useState(0);
  const [tabBarH, setTabBarH] = useState(0);

  const auths: string[] = (data?.authTypeList || []).map((o: any) => o.authTypeCode);
  /** 金V判定：已通过实地核查（authTypeList 含 LOCATION）；「认证企业」弹窗 */
  const locationVerified = auths.includes('LOCATION');
  const certSheetRef = useRef<BottomSheetModal>(null);
  const contacts = data?.contactList || [];
  const intro = stripHtml(data?.desTxt) || stripHtml(data?.des);
  const medias: any[] = useMemo(() => data?.mediaLinkList || [], [data]);
  const previewUrls = useMemo(() => medias.filter((m) => !isVideoMedia(m)).map(mediaUrl), [medias]);

  const onShowContact = () => {
    if (!contacts.length) {
      Toast.show({ type: 'info', text1: '该企业未留下联系方式' });
      return;
    }
    contactRef.current?.present();
  };

  const onPreviewImage = useCallback(
    (item: any) => {
      const url = mediaUrl(item);
      const index = previewUrls.indexOf(url);
      setPreview({ urls: previewUrls, index: Math.max(index, 0) });
    },
    [previewUrls],
  );

  /** 富文本图片点击放大预览（图片组为当前富文本内的全部图片） */
  const onRichImagePress = useCallback((urls: string[], index: number) => {
    setPreview({ urls, index });
  }, []);

  // ---- 头部跟随滚动（快手同款）：scrollY 为当前 tab 的滚动偏移，头部悬浮层 1:1 平移 ----
  const scrollX = useRef(new Animated.Value(0)).current;
  const swiperRef = useRef<any>(null);
  const scrollY = useSharedValue(0);
  const activeIndexSV = useSharedValue(0);
  const activeIndexRef = useRef(0);
  /** 各 tab 内容滚动偏移镜像（JS 侧，切 tab 时读取；内层列表常驻不卸载，位置天然保留） */
  const pageYsRef = useRef<Record<string, number>>({});
  /** 各 tab 内层滚动容器引用（切 tab 补滚到吸顶点用） */
  const pageRefs = useRef<Record<string, any>>({});
  /** 各 tab 可滚动上限（contentSize − 视口高），用于夹紧切 tab 的目标偏移 */
  const pageMaxYRef = useRef<Record<string, number>>({});
  /** 目标页尚未挂载时缓存的目标偏移（FlatList 懒挂载，切到远处 tab 时还拿不到 ref） */
  const pendingYRef = useRef<Record<string, number>>({});
  const viewportHRef = useRef(0);
  viewportHRef.current = contentH;

  /** 把目标页待应用的偏移补滚一次（内容尺寸未知时先按原值滚，等测量完成再校正） */
  const applyPendingY = useCallback((key: string) => {
    const pending = pendingYRef.current[key];
    const ref = pageRefs.current[key];
    if (pending == null || !ref) return;
    const maxY = pageMaxYRef.current[key];
    ref.scrollTo?.({ y: maxY == null ? pending : Math.min(pending, maxY), animated: false });
    if (maxY != null && maxY + 0.5 >= pending) delete pendingYRef.current[key];
  }, []);

  const registerRef = useCallback(
    (key: string, ref: any) => {
      if (!ref) return;
      pageRefs.current[key] = ref;
      if (pendingYRef.current[key] != null) {
        // 挂载当帧内容还没测量，先滚一次并保留待应用值，等 onContentSize 再校正
        applyPendingY(key);
        requestAnimationFrame(() => applyPendingY(key));
      }
    },
    [applyPendingY],
  );

  const onScrollJS = useCallback((key: string, y: number) => {
    pageYsRef.current[key] = y;
  }, []);

  const onPageContentSize = useCallback(
    (key: string, h: number) => {
      pageMaxYRef.current[key] = Math.max(h - (viewportHRef.current || 0), 0);
      applyPendingY(key);
    },
    [applyPendingY],
  );

  /** 滚到目标偏移：ref 不存在（目标页未挂载）时先缓存，挂载后补滚 */
  const scrollPageTo = useCallback((key: string, y: number) => {
    const ref = pageRefs.current[key];
    if (!ref) {
      pendingYRef.current[key] = y;
      return;
    }
    const maxY = pageMaxYRef.current[key];
    ref.scrollTo?.({ y: maxY == null ? y : Math.min(y, maxY), animated: false });
  }, []);

  /** 头部卡片与内容白卡间距（figma 10 官网：20）；吸顶偏移需包含该间距，否则吸顶后 tab 栏与名称栏之间透出内容 */
  const cardGap = scaleSizeH(20);
  /** 吸顶偏移量：头部滚出到 tab 栏钉在「状态栏+名称栏」下方时的滚动距离 */
  const stickyY = Math.max(headerH + cardGap - insets.top - STICKY_NICK_H, 0);
  /** 内层页顶部留白 = 头部 + 间距 + tab 栏；minHeight 保证短内容也能滚到吸顶点 */
  const padTop = headerH + cardGap + tabBarH;
  const pageMinHeight = contentH > 0 ? contentH + stickyY : 0;

  /** 头部+tab 栏悬浮层：随当前 tab 滚动 1:1 平移，吸顶后停住 */
  const collapseStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -Math.min(scrollY.value, Math.max(stickyY, 0)) }],
  }));
  /** 吸顶名称栏：到达吸顶点瞬间从顶部滑入（1px 阈值） */
  const nickStyle = useAnimatedStyle(() => {
    const sy = Math.max(stickyY, 1);
    return {
      transform: [
        {
          translateY: interpolate(
            scrollY.value,
            [sy - 1, sy],
            [-(insets.top + STICKY_NICK_H), 0],
            Extrapolation.CLAMP,
          ),
        },
      ],
    };
  });

  /** tab 白卡顶部圆角：随滚动从 20 渐变到 0，吸顶后与名称栏连成一体、消除两侧灰缺口（缩放值须提前算好，worklet 内不能调 scaleSizeW） */
  const tabRadius = scaleSizeW(20);
  const tabsWrapStyle = useAnimatedStyle(() => {
    const sy = Math.max(stickyY, 1);
    return {
      borderTopLeftRadius: interpolate(
        scrollY.value,
        [sy - tabRadius, sy],
        [tabRadius, 0],
        Extrapolation.CLAMP,
      ),
      borderTopRightRadius: interpolate(
        scrollY.value,
        [sy - tabRadius, sy],
        [tabRadius, 0],
        Extrapolation.CLAMP,
      ),
    };
  });
  /** 对齐小程序 scrollToModuleTop：未吸顶滚到刚好吸顶的位置，已吸顶保持当前滚动位置不动 */
  const resolveTargetY = useCallback(
    (_savedY: number, curY: number) => (curY < stickyY - 1 ? stickyY : Math.max(curY, 0)),
    [stickyY],
  );

  /** 切到指定一级页：按 scrollToModuleTop 规则调整纵向位置，并同步横向 pager 到该一级页 */
  const switchTab = useCallback(
    (
      id: number | string,
      index: number,
      options?: { movePager?: boolean; animatePager?: boolean },
    ) => {
      const prevIndex = activeIndexRef.current;
      const oldY = pageYsRef.current[String(activeTabRef.current)] || 0;
      const key = String(id);
      const y = resolveTargetY(pageYsRef.current[key] || 0, oldY);
      pageYsRef.current[key] = y;
      scrollPageTo(key, y);
      activeIndexSV.value = index;
      activeIndexRef.current = index;
      scrollY.value = Math.abs(y - oldY) <= 0.5 ? y : withTiming(y, { duration: 180 });
      activeTabRef.current = id;
      setActiveTab(id);
      if (options?.movePager !== false && prevIndex !== index) {
        swiperRef.current?.scrollToOffset({ offset: index * windowWidth, animated: !!options?.animatePager });
      }
    },
    [resolveTargetY, windowWidth, activeIndexSV, scrollY, scrollPageTo],
  );

  // 初始高亮一级 tab 不在第 0 个时，挂载后校准一次 pager 初始位置（配合 initialScrollIndex）
  useEffect(() => {
    if (initialSelection.topIndex > 0 && activeIndexRef.current === initialSelection.topIndex) {
      swiperRef.current?.scrollToOffset({ offset: initialSelection.topIndex * windowWidth, animated: false });
    }
  }, [initialSelection.topIndex, windowWidth]);

  /** 横滑一开始就预先把目标页调整到吸顶位置，避免新页滑入时露出头部留白再跳上去 */
  const preparedRef = useRef(-1);
  useEffect(() => {
    const id = scrollX.addListener(({ value }) => {
      const cur = activeIndexRef.current;
      const dx = value - cur * windowWidth;
      if (Math.abs(dx) < 1) {
        preparedRef.current = -1;
        return;
      }
      const target = cur + (dx > 0 ? 1 : -1);
      if (target < 0 || target >= topTabs.length || preparedRef.current === target) return;
      preparedRef.current = target;
      const curY = pageYsRef.current[String(topTabs[cur]?.id)] || 0;
      const tKey = String(topTabs[target].id);
      const saved = pageYsRef.current[tKey] || 0;
      const y = resolveTargetY(saved, curY);
      if (Math.abs(y - saved) > 0.5) {
        pageYsRef.current[tKey] = y;
        scrollPageTo(tKey, y);
      }
    });
    return () => scrollX.removeListener(id);
  }, [scrollX, windowWidth, topTabs, resolveTargetY, scrollPageTo]);

  // 占位 tab 同步（数据异步回来后 activeTab 仍为占位 -2，切到 findFirstMenuType1 所属一级 tab）
  useEffect(() => {
    if (topTabs.length && !topTabs.some((t) => String(t.id) === String(activeTabRef.current))) {
      activeTabRef.current = initialSelection.topId;
      setActiveTab(initialSelection.topId);
      activeIndexRef.current = initialSelection.topIndex;
      activeIndexSV.value = initialSelection.topIndex;
      setSelectedLeafMap({ [String(initialSelection.topId)]: initialSelection.leaf });
      swiperRef.current?.scrollToOffset({ offset: initialSelection.topIndex * windowWidth, animated: false });
    }
  }, [topTabs, initialSelection, windowWidth, activeIndexSV]);

  /** 头部拖动手势：纵向拖动转发给当前 tab 页滚动（带动头部收起）；横向拖动吞掉，避免穿透到底层 pager 误切 tab */
  const dragStartY = useRef(0);
  const headerPan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dy) > 5 || Math.abs(g.dx) > 10,
      onPanResponderGrant: () => {
        dragStartY.current = pageYsRef.current[String(activeTabRef.current)] || 0;
      },
      onPanResponderMove: (_e, g) => {
        if (Math.abs(g.dy) <= Math.abs(g.dx)) return;
        const key = String(activeTabRef.current);
        pageRefs.current[key]?.scrollTo?.({ y: Math.max(dragStartY.current - g.dy, 0), animated: false });
      },
    }),
  ).current;

  /** tab 栏手势：只接管纵向拖动（转发页面滚动）；横向留给 tab 栏自身横滑，
   *  否则 headerPan 把横向拖动吞掉，末尾 tab 滑不出来 */
  const tabsPan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dy) > 5 && Math.abs(g.dy) > Math.abs(g.dx),
      onPanResponderGrant: () => {
        dragStartY.current = pageYsRef.current[String(activeTabRef.current)] || 0;
      },
      onPanResponderMove: (_e, g) => {
        const key = String(activeTabRef.current);
        pageRefs.current[key]?.scrollTo?.({ y: Math.max(dragStartY.current - g.dy, 0), animated: false });
      },
    }),
  ).current;

  const closeDropdown = useCallback(() => {
    setOpenParentId(null);
    setCascade(null);
  }, []);

  /**
   * 点一级 tab（严格对齐小程序 feeView.onNav）：
   * - menuType === 1：设为当前选中项、收起下拉、切到该一级页并滚到吸顶位（已吸顶不动）。
   * - menuType !== 1（父菜单）：只展开/收起下拉，不改选中项、不改一级高亮/指示器、不切正文；重复点已打开下拉只收起。
   */
  const onTabPress = useCallback(
    (top: MenuNode, index: number) => {
      if (isTopLeafTab(top)) {
        setSelectedLeafMap((prev) =>
          prev[String(top.id)] && String(prev[String(top.id)].id) === String(top.id)
            ? prev
            : { ...prev, [String(top.id)]: top },
        );
        closeDropdown();
        switchTab(top.id, index, { animatePager: Math.abs(index - activeIndexRef.current) === 1 });
        return;
      }

      if (String(openParentId) === String(top.id)) {
        closeDropdown();
        return;
      }

      const currentTop = topTabs.find((t) => String(t.id) === String(activeTabRef.current));
      const currentLeaf = (currentTop ? getSelectedLeaf(currentTop) : null) || findFirstMenuType1(topTabs) || top;
      cascadeCacheRef.current = { paths: [], ids: [] };
      setCascade(buildInitialCascade(top, currentLeaf.id, cascadeCacheRef.current));
      setOpenParentId(top.id);
      // 对齐小程序 onNav 父菜单分支：未吸顶时滚到吸顶位，保证下拉紧贴吸顶 tab 栏
      switchTab(activeTabRef.current, activeIndexRef.current, { movePager: false });
    },
    [topTabs, openParentId, getSelectedLeaf, closeDropdown, switchTab],
  );

  /** 下拉项点击（对齐 selectTree.vue + feeView.onConfirm）：仅无子级叶子触发确认选中，有子级只展开下一列 */
  const onPickMenuNode = useCallback(
    (node: MenuNode, index: number, level: number) => {
      if (!cascade || !openParent) return;
      const { state: nextState, confirmed } = reduceCascadeClick(
        cascade,
        cascadeCacheRef.current,
        node,
        index,
        level,
        true,
      );
      if (!confirmed) {
        setCascade(nextState);
        return;
      }

      const topKey = String(openParent.id);
      setSelectedLeafMap((prev) => ({ ...prev, [topKey]: confirmed }));
      closeDropdown();
      const idx = topTabs.findIndex((t) => String(t.id) === topKey);
      if (idx >= 0) {
        switchTab(openParent.id, idx, { animatePager: false });
      }
    },
    [cascade, openParent, topTabs, closeDropdown, switchTab],
  );

  /** 横滑结束落到某一级页：该页展示其最近确认的选中项（无则 findFirstMenuType1 兜底），并同步一级高亮 */
  const onSwipeEnd = useCallback(
    (e: { nativeEvent: { contentOffset: { x: number } } }) => {
      const i = Math.round(e.nativeEvent.contentOffset.x / windowWidth);
      const t = topTabs[i];
      if (t && String(t.id) !== String(activeTabRef.current)) {
        closeDropdown();
        switchTab(t.id, i, { movePager: false });
      }
    },
    [topTabs, windowWidth, switchTab, closeDropdown],
  );

  // 当前激活的一级 tab（高亮与指示器直接跟随 activeTab）
  const activeTopTab = useMemo(() => {
    return topTabs.find((t) => String(t.id) === String(activeTab)) || topTabs[0];
  }, [topTabs, activeTab]);

  // ---- 一级 tab 栏指示器：由 activeTopTab 直接驱动，与文字高亮严格同步（不受程序化跳页不触发 native onScroll 影响） ----
  const [layouts, setLayouts] = useState<Record<string, { x: number; w: number }>>({});
  const tabScrollRef = useRef<ScrollView>(null);
  const activeLayout = activeTopTab ? layouts[String(activeTopTab.id)] : undefined;
  const indicatorX = useRef(new Animated.Value(0)).current;
  const indicatorReadyRef = useRef(false);

  useLayoutEffect(() => {
    if (!activeLayout) return;
    const targetX = activeLayout.x + (activeLayout.w - scaleSizeW(24)) / 2;
    if (!indicatorReadyRef.current) {
      indicatorReadyRef.current = true;
      indicatorX.setValue(targetX);
      return;
    }
    Animated.timing(indicatorX, {
      toValue: targetX,
      duration: 200,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [activeLayout, indicatorX]);

  // 激活一级 tab 不在可视区域时自动横滑居中露出
  useEffect(() => {
    if (!activeTopTab || !activeLayout) return;
    const target = Math.max(activeLayout.x + activeLayout.w / 2 - windowWidth / 2, 0);
    tabScrollRef.current?.scrollTo({ x: target, animated: true });
  }, [activeTopTab, activeLayout, windowWidth]);

  // 离开页面时收起下拉（不改原版 StatusBar 逻辑）
  useFocusEffect(
    useCallback(() => {
      return () => {
        closeDropdown();
      };
    }, [closeDropdown]),
  );

  const renderPage = useCallback(
    ({ item: top, index }: { item: MenuNode; index: number }) => {
      const ctx: PageScrollCtx = {
        index,
        tabKey: String(top.id),
        activeIndexSV,
        scrollY,
        onScrollJS,
        onContentSize: onPageContentSize,
      };
      if (top.id === -1) {
        return (
          <DynamicsScrollPage
            ctx={ctx}
            width={windowWidth}
            padTop={padTop}
            minHeight={pageMinHeight}
            registerRef={registerRef}
            cpId={cpId}
            // 提前加载第一页，切到「最新动态」即可直接看到数据
            active
          />
        );
      }
      const leaf = getSelectedLeaf(top);
      return (
        <HtmlScrollPage
          ctx={ctx}
          width={windowWidth}
          padTop={padTop}
          minHeight={pageMinHeight}
          registerRef={registerRef}
        >
          <View style={styles.infoContent}>
            {top.id === -2 ? (
              !data && <ActivityIndicator style={styles.contentLoading} color="#2962D4" />
            ) : (
              <ModuleHtml html={nodeHtml(leaf)} onImagePress={onRichImagePress} />
            )}
          </View>
        </HtmlScrollPage>
      );
    },
    [activeIndexSV, scrollY, onScrollJS, onPageContentSize, windowWidth, padTop, pageMinHeight, registerRef, cpId, data, getSelectedLeaf, onRichImagePress],
  );

  // 仅「江苏格陵兰传热科技有限公司」使用专属青绿新样式（上方 hooks 均已无条件执行，其它企业完全走原分支）
  if (typeof data?.name === 'string' && data.name.trim() === '江苏格陵兰传热科技有限公司') {
    return <WebsiteGreenland cpId={cpId} data={data} />;
  }

  return (
    <SafeView backgroundColor={PAGE_BG}>
      <StatusBar barStyle="dark-content" />
      <View style={styles.flex1} onLayout={(e) => setContentH(e.nativeEvent.layout.height)}>
        {/* tab 内容：左右滑动切换（横向 FlatList pager，对齐企业主页），各页内层自滚动 */}
        <Animated.FlatList
          ref={swiperRef}
          style={styles.flex1}
          horizontal
          pagingEnabled
          bounces={false}
          overScrollMode="never"
          showsHorizontalScrollIndicator={false}
          data={topTabs}
          keyExtractor={(t: MenuNode) => String(t.id)}
          getItemLayout={(_data, i) => ({ length: windowWidth, offset: windowWidth * i, index: i })}
          initialScrollIndex={initialSelection.topIndex}
          onScroll={Animated.event([{ nativeEvent: { contentOffset: { x: scrollX } } }], { useNativeDriver: true })}
          onMomentumScrollEnd={onSwipeEnd}
          scrollEventThrottle={16}
          renderItem={renderPage}
          windowSize={Math.max(topTabs.length + 1, 3)}
          extraData={selectedLeafMap}
        />

        {/* 下拉展开时点击内容区遮罩收起（zIndex 低于头部 tab 栏，不影响切换 tab / 返回 / 分享） */}
        {!!openParent && <Pressable style={styles.dropdownBackdrop} onPress={closeDropdown} />}

        {/* 头部 + tab 栏悬浮层：随当前 tab 滚动 1:1 平移，吸顶后 tab 栏钉住 */}
        <Reanimated.View style={[styles.headerOverlay, collapseStyle]} pointerEvents="box-none">
          <View
            style={[styles.content, { paddingTop: insets.top + scaleSizeH(76) }]}
            onLayout={(e) => setHeaderH(e.nativeEvent.layout.height)}
            {...headerPan.panHandlers}
          >
            {/* 头像 + 企业名称/认证角标：静态元素（普通 View）不 claim responder，纵向拖动仍可穿透；认证徽章为可点 Touchable */}
            <View style={styles.headerRow}>
              <View style={styles.logoWrap}>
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
              </View>
              <View style={styles.nameCol}>
                {/* 企业名后 V 标（金=实地核查/蓝=基础认证），点击弹「认证企业」（金=高级实地认证/蓝=基础认证）；头像右下角写死蓝徽章已并入 V 标。
                    内联在 Text 内（不换行空格连接），确保单行/多行换行时都紧跟企业名最后一个字 */}
                {data ? (
                  <TouchableOpacity
                    style={styles.nameRow}
                    activeOpacity={0.7}
                    onPress={() => certSheetRef.current?.present()}
                    accessibilityRole="button"
                    accessibilityLabel="查看企业认证信息"
                  >
                    <Text style={styles.name}>
                      {data.name || ''}
                      {'\u00A0'}
                      <CompanyVBadge gold={locationVerified} size={16} />
                    </Text>
                  </TouchableOpacity>
                ) : (
                  <View style={styles.skeletonName} />
                )}
              </View>
            </View>

            {/* 公司地址卡片：蓝条标签 + 地址 + 导航/查看联系方式 */}
            <View style={[websiteCard.card, styles.addrCard]}>
              <SectionLabel title="公司地址" />
              {data ? (
                <Text style={[websiteCard.text, styles.addrText]} pointerEvents="none">
                  {data.address || ''}
                </Text>
              ) : (
                <View style={styles.skeletonAddress} pointerEvents="none" />
              )}
              <View style={styles.btnRow}>
                <NavPill onPress={() => openNavigation(data)} />
                {/* 常显（figma 10 官网）：无联系方式时点击 toast 提示 */}
                <ContactPill onPress={onShowContact} />
              </View>
            </View>

            {/* 关于企业卡片：超过 5 行截断，可展开/收起 */}
            {!!intro && (
              <View style={[websiteCard.card, styles.aboutCard]}>
                <View style={styles.aboutHead} pointerEvents="box-none">
                  <SectionLabel title="关于企业" />
                  {aboutLines > 5 && (
                    <TouchableOpacity
                      activeOpacity={0.7}
                      style={styles.expandBtn}
                      onPress={() => setExpanded((v) => !v)}
                    >
                      <Text style={styles.expandText}>{expanded ? '收起' : '展开'}</Text>
                      <View style={expanded && styles.expandIconUp}>
                        <ChevronDownIcon size={10} />
                      </View>
                    </TouchableOpacity>
                  )}
                </View>
                {/* 首帧不截断测行数（截断后 lines 最多只报截断行数，测不出真实行数），测完再按 5 行截断；测量期间透明，避免先看到全文再收起 */}
                <Text
                  style={[
                    websiteCard.text,
                    styles.aboutDesc,
                    aboutLines === 0 && styles.aboutMeasuring,
                  ]}
                  numberOfLines={aboutLines === 0 || expanded ? undefined : 5}
                  pointerEvents="none"
                  onTextLayout={(e) => {
                    if (aboutLines === 0) setAboutLines(e.nativeEvent.lines.length);
                  }}
                >
                  {intro}
                </Text>
              </View>
            )}

            {/* 企业相册卡片 */}
            {medias.length > 0 && (
              <View style={[websiteCard.card, styles.albumCard]}>
                <SectionLabel title="企业相册" />
                {/* Android：给内层横滑开嵌套滚动，外层 pager 才会在 ACTION_DOWN 时让出手势（RN 源码特判） */}
                <ScrollView
                  horizontal
                  nestedScrollEnabled
                  showsHorizontalScrollIndicator={false}
                  style={styles.albumScroll}
                  contentContainerStyle={styles.albumRow}
                >
                  {medias.map((item, ix) => (
                    <AlbumItem
                      key={ix}
                      item={item}
                      width={scaleSizeW(150)}
                      height={scaleSizeW(84)}
                      radius={scaleSizeW(10)}
                      onPreview={() => onPreviewImage(item)}
                    />
                  ))}
                </ScrollView>
              </View>
            )}
          </View>
          <Reanimated.View
            style={[styles.tabsWrap, { marginTop: cardGap }, tabsWrapStyle]}
            onLayout={(e) => setTabBarH(e.nativeEvent.layout.height)}
            {...tabsPan.panHandlers}
          >
            <View>
              <ScrollView
                ref={tabScrollRef}
                horizontal
                showsHorizontalScrollIndicator={false}
                scrollEnabled={topTabs.length > 0}
              >
                <View>
                  <View style={styles.tabsRow}>
                    {topTabs.map((t, index) => {
                      const isActive = !!activeTopTab && String(t.id) === String(activeTopTab.id);
                      const hasDrop = !isTopLeafTab(t);
                      return (
                        <TouchableOpacity
                          key={String(t.id)}
                          activeOpacity={0.7}
                          onPress={() => onTabPress(t, index)}
                          onLayout={(e) => {
                            const { x, width } = e.nativeEvent.layout;
                            setLayouts((prev) => {
                              const cur = prev[String(t.id)];
                              if (cur && cur.x === x && cur.w === width) return prev;
                              return { ...prev, [String(t.id)]: { x, w: width } };
                            });
                          }}
                        >
                          <View style={styles.tabInner}>
                            <Text
                              style={[styles.tabText, isActive ? styles.tabTextActive : styles.tabTextInactive]}
                              numberOfLines={1}
                            >
                              {nodeTitle(t)}
                            </Text>
                            {hasDrop && (
                              <ChevronDownIcon size={10} color="#6C6C6C" />
                            )}
                          </View>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                  <View style={styles.indicatorLayer} pointerEvents="none">
                    {!!activeLayout && (
                      <Animated.View
                        style={[
                          styles.tabsIndicator,
                          {
                            transform: [{ translateX: indicatorX }],
                          },
                        ]}
                      />
                    )}
                  </View>
                </View>
              </ScrollView>
              <View style={styles.tabsDivider} />
            </View>
          </Reanimated.View>

          {/* 父菜单下拉面板：吸附在 tab 栏正下方；首列按 activeIndex 高亮，右侧列按 selectIds 高亮文字 */}
          {!!openParent && !!cascade && dropdownColumns.length > 0 && (
            <View style={[styles.dropdownWrap, { top: padTop - 1 }]} pointerEvents="box-none">
              <View style={styles.dropdownPanel}>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.dropdownColsRow}
                >
                  {dropdownColumns.map((col, level) => {
                    const singleCol = dropdownColumns.length === 1 && level === 0;
                    return (
                      <ScrollView
                        key={`col_${level}`}
                        style={[
                          styles.dropdownCol,
                          singleCol
                            ? { width: windowWidth - scaleSizeW(32) }
                            : level === 0
                              ? styles.dropdownColFirst
                              : styles.dropdownColSub,
                        ]}
                        showsVerticalScrollIndicator={false}
                        nestedScrollEnabled
                      >
                        {col.map((item, itemIndex) => {
                          const label = nodeTitle(item);
                          const selected =
                            level === 0
                              ? itemIndex === cascade.activeIndex
                              : cascade.selectIds.includes(label);
                          return (
                            <TouchableOpacity
                              key={String(item.id)}
                              activeOpacity={0.7}
                              style={[
                                styles.dropdownItem,
                                level === 0 && selected && styles.dropdownFirstItemSelected,
                              ]}
                              onPress={() => onPickMenuNode(item, itemIndex, level)}
                            >
                              <Text
                                style={[
                                  styles.dropdownItemText,
                                  level > 0 && selected && styles.dropdownItemTextSelected,
                                ]}
                                numberOfLines={1}
                              >
                                {label}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </ScrollView>
                    );
                  })}
                </ScrollView>
              </View>
            </View>
          )}
        </Reanimated.View>

        {/* 吸顶名称栏：状态栏占位 + 企业名称，吸顶瞬间滑入 */}
        <Reanimated.View style={[styles.nickOverlay, nickStyle]} pointerEvents="none">
          <View style={{ height: insets.top }} />
          <View style={styles.stickyNickInner}>
            <Text style={styles.stickyName} numberOfLines={1}>
              {data?.name || ''}
            </Text>
          </View>
        </Reanimated.View>

        <BackCircle onPress={() => navigation.goBack()} />
        <WebsiteShare cpId={cpId} title={data?.name} coverUrl={data?.avatar} />
      </View>

      <ContactSheet ref={contactRef} contacts={contacts} />

      {/* 安卓图片查看器：statusBarTranslucent 覆盖状态栏 + 黑色底，避免透出底层页面（对齐 bbsDetail） */}
      <Modal transparent statusBarTranslucent visible={!!preview} onRequestClose={() => setPreview(null)}>
        {!!preview && (
          <View style={styles.previewBackdrop}>
            {/* ScrollView 模式：FlatList 在安卓会包 Native 滚动手势抢占触摸流，导致双指缩放失效 */}
            <GestureViewer
              data={preview.urls}
              initialIndex={preview.index}
              renderItem={(uri: string) => (
                // recyclingKey：cell 复用时先清空旧图再加载新图，防止短暂显示上一张
                <AppImage
                  source={{ uri }}
                  style={styles.previewImage}
                  contentFit="contain"
                  transition={100}
                  recyclingKey={uri}
                />
              )}
              ListComponent={ScrollView}
              onDismiss={() => setPreview(null)}
              onSingleTap={() => setPreview(null)}
            />
            <PreviewBadge />
            <PreviewSaveButton images={preview.urls} />
          </View>
        )}
      </Modal>
      {/* 「认证企业」弹窗：金V=高级实地认证（时间=实地认证通过时间）/ 蓝V=基础认证（时间=企业认证通过 checkTime）；空则该行隐藏 */}
      <CertCompanySheet
        ref={certSheetRef}
        gold={locationVerified}
        since={locationVerified ? data?.locationAuthTime : data?.checkTime}
      />
    </SafeView>
  );
}

const styles = StyleSheet.create({
  flex1: {
    flex: 1,
  },
  pageBox: {
    flex: 1,
  },
  /** 模块 tab 内容白卡（figma 10 官网：tab 栏以下为白色内容体） */
  pageBody: {
    flexGrow: 1,
    backgroundColor: '#FFFFFF',
  },
  content: {
    paddingHorizontal: scaleSizeW(16),
    backgroundColor: PAGE_BG,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  logoWrap: {
    width: scaleSizeW(62),
    height: scaleSizeW(62),
  },
  logo: {
    width: scaleSizeW(62),
    height: scaleSizeW(62),
    borderRadius: scaleSizeW(31),
    backgroundColor: '#FFFFFF',
  },
  logoEmpty: {
    backgroundColor: '#F5F5F5',
  },
  logoBadgeImg: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: scaleSizeW(18),
    height: scaleSizeW(18),
    zIndex: 2,
    elevation: 2,
  },
  nameCol: {
    flex: 1,
    marginLeft: scaleSizeW(20),
    gap: scaleSizeH(10),
  },
  nameRow: {
    alignSelf: 'flex-start',
  },
  name: {
    fontSize: setSpText(20),
    fontWeight: '500',
    color: '#000000',
  },
  addrCard: {
    marginTop: scaleSizeH(20),
  },
  addrText: {
    marginTop: scaleSizeH(13),
  },
  btnRow: {
    flexDirection: 'row',
    gap: scaleSizeW(9),
    marginTop: scaleSizeH(14),
  },
  aboutCard: {
    marginTop: scaleSizeH(10),
  },
  aboutHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  expandBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(5),
  },
  expandText: {
    fontSize: setSpText(14),
    color: '#6C6C6C',
  },
  expandIconUp: {
    transform: [{ rotate: '180deg' }],
  },
  aboutDesc: {
    marginTop: scaleSizeH(13),
    lineHeight: setSpText(25),
  },
  /** 关于企业行数测量期间隐藏，避免先看到全文再收起 */
  aboutMeasuring: {
    opacity: 0,
  },
  albumCard: {
    marginTop: scaleSizeH(10),
  },
  albumScroll: {
    marginTop: scaleSizeH(14),
  },
  albumRow: {
    flexDirection: 'row',
    gap: scaleSizeW(10),
  },
  headerOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 5,
  },
  tabsWrap: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: scaleSizeW(20),
    borderTopRightRadius: scaleSizeW(20),
    overflow: 'hidden',
  },
  tabsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(34),
    paddingHorizontal: scaleSizeW(16),
    paddingVertical: scaleSizeH(12),
  },
  tabInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(4),
  },
  tabText: {
    fontSize: setSpText(15),
    letterSpacing: -0.4,
  },
  tabTextInactive: {
    color: '#999999',
  },
  tabTextActive: {
    fontWeight: '500',
    color: '#000000',
  },
  tabsDivider: {
    height: 1,
    marginHorizontal: scaleSizeW(16),
    backgroundColor: 'rgba(217,217,217,0.5)',
  },
  indicatorLayer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 3,
  },
  tabsIndicator: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: scaleSizeW(24),
    height: 3,
    borderRadius: 3,
    backgroundColor: PRIMARY,
  },
  dropdownBackdrop: {
    ...StyleSheet.absoluteFill,
    zIndex: 4,
  },
  dropdownWrap: {
    position: 'absolute',
    left: scaleSizeW(16),
    right: scaleSizeW(16),
    zIndex: 30,
  },
  dropdownPanel: {
    backgroundColor: '#FFFFFF',
    borderRadius: scaleSizeW(10),
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#E5E5E5',
    shadowColor: '#000000',
    shadowOpacity: 0.14,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 10,
  },
  dropdownColsRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  dropdownCol: {
    maxHeight: scaleSizeH(256),
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: '#EEEEEE',
    backgroundColor: '#FFFFFF',
  },
  dropdownColFirst: {
    width: scaleSizeW(124),
  },
  dropdownColSub: {
    width: scaleSizeW(148),
  },
  dropdownItem: {
    height: scaleSizeH(42.5),
    paddingHorizontal: scaleSizeW(12),
    alignItems: 'center',
    justifyContent: 'center',
  },
  dropdownFirstItemSelected: {
    backgroundColor: '#F1F4F9',
  },
  dropdownItemText: {
    width: '100%',
    textAlign: 'center',
    fontSize: setSpText(13),
    lineHeight: setSpText(18),
    fontWeight: '500',
    color: '#6C6C6C',
  },
  dropdownItemTextSelected: {
    color: PRIMARY,
  },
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
  infoContent: {
    paddingHorizontal: scaleSizeW(16),
    paddingTop: scaleSizeH(16),
  },
  contentLoading: {
    marginTop: scaleSizeH(40),
    alignSelf: 'center',
  },
  skeletonName: {
    width: scaleSizeW(180),
    height: scaleSizeW(22),
    borderRadius: scaleSizeW(4),
    backgroundColor: '#F5F5F5',
  },
  skeletonAddress: {
    width: scaleSizeW(240),
    height: scaleSizeW(14),
    borderRadius: scaleSizeW(4),
    backgroundColor: '#F5F5F5',
    marginTop: scaleSizeH(13),
  },
  previewImage: {
    width: '100%',
    height: '100%',
  },
  /** 图片预览器黑底（对齐 bbsDetail previewBackdrop） */
  previewBackdrop: {
    flex: 1,
    backgroundColor: '#000000',
  },
});
