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
import LinearGradient from 'react-native-linear-gradient';
import AppImage from '@/components/AppImage';
import { GestureViewer } from 'react-native-gesture-image-viewer';
import { PreviewBadge, PreviewSaveButton } from '@/components/preview/ImagePreviewControls';
import Reanimated, {
  Extrapolation,
  interpolate,
  runOnJS,
  useAnimatedReaction,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Toast from 'react-native-toast-message';
import { useNavigation } from '@react-navigation/native';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { BottomSheetModal } from '@gorhom/bottom-sheet';
import { CertCompanySheet } from '@/components/badge/CertSheets';
import SafeView from '@/components/SafeView';
import { scaleSizeH, scaleSizeW, SCREEN_WIDTH, setSpText } from '@/utils/screenUtils';
import type { RootStackParamList } from '@/route/map';
import ContactSheet from './ContactSheet';
import {
  AlbumItem,
  BackCircle,
  mediaUrl,
  ModuleHtml,
  NavPill,
  openNavigation,
  stripHtml,
  isVideoMedia,
} from './common';
import { ChevronDownIcon } from './icons';
import WebsiteShare from './WebsiteShare';

/** 本组件仅面向该家企业（仅默认导出组件，保持 Fast Refresh 组件边界） */
const GLL_TEAL = '#008781';
const PAGE_BG = GLL_TEAL;
const HERO_BG = require('@/assets/company-website/gll-hero-bg.jpg');
const GOLD_CERT_ICON = require('@/assets/badge/cert_gold.png');
/** Figma Rectangle 559 imageTransform：节点纵向 0..1 映射到原图 UV 0.303252..0.999174（横向 0..1 不变） */
const HERO_IMG_V0 = 0.3032520115375519;
const HERO_IMG_V_SPAN = 0.6959219574928284;
/** Figma Rectangle 559 渐变填充透明度 0.84，渐变终点 handle y=0.949045 */
const HERO_GRADIENT_LOCATIONS: [number, number] = [0, 0.949045];

/** 吸顶名称栏高度（与升级版一致） */
const STICKY_NICK_H = 46;
/** 头部卡片与 tab 白卡间距（figma 4506:9481：相册卡底 747 → tab 白卡顶 767） */
const CARD_GAP = 20;

interface MenuNode {
  id: number | string;
  menuName?: string;
  menuType?: number;
  menuContent?: any;
  mdName?: string;
  content?: any;
  children?: MenuNode[];
}

interface WebsiteGreenlandProps {
  cpId: number | string;
  /** 复用外层 useCompanyMain 已拉到的 /company/main 数据，避免重复请求 */
  data: any;
}

interface PageScrollCtx {
  index: number;
  tabKey: string;
  activeIndexSV: SharedValue<number>;
  scrollY: SharedValue<number>;
  onScrollJS: (key: string, y: number) => void;
  onContentSize: (key: string, height: number) => void;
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
      contentContainerStyle={{ paddingTop: padTop, minHeight }}
      onScroll={handler}
      onContentSizeChange={(_w, h) => ctx.onContentSize(ctx.tabKey, h)}
      scrollEventThrottle={16}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.pageBody}>{children}</View>
    </Reanimated.ScrollView>
  );
}

/** 是否无子级叶子（对齐 selectTree.vue 的 item.children.length === 0 判定） */
function hasChildren(node?: MenuNode | null): boolean {
  return !!node?.children?.length;
}

function isLeafNode(node?: MenuNode | null): boolean {
  if (!node) return true;
  return Number(node.menuType) === 1 || !hasChildren(node);
}

/** 一级 tab 是否为直接切内容的叶子 tab（对齐 feeView.onNav 的 item.menuType === 1 分支） */
function isTopLeafTab(node?: MenuNode | null): boolean {
  if (!node) return true;
  return Number(node.menuType) === 1 || !hasChildren(node);
}

