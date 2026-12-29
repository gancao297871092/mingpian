import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Dimensions,
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  type KeyboardEvent,
  type LayoutChangeEvent,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedKeyboard,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { AppTextInput } from '@/components/AppTextInput';
import { useAndroidBackClose } from '@/utils/modalBack';
import { scaleSizeH, scaleSizeW, setSpText } from '@/utils/screenUtils';

const BLUE = '#2962D4';
const BACKDROP_OPACITY = 0.25;
const FADE_DURATION = 200;
/** 关闭滑出/淡出收尾时长（与淡出动画时长一致；期间吞掉残余触摸与返回键防穿透） */
const UNMOUNT_DELAY = FADE_DURATION;
/** iOS 关闭态卡片下移距离（iOS 原逻辑保持不变） */
const HIDDEN_OFFSET = 480;
/** 安卓关闭态卡片底边低于屏幕底边的间距（dp）：刚好把卡片完全移出屏幕底部即可，不做超大位移 */
const ANDROID_CLOSED_EXTRA = 24;
/** 安卓高度归零稳定判定阈值（dp）与稳定时长（ms）：确保收键盘 InsetsAnimation 的 onEnd 已结束再发 show */
const ANDROID_KB_LOW_DP = 2;
const ANDROID_LOW_STABLE_MS = 50;
/** 安卓两次 programmatic show 之间的最大等待兜底（ms）：HyperOS 收键盘动画实测 ~423ms */
const ANDROID_HIDE_MAX_WAIT_MS = 560;
/** 安卓 UI 线程判定「本会话键盘已真实展开」的高度阈值（dp，全高约 262dp）与持续时长（ms） */
const ANDROID_SESSION_OPEN_MIN_DP = 120;
const ANDROID_SESSION_OPEN_HOLD_MS = 100;
/** 安卓 UI 线程判定「键盘已被系统/用户收到底」的高度阈值（dp） */
const ANDROID_SESSION_CLOSE_MAX_DP = 32;

/**
 * 键盘避让策略（与聊天页 message/chat.tsx 完全同源）：
 * - Android 全版本（API 21+，原生逐帧回调需 API 30+，MIUI 12/13/14 均在覆盖范围）：
 *   统一用 useAnimatedKeyboard 驱动卡片位置（参数与 chat.tsx 完全一致）。
 *   不能用 adjustResize 窗口缩放驱动 bottom:0 浮层：MIUI 会在键盘升起前 ~130ms 先把窗口一次性缩到最终高度
 *   （bottom:0 的卡片随之瞬移到未来键盘顶悬在半空），随后键盘本体才花 ~200ms 从屏幕底部升上来——
 *   这就是「聚焦时输入框闪现到页面上方」的根因。useAnimatedKeyboard 内部会把 decorFitsSystemWindows 置 false
 *   （窗口不再随键盘缩放、位置恒定），并通过 WindowInsetsAnimation 逐帧派发键盘本体真实高度 keyboard.height，
 *   卡片 translateY = -keyboard.height 在 UI 线程与键盘顶逐帧锁死。
 * - iOS：keyboardWillChangeFrame 的真实 duration + 键盘拟合曲线在 UI 线程插值（与聊天页同一个 easing）。
 */

/** iOS 键盘升起曲线（与聊天页一致：先快后稳、无回弹过冲，在事件给出的 duration 终点恰好到达 100%） */
const IOS_KEYBOARD_EASING = Easing.bezier(0.2, 0.85, 0.25, 1);

export interface CommentInputSheetHandle {
  present: () => void;
  dismiss: () => void;
}

export interface CommentInputSheetProps {
  placeholder?: string;
  /** 输入字数上限（不传不限制） */
  maxLength?: number;
  onSend?: (text: string) => void;
  onClose?: () => void;
}

interface PositionCardProps {
  /** 手柄下拉跟手位移（≥0），叠加在键盘位移之上 */
  dragOffset: SharedValue<number>;
  children: React.ReactNode;
}

