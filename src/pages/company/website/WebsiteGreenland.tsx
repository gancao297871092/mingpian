import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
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
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { BottomSheetModal } from '@gorhom/bottom-sheet';
import { CertCompanySheet } from '@/components/badge/CertSheets';
import SafeView from '@/components/SafeView';
import { scaleSizeH, scaleSizeW, setSpText } from '@/utils/screenUtils';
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
const CERT_BLUE_ICON = require('@/assets/badge/cert_blue.png');
const CERT_GOLD_ICON = require('@/assets/badge/cert_gold.png');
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
  /** 内容尺寸变化（用于计算该页可滚动上限，切换 tab 时夹紧目标偏移） */
  onContentSize: (key: string, height: number) => void;
}

/** 单个 tab 页的滚动监听：与原版 WebsitePro 一致——仅当前页 onScroll 写共享 scrollY，JS 侧记录各页偏移镜像 */
function usePageScrollHandler(ctx: PageScrollCtx) {
  const { index, tabKey, activeIndexSV, scrollY, onScrollJS } = ctx;
  return useAnimatedScrollHandler({
    onScroll: (e) => {
      if (activeIndexSV.value === index) scrollY.value = e.contentOffset.y;
      runOnJS(onScrollJS)(tabKey, e.contentOffset.y);
    },
  });
}

/** 富文本 tab 页：与原版 WebsitePro 一致的自滚动结构与 minHeight 保证 */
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
      <View style={styles.pageBody}>{children}</View>
    </Reanimated.ScrollView>
  );
}

/** 是否无子级叶子（对齐 selectTree.vue 的 item.children.length === 0 判定） */
function hasChildren(node?: MenuNode | null): boolean {
  return !!node?.children?.length;
}

/** 一级 tab 是否为直接切内容的叶子 tab（对齐 feeView.onNav 的 item.menuType === 1 分支） */
function isTopLeafTab(node?: MenuNode | null): boolean {
  if (!node) return true;
  return Number(node.menuType) === 1 || !hasChildren(node);
}

/**
 * 严格按文档树深度优先（先序）找第一个无子级叶子：
 * 与 selectTree.vue「children.length === 0 才是可选叶子」一致，不依赖 menuType 严格等于数字 1；
 * 先查完第一个子分支再查后面的兄弟，不会像小程序 findFirstMenuType1 那样先扫同层导致跨过分支跳到后面的叶子。
 */
