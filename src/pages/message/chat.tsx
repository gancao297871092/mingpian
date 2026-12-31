import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  BackHandler,
  Dimensions,
  FlatList,
  Image as RNImage,
  Keyboard,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  type KeyboardEvent,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import Animated, {
  Easing,
  Extrapolation,
  interpolate,
  scrollTo,
  useAnimatedKeyboard,
  useAnimatedReaction,
  useAnimatedRef,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { AppTextInput as TextInput } from '@/components/AppTextInput';
import { Image as ExpoImage } from 'expo-image';
import AppImage from '@/components/AppImage';
import ViewShot from 'react-native-view-shot';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import Toast from 'react-native-toast-message';
import type { BottomSheetModal } from '@gorhom/bottom-sheet';
import { useFocusEffect, useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import SafeView from '@/components/SafeView';
import NavHeader from '@/components/NavHeader';
import { UserIdentityBadges, type BadgeUser } from '@/components/badge/UserBadge';
import AppBottomSheet from '@/components/AppBottomSheet';
import PersonalPoster from '@/components/posters/PersonalPoster';
import { getCardPhoto, normalizeCardStyle } from '@/components/cards/types';
import { API } from '@/api';
import { selectIsOperator, useUserStore } from '@/store/user';
import { setFollow, toggleFollow, useFollowStore } from '@/store/follow';
import { scaleSizeH, scaleSizeW, setSpText, SCREEN_WIDTH } from '@/utils/screenUtils';
import { requireBindPhone } from '@/components/BindPhoneSheet';
import { messageNow, messageTime } from '@/utils/messageClock';
import {
  failureIsLatest, finishSend, localThreads, messageOwner, onPrivateRefresh, reconcileReceipts, recordFailure, refreshPrivateMessages,
  type FailedMessage, type PrivatePeer,
} from '@/store/privateMessages';
import { useChatDraft } from './useChatDraft';
import { SendFailureIcon } from './common';
import { goUserHome } from '@/route/navigationRef';
import type { RootStackParamList } from '@/route/map';

const BLUE = '#075CFF';
const INK = '#17243A';
// 页面底色：设计稿 32.消息详情 整页纯白（对方气泡用 #F5F5F5 区分）
const PAPER = '#FFFFFF';
const MUTED = '#98A1B0';

/** 留言实体（wq_user_message，后端 JSON camelCase） */
interface ChatMessage extends API.message.ChatEvent {
  failure?: FailedMessage;
}

function requestId() {
  return `dm-${messageNow()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

const failureReasons = {
  STRANGER_LIMIT: '在对方回复或关注你之前，无法再发送更多消息。',
  BLOCKED_BY_OTHER: '对方拒收，消息无法送达。',
  BLOCKED_BY_ME: '你已拉黑对方，请解除拉黑后重新发送',
};

function eventTime(event: ChatMessage) {
  return event.msgTimeMs ?? messageTime(event.msgTime);
}

function compareEvents(a: ChatMessage, b: ChatMessage) {
  return eventTime(a) - eventTime(b) || a.id - b.id;
}

type DisplayItem =
  | { kind: 'divider'; key: string; label: string }
  | { kind: 'msg'; key: string; msg: ChatMessage };

const CUSTOM_CARD_TAG = '<custom-card>';

/** 名片消息图片默认宽高比（商务/时尚海报 370:268 ≈ 1.38，onLoad 后替换为真实比例） */
const DEFAULT_CARD_ASPECT = 1.38;

/**
 * 键盘跟随策略：
 * - iOS：系统 keyboardWillChangeFrame 的真实结束帧高度（winH - screenY）+ duration 在 UI 线程插值，
 *   下滑交互式收键盘（duration<=0）逐帧直接赋值，输入栏底边始终与键盘顶贴合；
 * - Android 15+（API≥35，edge-to-edge 下 adjustResize 不再缩窗口）：useAnimatedKeyboard UI 线程逐帧高度；
 * - Android 14 及以下：原生 adjustResize 缩窗口为主，仅对未缩窗口部分（kbEventH - nativeLift）做差额补偿。
 */
const USE_INSETS_KEYBOARD = Platform.OS === 'android' && Number(Platform.Version) >= 35;
/** iOS 键盘曲线（先快后稳、无过冲，在系统 duration 终点恰好到位） */
const IOS_KEYBOARD_EASING = Easing.bezier(0.2, 0.85, 0.25, 1);
/** 键盘升起前 80pt 内平滑收掉底部安全区留白，避免输入栏与键盘之间悬空一截白边 */
const SAFE_AREA_ABSORB_KB_H = 80;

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

function parseMsgTime(msgTime: string): Date | null {
  const time = messageTime(msgTime);
  return time ? new Date(time) : null;
}

/** 时间分割线文案（对齐 figma 32.消息详情）：今天 09:36 / 昨天 14:20 / 2026/10/30 09:36 */
function dividerLabel(msgTime: string): string {
  const date = parseMsgTime(msgTime);
  if (!date) return '';
  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const dayDiff = Math.round((startOf(new Date(messageNow())) - startOf(date)) / 86400000);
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
  const owner = useUserStore(messageOwner);
  const route = useRoute<RouteProp<RootStackParamList, 'messageDetail'>>();
  const originalOwner = useRef(owner);
  const initialNumber = owner === originalOwner.current ? route.params?.msgNumber : undefined;
  return <ChatSession key={`${owner}:${route.params?.userId}`} owner={owner} initialNumber={initialNumber} />;
}

function ChatSession({ owner, initialNumber }: { owner: string; initialNumber?: number }) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<RootStackParamList, 'messageDetail'>>();
  const insets = useSafeAreaInsets();
  const peerUserId = route.params?.userId;
  const [msgNumber, setMsgNumber] = useState(initialNumber);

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
  const privatePeer = useMemo<PrivatePeer>(() => ({
    jsUserId: peerUserId ?? 0, msgNumber, sendUserNickname: peer.name, sendUserAvatar: peer.avatar,
  }), [peerUserId, msgNumber, peer.name, peer.avatar]);
  const { input, updateInput, current, flush, clearSubmitted, failures } = useChatDraft(owner, privatePeer);
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);
  const preparingCard = useRef(false);
  const [retrying, setRetrying] = useState<string | null>(null);
  const retryIds = useRef(new Map<number, string>());
  const [gate, setGate] = useState<API.message.ChatGate>({});
  const localBound = useUserStore(s => !!(selectIsOperator(s) ? s.personalUserInfo : s.userInfo)?.wqUser?.mobile);
  const mobileBound = gate.mobileBound ?? localBound;
  const inputRef = useRef<React.ElementRef<typeof TextInput>>(null);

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

  // ===== 键盘升降：输入栏通过底部弹性占位（spacer）与键盘顶精确贴合，列表随剩余高度自然收缩、零重叠零缝隙 =====
  /** iOS 键盘当前可见高度（winH - screenY，由 keyboardWillChangeFrame 驱动） */
  const iosKbHeight = useSharedValue(0);
  /** Android 键盘事件高度（keyboardDidShow 在面板切换/高度变化时也会重发） */
  const kbEventH = useSharedValue(0);
  /** Android 原生 adjustResize 已抬升的高度（容器实测高度相对键盘关闭基准的收缩量） */
  const nativeLift = useSharedValue(0);
  const baseContainerH = useSharedValue(0);
  /** 键盘关闭态的列表容器高度（在 UI 线程直接算出当前可视高度，免逐帧 measure 的一帧延迟） */
  const listFullHeight = useSharedValue(0);
  /** FlatList 内容高度 */
  const contentHeight = useSharedValue(0);
  /** UI 线程上次吸底写入的 offset，避免重复 scrollTo */
  const lastPinY = useSharedValue(-1);
  const keyboard = useAnimatedKeyboard({
    isStatusBarTranslucentAndroid: true,
    isNavigationBarTranslucentAndroid: true,
  });

  const listRef = useRef<FlatList<DisplayItem>>(null);
  const animatedListRef = useAnimatedRef<FlatList<DisplayItem>>();
  const handleListRef = useCallback(
    (node: FlatList<DisplayItem> | null) => {
      listRef.current = node;
      (animatedListRef as unknown as (n: FlatList<DisplayItem> | null) => void)(node);
    },
    [animatedListRef],
  );
  const lastListHRef = useRef(0);
  const loadingMoreRef = useRef(false);
  /**
   * 吸附底部标记：为 true 时内容任何增长（新消息/图片加载出真实高度）都保持贴底；
   * 用户上滑离开底部解除，回到底部附近恢复（微信式行为）
   */
  const stickToBottomRef = useRef(true);
  const stickToBottomSV = useSharedValue(true);
  /** 初始贴底定位完成后才允许翻页：防止首屏滚动被钳制在 offset=0 时误触加载历史、把页面锚在中部 */
  const initialScrollDoneRef = useRef(false);

  // 底部留白：键盘收起时保持原设计安全区间距；键盘升起时在 80pt 行程内平滑收拢到 10pt
  const closedPad =
    Platform.OS === 'ios'
      ? Math.max(0, insets.bottom - scaleSizeH(10))
      : insets.bottom + scaleSizeH(10);
  const openPad = scaleSizeH(10);

  /** 输入栏下方需要手动垫出的高度（= 未被原生窗口缩放消化的键盘高度；iOS 恒为键盘可见高） */
  const liftSV = useDerivedValue(() => {
    if (Platform.OS === 'ios') return iosKbHeight.value;
    if (USE_INSETS_KEYBOARD) return keyboard.height.value;
    return Math.max(0, kbEventH.value - nativeLift.value);
  });
  /** 键盘展开进度高度（用于收拢底部安全区留白） */
  const progressSV = useDerivedValue(() => {
    if (Platform.OS === 'ios') return iosKbHeight.value;
    if (USE_INSETS_KEYBOARD) return keyboard.height.value;
    return Math.max(kbEventH.value, nativeLift.value);
  });

  const spacerAnimatedStyle = useAnimatedStyle(() => ({
    height: liftSV.value,
  }));
  const composeAnimatedStyle = useAnimatedStyle(() => ({
    paddingBottom: interpolate(
      progressSV.value,
      [0, SAFE_AREA_ABSORB_KB_H],
      [closedPad, openPad],
      Extrapolation.CLAMP,
    ),
  }));

  // 吸底跟手：键盘升降导致列表可视高度逐帧变化时，若原本就在底部（吸底态），
  // 在 UI 线程同步把最后一条消息贴到输入栏上沿；用户上滑看历史（非吸底）则保持当前阅读位置不动。
  useAnimatedReaction(
    () => ({
      lift: liftSV.value,
      native: Platform.OS === 'android' ? nativeLift.value : 0,
      progress: progressSV.value,
    }),
    (cur, prev) => {
      if (
        prev &&
        Math.abs(cur.lift - prev.lift) < 0.1 &&
        Math.abs(cur.native - prev.native) < 0.1 &&
        Math.abs(cur.progress - prev.progress) < 0.1
      ) {
        return;
      }
      if (!stickToBottomSV.value) return;
      const padNow = interpolate(
        cur.progress,
        [0, SAFE_AREA_ABSORB_KB_H],
        [closedPad, openPad],
        Extrapolation.CLAMP,
      );
      const viewportH =
        listFullHeight.value - cur.native - cur.lift - (padNow - closedPad);
      if (viewportH <= 0 || contentHeight.value <= 0) return;
      const targetY = Math.max(0, contentHeight.value - viewportH);
      if (Math.abs(targetY - lastPinY.value) < 0.5) return;
      lastPinY.value = targetY;
      scrollTo(animatedListRef, 0, targetY, false);
    },
    [closedPad, openPad],
  );

  const handleContainerLayout = useCallback(
    (e: LayoutChangeEvent) => {
      if (Platform.OS !== 'android') return;
      const h = e.nativeEvent.layout.height;
      if (h <= 0) return;
      if (h > baseContainerH.value) baseContainerH.value = h;
      nativeLift.value = Math.max(0, baseContainerH.value - h);
    },
    [baseContainerH, nativeLift],
  );

  // iOS：用系统 keyboardWillChangeFrame 的真实结束帧高度与 duration 驱动（endCoordinates 已转到窗口坐标系）
  const syncIosKeyboardFrame = useCallback(
    (e: KeyboardEvent) => {
      const winH = Dimensions.get('window').height;
      const { screenY, height } = e.endCoordinates;
      const targetH =
        height <= 0 || screenY >= winH
          ? 0
          : Math.max(0, Math.min(winH, winH - screenY));
      if (!e.duration || e.duration <= 0) {
        // 交互式下滑收键盘的中间帧：直接跟手赋值，不重新起插值动画
        iosKbHeight.value = targetH;
      } else {
        iosKbHeight.value = withTiming(targetH, {
          duration: Math.max(16, e.duration),
          easing: IOS_KEYBOARD_EASING,
        });
      }
    },
    [iosKbHeight],
  );

  useEffect(() => {
    const subs = [
      Keyboard.addListener('keyboardWillChangeFrame', e => {
        if (Platform.OS === 'ios') syncIosKeyboardFrame(e);
      }),
      Keyboard.addListener('keyboardWillHide', e => {
        if (Platform.OS === 'ios') syncIosKeyboardFrame(e);
      }),
      Keyboard.addListener('keyboardDidShow', e => {
        if (Platform.OS === 'ios') {
          // 终值兜底对齐（正常已由 willChangeFrame 精确到达）
          const winH = Dimensions.get('window').height;
          const targetH = Math.max(
            0,
            Math.min(winH, winH - e.endCoordinates.screenY),
          );
          if (Math.abs(iosKbHeight.value - targetH) > 1) {
            iosKbHeight.value = targetH;
          }
        } else {
          kbEventH.value = e.endCoordinates.height;
        }
      }),
      Keyboard.addListener('keyboardDidHide', () => {
        // 不看页面焦点：跳转被压栈时失焦可能早于 keyboardDidHide，必须确保归零不悬空
        iosKbHeight.value = 0;
        kbEventH.value = 0;
      }),
    ];
    return () => subs.forEach(s => s.remove());
  }, [iosKbHeight, kbEventH, syncIosKeyboardFrame]);

  // 离开会话页（如点头像跳主页）时清掉键盘位移，避免返回会话时输入栏悬空
  useEffect(() => {
    const unsub = navigation.addListener('blur', () => {
      iosKbHeight.value = 0;
      kbEventH.value = 0;
      nativeLift.value = 0;
    });
    return unsub;
  }, [navigation, iosKbHeight, kbEventH, nativeLift]);

  // 安卓返回键：键盘可见时只收键盘并消费事件（输入栏落回底部原位），不退出聊天页；键盘已收起则正常返回
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== 'android') return undefined;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (Keyboard.isVisible()) {
          Keyboard.dismiss();
          return true;
        }
        return false;
      });
      return () => sub.remove();
    }, []),
  );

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

  // 本次进页的规则提示保持不变。手机号绑定只更新输入权限。
  useEffect(() => {
    if (!owner || !peerUserId) return;
    let active = true;
    API.message.check({ beUserId: peerUserId }).then(({ data }) => {
      if (active) setGate(prev => ({ ...data, mobileBound: prev.mobileBound ?? data?.mobileBound }));
    }).catch(() => {});
    return () => { active = false; };
  }, [owner, peerUserId]);

  const bindPhone = useCallback(async () => {
    const state = useUserStore.getState();
    if (!owner || messageOwner(state) !== owner) return;
    const token = selectIsOperator(state) ? state.personalToken : state.token;
    if (!token) {
      Toast.show({ type: 'info', text1: '请切回个人号绑定手机号' });
      return;
    }
    if (await requireBindPhone(token) && messageOwner(useUserStore.getState()) === owner) {
      setGate(prev => ({ ...prev, mobileBound: true }));
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [owner]);

  // ===== 头部关注按钮：状态走全局 follow store（与他人主页/关注列表同步）=====
  const followed = useFollowStore(s => (peerUserId != null ? s.map[String(peerUserId)] : undefined)) ?? false;
  const [followBusy, setFollowBusy] = useState(false);
  const onToggleFollow = useCallback(() => {
    if (!peerUserId || followBusy) return;
    setFollowBusy(true);
    toggleFollow(peerUserId, followed).finally(() => {
      setFollowBusy(false);
    });
  }, [peerUserId, followed, followBusy]);

  // ===== 留言加载 =====
  const removedIds = useRef(new Set<number>());
  const historyVersion = useRef(0);
  const receivedDuringLoad = useRef<Set<number> | null>(null);
  const fetchMessages = useCallback(
    async (lastId?: number, reset = false) => {
      if (!peerUserId || !owner || messageOwner(useUserStore.getState()) !== owner) return;
      const version = lastId ? historyVersion.current : ++historyVersion.current;
      if (!lastId) receivedDuringLoad.current = new Set();
      const res = await API.message.open({ userId: peerUserId, msgNumber, lastId, pageSize: PAGE_SIZE });
      const list = res.data ?? [];
      // 先解析本页名片图的真实宽高比，再连同消息一起渲染：内容首帧即最终高度，贴底滚动落点精确
      const aspects = await resolveCardAspects(list);
      if (version !== historyVersion.current || messageOwner(useUserStore.getState()) !== owner) return;
      reconcileReceipts(owner, { jsUserId: peerUserId, msgNumber: list[0]?.msgNumber }, list);
      const page = list.filter(row => !removedIds.current.has(row.id)).reverse();
      if (Object.keys(aspects).length > 0) {
        setCardAspects(prev => ({ ...aspects, ...prev }));
      }
      if (!lastId) {
        // 最新一页：升序存入，并锁定会话号（吸附底部默认开启，由 onContentSizeChange 贴底）
        if (list[0]?.msgNumber) setMsgNumber(list[0].msgNumber);
        // 最新页范围内已消失的记录已在别处重发或删除。只保留更早的分页和请求期间刚收到的回执。
        const received = receivedDuringLoad.current;
        receivedDuringLoad.current = null;
        const oldest = page[0];
        const ids = new Set(page.map(row => row.id));
        setMessages(prev => {
          const more = prev.filter(m => !ids.has(m.id) && (received?.has(m.id) ||
            (!reset && list.length >= PAGE_SIZE && oldest && compareEvents(m, oldest) < 0)));
          return [...page, ...more].sort(compareEvents);
        });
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
          const incoming = page.filter(m => !prev.some(p => p.id === m.id));
          return [...incoming, ...prev];
        });
        setHasMore(list.length >= 10);
      }
    },
    [peerUserId, msgNumber, owner],
  );

  useEffect(() => {
    if (!peerUserId || !owner) {
      setInitialLoaded(true);
      return;
    }
    fetchMessages().catch(() => setInitialLoaded(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [peerUserId, owner]);

  useFocusEffect(useCallback(() => {
    const reload = () => { fetchMessages().catch(() => {}); };
    const unsubscribe = onPrivateRefresh(incoming => { if (incoming) reload(); });
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') reload();
    });
    return () => { unsubscribe(); sub.remove(); };
  }, [fetchMessages]));

  /** 滚动到顶部（视觉最上方=最早的消息）时加载更早的留言 */
  const onLoadMore = useCallback(() => {
    if (!initialLoaded || !initialScrollDoneRef.current || loadingMoreRef.current || !hasMore || messages.length === 0) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    const oldestId = messages[0].id;
    fetchMessages(oldestId)
      .catch(error => {
        if (error?.code === 'MSG_GONE') return fetchMessages(undefined, true);
      })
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
      const stick = contentSize.height - layoutMeasurement.height - contentOffset.y < 60;
      stickToBottomRef.current = stick;
      stickToBottomSV.value = stick;
    },
    [stickToBottomSV],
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
    // 本地失败气泡不进入服务端分页游标或已读判断。
    const visible: ChatMessage[] = [...messages];
    for (const failure of failures ?? []) {
      visible.push({
        id: 0, userId: myId ?? 0, beUserId: peerUserId ?? 0, msgNumber: msgNumber ?? 0,
        content: failure.content, msgType: failure.msgType, msgTime: new Date(failure.failedAt).toISOString(), failure,
      });
    }
    if (failures?.length) visible.sort((a, b) => {
      if (a.failure && !b.failure) return failureIsLatest(a.failure, eventTime(b), b.id) ? 1 : -1;
      if (b.failure && !a.failure) return failureIsLatest(b.failure, eventTime(a), a.id) ? -1 : 1;
      return compareEvents(a, b);
    });
    visible.forEach(m => {
      const key = m.failure?.localId ?? m.id;
      const d = parseMsgTime(m.msgTime);
      if (d) {
        const t = d.getTime();
        if (t - lastTime > DIVIDER_GAP_MS) {
          const label = dividerLabel(m.msgTime);
          if (label) items.push({ kind: 'divider', key: `divider-${key}`, label });
        }
        lastTime = t;
      }
      items.push({ kind: 'msg', key: `msg-${key}`, msg: m });
    });
    return items;
  }, [messages, failures, myId, peerUserId, msgNumber]);

  /** 我方最后一条留言 id：已读/未读状态只显示在这条消息下方 */
  const lastSelfMsgId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].sendStatus !== 2 && Number(messages[i].userId) === Number(myId)) return messages[i].id;
    }
    return null;
  }, [messages, myId]);

  // ===== 发送留言 =====
  const doSend = useCallback(
    async (content: string, msgType: 1 | 2 = 1, retry?: ChatMessage) => {
      if (!owner || messageOwner(useUserStore.getState()) !== owner || !peerUserId || sendingRef.current || !content.trim()) return;
      if (msgType === 1 && preparingCard.current) return;
      const local = retry?.failure;
      const remoteId = retry?.sendStatus === 2 ? retry.id : undefined;
      if (local && !localThreads(owner)[peerUserId]?.failures.includes(local)) return;
      if (remoteId && removedIds.current.has(remoteId)) return;
      const sentDraft = !retry && msgType === 1 ? flush() : undefined;
      if (!retry && msgType === 1 && sentDraft?.text.trim() !== content) return;
      sendingRef.current = true;
      setSending(true);
      if (retry) setRetrying(local?.localId ?? String(remoteId));
      const clientMsgId = (remoteId ? retryIds.current.get(remoteId) : local?.clientMsgId ?? local?.localId) ?? requestId();
      if (remoteId) retryIds.current.set(remoteId, clientMsgId);
      const previousId = messages[messages.length - 1]?.id ?? 0;
      const removeOriginal = (id?: number | null) => {
        if (!id) return;
        removedIds.current.add(id);
        retryIds.current.delete(id);
        setMessages(prev => prev.filter(m => m.id !== id));
      };
      let saved: ChatMessage | undefined;
      try {
        const res = remoteId
          ? await API.message.resend({ messageId: remoteId, clientMsgId })
          : await API.message.send({ beUserId: peerUserId, content, msgType, clientMsgId });
        if (!res.data?.id) throw new Error('消息未确认入库');
        saved = res.data;
      } catch (e: any) {
        const active = messageOwner(useUserStore.getState()) === owner;
        const error = e?.response?.data ?? e;
        const code = String(error?.code ?? '');
        if (remoteId && code.startsWith('MSG_')) retryIds.current.delete(remoteId);
        if (code === 'MSG_GONE' || code === 'MSG_DUPLICATE') {
          removeOriginal(remoteId);
          clearSubmitted(sentDraft);
          finishSend(owner, privatePeer, sentDraft, local?.localId);
          if (active) await fetchMessages(undefined, true).catch(() => {});
          refreshPrivateMessages();
          return;
        }
        if (code === 'MSG_CARD_DELETED' || (local && code === 'MSG_CARD_INVALID')) {
          removeOriginal(remoteId);
          finishSend(owner, privatePeer, undefined, local?.localId);
          cardsLoadedRef.current = false;
          refreshPrivateMessages();
          if (active) Toast.show({ type: 'info', text1: '该名片已删除' });
          return;
        }
        if (code === 'MSG_MOBILE_REQUIRED') {
          if (active) {
            Keyboard.dismiss();
            setGate(prev => ({ ...prev, mobileBound: false }));
            await bindPhone();
          }
          return;
        }
        if (code === 'MSG_CARD_INVALID') cardsLoadedRef.current = false;
        if (error?.ok === false || error?.msg || code.startsWith('MSG_') || (e?.response?.status >= 400 && e.response.status < 500)) {
          if (active && !error.errorPresented) Toast.show({ type: 'info', text1: error.msg || '发送未通过，请稍后重试' });
          return;
        }
        // 重发没拿到回执时保留原气泡，下一次继续使用同一请求标识。
        if (retry) return;
        clearSubmitted(sentDraft);
        recordFailure(owner, privatePeer, {
          localId: clientMsgId, clientMsgId, content, msgType, failedAt: messageNow(), previousId,
        }, sentDraft);
      } finally {
        sendingRef.current = false;
        setSending(false);
        setRetrying(null);
      }
      if (saved) {
        const delivered = saved;
        receivedDuringLoad.current?.add(delivered.id);
        removeOriginal(delivered.replacesId ?? remoteId);
        if (delivered.msgNumber) setMsgNumber(delivered.msgNumber);
        clearSubmitted(sentDraft);
        finishSend(owner, { ...privatePeer, msgNumber: delivered.msgNumber }, sentDraft, local?.localId);
        setMessages(prev => (prev.some(m => m.id === delivered.id) ? prev : [...prev, delivered]));
        refreshPrivateMessages();
      }
      stickToBottomRef.current = true;
      stickToBottomSV.value = true;
      requestAnimationFrame(() => listRef.current?.scrollToEnd({ animated: true }));
    },
    [owner, peerUserId, messages, privatePeer, flush, clearSubmitted, fetchMessages, bindPhone, stickToBottomSV],
  );

  const onSendText = useCallback(() => {
    const text = input.trim();
    if (!text) {
      Toast.show({ type: 'info', text1: '不能发送空白消息' });
      return;
    }
    if (!mobileBound) return bindPhone();
    if (current.current === input) return doSend(text);
  }, [input, doSend, current, mobileBound, bindPhone]);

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
    async (card: any, retry?: ChatMessage) => {
      if (preparingCard.current || sendingRef.current || !owner || messageOwner(useUserStore.getState()) !== owner) return;
      if (retry?.failure) setRetrying(retry.failure.localId);
      cardSheetRef.current?.dismiss();
      preparingCard.current = true;
      if (!retry) Toast.show({ type: 'info', text1: '名片生成中…' });
      try {
        if (retry) {
          const cards = await API.card.list({ t: Date.now() });
          const original = cards.data?.cardsList?.find(c => Number(c.cardId ?? c.id) === Number(card.id));
          if (original) card = { ...original, id: card.id };
        }
        // 1. 取完整名片数据（海报需要 cpLogo/mediaLinkList/cardPoster 等，对齐名片夹分享）
        const res = await API.card.aggregate({ cardId: card.id }, { handleContentUnavailable: true });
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
        if (messageOwner(useUserStore.getState()) !== owner) return;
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
        await doSend(`${fullCard.id}&${url}`, 2, retry);
      } catch (error: any) {
        if (/名片不存在|名片已删除/.test(error?.msg ?? '')) {
          cardsLoadedRef.current = false;
          finishSend(owner, privatePeer, undefined, retry?.failure?.localId);
          Toast.show({ type: 'info', text1: '该名片已删除' });
          return;
        }
        if (!retry) recordFailure(owner, privatePeer, {
          localId: requestId(),
          content: String(card.id), msgType: 2, failedAt: messageNow(), previousId: messages[messages.length - 1]?.id ?? 0,
        });
      } finally {
        preparingCard.current = false;
        setRetrying(null);
        setPosterCard(null);
      }
    },
    [doSend, owner, privatePeer, messages],
  );

  const retryMessage = useCallback((msg: ChatMessage) => {
    if (sendingRef.current || preparingCard.current) return;
    if (msg.failure && msg.msgType === 2 && !msg.content.includes('&')) {
      return sendCard({ id: Number(msg.content) }, msg);
    }
    return doSend(msg.content, msg.msgType === 2 ? 2 : 1, msg);
  }, [sendCard, doSend]);

  // ===== 渲染 =====
  const renderItem = useCallback(
    ({ item }: { item: DisplayItem }) => {
      if (item.kind === 'divider') {
        return <Text style={styles.divider}>{item.label}</Text>;
      }
      const { msg } = item;
      const isSelf = Number(msg.userId) === Number(myId);
      const failed = isSelf && (msg.sendStatus === 2 || !!msg.failure);
      const busy = retrying === (msg.failure?.localId ?? String(msg.id));
      const isCardMsg = msg.msgType === 2;
      // 名片消息（msgType=2）content=cardId&海报url：有 url 按海报图渲染，纯 cardId（过渡期消息）走通用卡片兜底；
      // 历史 `<custom-card>cardId&url` 格式继续按海报图渲染
      const msgCard = isCardMsg ? parseNewCardMessage(msg.content || '') : null;
      const card = isCardMsg ? null : parseCardMessage(msg.content || '');
      const posterCardMsg = msgCard?.url ? msgCard : card;
      // 气泡旁头像：点对方气泡旁头像跳对方个人主页，点自己气泡旁头像跳「我的」tab（统一走 goUserHome）
      const avatarTargetId = isSelf ? myId : peerUserId;
      const avatarNode = (
        <TouchableOpacity
          activeOpacity={0.7}
          hitSlop={4}
          disabled={!avatarTargetId}
          onPress={() => goUserHome(avatarTargetId)}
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
          <View style={[styles.msgCol, failed && styles.failedColumn]}>
            <View style={failed && styles.failureRow}>
            {failed && (
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="发送失败，点击重发"
                hitSlop={6} style={styles.retry} disabled={sending || !!retrying} onPress={() => retryMessage(msg)}>
                {busy ? <ActivityIndicator accessibilityLabel="正在重发" size="small" color={MUTED} /> : <SendFailureIcon size={18} />}
              </TouchableOpacity>
            )}
            <View style={failed && styles.failedContent}>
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
            </View>
            </View>
            {failed ? (
              <Text style={styles.failureReason}>
                {msg.failReason || (msg.failCode && failureReasons[msg.failCode]) || '发送失败，请点击重发'}
              </Text>
            ) : isSelf && msg.id === lastSelfMsgId ? (
              <Text style={styles.readFlag}>{msg.beMsgStatus === 1 ? '已读' : '未读'}</Text>
            ) : null}
          </View>
        </View>
      );
    },
    [myId, myAvatar, peer.avatar, peer.name, peer.cpName, peerUserId, navigation, cardAspects, lastSelfMsgId, sending, retrying, retryMessage],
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
      <View style={styles.container} onLayout={handleContainerLayout}>
        {gate.showRuleTip && (
          <View style={styles.gateBar}>
            <Text style={styles.gateBarText}>{gate.ruleTip || '在对方回复或关注你之前，可发送1条文字消息和1张名片。'}</Text>
          </View>
        )}
        {/* 留言列表：flex:1 随键盘上方剩余空间自然收缩，与输入区零重叠零缝隙 */}
        <View
          style={styles.listWrap}
          onLayout={e => {
            const h = e.nativeEvent.layout.height;
            lastListHRef.current = h;
            const kbLifted =
              Platform.OS === 'ios'
                ? iosKbHeight.value > 2
                : nativeLift.value > 2 || kbEventH.value > 2;
            // 键盘未抬升时的实测高度即关闭态满高基准（gateBar 显隐后也会自动更新）
            if (!kbLifted && h > 0) listFullHeight.value = h;
            // 非键盘引起的容器尺寸变化且吸底时保持贴底（键盘逐帧位移交给 UI 线程 reaction 处理）
            if (!kbLifted && stickToBottomRef.current) {
              requestAnimationFrame(() => listRef.current?.scrollToEnd({ animated: false }));
            }
          }}
        >
          <Animated.FlatList<DisplayItem>
            ref={handleListRef}
            data={displayItems}
            renderItem={renderItem}
            keyExtractor={item => item.key}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.listContent}
            maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
            keyboardShouldPersistTaps="handled"
            // iOS 下拉列表交互式收键盘（跟手）；Android 列表拖动收键盘（原生 adjustResize 已逐帧缩窗口）
            keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
            onScroll={onScroll}
            onScrollEndDrag={onScrollEndDrag}
            onMomentumScrollEnd={onScrollSettled}
            scrollEventThrottle={80}
            onContentSizeChange={(_, h) => {
              contentHeight.value = h;
              // 吸附底部：首屏/新消息/内容变化保持贴底（延迟一帧，等原生滚动范围生效；
              // 与 maintainVisibleContentPosition 不冲突：锚定只在内容从上方插入时修正 offset，
              // 贴底滚动在内容变化落定后执行）
              requestAnimationFrame(() => {
                if (stickToBottomRef.current) listRef.current?.scrollToEnd({ animated: false });
                initialScrollDoneRef.current = true;
                // 内容不足一屏时没有滚动范围，「到顶加载历史」永远触发不了（表现为无法上滑）：
                // 主动补拉历史，直到内容撑满一屏或没有更多（onLoadMore 内部有 hasMore/加载中去重守卫；
                // 若整页都是重复 id 被过滤、内容高度不变，本回调不再触发，链路自然终止不会死循环）
                const viewportH = lastListHRef.current;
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
        </View>
        {/* 输入区：底边与下方 spacer 上沿相连，随 spacer 高度 1:1 贴键盘顶 */}
        <Animated.View style={[styles.compose, composeAnimatedStyle]}>
          <View style={styles.composeTools}>
            <TouchableOpacity
              activeOpacity={0.8}
              style={styles.chip}
              onPress={openCardSheet}
              disabled={sending || !!posterCard || !!retrying}
            >
              <Text style={styles.chipText}>发送名片</Text>
            </TouchableOpacity>
          </View>
          <View style={styles.composeRow}>
            <View style={styles.inputWrap}>
              <TextInput
                ref={inputRef}
                style={styles.input}
                value={input}
                onChangeText={mobileBound ? updateInput : undefined}
                placeholder="请输入留言..."
                placeholderTextColor="#9AA3B3"
                multiline
                hideDoneAccessory
                editable={mobileBound}
                pointerEvents={mobileBound ? 'auto' : 'none'}
              />
              {!mobileBound && <TouchableOpacity style={StyleSheet.absoluteFill} accessibilityRole="button"
                accessibilityLabel="绑定手机号后输入留言" onPress={bindPhone} />}
            </View>
            <TouchableOpacity
              activeOpacity={0.85}
              style={[styles.sendBtn, sending && styles.sendBtnDisabled]}
              onPress={onSendText}
              disabled={sending || !!posterCard || !!retrying}
            >
              <Text style={styles.sendBtnText}>{sending ? '发送中' : '发送'}</Text>
            </TouchableOpacity>
          </View>
        </Animated.View>
        {/* 底部白色垫板（flex 占位）：键盘弹起时高度=键盘可见高，顶起输入栏贴键盘顶，
            同时垫在 iOS 26 半透明玻璃键盘正下方使其模糊纯白色而不透出列表气泡/图片（对齐小红书） */}
        <Animated.View pointerEvents="none" style={[styles.bottomFill, spacerAnimatedStyle]} />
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
    flexShrink: 1,
    marginHorizontal: scaleSizeW(8),
    maxWidth: scaleSizeW(260),
  },
  failedColumn: { alignItems: 'flex-end', maxWidth: scaleSizeW(290) },
  failureRow: { flexDirection: 'row', alignItems: 'center', maxWidth: '100%' },
  failedContent: { flexShrink: 1 },
  retry: { alignSelf: 'center', padding: scaleSizeW(6), marginRight: scaleSizeW(5) },
  failureReason: { marginTop: scaleSizeH(5), fontSize: setSpText(11), lineHeight: setSpText(16), color: MUTED, textAlign: 'right' },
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
  // 本次进页的陌生人规则提示
  gateBar: {
    backgroundColor: PAPER,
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
    paddingBottom: scaleSizeH(10),
    zIndex: 2,
  },
  bottomFill: {
    backgroundColor: '#FFFFFF',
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
  composeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: scaleSizeW(13),
    paddingTop: scaleSizeH(8),
    gap: scaleSizeW(7),
  },
  inputWrap: { flex: 1 },
  input: {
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