/**
 * 逐帧贴键盘卡片（Android 全版本）：
 * - 卡片底边屏幕坐标 = screenBottom - keyboard.height + hiddenOffset（hiddenOffset 作用在外层 cardSlot 上），
 *   与键盘顶边（screenBottom - keyboard.height）的差恒为 hiddenOffset（始终 ≥ 0），
 *   因此卡片底边永远不低于键盘顶边，多余部分被键盘窗口盖住，任何一帧都不会悬空。
 * - 键盘被系统侧收起（IME 收起键 / 下滑手势 / 返回交给 IME 处理）时，不直接信 Reanimated 的
 *   keyboard.state === CLOSING（其 Keyboard.kt 在动画打断时用 mActiveTransitionCounter 奇偶翻转 state，
 *   重开时会误翻成 CLOSING），而是只看逐帧真实高度 keyboard.height：
 *   1) 本会话高度曾 ≥120dp 持续满 100ms（证明键盘确实升起并稳定展开过，过滤瞬时全高快照毛刺与上轮收动画残留）；
 *   2) 随后高度落到 ≤32dp（确认收到底，非轻微回弹），才携带本会话 sessionId 通知 JS 关闭。
 */
function AndroidKeyboardCard({
  dragOffset,
  kbHeightMirror,
  sessionMirror,
  confirmedOpenMirror,
  onKeyboardDismissed,
  onCardLayout,
  children,
}: PositionCardProps & {
  kbHeightMirror: SharedValue<number>;
  sessionMirror: SharedValue<number>;
  confirmedOpenMirror: SharedValue<boolean>;
  onKeyboardDismissed: (session: number) => void;
  onCardLayout: (e: LayoutChangeEvent) => void;
}) {
  const keyboard = useAnimatedKeyboard({
    isStatusBarTranslucentAndroid: true,
    isNavigationBarTranslucentAndroid: true,
  });

  const observedSession = useSharedValue(-1);
  const aboveSince = useSharedValue(0);
  const dismissSent = useSharedValue(false);

  useAnimatedReaction(
    () => [keyboard.height.value, sessionMirror.value] as const,
    ([h, sid]) => {
      'worklet';
      kbHeightMirror.value = h;
      if (sid !== observedSession.value) {
        observedSession.value = sid;
        confirmedOpenMirror.value = false;
        aboveSince.value = 0;
        dismissSent.value = false;
      }
      if (h >= ANDROID_SESSION_OPEN_MIN_DP) {
        if (aboveSince.value === 0) {
          aboveSince.value = Date.now();
        } else if (
          !confirmedOpenMirror.value &&
          Date.now() - aboveSince.value >= ANDROID_SESSION_OPEN_HOLD_MS
        ) {
          confirmedOpenMirror.value = true;
        }
      } else {
        aboveSince.value = 0;
      }

      if (
        confirmedOpenMirror.value &&
        !dismissSent.value &&
        h <= ANDROID_SESSION_CLOSE_MAX_DP
      ) {
        dismissSent.value = true;
        confirmedOpenMirror.value = false;
        scheduleOnRN(onKeyboardDismissed, sid);
      }
    },
    [
      kbHeightMirror,
      sessionMirror,
      confirmedOpenMirror,
      onKeyboardDismissed,
    ],
  );

  const style = useAnimatedStyle(() => ({
    transform: [{ translateY: -keyboard.height.value + dragOffset.value }],
  }));

  return (
    <Animated.View
      style={[styles.card, style]}
      onLayout={onCardLayout}
    >
      {children}
    </Animated.View>
  );
}

/** iOS 贴键盘卡片：位置由 iosKbHeight（keyboardWillChangeFrame 驱动）决定 */
function IOSKeyboardCard({
  dragOffset,
  kbHeight,
  children,
}: PositionCardProps & { kbHeight: SharedValue<number> }) {
  const style = useAnimatedStyle(() => ({
    transform: [{ translateY: -kbHeight.value + dragOffset.value }],
  }));

  return (
    <Animated.View style={[styles.card, style]}>
      {/* iOS 26 液态玻璃键盘本体半透明：垫一块随卡片升降的纯白实底，不透出页面图文/遮罩 */}
      <View pointerEvents="none" style={styles.kbSkirt} />
      {children}
    </Animated.View>
  );
}

