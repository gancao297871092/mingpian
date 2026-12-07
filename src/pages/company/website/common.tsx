import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import AppImage from '@/components/AppImage';
import LinearGradient from 'react-native-linear-gradient';
import Reanimated from 'react-native-reanimated';
import Toast from 'react-native-toast-message';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { API } from '@/api';
import LongHtmlView from '@/components/LongHtmlView';
import VideoPlayerModal from '@/components/VideoPlayerModal';
import { scaleSizeH, scaleSizeW, setSpText, SCREEN_WIDTH } from '@/utils/screenUtils';
import { ossVideoSnapshot } from '@/pages/square/bbsDetail/detailTransform';
import CompanyPostList from '@/pages/my/company/CompanyPostList';
import { BackArrowIcon } from '@/pages/my/myIcons';
import { NavIcon, PlayTriangleIcon, ShareIcon } from './icons';

const BADGE_CHECK_ICON = require('@/assets/company-website/badge-check-icon.png');

export const PRIMARY = '#2962D4';

export interface WebsiteTab {
  id: number | string;
  name: string;
  content?: any;
}

/** 「最新动态」tab 开关：当前下线隐藏（相关代码保留未删），需要还原时改为 true，免费版/升级版官网同时生效 */
export const SHOW_DYNAMICS_TAB: boolean = false;

/** 企业官网详情（/company/main，对齐小程序 freeView/feeView getDetails） */
export function useCompanyMain(cpId: number | string) {
  const [data, setData] = useState<any>(null);
  const load = useCallback(() => {
    return API.company
      .main({ cpId })
      .then((res) => {
        // console.log('company main', res);
        if (res.code === '200' && res.data) setData(res.data);
      })
      .catch(() => { });
  }, [cpId]);
  useEffect(() => {
    load();
  }, [load]);
  return { data, reload: load };
}

export function stripHtml(html?: string): string {
  return (html || '').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim();
}

export function isVideoMedia(item: any): boolean {
  const media = item?.media || item || {};
  if (media.fileType === 'video') return true;
  const url = media.mdUrl || '';
  return /\.(mp4|mov|avi|wmv|flv|mkv)$/i.test(url);
}

export function mediaUrl(item: any): string {
  return item?.media?.mdUrl || item?.mdUrl || '';
}

/** 视频播放地址：优先 mdUrlOss 第一段的 OSS 源站真实视频（CDN 地址可能存的是截帧图，直接播放会黑屏） */
export function mediaVideoUrl(item: any): string {
  const oss = item?.media?.mdUrlOss || item?.mdUrlOss || '';
  const origin = String(oss).split(';')[0];
  return origin || mediaUrl(item);
}

export function mediaThumb(item: any): string {
  const url = mediaUrl(item);
  return isVideoMedia(item) ? ossVideoSnapshot(mediaVideoUrl(item), 1000) : url;
}

/** 悬浮返回按钮（figma Button Group 1：44 白圆 + 阴影，对齐 CompanyPage；animatedStyle 用于吸顶时平移进名称栏） */
export function BackCircle({ onPress, animatedStyle }: { onPress: () => void; animatedStyle?: any }) {
  const insets = useSafeAreaInsets();
  return (
    <Reanimated.View
      style={[styles.backWrap, { top: insets.top + scaleSizeH(7) }, animatedStyle]}
      pointerEvents="box-none"
    >
      <TouchableOpacity activeOpacity={0.7} hitSlop={8} style={styles.backCircle} onPress={onPress}>
        <BackArrowIcon size={20} color="#1A1A1A" />
      </TouchableOpacity>
    </Reanimated.View>
  );
}

/** 头部右上角分享按钮（figma 10/官网：44 白圆玻璃底 + 20 分享图标，与返回键同排；当前仅 UI 占位，点击行为待接） */
export function ShareCircle({ onPress }: { onPress?: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <Reanimated.View
      style={[styles.shareWrap, { top: insets.top + scaleSizeH(7) }]}
      pointerEvents="box-none"
    >
      <TouchableOpacity activeOpacity={0.7} hitSlop={8} style={styles.backCircle} onPress={onPress}>
        <ShareIcon size={20} />
      </TouchableOpacity>
    </Reanimated.View>
  );
}