/** 深度优先找第一个叶子节点（仅用于过滤完全无内容的空一级菜单） */
function findFirstLeaf(node?: MenuNode | null): MenuNode | null {
  if (!node) return null;
  if (isLeafNode(node)) return node;
  for (const child of node.children || []) {
    const found = findFirstLeaf(child);
    if (found) return found;
  }
  return null;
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

function nodeTitle(node?: MenuNode | null): string {
  return itemLabel(node);
}

function itemLabel(item?: MenuNode | null): string {
  if (!item) return '';
  return String(item.menuName || item.mdName || '');
}

/** SelectTree 内部三态：首列选中下标 activeIndex、展开父链 selectedPath、右侧列高亮名称 selectIds */
interface CascadeState {
  activeIndex: number;
  selectedPath: MenuNode[];
  selectIds: (string | undefined)[];
}

/** SelectTree 会话内按首列下标缓存的展开/高亮（对应 selectedPaths / selectedIds，show 时重置） */
interface CascadeCache {
  paths: MenuNode[][];
  ids: (string | undefined)[][];
}

/**
 * 逐步对齐 selectTree.vue handleLevelClick：
 * 无子级且 isSelect=true -> 返回 confirmed（触发外层 onConfirm）；
 * 有子级（或 isSelect=false 回显中）-> 只更新 activeIndex / selectedPath / selectIds，不改 selectItem。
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

  // 原实现 selectedPath[level] = item 后又 slice(0, -1)，净效果等价于 slice(0, level)；仅非叶子节点进入 selectedPath 展开下一列
  selectedPath = hasChildren(item) ? [...selectedPath.slice(0, level), item] : selectedPath.slice(0, level);

  if (level === 0) {
    activeIndex = index;
    if (cache.paths[index] && cache.paths[index].length) {
      selectedPath = cache.paths[index].slice();
    }
  } else {
    selectIds = selectIds.slice(0, level);
    selectIds[level] = itemLabel(item);
  }
  cache.ids[activeIndex] = selectIds.slice();

  return { state: { activeIndex, selectedPath, selectIds }, confirmed: null };
}

/** 对齐 SelectTree.show(0, selectItem)：首列为父菜单 children，按当前 selectItem 回显路径（不在该子树则展开首列第 0 项） */
function buildInitialCascade(top: MenuNode, currentLeaf: MenuNode | null, cache: CascadeCache): CascadeState {
  cache.paths = [];
  cache.ids = [];
  const options = top.children || [];
  let state: CascadeState = { activeIndex: 0, selectedPath: [], selectIds: ['综合'] };
  const path = currentLeaf ? findNodePath(options, currentLeaf.id) || [] : [];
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

function nodeHtml(node?: MenuNode | null): string {
  if (!node) return '';
  const c = node.menuContent ?? node.content;
  return typeof c === 'string' ? c : c?.content || '';
}

/** 小节标题：青绿 2×14 竖条 + 14 加粗标题（figma Rectangle 508/509/510 + 标题） */
function GllSectionLabel({ title }: { title: string }) {
  return (
    <View style={styles.sectionLabel} pointerEvents="none">
      <View style={styles.sectionLabelBar} />
      <Text style={styles.sectionLabelText}>{title}</Text>
    </View>
  );
}

/**
 * 江苏格陵兰传热科技有限公司专属「企业官网升级版」
 * 设计稿：figma section 12 / #4506:9481（青绿 #008781 主题、厂房背景+蓝绿渐变头图、白圆角卡片、一级菜单+▾级联下拉 tab）
 * 交互沿用升级版：各 tab 内容独立滚动并记忆位置、头部+tab 栏随当前 tab 滚动平移并吸顶、左右横滑切 tab；
 * 菜单树对齐小程序 feeView：tab 栏展示一级菜单，menuType=1 直接切内容，menuType=3 弹出级联子菜单选择后展示叶子内容。
 */
export default function WebsiteGreenland({ cpId, data }: WebsiteGreenlandProps) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();

  const contactRef = useRef<BottomSheetModal>(null);
  const certSheetRef = useRef<BottomSheetModal>(null);

  /** 一级菜单 tab 列表（menuType 1 叶子 + menuType 3 父菜单原样保留；过滤无叶子的空父菜单） */
  const topTabs: MenuNode[] = useMemo(() => {
    const tree: MenuNode[] = Array.isArray(data?.treeVOList) ? data.treeVOList : [];
    const list = tree.filter((node) => !!findFirstLeaf(node));
    const modules: MenuNode[] = (data?.moduleList || []).map((o: any) => ({
      id: `m_${o.id}`,
      mdName: o.mdName,
      menuType: 1,
      content: o.content,
    }));
    const all = [...list, ...modules];
    return all.length ? all : [{ id: -2, menuName: '企业信息', menuType: 1 }];
  }, [data]);

  /** 初始选中：对齐小程序 findFirstMenuType1(treeVOList) || navList[0]，并定位其所属一级 tab */
  const initialSelection = useMemo(() => {
    const leaf = findFirstMenuType1(topTabs) || topTabs[0];
    const foundIdx = topTabs.findIndex(
      (t) => String(t.id) === String(leaf.id) || !!findNodePath(t.children, leaf.id),
    );
    const topIndex = Math.max(foundIdx, 0);
    return { leaf, topIndex, topId: topTabs[topIndex].id };
  }, [topTabs]);

  /**
   * 当前选中叶子（对齐小程序唯一 selectItem 的作用）：
   * 正文只渲染当前选中叶子的 menuContent；一级 Tab 高亮 = 当前展示选中叶子所属的一级菜单
   * （等价小程序 replaceAllParentIdToTop 后 it.parentId == selectItem.parentId）。
   * 各一级 tab 各自记忆已确认选中的子叶子，便于左右横滑 pager 切换后保持内容。
   */
  const [selectedLeafMap, setSelectedLeafMap] = useState<Record<string, MenuNode>>(() => ({
    [String(initialSelection.topId)]: initialSelection.leaf,
  }));
  const getSelectedLeaf = useCallback(
    (top: MenuNode) => selectedLeafMap[String(top.id)] || findFirstMenuType1([top]) || top,
    [selectedLeafMap],
  );

  const [activeTab, setActiveTab] = useState<number | string>(initialSelection.topId);
  const activeTabRef = useRef<number | string>(initialSelection.topId);
  activeTabRef.current = activeTab;

  /** 父菜单下拉：openParentId 对应小程序 openedParentMenuId（仅表示哪个下拉打开，不代表选中）；cascade 对应 SelectTree 三态 */
  const [openParentId, setOpenParentId] = useState<number | string | null>(null);
  const [cascade, setCascade] = useState<CascadeState | null>(null);
  const cascadeCacheRef = useRef<CascadeCache>({ paths: [], ids: [] });
  const openParent = useMemo(
    () => topTabs.find((t) => String(t.id) === String(openParentId) && !isTopLeafTab(t)),
    [topTabs, openParentId],
  );

  /** 下拉面板各级列：首列是父菜单 children，其后依次是 cascade.selectedPath 中各父节点的 children（对齐 selectTree.vue） */
  const dropdownColumns = useMemo(() => {
    if (!openParent || !cascade) return [];
    return [openParent.children || [], ...cascade.selectedPath.map((n) => n.children || [])];
  }, [openParent, cascade]);

  const [expanded, setExpanded] = useState(false);
  /** 关于企业正文未截断时的行数（0 = 未测量） */
  const [aboutLines, setAboutLines] = useState(0);
  const [preview, setPreview] = useState<{ urls: string[]; index: number } | null>(null);
  const [contentH, setContentH] = useState(0);
  const [headerH, setHeaderH] = useState(0);
  const [tabBarH, setTabBarH] = useState(0);

  const auths: string[] = (data?.authTypeList || []).map((o: any) => o.authTypeCode);
  const locationVerified = auths.includes('LOCATION');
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

  const onRichImagePress = useCallback((urls: string[], index: number) => {
    setPreview({ urls, index });
  }, []);

  // ---- 头部跟随滚动与横滑 pager（与升级版同一套已验证机制） ----
  const scrollX = useRef(new Animated.Value(initialSelection.topIndex * windowWidth)).current;
  const swiperRef = useRef<any>(null);
  const scrollY = useSharedValue(0);
  const activeIndexSV = useSharedValue(initialSelection.topIndex);
  const activeIndexRef = useRef(initialSelection.topIndex);
  const pageYsRef = useRef<Record<string, number>>({});
  const pageRefs = useRef<Record<string, any>>({});
  const pageMaxYRef = useRef<Record<string, number>>({});
  const pendingYRef = useRef<Record<string, number>>({});
  const viewportHRef = useRef(0);
  viewportHRef.current = contentH;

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

  const scrollPageTo = useCallback((key: string, y: number) => {
    const ref = pageRefs.current[key];
    if (!ref) {
      pendingYRef.current[key] = y;
      return;
    }
    const maxY = pageMaxYRef.current[key];
    ref.scrollTo?.({ y: maxY == null ? y : Math.min(y, maxY), animated: false });
  }, []);

  const cardGap = scaleSizeH(CARD_GAP);
  const stickyY = Math.max(headerH + cardGap - insets.top - STICKY_NICK_H, 0);
  const padTop = headerH + cardGap + tabBarH;
  const pageMinHeight = contentH > 0 ? contentH + stickyY : 0;

  const collapseStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -Math.min(scrollY.value, Math.max(stickyY, 0)) }],
  }));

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

  /** tab 白卡顶部圆角：随滚动从 20 渐变到 0，吸顶后与名称栏连成一体 */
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

  // 横滑预调整目标页头部共享位置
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

  // 占位 tab 同步（若数据后补导致当前 activeTab 不在一级 tab 中，切到 findFirstMenuType1 所属一级 tab）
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
   * - menuType === 1：直接设为当前选中项、收起下拉、高亮该一级 tab（高亮规则 = selectItem 所属一级），滚到模块吸顶位（已吸顶则不动）。
   * - menuType !== 1（父菜单）：只展开/收起下拉，绝不修改选中项、不改变一级高亮、不切换正文；
   *   再次点击同一个正打开的下拉只收起并 return；打开新下拉时按 SelectTree.show(0, selectItem) 回显路径，并执行 scrollToModuleTop。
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
      setCascade(buildInitialCascade(top, currentLeaf, cascadeCacheRef.current));
      setOpenParentId(top.id);
      // 小程序展开父菜单下拉时也调用 scrollToModuleTop（未吸顶滚到吸顶位），保证下拉紧贴吸顶 tab 栏
      switchTab(activeTabRef.current, activeIndexRef.current, { movePager: false });
    },
    [topTabs, openParentId, getSelectedLeaf, closeDropdown, switchTab],
  );

  /**
   * 下拉项点击（严格对齐 selectTree.vue handleLevelClick + feeView.onConfirm）：
   * - 仅当 item.children.length === 0（无子级）时才认定「选中」：触发 confirm -> 更新当前选中叶子、收起下拉、定位其所属一级 tab 并滚到吸顶位。
   * - 有子级（children.length > 0）只展开下一列并更新面板内高亮（activeIndex / selectIds），不确认选中、不收起下拉。
   */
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

  /** 当前激活的一级 tab（跟随横滑位置；初始取 activeTab） */
  const activeTopTab = useMemo(() => {
    return topTabs.find((t) => String(t.id) === String(activeTab)) || topTabs[0];
  }, [topTabs, activeTab]);

  // ---- 一级 tab 指示器：由当前选中一级 tab（activeTopTab）直接驱动，与文字高亮严格同步 ----
  // 不依赖横向 pager 的 onScroll(scrollX)，避免下拉确认选中后 scrollToOffset(animated:false) 不触发 native onScroll 导致指示器滞留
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
    const target = Math.max(activeLayout.x + activeLayout.w / 2 - SCREEN_WIDTH / 2, 0);
    tabScrollRef.current?.scrollTo({ x: target, animated: true });
  }, [activeTopTab, activeLayout]);

  // ---- 状态栏：顶部头图白图标，吸顶后白底切黑图标，离开恢复 ----
  const stickyYSV = useSharedValue(stickyY);
  stickyYSV.value = stickyY;
  const barDarkRef = useRef(false);
  const onStickyChange = useCallback((dark: boolean) => {
    StatusBar.setBarStyle(dark ? 'dark-content' : 'light-content');
  }, []);
  useAnimatedReaction(
    () => stickyYSV.value > 0 && scrollY.value >= stickyYSV.value - 1,
    (dark) => {
      if (dark !== barDarkRef.current) {
        barDarkRef.current = dark;
        runOnJS(onStickyChange)(dark);
      }
    },
    [onStickyChange],
  );
  useFocusEffect(
    useCallback(() => {
      barDarkRef.current = false;
      StatusBar.setBarStyle('light-content');
      return () => {
        StatusBar.setBarStyle('dark-content');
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
      const leaf = getSelectedLeaf(top);
      const html = nodeHtml(leaf);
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
              <ActivityIndicator style={styles.contentLoading} color={GLL_TEAL} />
            ) : (
              <ModuleHtml html={html} onImagePress={onRichImagePress} />
            )}
          </View>
        </HtmlScrollPage>
      );
    },
    [activeIndexSV, scrollY, onScrollJS, onPageContentSize, windowWidth, padTop, pageMinHeight, registerRef, getSelectedLeaf, onRichImagePress],
  );

  const showAboutToggle = aboutLines > 3;
  /** 头图渐变底高：figma 头图总高 314（状态栏 62 + 252），随设备状态栏高度平移 */
  const bannerH = insets.top + scaleSizeH(252);

  return (
    <SafeView backgroundColor={PAGE_BG}>
      <StatusBar barStyle="light-content" />
      <View style={styles.flex1} onLayout={(e) => setContentH(e.nativeEvent.layout.height)}>
        {/* tab 内容左右滑动切换 */}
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
        {!!openParent && (
          <Pressable style={styles.dropdownBackdrop} onPress={closeDropdown} />
        )}

        {/* 头部 + tab 栏悬浮层：随当前 tab 滚动 1:1 平移，吸顶后 tab 栏钉住 */}
        <Reanimated.View style={[styles.headerOverlay, collapseStyle]} pointerEvents="box-none">
          {/* 厂房背景图 + 84% 蓝绿渐变（绝对定位延伸进状态栏，figma Mask group 高 314） */}
          <View style={[styles.bannerBg, { height: bannerH }]} pointerEvents="none">
            <AppImage
              source={HERO_BG}
              style={[
                styles.heroImg,
                {
                  top: (-HERO_IMG_V0 / HERO_IMG_V_SPAN) * bannerH,
                  height: bannerH / HERO_IMG_V_SPAN,
                },
              ]}
              contentFit="fill"
            />
            <LinearGradient
              colors={['rgba(40,140,212,0.84)', 'rgba(20,150,144,0.84)']}
              locations={HERO_GRADIENT_LOCATIONS}
              start={{ x: 0.5, y: 0 }}
              end={{ x: 0.5, y: 1 }}
              style={StyleSheet.absoluteFill}
            />
          </View>

          <View
            style={[styles.headerContent, { paddingTop: insets.top + scaleSizeH(73) }]}
            onLayout={(e) => setHeaderH(e.nativeEvent.layout.height)}
            {...headerPan.panHandlers}
          >
            {/* Logo + 企业名 + 金色认证标（figma Group 243 + Frame 992） */}
            <View style={styles.logoRow}>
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
              <View style={styles.nameRow}>
                <Text style={styles.name} numberOfLines={2}>
                  {data?.name || ''}
                </Text>
                <TouchableOpacity
                  activeOpacity={0.7}
                  hitSlop={8}
                  style={styles.certBtn}
                  onPress={() => certSheetRef.current?.present()}
                  accessibilityRole="button"
                  accessibilityLabel="查看企业认证信息"
                >
                  <AppImage source={GOLD_CERT_ICON} style={styles.certIcon} contentFit="contain" />
                </TouchableOpacity>
              </View>
            </View>

            {/* 公司地址卡片 */}
            <View style={[styles.card, styles.addrCard]}>
              <GllSectionLabel title="公司地址" />
              <Text style={styles.addrText} numberOfLines={3} pointerEvents="none">
                {data?.address || ''}
              </Text>
              <View style={styles.btnRow}>
                <NavPill onPress={() => openNavigation(data)} />
                <TouchableOpacity activeOpacity={0.8} style={styles.contactPill} onPress={onShowContact}>
                  <Text style={styles.contactPillText}>查看联系方式</Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* 关于企业卡片 */}
            {!!intro && (
              <View style={[styles.card, styles.aboutCard]}>
                <View style={styles.aboutHead} pointerEvents="box-none">
                  <GllSectionLabel title="关于企业" />
                  {showAboutToggle && (
                    <TouchableOpacity
                      activeOpacity={0.7}
                      style={styles.expandBtn}
                      onPress={() => setExpanded((v) => !v)}
                    >
                      <Text style={styles.expandText}>{expanded ? '收起' : '展开'}</Text>
                      <View style={expanded && styles.expandIconUp}>
                        <ChevronDownIcon size={10} color="#999999" />
                      </View>
                    </TouchableOpacity>
                  )}
                </View>
                <Text
                  style={[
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
              <View style={[styles.card, styles.albumCard]}>
                <GllSectionLabel title="企业相册" />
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

          {/* tab 白卡（圆角 20，随吸顶变 0） */}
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
                    {topTabs.map((t, i) => {
                      const isActive = !!activeTopTab && String(t.id) === String(activeTopTab.id);
                      const hasDrop = !isTopLeafTab(t);
                      return (
                        <TouchableOpacity
                          key={String(t.id)}
                          activeOpacity={0.7}
                          onPress={() => onTabPress(t, i)}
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
                              <View style={styles.tabArrow}>
                                <ChevronDownIcon size={10} color="#6C6C6C" />
                              </View>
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

          {/* 父菜单级联下拉面板：吸附在 tab 栏正下方；首列按 activeIndex 高亮，右侧列按 selectIds 高亮文字 */}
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
                          const label = itemLabel(item);
                          // 对齐 selectTree.vue：首列 idx === activeIndex 用 .select（灰底）；其余列 selectIds.includes(name) 用 .selects（主题色文字）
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

        {/* 吸顶名称栏 */}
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
      <CertCompanySheet
        ref={certSheetRef}
        gold
        since={locationVerified ? data?.locationAuthTime : undefined}
      />

      {/* 图片查看器（与升级版一致） */}
      <Modal transparent statusBarTranslucent visible={!!preview} onRequestClose={() => setPreview(null)}>
        {!!preview && (
          <View style={styles.previewBackdrop}>
            <GestureViewer
              data={preview.urls}
              initialIndex={preview.index}
              renderItem={(uri: string) => (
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
    </SafeView>
  );
}


const styles = StyleSheet.create({
  flex1: {
    flex: 1,
  },
  pageBody: {
    flexGrow: 1,
    backgroundColor: '#FFFFFF',
  },
  headerOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 5,
  },
  bannerBg: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    backgroundColor: PAGE_BG,
    overflow: 'hidden',
  },
  heroImg: {
    position: 'absolute',
    left: 0,
    right: 0,
    width: '100%',
  },
  headerContent: {
    paddingHorizontal: scaleSizeW(16),
  },
  logoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    height: scaleSizeW(62),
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
    borderWidth: 1,
    borderColor: '#D9D9D9',
  },
  logoEmpty: {
    backgroundColor: '#F5F5F5',
  },
  nameRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: scaleSizeW(10),
  },
  name: {
    flexShrink: 1,
    fontSize: setSpText(20),
    lineHeight: setSpText(27),
    fontWeight: '500',
    color: '#FFFFFF',
  },
  certBtn: {
    marginLeft: scaleSizeW(5),
  },
  certIcon: {
    width: scaleSizeW(20),
    height: scaleSizeW(20),
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: scaleSizeW(10),
    paddingHorizontal: scaleSizeW(14),
  },
  addrCard: {
    marginTop: scaleSizeH(20),
    paddingTop: scaleSizeH(16),
    paddingBottom: scaleSizeH(21),
  },
  addrText: {
    marginTop: scaleSizeH(10),
    fontSize: setSpText(14),
    lineHeight: setSpText(21),
    color: '#000000',
  },
  btnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(9),
    marginTop: scaleSizeH(20),
  },
  contactPill: {
    flex: 1,
    height: scaleSizeH(40),
    borderRadius: scaleSizeW(20),
    backgroundColor: GLL_TEAL,
    alignItems: 'center',
    justifyContent: 'center',
  },
  contactPillText: {
    fontSize: setSpText(14),
    lineHeight: setSpText(20),
    color: '#FFFFFF',
  },
  aboutCard: {
    marginTop: scaleSizeH(10),
    paddingTop: scaleSizeH(17),
    paddingBottom: scaleSizeH(21),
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
    lineHeight: setSpText(20),
    color: '#6C6C6C',
  },
  expandIconUp: {
    transform: [{ rotate: '180deg' }],
  },
  aboutDesc: {
    marginTop: scaleSizeH(16),
    fontSize: setSpText(14),
    lineHeight: setSpText(25),
    color: '#000000',
  },
  aboutMeasuring: {
    opacity: 0,
  },
  albumCard: {
    marginTop: scaleSizeH(10),
    paddingTop: scaleSizeH(17),
    paddingBottom: scaleSizeH(20),
  },
  albumScroll: {
    marginTop: scaleSizeH(22),
  },
  albumRow: {
    flexDirection: 'row',
    gap: scaleSizeW(10),
  },
  sectionLabel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(5),
  },
  sectionLabelBar: {
    width: scaleSizeW(2),
    height: scaleSizeH(14),
    borderRadius: scaleSizeW(1),
    backgroundColor: GLL_TEAL,
  },
  sectionLabelText: {
    fontSize: setSpText(14),
    lineHeight: setSpText(20),
    fontWeight: '700',
    color: '#000000',
    letterSpacing: -0.4,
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
    paddingTop: scaleSizeH(20),
    paddingBottom: scaleSizeH(11),
  },
  tabInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(5),
    height: setSpText(20),
  },
  tabText: {
    fontSize: setSpText(15),
    lineHeight: setSpText(20),
    letterSpacing: -0.4,
  },
  tabTextInactive: {
    color: '#999999',
  },
  tabTextActive: {
    color: '#000000',
    fontWeight: '500',
  },
  tabArrow: {
    justifyContent: 'center',
    alignItems: 'center',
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
    bottom: -2,
    height: 3,
  },
  tabsIndicator: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: scaleSizeW(24),
    height: 3,
    borderRadius: 90,
    backgroundColor: GLL_TEAL,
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
    color: GLL_TEAL,
  },
  nickOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    backgroundColor: '#FFFFFF',
    zIndex: 6,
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
  infoContent: {
    paddingHorizontal: scaleSizeW(16),
    paddingTop: scaleSizeH(24),
    paddingBottom: scaleSizeH(20),
  },
  contentLoading: {
    marginTop: scaleSizeH(40),
    alignSelf: 'center',
  },
  previewImage: {
    width: '100%',
    height: '100%',
  },
  previewBackdrop: {
    flex: 1,
    backgroundColor: '#000000',
  },
});