/**
 * 评论输入浮层（对齐聊天页输入框的键盘可靠性）：
 *
 * 1. 安卓快速「收回→再打开」闪现收回 / 弹不出的根因（HyperOS 小米 14 实测日志）：
 *    - 收键盘 InsetsAnimation 固定约 423ms；在收动画中途调 showSoftInput 会触发 InsetsController
 *      cancelAnimation 旧 hide 的回调，导致新 show 被服务端 abort（PHASE_SERVER_ABORT_SHOW_IME_POST_LAYOUT）
 *      或卡在半途永远不 onShown（键盘高度始终为 0）。
 *    - 打断瞬间 WindowInsets 先给一帧全高 786px 再回落到 0 / isVisible 抖动，RN ReactRootView 据此连发
 *      keyboardDidShow → keyboardDidHide；而 Keyboard.isVisible() 在 hide 途中也长期为 true。
 *      旧守卫依赖 Keyboard.isVisible() 和 keyboardDidShow 打上的标记，会在新弹层刚打开 9~13ms 被旧会话
 *      的迟到 didHide / CLOSING 误杀（闪现收回）；重试条件也因 isVisible() 卡在 true 永远不执行（弹不出）。
 *    现修复：
 *    - 安卓会话隔离只认 openSession 编号 + UI 线程真实高度曲线（confirmedOpen），不用 Keyboard.isVisible() 和
 *      keyboardDidShow 做任何打开/关闭归属判断；所有 keyboard 侧关闭回调都带 sessionId 严格匹配当前会话。
 *    - 正常打开（距上次收键盘 ≥560ms，或高度已归零稳定）在 onPress 内同步 focus；
 *      收键盘动画中途重开则先让卡片平滑就位，轮询等键盘高度真实 ≤2dp 稳定 50ms（最长 560ms 兜底）后再一次性 focus，
 *      绝不往在途的 hide 动画里塞 showSoftInput；重试只看 kbHeightSV 与 isFocused，绝不 blur。
 *    - closeInput 在安卓只调一次 blur()（原生已含 clearFocus + hideSoftInput），不再叠加 Keyboard.dismiss() 二次 blur。

 * 2. 关闭期防穿透：关闭滑出/淡出的 200ms 内，遮罩继续拦截触摸（但不重复 closeInput），返回键也继续消费；
 *    同时已滑落的卡片在安卓置 pointerEvents='none'（安卓 pointerEvents 只参与触摸命中判定，不影响 focus/visibility），
 *    让用户在关闭后立刻点底部「留下你的看法」能 100% 直达底部按钮重开，且多按返回不会误退详情页。

 * 3. iOS 逻辑保持原有已验证行为不变（pointerEvents 恒非 none、willHide 因果时序过滤）。
 */
const CommentInputSheet = forwardRef<
  CommentInputSheetHandle,
  CommentInputSheetProps