/** 卡片小节标签：主色竖条 2x14 + 14 加粗标题（figma 10/官网升级版&普通版） */
export function SectionLabel({ title }: { title: string }) {
  return (
    <View style={styles.sectionLabel} pointerEvents="none">
      <View style={styles.sectionLabelBar} />
      <Text style={styles.sectionLabelText}>{title}</Text>
    </View>
  );
}

/** 企业官网白色卡片基础样式（升级版/普通版共用：radius 10、左右内边距 14） */
export const websiteCard = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: scaleSizeW(10),
    paddingHorizontal: scaleSizeW(14),
    paddingTop: scaleSizeH(18),
    paddingBottom: scaleSizeH(20),
  },
  /** 卡片内正文（地址/简介）：14/21 #000 */
  text: {
    fontSize: setSpText(14),
    lineHeight: setSpText(21),
    color: '#000000',
  },
});

/** 企核·实地核查 金色渐变角标（figma 2134:6587 / 10 官网：3px 7px、圆角 5、12/19 #4C3416）；渐变做绝对填充背景，布局走普通 View（LinearGradient 直接布局子元素会少算宽度）；点击提示认证来源 */
export function GoldBadge() {
  return (
    <TouchableOpacity
      activeOpacity={0.8}
      hitSlop={6}
      style={styles.goldBadge}
      onPress={() => Toast.show({ type: 'info', text1: '由阿里云企业四要素认证' })}
    >
      <LinearGradient
        colors={['#FEF4E9', '#FFE4C1']}
        start={{ x: 0, y: 0.5 }}
        end={{ x: 1, y: 0.5 }}
        style={styles.goldBadgeBg}
      />
      <AppImage source={BADGE_CHECK_ICON} style={styles.goldBadgeIcon} contentFit="contain" />
      <Text style={styles.goldBadgeText} numberOfLines={1}>
        企核·实地核查
      </Text>
    </TouchableOpacity>
  );
}

/** 导航按钮（figma 10/官网：74x40 描边 rgba(217,217,217,0.5)、黑图标黑字，升级版/普通版一致） */
export function NavPill({ onPress }: { onPress: () => void }) {
  return (
    <TouchableOpacity activeOpacity={0.8} style={styles.navPill} onPress={onPress}>
      <NavIcon size={16} color="#000000" />
      <Text style={styles.navPillText}>导航</Text>
    </TouchableOpacity>
  );
}

/** 查看联系方式按钮（figma 10/官网：259x40 黑底白字，升级版/普通版一致） */
export function ContactPill({ onPress }: { onPress: () => void }) {
  return (
    <TouchableOpacity activeOpacity={0.8} style={styles.contactPill} onPress={onPress}>
      <Text style={styles.contactPillText}>查看联系方式</Text>
    </TouchableOpacity>
  );
}

interface WebsiteTabsProps {
  tabs: WebsiteTab[];
  activeId: number | string;
  onChange: (tab: WebsiteTab, index: number) => void;
  /** 横向 pager 的 scrollX（传入后指示器/文字颜色随滑动联动，对齐企业主页） */
  scrollX?: Animated.Value;
  pageWidth?: number;
}

