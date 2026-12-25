import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  FlatList,
  Image as RNImage,
  Keyboard,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  type GestureResponderEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { AppTextInput as TextInput } from '@/components/AppTextInput';
import { Image as ExpoImage } from 'expo-image';
import AppImage from '@/components/AppImage';
import ViewShot from 'react-native-view-shot';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import Toast from 'react-native-toast-message';
import type { BottomSheetModal } from '@gorhom/bottom-sheet';
import { useIsFocused, useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import SafeView from '@/components/SafeView';
import NavHeader from '@/components/NavHeader';
import { UserIdentityBadges, type BadgeUser } from '@/components/badge/UserBadge';
import AppBottomSheet from '@/components/AppBottomSheet';
import PersonalPoster from '@/components/posters/PersonalPoster';
import { getCardPhoto, normalizeCardStyle } from '@/components/cards/types';
import { API } from '@/api';
import { useUserStore } from '@/store/user';
import { setFollow, toggleFollow, useFollowStore } from '@/store/follow';
import { scaleSizeH, scaleSizeW, setSpText, SCREEN_WIDTH } from '@/utils/screenUtils';
import { ensureInteractVerified } from '@/utils/interactGuard';
import { storageUtils } from '@/utils/storage';
import type { RootStackParamList } from '@/route/map';

const BLUE = '#075CFF';
const INK = '#17243A';
// 页面底色：设计稿 32.消息详情 整页纯白（对方气泡用 #F5F5F5 区分）
const PAPER = '#FFFFFF';
const MUTED = '#98A1B0';

/** 留言实体（wq_user_message，后端 JSON camelCase） */
interface ChatMessage {
  id: number;
  msgNumber: number;
  userId: number;
  beUserId: number;
  content: string;
  msgTime: string;
  /** 消息类型：1 文字（默认/缺省）/ 2 名片（content=名片ID，渲染名片卡片，点击跳名片详情） */
  msgType?: number;
  /** 接收方已读标记：beMsgStatus=1 已读；只在我方最后一条消息下方显示「已读/未读」 */
  beMsgStatus?: number;
}

type DisplayItem =
  | { kind: 'divider'; key: string; label: string }
  | { kind: 'msg'; key: string; msg: ChatMessage };

const CUSTOM_CARD_TAG = '<custom-card>';

/** 名片消息图片默认宽高比（商务/时尚海报 370:268 ≈ 1.38，onLoad 后替换为真实比例） */
const DEFAULT_CARD_ASPECT = 1.38;

/**
 * 键盘位移策略：iOS 全量手动按键盘高度位移；
 * Android 不做静态 API 版本假设——adjustResize 生效（容器被缩小）时不位移，
 * resize 失效（Android 15+ edge-to-edge / HyperOS 等 ROM）时手动位移，见 onShow 的动态判定。
 */

/** 时间分割线分组间隔：相邻留言超过 5 分钟则再显示一条时间（微信式，对齐 figma 32.消息详情） */
const DIVIDER_GAP_MS = 5 * 60 * 1000;

/** 留言分页大小：初始与加载更多均按 20 条/页（需服务端 /message/open 支持 pageSize 参数） */
const PAGE_SIZE = 20;

/** 解析 `<custom-card>{cardId}&{posterUrl}` 结构的名片留言 */
function parseCardMessage(content: string): { cardId: string; url: string } | null {
  if (!content.includes(CUSTOM_CARD_TAG)) return null;
  const payload = content.split(CUSTOM_CARD_TAG)[1] || '';
  const [cardId, url] = payload.split('&');
  if (!cardId || !url) return null;
  return { cardId, url };
}

/** 名片消息卡片图标（msgType=2 气泡头部） */
function CardMsgIcon() {
  return (
    <Svg width={scaleSizeW(20)} height={scaleSizeH(16)} viewBox="0 0 20 16" fill="none">
      <Rect x={0.5} y={0.5} width={19} height={15} rx={2.5} stroke={BLUE} strokeWidth={1} />
      <Circle cx={6} cy={6} r={2} fill={BLUE} />
      <Path d="M2.8 12.2c.5-1.8 1.7-2.7 3.2-2.7s2.7.9 3.2 2.7" stroke={BLUE} strokeWidth={1} strokeLinecap="round" />
      <Path d="M11.5 5.5h5M11.5 8.5h5M11.5 11.5h3.4" stroke={BLUE} strokeWidth={1} strokeLinecap="round" />
    </Svg>
  );
}

/** 解析 msgType=2 名片消息 content（`cardId` 或 `cardId&海报url`；无 url 时渲染通用名片卡片兜底） */
function parseNewCardMessage(content: string): { cardId: string; url?: string } | null {
  const [cardId, url] = (content || '').split('&');
  if (!cardId?.trim()) return null;
  return { cardId: cardId.trim(), url: url?.trim() || undefined };
}

/** 拉取图片真实宽高比：名片图在渲染前解析高度，避免 onLoad 后二次撑高列表、滚动落点被顶偏 */
function getImageAspect(url: string): Promise<number | null> {
  return new Promise(resolve => {
    RNImage.getSize(
      url,
      (w, h) => resolve(w > 0 && h > 0 ? w / h : null),
      () => resolve(null),
    );
  });
}

/** 批量解析一页留言中名片图片的宽高比（url → w/h；覆盖 msgType=2 新格式与 <custom-card> 历史格式） */
async function resolveCardAspects(list: ChatMessage[]): Promise<Record<string, number>> {
  const urls = list
    .map(m => (m.msgType === 2 ? parseNewCardMessage(m.content || '')?.url : parseCardMessage(m.content || '')?.url))
    .filter((u): u is string => !!u);
  if (urls.length === 0) return {};
  const ratios = await Promise.all(urls.map(getImageAspect));
  const aspects: Record<string, number> = {};
  urls.forEach((u, i) => {
    const r = ratios[i];
    if (r) aspects[u] = r;
  });
  return aspects;
}

/**
 * 解析留言时间：后端格式为 "yyyy/MM/dd HH:mm:ss"（WqUserMessage.msgTime 的 JsonFormat），
 * Hermes 无法解析该非标准格式，统一归一化为 ISO "yyyy-MM-ddTHH:mm:ss" 再构造。
 */
function parseMsgTime(msgTime: string): Date | null {
  if (!msgTime) return null;
  const normalized = msgTime.includes('T') ? msgTime : msgTime.replace(/\//g, '-').replace(' ', 'T');
  const d = new Date(normalized);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** 时间分割线文案（对齐 figma 32.消息详情）：今天 09:36 / 昨天 14:20 / 2026/10/30 09:36 */
function dividerLabel(msgTime: string): string {
  const date = parseMsgTime(msgTime);
  if (!date) return '';
  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const dayDiff = Math.round((startOf(new Date()) - startOf(date)) / 86400000);
  const time = formatHHmm(msgTime);
  if (dayDiff === 0) return `今天 ${time}`;
  if (dayDiff === 1) return `昨天 ${time}`;
  return `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()} ${time}`;
}

function formatHHmm(msgTime: string): string {
  const date = parseMsgTime(msgTime);
  if (!date) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** 32.消息详情：留言模式会话（无 IM；键盘交互对齐 coingetApp chatSession/index.ios.tsx） */
export default function MessageChat() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<RootStackParamList, 'messageDetail'>>();
  const insets = useSafeAreaInsets();
  const isFocused = useIsFocused();
  const peerUserId = route.params?.userId;
  const [msgNumber, setMsgNumber] = useState<number | undefined>(route.params?.msgNumber);

  const myUser = useUserStore(s => s.userInfo?.wqUser);
  const myId = myUser?.id;
  const myAvatar = myUser?.avatar || '';

  /** 对方信息（/common/user/base/info；先用路由参数里的昵称/头像占位，接口返回后覆盖） */
  const [peer, setPeer] = useState<{
    name: string;
    avatar: string;
    cpName: string;
    cpId?: number;
    userType?: number;
    /** 企业认证状态（1/true 已认证，头部公司名后展示认证标识；接口字段 wqUser.authCompany，兼容旧 cpCheckStatus） */
    cpCheckStatus?: number;
    authCompany?: number | boolean;
    /** 昵称后身份标识（V标+企业Logo，取代企业名文字行与「（官方账号）」后缀） */
    badgeUser?: BadgeUser;
  }>({
    name: route.params?.name || '',
    avatar: route.params?.avatar || '',
    cpName: '',
  });

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [initialLoaded, setInitialLoaded] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  // 未发送草稿按「我+对方」会话存本地（MMKV），下次进入自动填入；发送成功即清空。
  // key 必须带 myId：MMKV 是设备级存储，不带我的话同机换账号（C 对 B）会读到别人（A 对 B）的草稿
  const draftKey = myId && peerUserId ? `chat_draft_${myId}_${peerUserId}` : '';
  const [input, setInput] = useState(() => (draftKey ? storageUtils.getString(draftKey) || '' : ''));
  const updateInput = useCallback(
    (text: string) => {
      // JS 限长（去掉原生 maxLength，避免 iOS 拼音组合字母被计入字数提前截断）
      const value = text.slice(0, 500);
      setInput(value);
      if (!draftKey) return;
      if (value) {
        storageUtils.set(draftKey, value);
      } else {
        storageUtils.remove(draftKey);
      }
    },
    [draftKey],
  );
  const [sending, setSending] = useState(false);

  /** 发送预检（/message/check：canSend=0 输入区禁用 + limitTip 灰色提示条；isBlocked=1 被拉黑） */
  const [sendGate, setSendGate] = useState<{ canSend?: number; isBlocked?: number; limitTip?: string } | null>(null);

  /** 发送名片 */
  const [myCards, setMyCards] = useState<any[]>([]);
  const cardSheetRef = useRef<BottomSheetModal>(null);
  const [posterCard, setPosterCard] = useState<any | null>(null);
  const shotRef = useRef<React.ElementRef<typeof ViewShot>>(null);
  /** 海报挂载回调：onLayout 时触发截图，替代固定时延 */
  const posterReadyRef = useRef<(() => void) | null>(null);
  /** 离屏海报的实际布局尺寸（发送前写入消息图片宽高比，保证 scrollToEnd 落点准确） */
  const posterLayoutRef = useRef<{ w: number; h: number } | null>(null);
  /** 名片消息图片的宽高比（按 url 记忆，onLoad 后按真实比例展示） */
  const [cardAspects, setCardAspects] = useState<Record<string, number>>({});

  // ===== 键盘升降：iOS 手动位移；Android 动态判定（resize 生效则交给 resize，否则手动位移）=====
  // translateY 直接承载键盘高度（0~endCoordinates.height）；
  // 输入区与键盘 1:1 上移（插值 [0,500]→[0,-500]）；
  // 列表仅当内容真的被遮住时才上顶，内容底对齐输入区上沿（1:1 插值，见 listShift 注释）
  const translateY = useRef(new Animated.Value(0)).current;
  const layoutHeight = useRef({ keyboard: 0, contentHieght: 0, maxContentHieght: 0, hint: 0 });
  /** 键盘手动位移量：iOS 恒为键盘高；Android 仅在 resize 未生效时为键盘高（resize 生效为 0） */
  const shiftRef = useRef(0);
  /** listWrap 最近一次实测高度（adjustResize 生效时键盘弹起会把它缩小） */
  const lastListHRef = useRef(0);
  /** 键盘关闭状态下的 listWrap 高度基准 */
  const baseListHRef = useRef(0);
  /** Android 键盘弹起后的延迟判定定时器（等 resize 布局落定） */
  const kbdJudgeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** 布局尺寸变化后强制重算列表上顶量 */
  const [, forceRender] = useState(0);
  const listRef = useRef<FlatList<DisplayItem>>(null);
  const loadingMoreRef = useRef(false);
  /**
   * 吸附底部标记：为 true 时内容任何增长（新消息/图片加载出真实高度）都保持贴底；
   * 用户上滑离开底部解除，回到底部附近恢复（微信式行为）
   */
  const stickToBottomRef = useRef(true);
  /** 初始贴底定位完成后才允许翻页：防止首屏滚动被钳制在 offset=0 时误触加载历史、把页面锚在中部 */
  const initialScrollDoneRef = useRef(false);

  /**
   * 列表上顶量：内容底对齐到「输入区上沿」（不是键盘上沿——输入区浮在键盘上还占一段高度）
   * = min(内容溢出量, 键盘手动位移量) − 提示行高；≤0 表示键盘没遮到内容，不顶
   */
  const kbd = shiftRef.current;
  const over = layoutHeight.current.contentHieght - (layoutHeight.current.maxContentHieght - kbd);
  const listShift = Math.max(0, Math.min(Math.min(over, kbd) - layoutHeight.current.hint, 500));

  const animateRun = useCallback(
    (toValue: number) => {
      Animated.timing(translateY, {
        toValue,
        duration: 250,
        useNativeDriver: true,
        easing: Easing.linear,
      }).start();
    },
    [translateY],
  );

  /** 收键盘并复位（点内容区触发，对齐参考实现 hideTools） */
  const hideTools = useCallback(() => {
    Keyboard.dismiss();
    if (layoutHeight.current.keyboard !== 0) {
      layoutHeight.current.keyboard = 0;
      shiftRef.current = 0;
      animateRun(0);
      forceRender(n => n + 1);
    }
  }, [animateRun]);

  useEffect(() => {
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const onShow = (e: any) => {
      if (!isFocused) return;
      const kbH = e?.endCoordinates?.height ?? 0;
      layoutHeight.current.keyboard = kbH;
      if (Platform.OS === 'ios') {
        shiftRef.current = kbH;
        animateRun(kbH);
        forceRender(n => n + 1);
        return;
      }
      /**
       * Android：adjustResize 生效时容器会同步缩小（交给 resize，无需手动位移）；
       * edge-to-edge（Android 15+ 强制）或部分 ROM（HyperOS 等 resize 失效）时容器不变，
       * 必须手动按键盘高度上移。resize 与 keyboardDidShow 同帧触发、React onLayout 稍晚到达，
       * 延迟一拍量容器高度再判定，避免「resize+位移」双顶或「都不生效」不顶。
       */
      forceRender(n => n + 1);
      if (kbdJudgeTimerRef.current) clearTimeout(kbdJudgeTimerRef.current);
      kbdJudgeTimerRef.current = setTimeout(() => {
        const base = baseListHRef.current || lastListHRef.current;
        const shrunk = base - lastListHRef.current;
        const shift = shrunk > kbH / 2 ? 0 : kbH;
        shiftRef.current = shift;
        animateRun(shift);
        forceRender(n => n + 1);
      }, 120);
    };
    const onHide = () => {
      // 不看 isFocused：跳转/被压栈时失焦可能早于 keyboardWillHide，
      // 守卫会把 translateY 卡在键盘高度（返回后输入区悬空）
      if (layoutHeight.current.keyboard === 0) return;
      layoutHeight.current.keyboard = 0;
      shiftRef.current = 0;
      animateRun(0);
      forceRender(n => n + 1);
    };
    const showSub = Keyboard.addListener(showEvt, onShow);
    const hideSub = Keyboard.addListener(hideEvt, onHide);
    return () => {
      showSub.remove();
      hideSub.remove();
      if (kbdJudgeTimerRef.current) clearTimeout(kbdJudgeTimerRef.current);
    };
  }, [isFocused, animateRun]);

  /** 输入区拦截 touch：点击输入框/按钮不收键盘（对齐参考实现 compose 的 stopPropagation） */
  const onComposeTouchStart = useCallback((e: GestureResponderEvent) => {
    e.stopPropagation();
  }, []);

  // ===== 参数守卫：缺 userId 会话不可用，提示后返回 =====
  useEffect(() => {
    if (!peerUserId) {
      Toast.show({ type: 'error', text1: '会话参数缺失' });
      if (navigation.canGoBack()) navigation.goBack();
    }
  }, [peerUserId, navigation]);

  // ===== 加载对方信息（顺带回灌全局关注状态，头部关注按钮直接订阅 follow store）=====
  useEffect(() => {
    if (!peerUserId) return;
    (async () => {
      try {
        // 用 /user/home/info 而非 /common/user/base/info：后者只回 UserInfoVo，
        // 不含关注状态字段（undefined ?? undefined → false），会把 store 里主页
        // 已回灌的正确关注态覆盖成「未关注」（聊天页显示错误）；homeInfo 的
        // isFollowed 是后端实查关注关系的准确值（0/1）。
        const res = await API.user.homeInfo({ targetUserId: peerUserId });
        const d = res.data ?? {};
        const ui = d.userInfo ?? {};
        setPeer({
          // 接口字段为空时保留路由参数占位值，避免头部返空
          name: ui.wqUser?.username || route.params?.name || '',
          avatar: ui.wqUser?.avatar || route.params?.avatar || '',
          cpName: ui.cpName || '',
          cpId: ui.cpId,
          userType: ui.wqUser?.userType,
          cpCheckStatus: ui.cpCheckStatus,
          authCompany: ui.wqUser?.authCompany,
          badgeUser: {
            userType: ui.wqUser?.userType ?? null,
            authRealCard: ui.wqUser?.authRealCard ?? null,
            cpId: ui.cpId ?? null,
            cpAvatar: ui.cpAvatar ?? null,
            cpLocationVerified: ui.cpLocationVerified ?? null,
          },
        });
        const followFlag = d.isFollowed ?? ui.wqUser?.currentUserIsFollow;
        if (followFlag != null) setFollow(peerUserId, !!Number(followFlag));
      } catch {
        // 拦截器已提示错误
      }
    })();
  }, [peerUserId, route.params?.name, route.params?.avatar]);

  // ===== 发送预检（/message/check）：进会话查一次；关注切换/发送尝试后重查 =====
  const loadSendGate = useCallback(async () => {
    if (!peerUserId) return;
    try {
      const res = await API.message.check({ beUserId: peerUserId });
      setSendGate(res.data ?? null);
    } catch {
      // 预检失败不阻断输入（后端限制仍以 send 接口返回为准）
    }
  }, [peerUserId]);
  useEffect(() => {
    loadSendGate();
  }, [loadSendGate]);
  /** 不可发送（超条数/被拉黑）：输入区整体禁用 + 灰色提示条 */
  const sendBlocked = !!sendGate && sendGate.canSend !== 1;

  // ===== 头部关注按钮：状态走全局 follow store（与他人主页/关注列表同步）=====
  const followed = useFollowStore(s => (peerUserId != null ? s.map[String(peerUserId)] : undefined)) ?? false;
  const [followBusy, setFollowBusy] = useState(false);
  const onToggleFollow = useCallback(() => {
    if (!peerUserId || followBusy) return;
    setFollowBusy(true);
    toggleFollow(peerUserId, followed).finally(() => {
      setFollowBusy(false);
      // 关注对方即解锁陌生人发送限制，重新预检
      loadSendGate();
    });
  }, [peerUserId, followed, followBusy, loadSendGate]);

  // ===== 留言加载 =====
  const fetchMessages = useCallback(
    async (lastId?: number) => {
      const res = await API.message.open({ userId: peerUserId, msgNumber, lastId, pageSize: PAGE_SIZE });
      const list: ChatMessage[] = (res.data ?? []) as ChatMessage[];
      // 先解析本页名片图的真实宽高比，再连同消息一起渲染：内容首帧即最终高度，贴底滚动落点精确
      const aspects = await resolveCardAspects(list);
      if (Object.keys(aspects).length > 0) {
        setCardAspects(prev => ({ ...aspects, ...prev }));
      }
      if (!lastId) {
        // 最新一页：升序存入，并锁定会话号（吸附底部默认开启，由 onContentSizeChange 贴底）
        if (list[0]?.msgNumber) setMsgNumber(list[0].msgNumber);
        setMessages(list.slice().reverse());
        // 阈值取新旧服务端页大小的较小值 10：新服务端（pageSize=20）下仅在边界多发起一次空翻页，
        // 旧服务端（固定10条，未升级时）也不会因 10<PAGE_SIZE 误判没有历史而导致无法上滑加载
        setHasMore(list.length >= 10);
        setInitialLoaded(true);
        // 兜底：分批渲染/图片尺寸全部落定后再贴一次底，保证进入会话必见最新一条
        setTimeout(() => {
          if (stickToBottomRef.current) listRef.current?.scrollToEnd({ animated: false });
        }, 250);
      } else {
        // prepend 历史：视图连贯性由 maintainVisibleContentPosition 原生锚定保证
        setMessages(prev => {
          // 按 id 去重防御：服务端边界若返回重复留言不至于炸 key
          const incoming = list.slice().reverse().filter(m => !prev.some(p => p.id === m.id));
          return [...incoming, ...prev];
        });
        setHasMore(list.length >= 10);
      }
    },
    [peerUserId, msgNumber],
  );

  useEffect(() => {
    if (!peerUserId) {
      setInitialLoaded(true);
      return;
    }
    fetchMessages().catch(() => setInitialLoaded(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [peerUserId]);

  /** 滚动到顶部（视觉最上方=最早的消息）时加载更早的留言 */
  const onLoadMore = useCallback(() => {
    if (!initialLoaded || !initialScrollDoneRef.current || loadingMoreRef.current || !hasMore || messages.length === 0) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    const oldestId = Math.min(...messages.map(m => m.id));
    fetchMessages(oldestId)
      .catch(() => {})
      .finally(() => {
        loadingMoreRef.current = false;
        setLoadingMore(false);
      });
  }, [initialLoaded, hasMore, messages, fetchMessages]);

  const onScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
      // 距底 <60 视为停在底部：恢复吸附；上滑离开则解除
      stickToBottomRef.current = contentSize.height - layoutMeasurement.height - contentOffset.y < 60;
    },
    [],
  );

  /** 滚动完全停下且停在顶部才加载历史（拖动无惯性看 EndDrag，有惯性看 MomentumEnd） */
  const onScrollSettled = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (e.nativeEvent.contentOffset.y < 30) onLoadMore();
    },
    [onLoadMore],
  );

  const onScrollEndDrag = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const vy = e.nativeEvent.velocity?.y ?? 0;
      // 松手后还有惯性则交给 onMomentumScrollEnd
      if (Math.abs(vy) < 0.1) onScrollSettled(e);
    },
    [onScrollSettled],
  );

  // ===== 展示数据：按时间分组插分割线（微信式：首条必显示，间隔>5分钟再显示，对齐 figma 32.消息详情）=====
  const displayItems = useMemo<DisplayItem[]>(() => {
    const items: DisplayItem[] = [];
    let lastTime = 0;
    messages.forEach(m => {
      const d = parseMsgTime(m.msgTime);
      if (d) {
        const t = d.getTime();
        if (t - lastTime > DIVIDER_GAP_MS) {
          const label = dividerLabel(m.msgTime);
          if (label) items.push({ kind: 'divider', key: `divider-${m.id}`, label });
        }
        lastTime = t;
      }
      items.push({ kind: 'msg', key: `msg-${m.id}`, msg: m });
    });
    return items;
  }, [messages]);

  /** 我方最后一条留言 id：已读/未读状态只显示在这条消息下方 */
  const lastSelfMsgId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (Number(messages[i].userId) === Number(myId)) return messages[i].id;
    }
    return null;
  }, [messages, myId]);

  // ===== 发送留言 =====
  const doSend = useCallback(
    async (content: string, msgType: 1 | 2 = 1): Promise<boolean> => {
      if (!peerUserId || sending || !content.trim()) return false;
      setSending(true);
      try {
        const res = await API.message.send({ beUserId: peerUserId, content, msgNumber, msgType });
        const saved: ChatMessage = res.data;
        if (saved?.msgNumber) setMsgNumber(saved.msgNumber);
        if (saved?.id) {
          // 自己发送的消息：强制吸附底部（即使用户此前上滑看历史）
          stickToBottomRef.current = true;
          setMessages(prev => (prev.some(m => m.id === saved.id) ? prev : [...prev, saved]));
        }
        return true;
      } catch {
        // 拦截器已提示错误（超条数/被拉黑/名片不可用的 msg 直接弹出）
        return false;
      } finally {
        setSending(false);
        // 发送尝试后重查预检：陌生人文字/名片各限 1 条，发完即锁输入区
        loadSendGate();
      }
    },
    [sending, peerUserId, msgNumber, loadSendGate],
  );

  const onSendText = useCallback(() => {
    const text = input.trim();
    if (!text) {
      Toast.show({ type: 'info', text1: '不能发送空白消息' });
      return;
    }
    // 合规守卫：未实名且未绑手机先走绑定流程，绑定成功后自动继续发送
    ensureInteractVerified().then(ok => {
      if (!ok) return;
      updateInput('');
      doSend(text).then(sent => {
        // 发送失败恢复草稿，避免已输入内容丢失
        if (!sent) updateInput(text);
      });
    });
  }, [input, doSend, updateInput]);

  // ===== 发送名片（生成海报 → 上传 → msgType=2 发送 `cardId&url`，对齐旧版海报交互；后端仅校验首段 cardId）=====
  /** 名片列表懒加载：点「发送名片」时才拉取，失败允许重试 */
  const cardsLoadedRef = useRef(false);

  const openCardSheet = useCallback(async () => {
    Keyboard.dismiss();
    let cards = myCards;
    if (!cardsLoadedRef.current) {
      cardsLoadedRef.current = true;
      try {
        const res = await API.card.list();
        const raw: any[] = res.data?.cardsList || [];
        cards = raw.filter(c => !c.isCp).map(c => ({ ...c, id: c.cardId ?? c.id }));
        setMyCards(cards);
      } catch {
        cardsLoadedRef.current = false;
        return;
      }
    }
    if (cards.length === 0) {
      Toast.show({ type: 'info', text1: '暂无个人名片，请先创建' });
      return;
    }
    // 等 setMyCards 提交后再弹层，避免首帧空列表闪烁
    requestAnimationFrame(() => cardSheetRef.current?.present());
  }, [myCards]);

  const sendCard = useCallback(
    async (card: any) => {
      cardSheetRef.current?.dismiss();
      // 合规守卫：未实名且未绑手机先走绑定流程，绑定成功后自动继续发送
      if (!(await ensureInteractVerified())) return;
      Toast.show({ type: 'info', text1: '名片生成中…' });
      try {
        // 1. 取完整名片数据（海报需要 cpLogo/mediaLinkList/cardPoster 等，对齐名片夹分享）
        const res = await API.card.aggregate({ cardId: card.id });
        const userCard = res.data?.userCard;
        if (!userCard) throw new Error('card detail failed');
        // 太阳码二维码：/bbs/cardDetail 直读库不含该字段（太阳码只在 /card/list 流程内存生成不落库），
        // 与名片夹预览同源——发送名片弹层已加载 /card/list，card.sunCode 必有值
        const fullCard = { ...userCard, sunCode: userCard.sunCode || card.sunCode, id: userCard.id ?? card.id };
        // 预载海报内全部网络图（太阳码/形象照/企业logo）：onLayout 仅代表布局完成，
        // 不预载会在图片未加载完成时截图，海报缺太阳码/缺照片
        const prefetchUrls = [fullCard.sunCode, fullCard.cpLogo, getCardPhoto(fullCard)].filter(
          (u): u is string => !!u,
        );
        try {
          await ExpoImage.prefetch(prefetchUrls);
        } catch {
          // 预载失败不阻塞发送，按原流程截图
        }
        // 2. 离屏渲染分享海报（与「我的名片-分享名片」同一组件 PersonalPoster，带企业 logo + 扫码条），
        //    等 onLayout 确认挂载布局完成后再截图
        setPosterCard(fullCard);
        await new Promise<void>(resolve => {
          posterReadyRef.current = () => resolve();
          // 兜底：极端情况下未触发 onLayout 也不阻塞发送
          setTimeout(resolve, 1500);
        });
        posterReadyRef.current = null;
        // 再等两帧：预载命中内存缓存后图片解码/上屏是异步的，给几帧缓冲确保截到完整海报
        await new Promise<void>(resolve => setTimeout(resolve, 200));
        const uri = await shotRef.current?.capture?.();
        if (!uri) throw new Error('capture failed');
        // 3. 上传海报（png，与分享名片一致）
        const formData = new FormData();
        formData.append('file', {
          uri,
          type: 'image/png',
          name: `card_${fullCard.id}.png`,
        } as any);
        const up = await API.file.upload(formData);
        const url = up.data?.mdUrl || up.data?.url;
        if (!url) throw new Error('upload failed');
        // 4. 提前写入海报真实宽高比：消息渲染即按最终高度占位，
        //    避免图片加载后高度变化把底部顶出可视区
        const pl = posterLayoutRef.current;
        if (pl?.w && pl?.h) {
          const ratio = pl.w / pl.h;
          setCardAspects(prev => ({ ...prev, [url]: ratio }));
        }
        // 5. 发送名片留言：msgType=2，content=cardId&海报url（后端仅校验首段 cardId；接收端按 url 渲染海报，点击跳名片详情）
        await doSend(`${fullCard.id}&${url}`, 2);
      } catch {
        Toast.show({ type: 'error', text1: '名片发送失败，请重试' });
      } finally {
        setPosterCard(null);
      }
    },
    [doSend],
  );

  // ===== 渲染 =====
  const renderItem = useCallback(
    ({ item }: { item: DisplayItem }) => {
      if (item.kind === 'divider') {
        return <Text style={styles.divider}>{item.label}</Text>;
      }
      const { msg } = item;
      const isSelf = Number(msg.userId) === Number(myId);
      const isCardMsg = msg.msgType === 2;
      // 名片消息（msgType=2）content=cardId&海报url：有 url 按海报图渲染，纯 cardId（过渡期消息）走通用卡片兜底；
      // 历史 `<custom-card>cardId&url` 格式继续按海报图渲染
      const msgCard = isCardMsg ? parseNewCardMessage(msg.content || '') : null;
      const card = isCardMsg ? null : parseCardMessage(msg.content || '');
      const posterCardMsg = msgCard?.url ? msgCard : card;
      // 气泡旁头像：点对方气泡旁头像跳对方个人主页，点自己气泡旁头像跳自己的个人主页
      const avatarTargetId = isSelf ? myId : peerUserId;
      const avatarNode = (
        <TouchableOpacity
          activeOpacity={0.7}
          hitSlop={4}
          disabled={!avatarTargetId}
          onPress={() => avatarTargetId && navigation.navigate('userHome', { userId: avatarTargetId })}
        >
          {isSelf ? (
            myAvatar ? (
              <AppImage source={{ uri: myAvatar }} style={styles.avatar} contentFit="cover" transition={150} />
            ) : (
              <View style={[styles.avatar, styles.avatarFallback]}>
                <Text style={styles.avatarFallbackText}>我</Text>
              </View>
            )
          ) : peer.avatar ? (
            <AppImage source={{ uri: peer.avatar }} style={styles.avatar} contentFit="cover" transition={150} />
          ) : (
            <View style={[styles.avatar, styles.logoAvatar]}>
              <Text style={styles.logoAvatarText}>{(peer.name || peer.cpName || '友').slice(0, 1)}</Text>
            </View>
          )}
        </TouchableOpacity>
      );
      return (
        <View style={[styles.msgRow, isSelf ? styles.msgRowMine : styles.msgRowPeer]}>
          {avatarNode}
          <View style={styles.msgCol}>
            {isCardMsg && !msgCard?.url ? (
              <TouchableOpacity
                activeOpacity={0.85}
                // content 首段即名片ID；带 userId：名片已删除时详情页倒计时跳「Ta 的主页」
                onPress={() => navigation.navigate('cardDetail', { id: msgCard?.cardId || msg.content, userId: isSelf ? myId : peerUserId })}
              >
                <View style={styles.cardBubble}>
                  <View style={styles.cardBubbleHead}>
                    <CardMsgIcon />
                    <Text style={styles.cardBubbleTitle}>个人名片</Text>
                  </View>
                  <View style={styles.cardBubbleDivider} />
                  <Text style={styles.cardBubbleHint}>点击查看名片详情</Text>
                </View>
              </TouchableOpacity>
            ) : posterCardMsg ? (
              <TouchableOpacity
                activeOpacity={0.85}
                // 带 userId：名片已删除时详情页倒计时跳「Ta 的主页」（对方名片→对方，自己名片→自己）
                onPress={() => navigation.navigate('cardDetail', { id: posterCardMsg.cardId, userId: isSelf ? myId : peerUserId })}
              >
                <AppImage
                  source={{ uri: posterCardMsg.url }}
                  style={[styles.cardImage, { aspectRatio: cardAspects[posterCardMsg.url!] ?? DEFAULT_CARD_ASPECT }]}
                  contentFit="cover"
                  transition={200}
                  onLoad={e => {
                    const w = e.source?.width;
                    const h = e.source?.height;
                    if (w && h && posterCardMsg.url && !cardAspects[posterCardMsg.url]) {
                      // 高度变化后是否贴底由 onContentSizeChange 的吸附逻辑统一处理
                      setCardAspects(prev => ({ ...prev, [posterCardMsg.url!]: w / h }));
                    }
                  }}
                />
              </TouchableOpacity>
            ) : (
              <View style={[styles.bubble, isSelf ? styles.bubbleMine : styles.bubblePeer]}>
                <Text style={[styles.bubbleText, isSelf ? styles.bubbleTextMine : styles.bubbleTextPeer]}>
                  {msg.content}
                </Text>
              </View>
            )}
            {/* 已读/未读：只显示在我方最后一条消息下方 */}
            {isSelf && msg.id === lastSelfMsgId ? (
              <Text style={styles.readFlag}>{msg.beMsgStatus === 1 ? '已读' : '未读'}</Text>
            ) : null}
          </View>
        </View>
      );
    },
    [myId, myAvatar, peer.avatar, peer.name, peer.cpName, peerUserId, navigation, cardAspects, lastSelfMsgId],
  );

  return (
    <SafeView backgroundColor={PAPER}>
      {/* 头部（figma 32.消息详情）：返回 + 对方头像/昵称/企业名 + 关注 + 聊天设置。
          键盘上顶时列表内容会滑入头部区域，头部需白底 + zIndex 盖在列表之上（替代原原生导航栏的遮挡作用） */}
      <View style={styles.headerBar}>
        <NavHeader
        center={
          <TouchableOpacity
            activeOpacity={0.7}
            style={styles.headerPeer}
            disabled={!peerUserId}
            // 顶部对方信息区（头像+昵称+标识+logo）：点头像直接跳对方个人主页
            onPress={() => peerUserId && navigation.navigate('userHome', { userId: peerUserId })}
          >
            {peer.avatar ? (
              <AppImage source={{ uri: peer.avatar }} style={styles.headerAvatar} contentFit="cover" transition={150} />
            ) : (
              <View style={[styles.headerAvatar, styles.logoAvatar]}>
                <Text style={styles.logoAvatarText}>{(peer.name || peer.cpName || '').slice(0, 1)}</Text>
              </View>
            )}
            <View style={styles.headerPeerText}>
              {/* 去企业名文字行与「（官方账号）」后缀：昵称后挂 身份V标+企业Logo */}
              <View style={styles.headerNameRow}>
                <Text style={styles.headerName} numberOfLines={1}>
                  {peer.name}
                </Text>
                <UserIdentityBadges user={peer.badgeUser} />
              </View>
            </View>
          </TouchableOpacity>
        }
        right={
          <View style={styles.headerRight}>
            {peerUserId != null && Number(peerUserId) !== Number(myId) && (
              <TouchableOpacity
                activeOpacity={0.8}
                style={[styles.followPill, followed && styles.followPillDone]}
                disabled={followBusy}
                onPress={onToggleFollow}
              >
                <Text style={[styles.followPillText, followed && styles.followPillTextDone]}>
                  {followed ? '已关注' : '关注'}
                </Text>
              </TouchableOpacity>
            )}
            {/* 聊天设置入口（33.聊天设置）暂时隐藏，页面建成后再放开 */}
          </View>
        }
        />
      </View>
      <View style={styles.container} onTouchStart={hideTools}>
        {/* 留言列表：顶部锚定；加载历史保持当前位置；随键盘按溢出量上顶 */}
        <Animated.View
          onLayout={e => {
            const h = e.nativeEvent.layout.height;
            layoutHeight.current.maxContentHieght = h;
            // 记录实测高度：键盘弹起后若 adjustResize 生效，容器会被缩小（判定 resize 是否生效的依据）
            lastListHRef.current = h;
            if (layoutHeight.current.keyboard === 0) baseListHRef.current = h;
            // resize 的 onLayout 晚于 120ms 判定到达时（低端机偶发），兜底取消手动位移避免双顶
            const kb = layoutHeight.current.keyboard;
            if (Platform.OS === 'android' && kb > 0 && shiftRef.current > 0) {
              const shrunk = (baseListHRef.current || h) - h;
              if (shrunk > kb / 2) {
                shiftRef.current = 0;
                animateRun(0);
                forceRender(n => n + 1);
              }
            }
            if (Platform.OS === 'android' && stickToBottomRef.current) {
              requestAnimationFrame(() => listRef.current?.scrollToEnd({ animated: false }));
            }
          }}
          style={[
            styles.listWrap,
            {
              transform: [
                {
                  // 1:1 映射：键盘完全升起时列表恰好上移 listShift（不要用 [0,500]，
                  // 那会按 键盘高/500 缩水导致内容顶不到输入区上沿）
                  translateY: translateY.interpolate({
                    inputRange: [0, Math.max(kbd, 1)],
                    outputRange: [0, -listShift],
                    extrapolate: 'clamp',
                  }) as Animated.Value,
                },
              ],
            },
          ]}
        >
          <FlatList
            ref={listRef}
            data={displayItems}
            renderItem={renderItem}
            keyExtractor={item => item.key}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.listContent}
            maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
            onScroll={onScroll}
            onScrollEndDrag={onScrollEndDrag}
            onMomentumScrollEnd={onScrollSettled}
            scrollEventThrottle={80}
            onContentSizeChange={(_, h) => {
              layoutHeight.current.contentHieght = h;
              if (layoutHeight.current.keyboard > 0) forceRender(n => n + 1);
              // 吸附底部：首屏/新消息/内容变化保持贴底（延迟一帧，等原生滚动范围生效；
              // 与 maintainVisibleContentPosition 不冲突：锚定只在内容从上方插入时修正 offset，
              // 贴底滚动在内容变化落定后执行）
              requestAnimationFrame(() => {
                if (stickToBottomRef.current) listRef.current?.scrollToEnd({ animated: false });
                initialScrollDoneRef.current = true;
                // 内容不足一屏时没有滚动范围，「到顶加载历史」永远触发不了（表现为无法上滑）：
                // 主动补拉历史，直到内容撑满一屏或没有更多（onLoadMore 内部有 hasMore/加载中去重守卫；
                // 若整页都是重复 id 被过滤、内容高度不变，本回调不再触发，链路自然终止不会死循环）
                const viewportH = lastListHRef.current || baseListHRef.current;
                if (viewportH > 0 && h < viewportH) onLoadMore();
              });
            }}
          />
          {/* 加载指示放浮层：不占内容高度，避免污染翻页的净增量锚定 */}
          {(loadingMore || !initialLoaded) && (
            <ActivityIndicator
              style={styles.loadingOverlay}
              size="small"
              color={loadingMore ? MUTED : BLUE}
            />
          )}
        </Animated.View>
        {/* 提示行：高度计入键盘上顶公式（用 padding 而非 margin 以便 onLayout 可测）。
            预检不可发送（超条数/被拉黑）时显示灰色限制提示条 */}
        {sendBlocked && (
          <View
            style={styles.gateBar}
            onLayout={e => {
              layoutHeight.current.hint = e.nativeEvent.layout.height;
            }}
          >
            <Text style={styles.gateBarText}>{sendGate?.limitTip || '当前无法发送消息'}</Text>
          </View>
        )}
        {/* 输入区：与键盘 1:1 上移；区内 touch 不触发收键盘 */}
        <Animated.View
          onTouchStart={onComposeTouchStart}
          style={[
            styles.compose,
            { paddingBottom: (Platform.OS === 'android' && layoutHeight.current.keyboard > 0 ? 0 : insets.bottom) + (Platform.OS === 'android' ? scaleSizeH(10) : scaleSizeH(-10)) },
            {
              transform: [
                {
                  translateY: translateY.interpolate({
                    inputRange: [0, 500],
                    outputRange: [0, -500],
                    extrapolate: 'clamp',
                  }) as Animated.Value,
                },
              ],
            },
          ]}
        >
          <View style={styles.composeTools}>
            <TouchableOpacity
              activeOpacity={0.8}
              style={[styles.chip, sendBlocked && styles.chipDisabled]}
              onPress={openCardSheet}
              disabled={sendBlocked}
            >
              <Text style={[styles.chipText, sendBlocked && styles.chipTextDisabled]}>发送名片</Text>
            </TouchableOpacity>
          </View>
          <View style={styles.composeRow}>
            <TextInput
              style={[styles.input, sendBlocked && styles.inputDisabled]}
              value={input}
              onChangeText={updateInput}
              placeholder={sendBlocked ? '当前无法发送消息' : '请输入留言...'}
              placeholderTextColor="#9AA3B3"
              multiline
              editable={!sendBlocked}
              // 不可发送时连点击也禁用：editable=false 在 iOS 多行下仍可能响应触摸弹键盘
              pointerEvents={sendBlocked ? 'none' : 'auto'}
            />
            <TouchableOpacity
              activeOpacity={0.85}
              style={[styles.sendBtn, (sending || sendBlocked) && styles.sendBtnDisabled]}
              onPress={onSendText}
              disabled={sending || sendBlocked}
            >
              <Text style={styles.sendBtnText}>{sending ? '发送中' : '发送'}</Text>
            </TouchableOpacity>
          </View>
        </Animated.View>
      </View>

      {/* 名片选择弹层 */}
      <AppBottomSheet ref={cardSheetRef} backgroundColor="#FFFFFF" backdropOpacity={0.38}>
        <Text style={styles.sheetTitle}>选择个人名片</Text>
        <Text style={styles.sheetSub}>仅可选择 1 张</Text>
        {myCards.map(card => (
          <TouchableOpacity
            key={card.id}
            activeOpacity={0.8}
            style={styles.cardChoice}
            onPress={() => sendCard(card)}
          >
            <Text style={styles.cardChoiceText} numberOfLines={1}>
              {card.alias || card.nameZh || '个人名片'}
              {card.position ? ` · ${card.position}` : ''}
            </Text>
          </TouchableOpacity>
        ))}
      </AppBottomSheet>

      {/* 离屏名片分享海报（与「我的名片-分享名片」同一组件 PersonalPoster：名片 + 企业 logo + 黑色扫码条） */}
      {posterCard ? (
        <ViewShot ref={shotRef} options={{ format: 'png', quality: 1 }} style={styles.offscreen}>
          <View
            style={{ width: SCREEN_WIDTH - scaleSizeW(32) }}
            onLayout={e => {
              const { width, height } = e.nativeEvent.layout;
              if (width && height) posterLayoutRef.current = { w: width, h: height };
              posterReadyRef.current?.();
              posterReadyRef.current = null;
            }}
          >
            <PersonalPoster
              data={posterCard}
              style={normalizeCardStyle(posterCard.styleCode)}
              fontColor={posterCard.fontColor}
              backColor={posterCard.backColor}
            />
          </View>
        </ViewShot>
      ) : null}
    </SafeView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: PAPER,
  },
  // 头部（figma 32.消息详情：返回与头像间距12、头像与文字间距10、头像37、昵称12/企业名10、关注胶囊64x28）
  headerBar: {
    backgroundColor: '#FFFFFF',
    // 键盘上顶时列表会滑过头部原区域，头部需盖在列表之上；
    // 仅用 zIndex 控制层级，不设 elevation（Android elevation 会带出底部投影，设计稿无阴影）
    zIndex: 10,
    elevation: 0,
  },
  headerPeer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(10),
    marginLeft: scaleSizeW(12),
    flexShrink: 1,
  },
  headerAvatar: {
    width: scaleSizeW(37),
    height: scaleSizeW(37),
    borderRadius: scaleSizeW(37) / 2,
    overflow: 'hidden',
    backgroundColor: '#F2F3F5',
  },
  headerPeerText: {
    gap: scaleSizeH(2),
    flexShrink: 1,
  },
  headerNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  headerName: {
    fontSize: setSpText(12),
    fontWeight: '500',
    lineHeight: setSpText(12),
    color: '#333333',
    minHeight:setSpText(12),
    flexShrink: 1,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(10),
  },
  followPill: {
    height: scaleSizeH(28),
    minWidth: scaleSizeW(64),
    paddingHorizontal: scaleSizeW(14),
    borderRadius: 90,
    borderWidth: 1,
    borderColor: '#2962D4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  followPillDone: {
    borderColor: '#D9D9D9',
  },
  followPillText: {
    fontSize: setSpText(12),
    lineHeight: setSpText(12),
    color: '#2962D4',
  },
  followPillTextDone: {
    color: '#999999',
  },
  // 列表
  listWrap: {
    flex: 1,
  },
  listContent: {
    // 注意不可加 flexGrow：内容少时须让 onContentSizeChange 上报真实内容高度，
    // 键盘上顶判断（内容底是否被遮）依赖真实高度
    paddingHorizontal: scaleSizeW(14),
    paddingVertical: scaleSizeH(8),
  },
  loadingOverlay: {
    position: 'absolute',
    top: scaleSizeH(8),
    alignSelf: 'center',
    zIndex: 1,
  },
  divider: {
    textAlign: 'center',
    fontSize: setSpText(11),
    color: MUTED,
    marginVertical: scaleSizeH(12),
  },
  msgRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: scaleSizeH(15),
    maxWidth: '86%',
  },
  msgRowMine: {
    alignSelf: 'flex-end',
    flexDirection: 'row-reverse',
  },
  msgRowPeer: {
    alignSelf: 'flex-start',
  },
  avatar: {
    width: scaleSizeW(37),
    height: scaleSizeW(37),
    borderRadius: scaleSizeW(37),
    backgroundColor: '#DCE8FF',
  },
  avatarFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarFallbackText: {
    fontSize: setSpText(12),
    color: BLUE,
    fontWeight: '600',
  },
  logoAvatar: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#DDE5F0',
  },
  logoAvatarText: {
    fontSize: setSpText(12),
    fontWeight: '800',
    color: '#1463E9',
  },
  msgCol: {
    marginHorizontal: scaleSizeW(8),
    maxWidth: scaleSizeW(260),
  },
  bubble: {
    borderRadius: scaleSizeW(13),
    paddingHorizontal: scaleSizeW(12),
    paddingVertical: scaleSizeH(10),
  },
  bubblePeer: {
    // 设计稿：对方气泡灰底（页面为纯白）
    backgroundColor: '#F5F5F5',
    borderTopLeftRadius: scaleSizeW(4),
  },
  bubbleMine: {
    backgroundColor: BLUE,
    borderTopRightRadius: scaleSizeW(4),
  },
  bubbleText: {
    fontSize: setSpText(13),
    lineHeight: setSpText(20),
  },
  bubbleTextPeer: {
    color: '#26354D',
  },
  bubbleTextMine: {
    color: '#FFFFFF',
  },
  readFlag: {
    marginTop: scaleSizeH(4),
    fontSize: setSpText(10),
    color: '#A7AFBC',
    textAlign: 'right',
  },
  cardImage: {
    width: scaleSizeW(200),
    // 高度由 aspectRatio 推导（商务/时尚海报与简约海报比例不同，onLoad 后按真实比例）
    borderRadius: scaleSizeW(8),
    backgroundColor: '#FFFFFF',
  },
  // 名片消息卡片（msgType=2）：白底卡片 + 图标标题 + 点击提示，双方同色（对齐微信名片消息）
  cardBubble: {
    width: scaleSizeW(200),
    backgroundColor: '#FFFFFF',
    borderRadius: scaleSizeW(13),
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#EDEDF0',
    paddingHorizontal: scaleSizeW(12),
    paddingVertical: scaleSizeH(10),
  },
  cardBubbleHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(8),
  },
  cardBubbleTitle: {
    fontSize: setSpText(14),
    fontWeight: '600',
    color: '#1D2E44',
  },
  cardBubbleDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: '#EDEDF0',
    marginVertical: scaleSizeH(8),
  },
  cardBubbleHint: {
    fontSize: setSpText(11),
    color: '#A7AFBC',
  },
  // 发送限制提示条（预检 canSend=0 / 被拉黑时替换 quickHint）
  gateBar: {
    backgroundColor: '#F4F5F7',
    paddingVertical: scaleSizeH(12),
    paddingHorizontal: scaleSizeW(13),
    alignItems: 'center',
  },
  gateBarText: {
    fontSize: setSpText(11),
    color: '#A2AAB7',
    textAlign: 'center',
  },
  // 输入区
  compose: {
    backgroundColor: '#FFFFFF',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#EDEDF0',
  },
  composeTools: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: scaleSizeW(13),
    paddingTop: scaleSizeH(10),
  },
  chip: {
    // 设计稿：淡蓝胶囊 + 主色蓝字
    paddingHorizontal: scaleSizeW(12),
    paddingVertical: scaleSizeH(5),
    borderRadius: 90,
    backgroundColor: '#F2F6FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipText: {
    fontSize: setSpText(12),
    color: '#2962D4',
  },
  chipDisabled: {
    backgroundColor: '#F4F5F7',
  },
  chipTextDisabled: {
    color: '#A7AFBC',
  },
  composeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: scaleSizeW(13),
    paddingTop: scaleSizeH(8),
    gap: scaleSizeW(7),
  },
  input: {
    flex: 1,
    minHeight: scaleSizeH(39),
    maxHeight: scaleSizeH(120),
    borderRadius: scaleSizeW(14),
    backgroundColor: '#F4F5F7',
    paddingHorizontal: scaleSizeW(13),
    paddingTop: scaleSizeH(10),
    paddingBottom: scaleSizeH(10),
    fontSize: setSpText(13),
    color: '#2D3950',
  },
  inputDisabled: {
    color: '#A7AFBC',
  },
  sendBtn: {
    width: scaleSizeW(58),
    height: scaleSizeH(38),
    borderRadius: scaleSizeW(12),
    backgroundColor: BLUE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnDisabled: {
    opacity: 0.5,
  },
  sendBtnText: {
    fontSize: setSpText(13),
    fontWeight: '700',
    color: '#FFFFFF',
  },
  // 名片弹层
  sheetTitle: {
    fontSize: setSpText(16),
    fontWeight: '600',
    color: INK,
    marginBottom: scaleSizeH(4),
    paddingHorizontal: scaleSizeW(14),
  },
  sheetSub: {
    fontSize: setSpText(12),
    color: '#8492A5',
    paddingHorizontal: scaleSizeW(14),
    marginBottom: scaleSizeH(10),
  },
  cardChoice: {
    minHeight: scaleSizeH(44),
    marginHorizontal: scaleSizeW(14),
    marginBottom: scaleSizeH(8),
    paddingHorizontal: scaleSizeW(12),
    borderRadius: scaleSizeW(11),
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#DFE7F0',
    justifyContent: 'center',
  },
  cardChoiceText: {
    fontSize: setSpText(13),
    fontWeight: '700',
    color: '#1D2E44',
  },
  // 离屏海报
  offscreen: {
    position: 'absolute',
    left: -9999,
    top: 0,
  },
});