>(function Sheet(
  { placeholder = '留下你的看法', maxLength, onSend, onClose },
  ref,
) {
  const [visible, setVisible] = useState(false);
  const [isExiting, setIsExiting] = useState(false);
  const [text, setText] = useState('');
  const [closingPlaceholder, setClosingPlaceholder] = useState<string | null>(
    null,
  );
  const canSend = text.trim().length > 0;

  const inputRef = useRef<TextInput>(null);
  const visibleRef = useRef(false);
  const isClosingRef = useRef(false);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const focusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryTimer1Ref = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryTimer2Ref = useRef<ReturnType<typeof setTimeout> | null>(null);

  const openSessionRef = useRef(0);
  /** 本会话 open 的时间戳 */
  const openedAtRef = useRef(0);
  /** iOS：最近一次「键盘正在/已经升起」事件时间戳（keyboardWillShow / 有高度 willChangeFrame / didShow） */
  const lastShowAtRef = useRef(0);
  /** Android：最近一次请求收键盘（blur）的时间戳，用于判断收动画是否仍在播放 */
  const lastHideAtRef = useRef(0);

  const placeholderRef = useRef(placeholder);
  placeholderRef.current = placeholder;
  const maxLengthRef = useRef(maxLength);
  maxLengthRef.current = maxLength;
  const onSendRef = useRef(onSend);
  onSendRef.current = onSend;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  /** 遮罩淡入进度 0~1（乘 BACKDROP_OPACITY） */
  const backdropProgress = useSharedValue(0);
  /** 关闭态卡片整体向屏幕下方偏移的距离（打开=0；关闭时安卓=卡片高+24，iOS=480） */
  const hiddenOffset = useSharedValue(HIDDEN_OFFSET);
  const dragOffset = useSharedValue(0);
  /** iOS 键盘当前可见高度（由 keyboardWillChangeFrame 驱动，初始 0） */
  const iosKbHeight = useSharedValue(0);
  /** iOS 遮罩可用高度上限（浮层高度，用于让遮罩底边贴着键盘顶） */
  const overlayHeightSV = useSharedValue(Dimensions.get('window').height);
  /** Android 实时键盘高度镜像（由 AndroidKeyboardCard 的 useAnimatedKeyboard 在 UI 线程逐帧写入） */
  const kbHeightSV = useSharedValue(0);
  /** Android 卡片测量高度（dp），决定关闭时刚好移出屏幕所需的最小位移 */
  const cardHeightSV = useSharedValue(220);
  /** Android 当前 open 会话编号镜像（传给 UI 线程 reaction 做会话隔离） */
  const kbSessionSV = useSharedValue(0);
  /** Android 本会话键盘是否已真实稳定展开（仅由 UI 线程逐帧高度判定写入，供 keyboardDidHide 兜底判断读取） */
  const kbConfirmedOpenSV = useSharedValue(false);

  const clearRetryTimers = useCallback(() => {
    if (retryTimer1Ref.current) {
      clearTimeout(retryTimer1Ref.current);
      retryTimer1Ref.current = null;
    }
    if (retryTimer2Ref.current) {
      clearTimeout(retryTimer2Ref.current);
      retryTimer2Ref.current = null;
    }
  }, []);

  const clearOpenTimers = useCallback(() => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (focusTimerRef.current) {
      clearTimeout(focusTimerRef.current);
      focusTimerRef.current = null;
    }
    clearRetryTimers();
  }, [clearRetryTimers]);

  /**
   * 唯一关闭入口（幂等）：
   * 遮罩点击、发送、安卓返回键、键盘被系统收起——全部走这里。
   * 第一帧即置 visibleRef=false，后续任何迟到回调重入都会被直接忽略且无任何副作用。
   */
  const closeInput = useCallback(
    (fromKeyboard = false) => {
      if (!visibleRef.current) {
        // 已关闭/正在关闭时的重入：纯空操作，绝不调 Keyboard.dismiss() 误伤刚重开的新键盘
        return;
      }
      visibleRef.current = false;
      isClosingRef.current = true;
      clearOpenTimers();

      if (Platform.OS === 'android') {
        // 键盘侧主动收起（fromKeyboard）时，收动画已经跑了约 350ms，时间戳回拨避免下次打开白等一整段
        lastHideAtRef.current = fromKeyboard ? Date.now() - 320 : Date.now();
        kbConfirmedOpenSV.value = false;
        setIsExiting(true);
        // 安卓 blur 原生内部已包含 clearFocus() + hideSoftInput，只调一次，避免二次解绑输入连接
        inputRef.current?.blur();
      } else {
        inputRef.current?.blur();
        if (!fromKeyboard) Keyboard.dismiss();
      }
      inputRef.current?.clear();
      setText('');

      setClosingPlaceholder(placeholderRef.current);
      setVisible(false);

      backdropProgress.value = withTiming(0, {
        duration: FADE_DURATION,
        easing: Easing.out(Easing.cubic),
      });
      hiddenOffset.value = withTiming(
        Platform.OS === 'android'
          ? cardHeightSV.value + ANDROID_CLOSED_EXTRA
          : HIDDEN_OFFSET,
        {
          duration: FADE_DURATION,
          easing: Easing.out(Easing.cubic),
        },
      );

      closeTimerRef.current = setTimeout(() => {
        closeTimerRef.current = null;
        isClosingRef.current = false;
        setIsExiting(false);
        setClosingPlaceholder(null);
      }, UNMOUNT_DELAY);

      // 立即同步一次业务侧清理（清空 replyTarget），保证下一次发送不会带上过期回复目标
      onCloseRef.current?.();
    },
    [
      backdropProgress,
      cardHeightSV,
      clearOpenTimers,
      hiddenOffset,
      kbConfirmedOpenSV,
    ],
  );

  /** 打开输入框：正常场景在 onPress 用户手势回调中同步 focus */
  const openInput = useCallback(() => {
    openSessionRef.current += 1;
    const session = openSessionRef.current;
    clearOpenTimers();
    isClosingRef.current = false;
    visibleRef.current = true;
    openedAtRef.current = Date.now();

    if (Platform.OS === 'android') {
      setIsExiting(false);
      kbSessionSV.value = session;
      kbConfirmedOpenSV.value = false;
    }

    setClosingPlaceholder(null);
    dragOffset.value = 0;
    hiddenOffset.value = withTiming(0, {
      duration: FADE_DURATION,
      easing: Easing.out(Easing.cubic),
    });
    backdropProgress.value = withTiming(1, {
      duration: FADE_DURATION,
      easing: Easing.out(Easing.cubic),
    });
    setVisible(true);

    if (Platform.OS === 'ios') {
      // iOS 保持原有逻辑不变
      inputRef.current?.focus();
      const retryIfNeeded = () => {
        if (!visibleRef.current || isClosingRef.current) return;
        if (openSessionRef.current !== session) return;
        if (!inputRef.current?.isFocused()) inputRef.current?.focus();
      };
      retryTimer1Ref.current = setTimeout(retryIfNeeded, 280);
      retryTimer2Ref.current = setTimeout(retryIfNeeded, 600);
      return;
    }

    // ===== Android 单发 focus + 条件重试（绝不 blur、绝不看 Keyboard.isVisible()） =====
    const doFocus = () => {
      if (!visibleRef.current || isClosingRef.current) return;
      if (openSessionRef.current !== session) return;
      inputRef.current?.focus();
    };
    const scheduleRetriesFrom = (baseDelay: number) => {
      const retryIfNeeded = () => {
        if (!visibleRef.current || isClosingRef.current) return;
        if (openSessionRef.current !== session) return;
        // 键盘已在升起途中（kbHeight>5）且输入框有焦点时绝不重复 focus；只在完全没动时补 focus
        if (kbHeightSV.value <= 5 || !inputRef.current?.isFocused()) {
          inputRef.current?.focus();
        }
      };
      retryTimer1Ref.current = setTimeout(retryIfNeeded, baseDelay + 320);
      retryTimer2Ref.current = setTimeout(retryIfNeeded, baseDelay + 850);
    };

    const now = Date.now();
    const sinceHide =
      lastHideAtRef.current > 0 ? now - lastHideAtRef.current : Infinity;
    // 距上次 hide 已足够久，或高度已归零满 120ms（说明收动画早已结束）：立即在触摸回调内同步 focus
    if (
      sinceHide >= ANDROID_HIDE_MAX_WAIT_MS ||
      (kbHeightSV.value <= ANDROID_KB_LOW_DP && sinceHide >= 120)
    ) {
      doFocus();
      scheduleRetriesFrom(0);
      return;
    }

    // 收键盘动画仍在播放：先让卡片就位，等键盘高度真实降到 ≤2dp 稳定 50ms 后再一次性 focus
    let lowSince = 0;
    const pollUntilHideSettled = () => {
      focusTimerRef.current = null;
      if (!visibleRef.current || isClosingRef.current) return;
      if (openSessionRef.current !== session) return;
      const nowMs = Date.now();
      const hideElapsed = nowMs - lastHideAtRef.current;

      if (kbHeightSV.value <= ANDROID_KB_LOW_DP) {
        if (lowSince === 0) lowSince = nowMs;
      } else {
        lowSince = 0;
      }
      const settled = lowSince > 0 && nowMs - lowSince >= ANDROID_LOW_STABLE_MS;
      if (settled || hideElapsed >= ANDROID_HIDE_MAX_WAIT_MS) {
        doFocus();
        scheduleRetriesFrom(Date.now() - now);
        return;
      }
      focusTimerRef.current = setTimeout(pollUntilHideSettled, 20);
    };
    focusTimerRef.current = setTimeout(pollUntilHideSettled, 20);
  }, [
    backdropProgress,
    clearOpenTimers,
    dragOffset,
    hiddenOffset,
    kbConfirmedOpenSV,
    kbHeightSV,
    kbSessionSV,
  ]);

  useImperativeHandle(
    ref,
    () => ({
      present: openInput,
      dismiss: () => closeInput(false),
    }),
    [openInput, closeInput],
  );

  // 安卓返回键：打开期间一律消费返回并收起；关闭滑出的 200ms 内也继续消费返回（防连按穿透退页）
  const handleBackPress = useCallback(() => {
    if (visibleRef.current) closeInput(false);
  }, [closeInput]);
  useAndroidBackClose(
    visible || (Platform.OS === 'android' && isExiting),
    handleBackPress,
  );

  // iOS：与聊天页一致——用 keyboardWillChangeFrame 的真实 duration 驱动；交互式下滑无 duration 时逐帧直接跟手
  const syncIosKeyboardFrame = useCallback(
    (e: KeyboardEvent) => {
      const winH = Dimensions.get('window').height;
      const { screenY, height } = e.endCoordinates;
      const targetH =
        height <= 0 || screenY >= winH
          ? 0
          : Math.max(0, Math.min(winH, winH - screenY));
      if (targetH > 0) lastShowAtRef.current = Date.now();
      if (!e.duration || e.duration <= 0) {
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
      Keyboard.addListener('keyboardWillShow', e => {
        lastShowAtRef.current = Date.now();
        if (Platform.OS === 'ios') syncIosKeyboardFrame(e);
      }),
      Keyboard.addListener('keyboardWillChangeFrame', e => {
        if (Platform.OS === 'ios') syncIosKeyboardFrame(e);
      }),
      // iOS：keyboardWillHide 在系统真正决定收起键盘时第 1 帧触发，输入框随键盘同帧下落
      Keyboard.addListener('keyboardWillHide', e => {
        if (Platform.OS !== 'ios') return;
        if (!visibleRef.current || isClosingRef.current) {
          if (!visibleRef.current) syncIosKeyboardFrame(e);
          return;
        }
        if (lastShowAtRef.current < openedAtRef.current) return;
        syncIosKeyboardFrame(e);
        closeInput(true);
      }),
      Keyboard.addListener('keyboardDidShow', e => {
        // 安卓：keyboardDidShow 在过渡打断/高度变化时可能重复或误发，打开归属完全由 UI 线程真实高度判定
        if (Platform.OS === 'android') return;
        lastShowAtRef.current = Date.now();
        const winH = Dimensions.get('window').height;
        const targetH = Math.max(
          0,
          Math.min(winH, winH - e.endCoordinates.screenY),
        );
        if (
          visibleRef.current &&
          !isClosingRef.current &&
          Math.abs(iosKbHeight.value - targetH) > 1
        ) {
          iosKbHeight.value = targetH;
        }
      }),
      Keyboard.addListener('keyboardDidHide', () => {
        if (Platform.OS !== 'ios') {
          // 安卓兜底：正常路径已由 AndroidKeyboardCard 按真实高度曲线触发关闭。
          // 仅当本会话键盘确实稳定升起过、且距打开已超过 500ms 才接受 didHide，拒绝过渡抖动/旧会话迟到事件。
          if (
            visibleRef.current &&
            !isClosingRef.current &&
            kbConfirmedOpenSV.value &&
            Date.now() - openedAtRef.current > 500
          ) {
            closeInput(true);
          }
          return;
        }
        if (visibleRef.current && !isClosingRef.current) {
          if (lastShowAtRef.current >= openedAtRef.current) closeInput(true);
        }
      }),
    ];
    return () => {
      subs.forEach(s => s.remove());
      clearOpenTimers();
    };
  }, [
    clearOpenTimers,
    closeInput,
    iosKbHeight,
    kbConfirmedOpenSV,
    syncIosKeyboardFrame,
  ]);

  /** Android 键盘被系统侧收起（UI 线程确认高度曲线收到底）：携带会话编号严格匹配当前会话后同步关闭 */
  const handleAndroidKeyboardDismissed = useCallback(
    (sid: number) => {
      if (Platform.OS !== 'android') return;
      if (sid !== openSessionRef.current) return;
      if (!visibleRef.current || isClosingRef.current) return;
      closeInput(true);
    },
    [closeInput],
  );

  const handleAndroidCardLayout = useCallback(
    (e: LayoutChangeEvent) => {
      const h = e.nativeEvent.layout.height;
      if (h <= 0) return;
      cardHeightSV.value = h;
      // 未打开/未在关闭动画时，直接把隐藏位移收紧到「卡片高 + 24」，刚好完全移出屏幕底部
      if (!visibleRef.current && !isClosingRef.current) {
        hiddenOffset.value = h + ANDROID_CLOSED_EXTRA;
      }
    },
    [cardHeightSV, hiddenOffset],
  );

  const handleOverlayLayout = useCallback(
    (e: LayoutChangeEvent) => {
      if (Platform.OS === 'android') return;
      const h = e.nativeEvent.layout.height;
      if (h > 0) overlayHeightSV.value = h;
    },
    [overlayHeightSV],
  );

  const handleDragDismiss = useCallback(() => {
    closeInput(false);
  }, [closeInput]);

  // 顶部手柄下拉关闭：松手未过阈值弹回继续输入；过阈值/快速下滑顺势下滑并收键盘
  const handlePan = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetY([-10, 10])
        .onStart(() => {
          cancelAnimation(dragOffset);
        })
        .onUpdate(e => {
          'worklet';
          dragOffset.value = Math.max(0, e.translationY);
        })
        .onEnd(e => {
          'worklet';
          if (e.translationY > 56 || e.velocityY > 900) {
            dragOffset.value = withTiming(dragOffset.value + 32, {
              duration: FADE_DURATION,
              easing: Easing.out(Easing.cubic),
            });
            scheduleOnRN(handleDragDismiss);
          } else {
            dragOffset.value = withTiming(0, {
              duration: 180,
              easing: Easing.out(Easing.cubic),
            });
          }
        }),
    [dragOffset, handleDragDismiss],
  );

  const handleSend = useCallback(() => {
    const trimmed = text.trim();
    if (!trimmed) return;
    // 先回调发送（父级 onSendComment 仍持有当前 replyTarget），再关闭输入框触发 onClose 清空回复目标
    onSendRef.current?.(trimmed);
    closeInput(false);
  }, [closeInput, text]);

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: backdropProgress.value * BACKDROP_OPACITY,
  }));
  const hiddenOffsetStyle = useAnimatedStyle(() => ({
    // 钳制 ≥0：withTiming 首帧 runtime 偶发为负时 easing 可能产出负 progress，
    // 保证卡片底边屏幕坐标 = screenBottom - keyboard.height + hiddenOffset 恒不低于键盘顶
    transform: [{ translateY: Math.max(0, hiddenOffset.value) }],
  }));
  // iOS 遮罩底边与卡片底边/键盘顶边逐帧对齐：不把键盘区域压暗、不干扰玻璃键盘底色
  const backdropHeightStyle = useAnimatedStyle(() => ({
    height: Math.max(
      0,
      overlayHeightSV.value - iosKbHeight.value + dragOffset.value,
    ),
  }));

  const backdropActive = visible || (Platform.OS === 'android' && isExiting);

  const cardBody = (
    <>
      <GestureDetector gesture={handlePan}>
        <View style={styles.handleWrap}>
          <View style={styles.handleBar} />
        </View>
      </GestureDetector>
      <View style={styles.inputBox}>
        <AppTextInput
          ref={inputRef}
          style={styles.input}
          multiline
          placeholder={closingPlaceholder ?? placeholder}
          placeholderTextColor="#999999"
          selectionColor={BLUE}
          // 非受控：不绑定 value/defaultValue（避免拼音组合态被重设文本摧毁，RN #52552）；
          // 输入只经 onChangeText 记录，发送/关闭用 ref.clear() 清空；限长走 JS slice
          onChangeText={v => {
            const limit = maxLengthRef.current;
            setText(limit ? v.slice(0, limit) : v);
          }}
          hideDoneAccessory
        />
      </View>
      <TouchableOpacity
        activeOpacity={0.7}
        style={[styles.sendBtn, !canSend && styles.sendBtnDisabled]}
        onPress={handleSend}
      >
        <Text style={styles.sendText}>发送</Text>
      </TouchableOpacity>
    </>
  );

  return (
    // 外层常驻 box-none（永不为 'none'）：不挡页面任何触摸，同时原生 userInteractionEnabled 恒为 YES
    <View
      style={styles.overlay}
      pointerEvents="box-none"
      onLayout={Platform.OS === 'ios' ? handleOverlayLayout : undefined}
    >
      <Animated.View
        pointerEvents={backdropActive ? 'auto' : 'none'}
        style={[
          Platform.OS === 'ios' ? styles.backdropClip : StyleSheet.absoluteFill,
          Platform.OS === 'ios' && backdropHeightStyle,
        ]}
      >
        <Animated.View
          style={[StyleSheet.absoluteFill, styles.backdrop, backdropStyle]}
        >
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => {
              // 关闭动画期间只拦截触摸不重复 closeInput，也不穿透给底层详情页
              if (visibleRef.current) closeInput(false);
            }}
          />
        </Animated.View>
      </Animated.View>
      {/* 卡片槽位：安卓关闭/关闭动画中 pointerEvents='none'（仅跳过触摸命中，不影响 focus/原生可见性），
          让重开点击立刻穿透滑出中的卡片直达底部按钮；iOS 恒为 box-none */}
      <Animated.View
        pointerEvents={
          Platform.OS === 'android' && !visible ? 'none' : 'box-none'
        }
        style={[styles.cardSlot, hiddenOffsetStyle]}
      >
        {Platform.OS === 'ios' ? (
          <IOSKeyboardCard dragOffset={dragOffset} kbHeight={iosKbHeight}>
            {cardBody}
          </IOSKeyboardCard>
        ) : (
          <AndroidKeyboardCard
            dragOffset={dragOffset}
            kbHeightMirror={kbHeightSV}
            sessionMirror={kbSessionSV}
            confirmedOpenMirror={kbConfirmedOpenSV}
            onKeyboardDismissed={handleAndroidKeyboardDismissed}
            onCardLayout={handleAndroidCardLayout}
          >
            {cardBody}
          </AndroidKeyboardCard>
        )}
      </Animated.View>
    </View>
  );
});