/** 模块 tab 栏（横向滚动，gap 34；激活 15 Medium #000，未激活 15 Regular #999；下划线 24×3 圆角；底部分隔线左右留 16、rgba(217,217,217,0.5)；激活项自动滚入可视区域） */
export function WebsiteTabs({ tabs, activeId, onChange, scrollX, pageWidth }: WebsiteTabsProps) {
  const [layouts, setLayouts] = useState<Record<string, { x: number; w: number }>>({});
  const scrollRef = useRef<ScrollView>(null);
  const active = tabs.find((t) => t.id === activeId) || tabs[0];
  const activeLayout = active ? layouts[String(active.id)] : undefined;
  const orderedLayouts = tabs.map((t) => layouts[String(t.id)]);
  const layoutsReady = orderedLayouts.every(Boolean) && orderedLayouts.length > 0;
  const position = scrollX && pageWidth ? Animated.divide(scrollX, pageWidth) : null;
  // 插值至少 2 个元素：仅 1 个 tab 时退回静态指示器
  const animatedIndicator = position && layoutsReady && tabs.length >= 2;

  // 激活 tab 不在可视区域时，横向滚动使其居中可见
  useEffect(() => {
    if (!active || !activeLayout) return;
    const target = Math.max(activeLayout.x + activeLayout.w / 2 - SCREEN_WIDTH / 2, 0);
    scrollRef.current?.scrollTo({ x: target, animated: true });
  }, [active, activeLayout]);

  return (
    <View>
      <ScrollView ref={scrollRef} horizontal showsHorizontalScrollIndicator={false}>
        <View>
          <View style={styles.tabsRow}>
            {tabs.map((t, i) => {
              const isActive = active && t.id === active.id;

              return (
                <TouchableOpacity
                  key={String(t.id)}
                  activeOpacity={0.7}
                  onPress={() => onChange(t, i)}
                  onLayout={(e) => {
                    const { x, width } = e.nativeEvent.layout;
                    setLayouts((prev) => {
                      const cur = prev[String(t.id)];
                      if (cur && cur.x === x && cur.w === width) return prev;
                      return { ...prev, [String(t.id)]: { x, w: width } };
                    });
                  }}
                >
                  <Animated.Text
                    style={[styles.tabText, isActive ? styles.tabTextActive : styles.tabTextInactive]}
                  >
                    {t.name}
                  </Animated.Text>
                </TouchableOpacity>
              );
            })}
          </View>
          {layoutsReady &&
            (animatedIndicator ? (
              <Animated.View
                style={[
                  styles.tabsIndicator,
                  styles.tabsIndicatorAnimated,
                  {
                    transform: [
                      {
                        translateX: position.interpolate({
                          inputRange: tabs.map((_, i) => i),
                          outputRange: orderedLayouts.map((l) => l.x + (l.w - scaleSizeW(24)) / 2),
                          extrapolate: 'clamp',
                        }),
                      },
                    ],
                  },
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
            ))}
        </View>
      </ScrollView>
      <View style={[styles.tabsDivider]} />
    </View>
  );
}

/** 模块富文本内容（对齐小程序 mp-html）；baseStyle 需稳定引用，避免 LongHtmlView memo 失效 */
export function ModuleHtml({
  html,
  dark,
  onImagePress,
}: {
  html: string;
  dark?: boolean;
  /** 点击富文本图片（查看大图） */
  onImagePress?: (urls: string[], index: number) => void;
}) {
  const baseStyle = useMemo(
    () => ({ ...styles.moduleHtmlBase, ...(dark ? styles.moduleHtmlDark : styles.moduleHtmlLight) }),
    [dark],
  );
  return (
    <LongHtmlView
      html={html}
      contentWidth={SCREEN_WIDTH - scaleSizeW(32)}
      baseStyle={baseStyle}
      onImagePress={onImagePress}
    />
  );
}

/** 最新动态 tab（复用企业主页瀑布流；自身不滚动，内容高度经 onHeight 上报给外层 pager） */
export interface DynamicsTabHandle {
  onEndReached: () => void;
  ensureLoaded: () => void;
}

export const DynamicsTab = forwardRef<
  DynamicsTabHandle,
  { cpId: number | string; active: boolean; onHeight: (h: number) => void }
>(function DynamicsTabInner({ cpId, active, onHeight }, ref) {
  const listRef = useRef<any>(null);
  useImperativeHandle(
    ref,
    () => ({
      onEndReached: () => listRef.current?.onEndReached?.(),
      ensureLoaded: () => listRef.current?.ensureLoaded?.(),
    }),
    [],
  );
  return <CompanyPostList ref={listRef} cpId={cpId} active={active} onHeight={onHeight} />;
});

/** 地图导航（对齐小程序 daohang：优先经纬度，退化地址搜索） */
export function openNavigation(data: any) {
  const lat = Number(data?.latitude);
  const lng = Number(data?.longitude);
  const label = encodeURIComponent(data?.name || data?.address || '公司地址');
  let url = '';
  if (lat && lng) {
    url = Platform.OS === 'ios' ? `maps://?q=${label}&ll=${lat},${lng}` : `geo:${lat},${lng}?q=${label}`;
  } else if (data?.address) {
    const q = encodeURIComponent(data.address);
    url = Platform.OS === 'ios' ? `maps://?q=${q}` : `geo:0,0?q=${q}`;
  }
  if (!url) {
    Toast.show({ type: 'info', text1: '暂无地址信息' });
    return;
  }
  Linking.openURL(url).catch(() => Toast.show({ type: 'info', text1: '未安装可用的地图应用' }));
}

/** 相册项：图片点击预览大图；视频点击全屏预览播放（VideoPlayerModal） */
export function AlbumItem({
  item,
  width,
  height,
  radius,
  onPreview,
}: {
  item: any;
  width: number;
  height: number;
  radius: number;
  onPreview: () => void;
}) {
  const video = isVideoMedia(item);
  const [playerVisible, setPlayerVisible] = useState(false);
  const boxStyle = { width, height, borderRadius: radius };
  return (
    <>
      <TouchableOpacity activeOpacity={0.9} onPress={video ? () => setPlayerVisible(true) : onPreview}>
        <AppImage
          source={{ uri: mediaThumb(item) }}
          recyclingKey={mediaThumb(item)}
          style={[styles.albumBox, boxStyle]}
          contentFit="cover"
          transition={150}
          cachePolicy="memory-disk"
        />
        {video && (
          <View style={styles.albumPlayPill} pointerEvents="none">
            <PlayTriangleIcon size={10} />
          </View>
        )}
      </TouchableOpacity>
      {video && (
        <VideoPlayerModal
          visible={playerVisible}
          uri={mediaVideoUrl(item)}
          onClose={() => setPlayerVisible(false)}
        />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  backWrap: {
    position: 'absolute',
    left: scaleSizeW(16),
    zIndex: 10,
  },
  shareWrap: {
    position: 'absolute',
    right: scaleSizeW(16),
    zIndex: 10,
  },
  backCircle: {
    width: scaleSizeW(44),
    height: scaleSizeW(44),
    borderRadius: scaleSizeW(22),
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOpacity: 0.12,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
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
    backgroundColor: PRIMARY,
  },
  sectionLabelText: {
    fontSize: setSpText(14),
    fontWeight: '700',
    letterSpacing: -0.4,
    color: '#000000',
  },
  goldBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(5),
    paddingHorizontal: scaleSizeW(7),
    paddingVertical: scaleSizeH(3),
    alignSelf: 'flex-start',
    overflow: 'hidden',
    borderRadius: scaleSizeW(5),
  },
  goldBadgeBg: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: scaleSizeW(5),
  },
  goldBadgeText: {
    fontSize: setSpText(12),
    lineHeight: setSpText(19),
    color: '#4C3416',
  },
  goldBadgeIcon: {
    width: scaleSizeW(10),
    height: scaleSizeW(10),
  },
  navPill: {
    width: scaleSizeW(74),
    height: scaleSizeH(40),
    borderRadius: scaleSizeW(20),
    borderWidth: 1,
    borderColor: 'rgba(217,217,217,0.5)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: scaleSizeW(2),
  },
  navPillText: {
    fontSize: setSpText(14),
    lineHeight: setSpText(21),
    color: '#000000',
  },
  contactPill: {
    width: scaleSizeW(259),
    height: scaleSizeH(40),
    borderRadius: scaleSizeW(20),
    backgroundColor: '#000000',
    alignItems: 'center',
    justifyContent: 'center',
  },
  contactPillText: {
    fontSize: setSpText(14),
    color: '#FFFFFF',
  },
  tabsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(34),
    paddingHorizontal: scaleSizeW(16),
    paddingVertical: scaleSizeH(12),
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
  albumBox: {
    backgroundColor: '#F5F5F5',
    overflow: 'hidden',
  },
  moduleHtmlBase: {
    fontSize: setSpText(14),
    lineHeight: setSpText(24),
  },
  moduleHtmlLight: {
    color: '#000000',
  },
  moduleHtmlDark: {
    color: '#FFFFFF',
  },
  albumPlayPill: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    transform: [{ translateX: -scaleSizeW(17) }, { translateY: -scaleSizeH(12) }],
    padding: scaleSizeW(7),
    borderRadius: scaleSizeW(90),
    backgroundColor: 'rgba(0,0,0,0.7)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
