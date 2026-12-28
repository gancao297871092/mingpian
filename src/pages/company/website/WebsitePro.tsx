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
import AppImage from '@/components/AppImage';
import { GestureViewer } from 'react-native-gesture-image-viewer';
import { PreviewBadge, PreviewSaveButton } from '@/components/preview/ImagePreviewControls';
import Reanimated, {
  Extrapolation,
  interpolate,
  makeMutable,
  runOnJS,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  type SharedValue,
} from 'react-native-reanimated';
import Toast from 'react-native-toast-message';
import { useNavigation } from '@react-navigation/native';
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
  PRIMARY,
  SectionLabel,
  SHOW_DYNAMICS_TAB,
  stripHtml,
  useCompanyMain,
  websiteCard,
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
  /** 本页真实原生偏移（只由本页 onScroll worklet 在 UI 线程写入，JS 侧同步可读） */
  pageYSV: SharedValue<number>;
  onScrollJS: (key: string, y: number) => void;
  onDragBeginJS: (key: string) => void;
  /** 内容尺寸变化（用于计算该页可滚动上限，切换 tab 时夹紧目标偏移） */
  onContentSize: (key: string, height: number) => void;
}

/** 单个 tab 页的滚动监听：pageYSV 记录本页真实偏移，仅当前页驱动头部共享 scrollY（与原生偏移 1:1 同步） */
function usePageScrollHandler(ctx: PageScrollCtx) {
  const { index, tabKey, activeIndexSV, scrollY, pageYSV, onScrollJS, onDragBeginJS } = ctx;
  return useAnimatedScrollHandler({
    onScroll: (e) => {
      pageYSV.value = e.contentOffset.y;
      if (activeIndexSV.value === index) scrollY.value = e.contentOffset.y;
      runOnJS(onScrollJS)(tabKey, e.contentOffset.y);
    },
    onBeginDrag: () => {
      runOnJS(onDragBeginJS)(tabKey);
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
  menuType?: number;
  menuContent?: any;
  mdName?: string;
  content?: any;
  children?: MenuNode[];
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

function itemLabel(item?: MenuNode | null): string {
  if (!item) return '';
  return String(item.menuName || item.mdName || '');
}

function nodeTitle(node?: MenuNode | null): string {
  return itemLabel(node);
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

/**
 * 企业官网升级版（figma 10/企业官网升级版 2932:6699，浅色卡片化官网，对齐小程序 feeView）
 * 骨架沿用原版：横向 Animated.FlatList + 列表外共享头部悬浮层 + scrollY 由当前页真实 onScroll 驱动（切页无独立假动画）+ scrollX 指示器联动；
 * 一级菜单支持多级下拉选择（仅无子级叶子确认选中），本阶段暂不开启点击吸顶（手动滚动仍按原版自然收起吸顶）。
 */
export default function WebsitePro({ cpId }: WebsiteProProps) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const { data } = useCompanyMain(cpId);
  const contactRef = useRef<BottomSheetModal>(null);

  /** 一级菜单 tab 列表（menuType 1 叶子 + menuType 3 父菜单原样保留，带下拉；过滤无叶子的空父菜单） */
  const topTabs: MenuNode[] = useMemo(() => {
    if (!data) return [{ id: -2, menuName: '企业信息', menuType: 1 }];
    const tree: MenuNode[] = Array.isArray(data.treeVOList) ? data.treeVOList : [];
    const list = tree.filter((node) => !!findFirstLeaf(node));
    const modules: MenuNode[] = (data.moduleList || []).map((o: any) => ({
      id: `m_${o.id}`,
      mdName: o.mdName,
      menuType: 1,
      content: o.content,
    }));
    const all: MenuNode[] = [
      ...list,
      ...modules,
      // 「最新动态」tab 已隐藏（common.tsx 中 SHOW_DYNAMICS_TAB 置 true 即还原）
      ...(SHOW_DYNAMICS_TAB ? [{ id: -1, menuName: '最新动态', menuType: 1 }] : []),
    ];
    return all.length ? all : [{ id: -2, menuName: '企业信息', menuType: 1 }];
  }, [data]);

  /**
   * 初次选中优化（不沿用小程序 findFirstMenuType1）：
   * - 一级固定从商家配置的第 0 个菜单开始（如格陵兰「走进格陵兰」、多级企业「产品中心」），
   *   不再因为第 0 个是父菜单(menuType=3)就越过它去选后面的 menuType=1（如直接跳到「设备展示」「联系我们」）；
   * - 正文叶子取该一级子树内深度优先第一个无子级叶子（与首次打开下拉回显的叶子完全一致）；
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

  // 一级列表变化（接口返回 / 刷新）时补齐并校验每个一级 tab 的记忆叶子：只补缺失/失效项，绝不清空用户已选的其他一级叶子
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
  /** 当前下拉所属一级菜单下已确认选中的叶子（仅叶子显示主题色选中文字；父菜单展开态单独用灰底表示，二者互斥） */
  const openSelectedLeaf = useMemo(
    () => (openParent ? getSelectedLeaf(openParent) : null),
    [openParent, getSelectedLeaf],
  );

  const [expanded, setExpanded] = useState(false);
  /** 关于企业正文未截断时的行数（0 = 未测量）；>5 才显示展开/收起 */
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
  const activeIndexSV = useSharedValue(initialSelection.topIndex);
  const activeIndexRef = useRef(initialSelection.topIndex);
  /** 各 tab 内容滚动偏移镜像（只由真实 onScroll 回传更新，绝不人为预写） */
  const pageYsRef = useRef<Record<string, number>>({});
  /** 各 tab 的 UI 线程真实偏移 SharedValue（makeMutable 只读镜像，onScroll worklet 同步写入） */
  const pageYSVsRef = useRef<Record<string, SharedValue<number>>>({});
  /** 各 tab 内层滚动容器引用（切 tab 补滚到吸顶点用） */
  const pageRefs = useRef<Record<string, any>>({});
  /** 各 tab 可滚动上限（contentSize − 视口高），用于夹紧切 tab 的目标偏移 */
  const pageMaxYRef = useRef<Record<string, number>>({});
  /** 目标页尚未挂载时缓存的目标偏移（FlatList 懒挂载，切到远处 tab 时还拿不到 ref） */
  const pendingYRef = useRef<Record<string, number>>({});
  const viewportHRef = useRef(0);
  viewportHRef.current = contentH;

  const getPageYSV = useCallback((key: string): SharedValue<number> => {
    let sv = pageYSVsRef.current[key];
    if (!sv) {
      sv = makeMutable(pageYsRef.current[key] ?? 0);
      pageYSVsRef.current[key] = sv;
    }
    return sv;
  }, []);

  /** 读取某页当前真实原生偏移（优先 UI 线程 onScroll 同步值，JS 读取最新无 runOnJS 延迟） */
  const getRealPageY = useCallback((key: string): number => {
    const sv = pageYSVsRef.current[key];
    if (sv) return sv.value;
    return pageYsRef.current[key] ?? 0;
  }, []);

  /** 把目标页待对齐的偏移补滚一次；pending 只有在真实 onScroll 确认到达后才清除 */
  const applyPendingY = useCallback((key: string) => {
    const pending = pendingYRef.current[key];
    const ref = pageRefs.current[key];
    if (pending == null || !ref) return;
    const maxY = pageMaxYRef.current[key];
    const target = maxY == null ? pending : Math.min(pending, maxY);
    ref.scrollTo?.({ y: target, animated: false });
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
    const pending = pendingYRef.current[key];
    if (pending != null) {
      const maxY = pageMaxYRef.current[key];
      const reachedTarget = Math.abs(y - pending) <= 1;
      const reachedMaxLimit = maxY != null && pending > maxY && y >= maxY - 1;
      if (reachedTarget || reachedMaxLimit) delete pendingYRef.current[key];
    }
  }, []);

  /** 手指开始拖动某页：立即取消该页未完成的程序补滚，避免后续 onContentSize 抢用户滚动 */
  const onDragBeginJS = useCallback((key: string) => {
    delete pendingYRef.current[key];
  }, []);

  const onPageContentSize = useCallback(
    (key: string, h: number) => {
      pageMaxYRef.current[key] = Math.max(h - (viewportHRef.current || 0), 0);
      applyPendingY(key);
    },
    [applyPendingY],
  );

  /**
   * 滚到目标偏移：返回实际下发给原生的目标值（按已知 maxY 夹紧）。
   * 非动画对齐滚动会记入 pendingYRef，直到真实 onScroll 确认到达（或到达 maxY 上限）才清除，
   * 防止目标页内容高度尚未布局完成被原生夹回 0 后无人补滚。
   */
  const scrollPageTo = useCallback((key: string, y: number, animated = false): number => {
    const maxY = pageMaxYRef.current[key];
    const target = maxY == null ? y : Math.min(y, maxY);
    if (!animated) pendingYRef.current[key] = target;
    else delete pendingYRef.current[key];
    const ref = pageRefs.current[key];
    if (!ref) return target;
    ref.scrollTo?.({ y: target, animated });
    return target;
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
  /**
   * 目标页对齐偏移（保证 H(y) 与当前头部收起进度完全一致，切换前后头部像素不动）：
   * - 未吸顶（h < stickyY）：y = h，头部不动，目标页正文白卡顶恰好贴在 tab 栏底下；
   * - 已吸顶（h = stickyY）：y = stickyY + extra，目标页记忆吸顶后多滚的部分，H(y) 仍为 stickyY 头部不动。
   */
  const resolveAlignedY = useCallback(
    (savedY: number, curY: number) => {
      const sy = Math.max(stickyY, 0);
      const h = Math.min(Math.max(curY, 0), sy);
      const extra = sy > 0 && h >= sy ? Math.max(savedY - sy, 0) : 0;
      return h + extra;
    },
    [stickyY],
  );

  /**
   * 切一级页（无 withTiming 假动画）：
   * 先把 activeIndexSV 切到目标页（目标页随后的真实 onScroll 直接在 UI 线程接管共享 scrollY），
   * 再原生非动画滚到对齐偏移 target 并一次性把 scrollY 对齐到同一 target；
   * 若原生被内容高度临时夹紧，pendingYRef 补滚 + 真实 onScroll 会把 scrollY 校正为真实原生偏移，二者恒同步。
   */
  const switchTab = useCallback(
    (id: number | string, index: number) => {
      const prevKey = String(activeTabRef.current);
      const key = String(id);
      const oldY = prevKey === key
        ? getRealPageY(key)
        : (pageYSVsRef.current[prevKey] ? getRealPageY(prevKey) : (scrollY.value || 0));
      const saved = getRealPageY(key);
      const y = resolveAlignedY(saved, oldY);

      activeIndexSV.value = index;
      activeIndexRef.current = index;
      activeTabRef.current = id;

      const targetY = scrollPageTo(key, y, false);
      scrollY.value = targetY;

      setActiveTab(id);
    },
    [resolveAlignedY, getRealPageY, activeIndexSV, scrollY, scrollPageTo],
  );

  /** 横滑一开始就预先把目标页调整到共享位置，避免新页滑入时露出头部留白再跳上去 */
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
      const curY = getRealPageY(String(topTabs[cur]?.id));
      const tKey = String(topTabs[target].id);
      const saved = getRealPageY(tKey);
      const y = resolveAlignedY(saved, curY);
      if (Math.abs(y - saved) > 0.5 || pendingYRef.current[tKey] != null) {
        scrollPageTo(tKey, y, false);
      }
    });
    return () => scrollX.removeListener(id);
  }, [scrollX, windowWidth, topTabs, resolveAlignedY, getRealPageY, scrollPageTo]);

  // 数据异步回来后一级 tab 从占位 -2 变为真实列表：切到第 0 个一级菜单（topIndex 恒为 0），同步高亮与 FlatList 页码
  useEffect(() => {
    if (topTabs.length && !topTabs.some((t) => String(t.id) === String(activeTabRef.current))) {
      activeTabRef.current = initialSelection.topId;
      setActiveTab(initialSelection.topId);
      activeIndexRef.current = initialSelection.topIndex;
      activeIndexSV.value = initialSelection.topIndex;
      swiperRef.current?.scrollToOffset({ offset: initialSelection.topIndex * windowWidth, animated: false });
      scrollX.setValue(initialSelection.topIndex * windowWidth);
      const targetY = scrollPageTo(String(initialSelection.topId), 0, false);
      scrollY.value = targetY;
    }
  }, [topTabs, initialSelection, windowWidth, activeIndexSV, scrollX, scrollY, scrollPageTo]);

  /** 头部拖动手势：纵向拖动转发给当前 tab 页滚动（带动头部收起）；横向拖动吞掉，避免穿透到底层 pager 误切 tab */
  const dragStartY = useRef(0);
  const headerPan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dy) > 5 || Math.abs(g.dx) > 10,
      onPanResponderGrant: () => {
        dragStartY.current = getRealPageY(String(activeTabRef.current));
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
        dragStartY.current = getRealPageY(String(activeTabRef.current));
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
   * 未吸顶且 tab 栏太靠屏幕底部时，原生平滑滚出刚好放下拉的高度（严格不超过 stickyY），空间已够则完全不动。
   */
  const ensureDropdownFits = useCallback(() => {
    const key = String(activeTabRef.current);
    const curY = getRealPageY(key);
    const sy = Math.max(stickyY, 0);
    const h = Math.min(Math.max(curY, 0), sy);
    const tabsBottom = padTop - h;
    const panelH = scaleSizeH(256) + scaleSizeH(16);
    const viewportH = viewportHRef.current || contentH;
    if (!viewportH || tabsBottom + panelH <= viewportH) return;
    const needY = padTop + panelH - viewportH;
    const targetY = Math.min(Math.max(needY, curY, 0), sy);
    if (targetY > curY + 0.5) scrollPageTo(key, targetY, true);
  }, [padTop, stickyY, contentH, scrollPageTo, getRealPageY]);

  /**
   * 点一级 tab（先不做点击吸顶，只做选择规则）：
   * - 叶子 tab（menuType === 1 或无子级）：设为选中项、收起下拉、切到该一级页并同步高亮，不强制吸顶。
   * - 父菜单：只展开/收起下拉，绝不修改选中项、不改变一级高亮、不切换正文页；仅保障下拉可视空间。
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
        const curY = getRealPageY(key);
        if (curY > stickyY + 0.5) scrollPageTo(key, stickyY, true);
        return;
      }

      const far = Math.abs(idx - activeIndexRef.current) > 1;
      swiperRef.current?.scrollToOffset({ offset: idx * windowWidth, animated: !far });
      if (far) scrollX.setValue(idx * windowWidth);
      switchTab(openParent.id, idx);
    },
    [openParent, topTabs, closeDropdown, switchTab, stickyY, scrollPageTo, getRealPageY, windowWidth, scrollX],
  );

  /** 横滑结束：落到整页后切换一级 tab（与原版一致走 switchTab，不做点击吸顶） */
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

  // ---- 一级 tab 栏：视觉沿用原版 WebsiteTabs，文字高亮跟随 activeTab，指示器跟随 scrollX 连续插值 ----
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

  useEffect(() => {
    if (!activeTopTab || !activeLayout) return;
    const target = Math.max(activeLayout.x + activeLayout.w / 2 - windowWidth / 2, 0);
    tabScrollRef.current?.scrollTo({ x: target, animated: true });
  }, [activeTopTab, activeLayout, windowWidth]);

  const renderPage = useCallback(
    ({ item: top, index }: { item: MenuNode; index: number }) => {
      const ctx: PageScrollCtx = {
        index,
        tabKey: String(top.id),
        activeIndexSV,
        scrollY,
        pageYSV: getPageYSV(String(top.id)),
        onScrollJS,
        onDragBeginJS,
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
            active
          />
        );
      }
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
              !data && <ActivityIndicator style={styles.contentLoading} color={PRIMARY} />
            ) : (
              <ModuleHtml html={nodeHtml(getSelectedLeaf(top))} onImagePress={onRichImagePress} />
            )}
          </View>
        </HtmlScrollPage>
      );
    },
    [activeIndexSV, scrollY, getPageYSV, onScrollJS, onDragBeginJS, onPageContentSize, windowWidth, padTop, pageMinHeight, registerRef, cpId, data, getSelectedLeaf, onRichImagePress],
  );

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

  // 仅「江苏格陵兰传热科技有限公司」进入青绿专属头版 WebsiteGreenland（上方 hooks 均已执行）；
  // 其它企业走下方原版升级样式（同一套原版 FlatList 骨架 + 多级菜单选择，暂不开启点击吸顶）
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
              <ScrollView ref={tabScrollRef} horizontal showsHorizontalScrollIndicator={false}>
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
                                <ChevronDownIcon size={10} color={isTabActive || isDropOpen ? PRIMARY : '#6C6C6C'} />
                              </View>
                            )}
                          </View>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                  {indicatorTranslateX ? (
                    <Animated.View
                      style={[
                        styles.tabsIndicator,
                        styles.tabsIndicatorAnimated,
                        { transform: [{ translateX: indicatorTranslateX }] },
                      ]}
                    />
                  ) : (
                    activeLayout && (
                      <View
                        style={[
                          styles.tabsIndicator,
                          { left: activeLayout.x + (activeLayout.w - scaleSizeW(24)) / 2 },
                        ]}
                      />
                    )
                  )}
                </View>
              </ScrollView>
              <View style={styles.tabsDivider} />
            </View>
          </Reanimated.View>

          {dropdownPanel}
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
    backgroundColor: PAGE_BG,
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
    gap: scaleSizeW(5),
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
  tabArrow: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  tabsDivider: {
    height: 1,
    marginHorizontal: scaleSizeW(16),
    backgroundColor: 'rgba(217,217,217,0.5)',
  },
  tabsIndicator: {
    position: 'absolute',
    bottom: 0,
    width: scaleSizeW(24),
    height: 3,
    borderRadius: 3,
    backgroundColor: PRIMARY,
  },
  tabsIndicatorAnimated: {
    left: 0,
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
    color: PRIMARY,
  },
  tabsWrap: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: scaleSizeW(20),
    borderTopRightRadius: scaleSizeW(20),
    overflow: 'hidden',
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