export default CommentInputSheet;

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    zIndex: 20,
  },
  backdropClip: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
  },
  backdrop: {
    backgroundColor: '#000000',
  },
  cardSlot: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: scaleSizeW(20),
    borderTopRightRadius: scaleSizeW(20),
    paddingHorizontal: scaleSizeW(16),
    paddingBottom: scaleSizeH(14),
  },
  kbSkirt: {
    position: 'absolute',
    top: '100%',
    left: -scaleSizeW(16),
    right: -scaleSizeW(16),
    height: 600,
    backgroundColor: '#FFFFFF',
  },
  handleWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: scaleSizeH(8),
    paddingBottom: scaleSizeH(6),
    marginHorizontal: -scaleSizeW(16),
  },
  handleBar: {
    width: scaleSizeW(34),
    height: scaleSizeH(6),
    borderRadius: scaleSizeW(10),
    backgroundColor: '#A3A3A3',
  },
  inputBox: {
    minHeight: scaleSizeH(55),
    borderRadius: scaleSizeW(10),
    backgroundColor: '#F4F4F4',
    paddingHorizontal: scaleSizeW(14),
    paddingVertical: scaleSizeH(10),
    marginTop: scaleSizeH(4),
  },
  input: {
    fontSize: setSpText(14),
    color: '#000000',
    lineHeight: scaleSizeH(20),
    padding: 0,
    textAlignVertical: 'top',
    maxHeight: scaleSizeH(120),
  },
  sendBtn: {
    alignSelf: 'flex-end',
    marginTop: scaleSizeH(11),
    paddingHorizontal: scaleSizeW(20),
    paddingVertical: scaleSizeH(10),
    borderRadius: scaleSizeH(90),
    backgroundColor: BLUE,
  },
  sendBtnDisabled: {
    opacity: 0.3,
  },
  sendText: {
    fontSize: setSpText(14),
    fontWeight: '500',
    color: '#FFFFFF',
  },
});