function findFirstLeaf(node?: MenuNode | null): MenuNode | null {
  if (!node) return null;
  if (!hasChildren(node)) return node;
  for (const child of node.children || []) {
    const found = findFirstLeaf(child);
    if (found) return found;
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

/**
 * 打开父菜单下拉时的初始展开链：只放非叶子祖先节点（不含 openParent 本身，也不含末尾选中的叶子）。
 * 列结构 = [openParent.children, ...cascadePath.map(n => n.children)]，每一列严格由上一层展开项生成。
 */
function buildCascadePath(top: MenuNode, currentLeaf: MenuNode | null): MenuNode[] {
  if (!currentLeaf) return [];
  const path = findNodePath(top.children, currentLeaf.id) || [];
  return path.slice(0, -1).filter(hasChildren);
}

/** 校验候选叶子是否仍是某一级菜单子树内有效的无子级叶子（防止菜单刷新后残留失效节点） */
function isValidLeafOfTop(top: MenuNode, leaf?: MenuNode | null): boolean {
  if (!leaf || hasChildren(leaf)) return false;
  return String(leaf.id) === String(top.id) || !!findNodePath(top.children, leaf.id);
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
 * 江苏格陵兰传热科技有限公司专属「企业官网升级版」（绿头版）
 * 骨架参考没做多级菜单前的原版 WebsitePro（4df9dc6）：
 * - 横向 Animated.FlatList 左右切页，头部+tab 栏为列表外共享悬浮层；
 * - scrollY 只由当前页真实 onScroll 在 UI 线程写入（切页时按原版 180ms withTiming 平滑对齐目标页位置，无 runOnUI 强写）；
 * - tab 指示器用 scrollX 原生插值，左右滑跟手指连续移动；
 * - 本阶段先不做「点击选中后的自动吸顶」，专注多级菜单展开/回显/叶子选中与正文、一级高亮同步。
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

  /**
   * 初次选中优化（不沿用小程序 findFirstMenuType1）：
   * - 一级固定从商家配置的第 0 个菜单开始（格陵兰即「走进格陵兰」，不再越过前三个父菜单跳到第 4 个「设备展示」）；
   * - 正文叶子取该一级子树内深度优先第一个无子级叶子（格陵兰即「关于格陵兰」，与首次打开下拉回显的叶子完全一致）；
   * - topIndex 恒为 0，与 FlatList initialScrollIndex、scrollX 初始值 0 天然对齐，进场无跨页瞬跳、指示器初始即在第 0 个 tab 下。
   */
  const initialSelection = useMemo(() => {
    const top = topTabs[0];
    const leaf = findFirstLeaf(top) || top;
    return { leaf, topIndex: 0, topId: top.id };
  }, [topTabs]);

  /** 各一级 tab 记忆的选中叶子；正文只渲染对应一级 tab 当前选中叶子的 menuContent */
  const [selectedLeafMap, setSelectedLeafMap] = useState<Record<string, MenuNode>>(() => {
    const map: Record<string, MenuNode> = {};
    for (const top of topTabs) map[String(top.id)] = findFirstLeaf(top) || top;
    return map;
  });

  // 一级列表变化（刷新）时补齐并校验每个一级 tab 的记忆叶子：只补缺失/失效项，绝不清空用户已选的其他一级叶子
  useEffect(() => {
    setSelectedLeafMap((prev) => {
      let next: Record<string, MenuNode> | null = null;
      for (const top of topTabs) {
        const key = String(top.id);
        if (!isValidLeafOfTop(top, prev[key])) {
          if (!next) next = { ...prev };
          next[key] = findFirstLeaf(top) || top;
        }
      }
      return next || prev;
    });
  }, [topTabs]);

  const getSelectedLeaf = useCallback(
    (top: MenuNode) => {
      const cur = selectedLeafMap[String(top.id)];
      return isValidLeafOfTop(top, cur) ? (cur as MenuNode) : findFirstLeaf(top) || top;
    },
    [selectedLeafMap],
  );

  const [activeTab, setActiveTab] = useState<number | string>(initialSelection.topId);
  const activeTabRef = useRef<number | string>(initialSelection.topId);
  activeTabRef.current = activeTab;

  /** 父菜单下拉：openParentId 仅表示哪个父菜单下拉打开，不代表选中；cascadePath 为该下拉内展开的父节点链 */
  const [openParentId, setOpenParentId] = useState<number | string | null>(null);
  const [cascadePath, setCascadePath] = useState<MenuNode[]>([]);
  const openParent = useMemo(
    () => topTabs.find((t) => String(t.id) === String(openParentId) && !isTopLeafTab(t)),
    [topTabs, openParentId],
  );
  /** 下拉各级列：首列 openParent.children，其后依次是 cascadePath 中各非叶子父节点的 children */
  const dropdownColumns = useMemo(() => {
    if (!openParent) return [];
    const cols: MenuNode[][] = [openParent.children || []];
    for (const node of cascadePath) {
      if (hasChildren(node)) cols.push(node.children || []);
    }
    return cols.filter((col) => col.length > 0);
  }, [openParent, cascadePath]);
  /** 当前下拉所属一级菜单下已确认选中的叶子（仅叶子显示青绿选中文字；父菜单展开态单独用灰底表示，二者互斥） */
  const openSelectedLeaf = useMemo(
    () => (openParent ? getSelectedLeaf(openParent) : null),
    [openParent, getSelectedLeaf],
  );

  const [expanded, setExpanded] = useState(false);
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

  // ---- 头部跟随滚动与横向 FlatList：完全沿用原版骨架（共享 scrollY + activeIndexSV 门控 + pageYsRef 镜像） ----
  const scrollX = useRef(new Animated.Value(0)).current;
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

  /** 滚到目标偏移（默认无动画，立即生效；ref 不存在时缓存待挂载补滚） */
  const scrollPageTo = useCallback((key: string, y: number, animated = false) => {
    const ref = pageRefs.current[key];
    if (!ref) {
      pendingYRef.current[key] = y;
      return;
    }
    const maxY = pageMaxYRef.current[key];
    const target = maxY == null ? y : Math.min(y, maxY);
    ref.scrollTo?.({ y: target, animated });
    pageYsRef.current[key] = target;
  }, []);

  /** 头部卡片与内容白卡间距；吸顶偏移用于手动滚动时头部自然收起停住（沿用原版 collapseStyle） */
  const cardGap = scaleSizeH(CARD_GAP);
  const stickyY = Math.max(headerH + cardGap - insets.top - STICKY_NICK_H, 0);
  const padTop = headerH + cardGap + tabBarH;
  const pageMinHeight = contentH > 0 ? contentH + stickyY : 0;

  /** 共享头部+tab 栏悬浮层：与原版一致，随共享 scrollY 平移，手动滚动吸顶后停住 */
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
  }, [stickyY, insets.top]);
  const tabRadius = scaleSizeW(20);
  const tabsWrapStyle = useAnimatedStyle(() => {
    const sy = Math.max(stickyY, 1);
    return {
      borderTopLeftRadius: interpolate(scrollY.value, [sy - tabRadius, sy], [tabRadius, 0], Extrapolation.CLAMP),
      borderTopRightRadius: interpolate(scrollY.value, [sy - tabRadius, sy], [tabRadius, 0], Extrapolation.CLAMP),
    };
  }, [stickyY, tabRadius]);

  /**
   * 目标页应滚到的位置（完全沿用原版 resolveTargetY）：
   * 头部位置完全共享（h = min(当前y, 吸顶点)，当前在顶部时目标页也在顶部，不主动吸顶），
   * 各 tab 内容只记忆「吸顶之后多滚的部分」（extra = max(记忆y − 吸顶点, 0)）。
   */
  const resolveTargetY = useCallback(
    (savedY: number, curY: number) => {
      const h = Math.min(Math.max(curY, 0), stickyY);
      const extra = Math.max(savedY - stickyY, 0);
      return h + extra;
    },
    [stickyY],
  );

  /** 切一级页（与原版 switchTab 一致）：只同步滚动镜像与共享头部 scrollY、一级高亮，不移动 FlatList、不强制吸顶 */
  const switchTab = useCallback(
    (id: number | string, index: number) => {
      const oldY = pageYsRef.current[String(activeTabRef.current)] || 0;
      const key = String(id);
      const saved = pageYsRef.current[key] || 0;
      const y = resolveTargetY(saved, oldY);
      if (Math.abs(y - saved) > 0.5) {
        pageYsRef.current[key] = y;
        scrollPageTo(key, y);
      }
      activeIndexSV.value = index;
      activeIndexRef.current = index;
      activeTabRef.current = id;
      scrollY.value = Math.abs(y - oldY) > 0.5 ? withTiming(y, { duration: 180 }) : y;
      setActiveTab(id);
    },
    [resolveTargetY, activeIndexSV, scrollY, scrollPageTo],
  );

  /** 横滑一开始就预先把目标页调整到共享位置（与原版一致），避免新页滑入时露出头部留白再跳上去 */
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

  // 占位 tab 同步（数据异步回来后 activeTab 仍为占位 -2 或不在一级 tab 中，切到第 0 个一级菜单，topIndex 恒为 0）
  useEffect(() => {
    if (topTabs.length && !topTabs.some((t) => String(t.id) === String(activeTabRef.current))) {
      activeTabRef.current = initialSelection.topId;
      setActiveTab(initialSelection.topId);
      activeIndexRef.current = initialSelection.topIndex;
      activeIndexSV.value = initialSelection.topIndex;
      swiperRef.current?.scrollToOffset({ offset: initialSelection.topIndex * windowWidth, animated: false });
      scrollX.setValue(initialSelection.topIndex * windowWidth);
      scrollY.value = 0;
    }
  }, [topTabs, initialSelection, windowWidth, activeIndexSV, scrollX, scrollY]);

  /** 头部拖动手势（与原版一致）：纵向拖动转发给当前 tab 页滚动；横向拖动吞掉避免穿透误切页 */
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

  /** tab 栏手势（与原版一致）：只接管纵向拖动；横向留给 tab 栏自身横滑 */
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
    setCascadePath([]);
  }, []);

  /**
   * 打开下拉时仅保证下拉面板完整落在屏幕可视范围内（不吸顶）：
   * 未吸顶且 tab 栏太靠屏幕底部时，原生平滑滚出刚好放下拉的高度（严格不超过 stickyY，也不贴成吸顶），
   * 空间已够则完全不动。纵向只滚当前静止页，由本页 onScroll 1:1 驱动头部。
   */
  const ensureDropdownFits = useCallback(() => {
    const key = String(activeTabRef.current);
    const curY = pageYsRef.current[key] ?? 0;
    const sy = Math.max(stickyY, 0);
    const h = Math.min(Math.max(curY, 0), sy);
    const tabsBottom = padTop - h;
    const panelH = scaleSizeH(256) + scaleSizeH(16);
    const viewportH = viewportHRef.current || contentH;
    if (!viewportH || tabsBottom + panelH <= viewportH) return;
    const needY = padTop + panelH - viewportH;
    const targetY = Math.min(Math.max(needY, curY, 0), sy);
    if (targetY > curY + 0.5) scrollPageTo(key, targetY, true);
  }, [padTop, stickyY, contentH, scrollPageTo]);

  /**
   * 点一级 tab（先不做吸顶，只做选择规则）：
   * - menuType === 1（叶子 tab）：设为当前选中项、收起下拉、切到该一级页并同步一级高亮，不强制吸顶。
   * - menuType !== 1（父菜单）：只展开/收起下拉，绝不修改选中项、不改变一级高亮、不切换正文页；
   *   仅做下拉可视空间保障（ensureDropdownFits），不做吸顶。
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
        const far = Math.abs(index - activeIndexRef.current) > 1;
        if (index !== activeIndexRef.current) {
          swiperRef.current?.scrollToOffset({ offset: index * windowWidth, animated: !far });
          // 跨多页非动画瞬跳时原生 onScroll 可能不回调，显式同步 scrollX 保证指示器与目标页一致
          if (far) scrollX.setValue(index * windowWidth);
        }
        switchTab(top.id, index);
        return;
      }

      // 父菜单：只展开/收起下拉，绝不修改选中叶子、一级高亮或当前正文页
      if (String(openParentId) === String(top.id)) {
        closeDropdown();
        return;
      }

      // 展开该父菜单下拉：回显该父菜单自己记忆的选中叶子所在完整路径
      const currentLeaf = getSelectedLeaf(top);
      setCascadePath(buildCascadePath(top, currentLeaf));
      setOpenParentId(top.id);
      ensureDropdownFits();
    },
    [openParentId, getSelectedLeaf, closeDropdown, switchTab, ensureDropdownFits, windowWidth, scrollX],
  );

  /**
   * 下拉项点击（只做二态：无子级叶子才确认选中；有子级只展开）：
   * - 有子级：仅更新 cascadePath 展开链（截断当前层之后的列），不改选中叶子、不改一级高亮、不动正文、不关下拉。
   * - 无子级叶子：写入该一级记忆的选中叶子并收起下拉；跨一级则切到所属一级页，同一级则按原规则保持位置（不点击吸顶）。
   */
  const onPickMenuNode = useCallback(
    (node: MenuNode, level: number) => {
      if (!openParent) return;

      if (hasChildren(node)) {
        setCascadePath((prev) => [...prev.slice(0, level), node]);
        return;
      }

      const topKey = String(openParent.id);
      setSelectedLeafMap((prev) =>
        prev[topKey] && String(prev[topKey].id) === String(node.id)
          ? prev
          : { ...prev, [topKey]: node },
      );
      closeDropdown();
      const idx = topTabs.findIndex((t) => String(t.id) === topKey);
      if (idx < 0) return;

      if (idx === activeIndexRef.current) {
        // 同页换叶子：未吸顶时位置完全不动（不吸顶）；已吸顶且读进正文较深时平滑回到吸顶位置看新正文顶部
        const key = topKey;
        const curY = pageYsRef.current[key] ?? scrollY.value;
        if (curY > stickyY + 0.5) scrollPageTo(key, stickyY, true);
        return;
      }

      const far = Math.abs(idx - activeIndexRef.current) > 1;
      swiperRef.current?.scrollToOffset({ offset: idx * windowWidth, animated: !far });
      if (far) scrollX.setValue(idx * windowWidth);
      switchTab(openParent.id, idx);
    },
    [openParent, topTabs, closeDropdown, switchTab, scrollY, stickyY, scrollPageTo, windowWidth, scrollX],
  );

  /** 横滑结束落到某一级页：与原版 onSwipeEnd 一致走 switchTab 同步（不做点击吸顶） */
  const onSwipeEnd = useCallback(
    (e: { nativeEvent: { contentOffset: { x: number } } }) => {
      preparedRef.current = -1;
      const i = Math.round(e.nativeEvent.contentOffset.x / windowWidth);
      const t = topTabs[i];
      if (t && (i !== activeIndexRef.current || String(t.id) !== String(activeTabRef.current))) {
        closeDropdown();
        switchTab(t.id, i);
      }
    },
    [topTabs, windowWidth, closeDropdown, switchTab],
  );

  /** 慢速拖动松手无惯性时 iOS 可能不发 onMomentumScrollEnd：兜底在 dragEnd 同步一级高亮/当前页，避免下划线动了而文字高亮不动 */
  const onSwipeEndDrag = useCallback(
    (e: { nativeEvent: { contentOffset: { x: number }; velocity?: { x?: number } } }) => {
      const vx = e.nativeEvent.velocity?.x || 0;
      if (Math.abs(vx) > 0.05) return; // 有惯性继续滑动的交给 onMomentumScrollEnd 收尾
      preparedRef.current = -1;
      const i = Math.round(e.nativeEvent.contentOffset.x / windowWidth);
      const t = topTabs[i];
      if (t && (i !== activeIndexRef.current || String(t.id) !== String(activeTabRef.current))) {
        closeDropdown();
        switchTab(t.id, i);
      }
    },
    [topTabs, windowWidth, closeDropdown, switchTab],
  );

  // 当前激活的一级 tab（高亮与文字态直接跟随 activeTab，指示器跟随 scrollX 连续插值，与原版 WebsiteTabs 一致）
  const activeTopTab = useMemo(() => {
    return topTabs.find((t) => String(t.id) === String(activeTab)) || topTabs[0];
  }, [topTabs, activeTab]);

  const [layouts, setLayouts] = useState<Record<string, { x: number; w: number }>>({});
  const tabScrollRef = useRef<ScrollView>(null);
  const activeLayout = activeTopTab ? layouts[String(activeTopTab.id)] : undefined;
  const orderedLayouts = topTabs.map((t) => layouts[String(t.id)]);
  const layoutsReady = orderedLayouts.length > 0 && orderedLayouts.every(Boolean);
  // 固定 Animated 节点引用：避免开关下拉/换叶子重渲染时拆建原生 onScroll 监听导致 scrollX 丢帧、指示器卡住
  const pagerOnScroll = useMemo(
    () => Animated.event([{ nativeEvent: { contentOffset: { x: scrollX } } }], { useNativeDriver: true }),
    [scrollX],
  );
  const position = useMemo(
    () => (windowWidth > 0 ? Animated.divide(scrollX, windowWidth) : null),
    [scrollX, windowWidth],
  );
  const indicatorTranslateX = useMemo(() => {
    if (!position || !layoutsReady || topTabs.length < 2) return null;
    return position.interpolate({
      inputRange: topTabs.map((_, i) => i),
      outputRange: topTabs.map((t) => {
        const l = layouts[String(t.id)] || { x: 0, w: 0 };
        return l.x + (l.w - scaleSizeW(24)) / 2;
      }),
      extrapolate: 'clamp',
    });
  }, [position, layoutsReady, topTabs, layouts]);

  const onTabItemLayout = useCallback((id: number | string, x: number, w: number) => {
    setLayouts((prev) => {
      const cur = prev[String(id)];
      if (cur && cur.x === x && cur.w === w) return prev;
      return { ...prev, [String(id)]: { x, w } };
    });
  }, []);

  // 激活一级 tab 不在可视区域时自动横滑居中露出（与 WebsiteTabs 一致）
  useEffect(() => {
    if (!activeTopTab || !activeLayout) return;
    const target = Math.max(activeLayout.x + activeLayout.w / 2 - windowWidth / 2, 0);
    tabScrollRef.current?.scrollTo({ x: target, animated: true });
  }, [activeTopTab, activeLayout, windowWidth]);

  // ---- 状态栏：顶部头图/青绿底白图标，手动滚动吸顶后白底切黑图标（与 nickOverlay 同一 scrollY 阈值） ----
  const onStickyBarStyle = useCallback((dark: boolean) => {
    StatusBar.setBarStyle(dark ? 'dark-content' : 'light-content');
  }, []);
  useAnimatedReaction(
    () => stickyY > 0 && scrollY.value >= stickyY - 1,
    (dark, prev) => {
      if (dark !== prev) runOnJS(onStickyBarStyle)(dark);
    },
    [stickyY, scrollY, onStickyBarStyle],
  );
  useFocusEffect(
    useCallback(() => {
      const dark = stickyY > 0 && scrollY.value >= stickyY - 1;
      StatusBar.setBarStyle(dark ? 'dark-content' : 'light-content');
      return () => {
        StatusBar.setBarStyle('dark-content');
        closeDropdown();
      };
    }, [closeDropdown, stickyY, scrollY]),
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

  // 头部卡片（与格陵兰设计稿一致，onLayout 幂等回传父级尺寸）
  const headerCards = (
    <>
      {/* Logo + 企业名 + 认证标（金V=实地核查 LOCATION / 蓝V=基础认证，与企业主页口径一致） */}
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
            <AppImage source={locationVerified ? CERT_GOLD_ICON : CERT_BLUE_ICON} style={styles.certIcon} contentFit="contain" />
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
            style={[styles.aboutDesc, aboutLines === 0 && styles.aboutMeasuring]}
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
    </>
  );

  // 父菜单级联下拉面板：挂在共享 headerOverlay 内，紧贴 tabsWrap 底部
  const dropdownPanel =
    !!openParent && dropdownColumns.length > 0 ? (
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
                  {col.map((item) => {
                    const label = itemLabel(item);
                    // 展开态：严格按 cascadePath[level] 的 id 匹配（每个非空列最多一项，与右侧子列一一对应）
                    const expandedNode = cascadePath[level];
                    const isExpanded = !hasChildren(item)
                      ? false
                      : !!expandedNode && String(expandedNode.id) === String(item.id);
                    // 选中态：严格按当前已确认叶子的 id 匹配且必须是无子级叶子（父菜单永不染选中色，重名也不串台）
                    const isSelectedLeaf =
                      !hasChildren(item) &&
                      !!openSelectedLeaf &&
                      String(item.id) === String(openSelectedLeaf.id);
                    return (
                      <TouchableOpacity
                        key={String(item.id)}
                        activeOpacity={0.7}
                        style={[styles.dropdownItem, isExpanded && styles.dropdownItemExpanded]}
                        onPress={() => onPickMenuNode(item, level)}
                      >
                        <Text
                          style={[
                            styles.dropdownItemText,
                            isExpanded && styles.dropdownItemTextExpanded,
                            isSelectedLeaf && styles.dropdownItemTextSelected,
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
    ) : null;

  return (
    <SafeView backgroundColor={PAGE_BG}>
      <StatusBar barStyle="light-content" />
      <View style={styles.flex1} onLayout={(e) => setContentH(e.nativeEvent.layout.height)}>
        {/* tab 内容：与原版一致横向 Animated.FlatList 分页，各页内层自滚动并记忆位置 */}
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
          onScroll={pagerOnScroll}
          onMomentumScrollEnd={onSwipeEnd}
          onScrollEndDrag={onSwipeEndDrag}
          scrollEventThrottle={16}
          renderItem={renderPage}
          windowSize={Math.max(topTabs.length + 1, 3)}
          extraData={selectedLeafMap}
        />

        {/* 下拉展开时点击内容区遮罩收起（zIndex 低于共享头部 tab 栏，不影响切换 tab / 返回 / 分享） */}
        {!!openParent && <Pressable style={styles.dropdownBackdrop} onPress={closeDropdown} />}

        {/* 共享头部 + tab 栏悬浮层：随 scrollY 1:1 平移，手动滚动吸顶后 tab 栏钉住 */}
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
            {/* 还原 Figma Rectangle 557 Alpha 蒙版：0~61.62% 不透明，61.62%~97.77% 线性渐隐融入 #008781 底色，消除底部硬切线 */}
            <LinearGradient
              colors={['rgba(0,135,129,0)', 'rgba(0,135,129,0)', 'rgba(0,135,129,0.98)', PAGE_BG]}
              locations={[0, 0.6162, 0.9777, 1]}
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
            {headerCards}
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
                      const isTabActive = !!activeTopTab && String(t.id) === String(activeTopTab.id);
                      const isDropOpen = String(openParentId) === String(t.id);
                      const hasDrop = !isTopLeafTab(t);
                      return (
                        <TouchableOpacity
                          key={String(t.id)}
                          activeOpacity={0.7}
                          onPress={() => onTabPress(t, i)}
                          onLayout={(e) => {
                            const { x, width } = e.nativeEvent.layout;
                            onTabItemLayout(t.id, x, width);
                          }}
                        >
                          <View style={styles.tabInner}>
                            <Text
                              style={[styles.tabText, isTabActive ? styles.tabTextActive : styles.tabTextInactive]}
                              numberOfLines={1}
                            >
                              {nodeTitle(t)}
                            </Text>
                            {hasDrop && (
                              <View style={[styles.tabArrow, isDropOpen && { transform: [{ rotate: '180deg' }] }]}>
                                <ChevronDownIcon size={10} color={isTabActive || isDropOpen ? GLL_TEAL : '#6C6C6C'} />
                              </View>
                            )}
                          </View>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                  <View style={styles.indicatorLayer} pointerEvents="none">
                    {indicatorTranslateX ? (
                      <Animated.View
                        style={[
                          styles.tabsIndicator,
                          {
                            transform: [{ translateX: indicatorTranslateX }],
                          },
                        ]}
                      />
                    ) : (
                      !!activeLayout && (
                        <View
                          style={[
                            styles.tabsIndicator,
                            { left: activeLayout.x + (activeLayout.w - scaleSizeW(24)) / 2 },
                          ]}
                        />
                      )
                    )}
                  </View>
                </View>
              </ScrollView>
              <View style={styles.tabsDivider} />
            </View>
          </Reanimated.View>

          {dropdownPanel}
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
        gold={locationVerified}
        since={locationVerified ? data?.locationAuthTime : data?.checkTime}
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
  pagerPage: {
    flex: 1,
    backgroundColor: PAGE_BG,
    overflow: 'hidden',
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
    backgroundColor: PAGE_BG,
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
    bottom: 0,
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
  dropdownItemExpanded: {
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
  dropdownItemTextExpanded: {
    color: '#333333',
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
