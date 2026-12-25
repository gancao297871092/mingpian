import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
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
/** 淡出完成后再隐藏浮层的兜底时长（略大于淡出时长，避免最后一帧闪跳） */
const UNMOUNT_DELAY = FADE_DURATION + 30;

/**
 * Android 15+（API≥35 强制 edge-to-edge，adjustResize 不再缩小窗口）：
 * 用 Reanimated 原生键盘观察器（WindowInsetsAnimationCompat）在 UI 线程逐帧读取真实键盘位移。
 * iOS 不走 useAnimatedKeyboard：其内部写死 0.48s 估算曲线（真键盘仅 ~0.25s）且依赖 presentationLayer
 * 检测不到动画就不发中间帧（直到 keyboardDidShow 才跳变），因此 iOS 改用系统 keyboardWillChangeFrame
 * 的真实 duration + 键盘拟合曲线在 UI 线程插值，与键盘同起同落。
 * Android 14 及以下：窗口 adjustResize 原生逐帧缩放，底部浮层 bottom:0 自动贴键盘顶。
 */
const USE_INSETS_KEYBOARD =
  Platform.OS === 'android' && Number(Platform.Version) >= 35;

/** iOS 键盘升起曲线（先快后稳、无回弹过冲，在事件给出的 duration 终点恰好到达 100%） */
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
  cardOpacity: SharedValue<number>;
  /** 手柄下拉跟手位移（≥0），叠加在键盘位移之上 */
  dragOffset: SharedValue<number>;
  children: React.ReactNode;
}

/**
 * 逐帧贴键盘卡片（Android 15+，API≥35）：
 * 位置完全由 UI 线程 keyboard.height 决定，卡片底边始终等于键盘顶边，不做第二套位移插值，
 * 因此不会过冲、不会二次跳动、不会留空白。
 * 注意：关闭只由系统 keyboardDidHide 驱动，不监听 useAnimatedKeyboard 的 state——
 * Reanimated 原生层在多个重叠动画 start 时会用计数器把 OPENING 硬翻成 CLOSING（部分 ROM 一次弹键盘
 * 会连发两次重叠 show 动画，didShow 后紧接着误报 CLOSING），导致刚打开的输入框被误关。
 */
function SyncedCard({
  cardOpacity,
  dragOffset,
  children,
}: PositionCardProps) {
  const keyboard = useAnimatedKeyboard({
    isStatusBarTranslucentAndroid: true,
    isNavigationBarTranslucentAndroid: true,
  });

  const style = useAnimatedStyle(() => ({
    opacity: cardOpacity.value,
    transform: [{ translateY: -keyboard.height.value + dragOffset.value }],
  }));

  return <Animated.View style={[styles.card, style]}>{children}</Animated.View>;
}

/**
 * iOS 贴键盘卡片：位置只由 iosKbHeight 驱动（由 keyboardWillChangeFrame 用系统 duration 启动），
 * 点击当帧同步 focus，输入框从第 1 帧起与键盘在同一时间轴上升/下落，不做第二段延迟跟随。
 */
function IOSKeyboardCard({
  cardOpacity,
  dragOffset,
  kbHeight,
  children,
}: PositionCardProps & { kbHeight: SharedValue<number> }) {
  const style = useAnimatedStyle(() => ({
    opacity: cardOpacity.value,
    transform: [{ translateY: -kbHeight.value + dragOffset.value }],
  }));

  return (
    <Animated.View style={[styles.card, style]}>
      {/* iOS 26 液态玻璃键盘本体半透明：在卡片正下方垫一块随卡片逐帧同步升降的纯白实底垫板，
          让玻璃键盘模糊的是纯白色（呈原生浅灰 ~#E6E6E8），不透出页面图文/黑遮罩（对齐小红书） */}
      <View pointerEvents="none" style={styles.kbSkirt} />
      {children}
    </Animated.View>
  );
}

/** adjustResize 卡片（Android 14 及以下）：原生窗口缩放驱动主位移，JS 仅在不缩放环境做差额补偿 */
function ResizeCard({
  cardOpacity,
  dragOffset,
  kbHeight,
  nativeLift,
  children,
}: PositionCardProps & {
  kbHeight: SharedValue<number>;
  nativeLift: SharedValue<number>;
}) {
  const style = useAnimatedStyle(() => ({
    opacity: cardOpacity.value,
    // nativeLift 为原生窗口已抬升的距离：正常 adjustResize 下 kbHeight - nativeLift ≈ 0（不二次顶起）；
    // 仅当窗口未随键盘缩放（如小窗模式）时补齐差额
    transform: [
      {
        translateY:
          -Math.max(0, kbHeight.value - nativeLift.value) + dragOffset.value,
      },
    ],
  }));

  return <Animated.View style={[styles.card, style]}>{children}</Animated.View>;
}

const CommentInputSheet = forwardRef<
  CommentInputSheetHandle,
  CommentInputSheetProps
>(function Sheet(
  { placeholder = '留下你的看法', maxLength, onSend, onClose },
  ref,
) {
  const [visible, setVisible] = useState(false);
  const [text, setText] = useState('');
  const [closingPlaceholder, setClosingPlaceholder] = useState<string | null>(
    null,
  );
  /** 每次 present 自增，驱动重新聚焦（即使浮层已打开或处于关闭淡出途中也能重新聚焦） */
  const [openTick, setOpenTick] = useState(0);
  /** 安卓：开始关闭淡出时立即置 false 放行下方页面触摸（iOS 恒为 true，不改变 iOS 原有点击行为） */
  const [pointerEnabled, setPointerEnabled] = useState(true);
  const canSend = text.trim().length > 0;

  const inputRef = useRef<TextInput>(null);
  const visibleRef = useRef(false);
  const isClosingRef = useRef(false);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const focusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const focusRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const openSessionRef = useRef(0);
  /** 本次打开后键盘是否曾弹起过（区分「键盘正在收起」与「打开初期高度变化」） */
  const kbShownRef = useRef(false);
  /** 当前打开会话已确认拥有的键盘会话号（keyboardDidShow 或打开时键盘本就稳定展开时绑定） */
  const kbOwnedSessionRef = useRef<number | null>(null);
  /** 上一轮关闭发起的键盘收起尚未完成（此时 Keyboard.isVisible() 仍可能为 true，但键盘正在下落） */
  const staleHidePendingRef = useRef(false);
  const lastLayoutHRef = useRef<number | null>(null);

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
  const cardOpacity = useSharedValue(0);
  const dragOffset = useSharedValue(0);
  /** iOS 键盘当前可见高度（由 keyboardWillChangeFrame 驱动，初始 0） */
  const iosKbHeight = useSharedValue(0);
  /** iOS 遮罩可用高度上限（浮层高度，用于让遮罩底边贴着键盘顶） */
  const overlayHeightSV = useSharedValue(Dimensions.get('window').height);
  /** Android <35 补偿计算用：键盘事件高度、原生窗口已抬升高度 */
  const kbHeightSV = useSharedValue(0);
  const nativeLiftSV = useSharedValue(0);
  const baseHeightSV = useSharedValue(0);

  const finishClose = useCallback(() => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (focusTimerRef.current) {
      clearTimeout(focusTimerRef.current);
      focusTimerRef.current = null;
    }
    if (focusRetryTimerRef.current) {
      clearTimeout(focusRetryTimerRef.current);
      focusRetryTimerRef.current = null;
    }
    isClosingRef.current = false;
    visibleRef.current = false;
    setVisible(false);
    setPointerEnabled(true);
    cardOpacity.value = 0;
    setText('');
    inputRef.current?.clear();
    setClosingPlaceholder(null);
    lastLayoutHRef.current = null;
    kbShownRef.current = false;
    dragOffset.value = 0;
  }, [cardOpacity, dragOffset]);

  /**
   * 唯一关闭入口（幂等）：
   * 背景点击、发送、安卓返回键、输入法先消费返回键导致键盘收起、iOS 键盘收起——全部走这里。
   * 关闭时同时 dismiss 键盘 + blur 输入框，卡片一边贴键盘下落一边用 200ms 同步淡出遮罩与自身，
   * 只呈现一段同升同降的收势动画，绝不残留悬浮输入框。
   */
  const closeInput = useCallback(
    (fromKeyboard = false) => {
      if (!visibleRef.current || isClosingRef.current) {
        if (!fromKeyboard && visibleRef.current) Keyboard.dismiss();
        return;
      }
      isClosingRef.current = true;
      if (focusTimerRef.current) {
        clearTimeout(focusTimerRef.current);
        focusTimerRef.current = null;
      }
      if (focusRetryTimerRef.current) {
        clearTimeout(focusRetryTimerRef.current);
        focusRetryTimerRef.current = null;
      }
      if (Platform.OS === 'android') {
        staleHidePendingRef.current = true;
        // 淡出第 1 帧就放行页面下方按钮（如「留下你的看法」「回复」），
        // 用户在 230ms 淡出未完成时立即点第二次也能直接命中入口重新打开。
        setPointerEnabled(false);
      }
      if (!fromKeyboard) Keyboard.dismiss();
      // 必须 blur：部分安卓 ROM 只 dismiss 键盘不清焦点，会导致下次 focus() 不再弹出键盘
      inputRef.current?.blur();
      backdropProgress.value = withTiming(0, {
        duration: FADE_DURATION,
        easing: Easing.out(Easing.cubic),
      });
      cardOpacity.value = withTiming(0, {
        duration: FADE_DURATION,
        easing: Easing.out(Easing.cubic),
      });
      // 立即同步一次业务侧清理（清空 replyTarget），保证下一次发送不会带上过期回复目标
      onCloseRef.current?.();
      closeTimerRef.current = setTimeout(finishClose, UNMOUNT_DELAY);
    },
    [
      backdropProgress,
      cardOpacity,
      finishClose,
    ],
  );

  const openInput = useCallback(() => {
    openSessionRef.current += 1;
    isClosingRef.current = false;
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    lastLayoutHRef.current = null;
    if (Platform.OS === 'android') {
      // 若上一轮键盘仍在收起途中（Keyboard.isVisible() 要等 keyboardDidHide 才变 false），
      // 不能认为键盘已归本会话所有：先等本会话的 keyboardDidShow，期间旧 keyboardDidHide 不杀新会话。
      const kbStableOpen =
        Keyboard.isVisible() && !staleHidePendingRef.current;
      kbOwnedSessionRef.current = kbStableOpen ? openSessionRef.current : null;
      kbShownRef.current = kbStableOpen;
      setPointerEnabled(true);
    } else {
      kbShownRef.current = false;
    }
    setClosingPlaceholder(null);
    dragOffset.value = 0;
    cardOpacity.value = 1;
    backdropProgress.value = withTiming(1, {
      duration: FADE_DURATION,
      easing: Easing.out(Easing.cubic),
    });
    visibleRef.current = true;
    setVisible(true);
    setOpenTick(t => t + 1);
  }, [backdropProgress, cardOpacity, dragOffset]);

  useLayoutEffect(() => {
    if (!visible || isClosingRef.current) return;

    if (Platform.OS === 'ios') {
      // iOS：等 visible=true 的原生属性提交（pointerEvents='auto'）落盘后在 commit 末尾同步 focus，
      // 若先于原生提交同步 focus，TextInput 会在 pointerEvents='none' 下短暂成为第一响应者后被 UIKit 撤回。
      inputRef.current?.focus();
      if (focusTimerRef.current) clearTimeout(focusTimerRef.current);
      focusTimerRef.current = setTimeout(() => {
        focusTimerRef.current = null;
        if (
          visibleRef.current &&
          !isClosingRef.current &&
          !inputRef.current?.isFocused()
        ) {
          inputRef.current?.focus();
        }
      }, 120);
      return () => {
        if (focusTimerRef.current) {
          clearTimeout(focusTimerRef.current);
          focusTimerRef.current = null;
        }
      };
    }

    // Android：不能在 useLayoutEffect 同步 focus——此刻 Fabric 原生提交与主线程 MSG_CHECK_FOCUS 尚未执行完，
    // 立即 showSoftInput 会在 ~10ms 后被系统 checkFocusInternalLocked 判为焦点未就绪而 closeCurrentInput
    //（ImeTracker 报 HIDE_CLOSE_CURRENT_SESSION + PHASE_SERVER_ABORT_SHOW_IME_POST_LAYOUT），把焦点撤掉。
    // 延后到下一帧 rAF（原生挂载与 pointerEvents 已落盘）首次 focus 即可一次成功、键盘立刻升起。
    const session = openSessionRef.current;
    const isAlive = () =>
      visibleRef.current &&
      !isClosingRef.current &&
      openSessionRef.current === session;

    const refocusInNextFrame = () => {
      if (!isAlive()) return;
      // 仅当键盘没弹出来但输入框仍占着焦点时才先 blur（TextInputState 对已聚焦实例去重，不 blur 直接 focus 不会弹键盘）
      if (inputRef.current?.isFocused()) inputRef.current.blur();
      requestAnimationFrame(() => {
        if (isAlive()) inputRef.current?.focus();
      });
    };

    const raf1 = requestAnimationFrame(() => {
      if (!isAlive()) return;
      inputRef.current?.focus();

      // 兜底：键盘未真正弹起（Keyboard.isVisible() 在 IME 可见的首帧即变 true）时再补，最多两次，绝不死循环
      focusTimerRef.current = setTimeout(() => {
        focusTimerRef.current = null;
        if (!isAlive() || Keyboard.isVisible()) return;
        refocusInNextFrame();

        focusRetryTimerRef.current = setTimeout(() => {
          focusRetryTimerRef.current = null;
          if (!isAlive() || Keyboard.isVisible()) return;
          refocusInNextFrame();
        }, 180);
      }, 140);
    });

    return () => {
      cancelAnimationFrame(raf1);
      if (focusTimerRef.current) {
        clearTimeout(focusTimerRef.current);
        focusTimerRef.current = null;
      }
      if (focusRetryTimerRef.current) {
        clearTimeout(focusRetryTimerRef.current);
        focusRetryTimerRef.current = null;
      }
    };
  }, [visible, openTick]);

  useImperativeHandle(
    ref,
    () => ({
      present: openInput,
      dismiss: () => closeInput(false),
    }),
    [openInput, closeInput],
  );

  // 安卓返回键：输入框打开期间（含打开/收起动画中）一律消费返回事件，
  // 同时收起键盘和输入框，绝不穿透给 react-navigation 退出详情页。
  // 若返回键被输入法先消费（只收键盘），由下面的 keyboardDidHide 回调自动关掉输入框。
  useAndroidBackClose(visible, () => closeInput(false));

  // iOS：用系统 keyboardWillChangeFrame 的真实结束帧高度与 duration 驱动卡片位置
  //（endCoordinates 已转换到窗口坐标系；可见高度 = 窗口高 - 键盘顶 screenY，关闭时自然归零）
  const syncIosKeyboardFrame = useCallback(
    (e: KeyboardEvent) => {
      const winH = Dimensions.get('window').height;
      const { screenY, height } = e.endCoordinates;
      const targetH =
        height <= 0 || screenY >= winH
          ? 0
          : Math.max(0, Math.min(winH, winH - screenY));
      iosKbHeight.value = withTiming(targetH, {
        duration: Math.max(16, e.duration || 250),
        easing: IOS_KEYBOARD_EASING,
      });
    },
    [iosKbHeight],
  );

  useEffect(() => {
    const subs = [
      Keyboard.addListener('keyboardWillChangeFrame', e => {
        if (Platform.OS === 'ios') syncIosKeyboardFrame(e);
      }),
      // iOS：keyboardWillHide 只在系统真正决定收起键盘时触发（下滑取消收起不会触发），
      // 在收起第 1 帧同步关闭输入框，卡片随键盘下落同时 200ms 淡出，避免等 keyboardDidHide 造成两段动画
      Keyboard.addListener('keyboardWillHide', e => {
        if (Platform.OS !== 'ios') return;
        syncIosKeyboardFrame(e);
        if (visibleRef.current) closeInput(true);
      }),
      Keyboard.addListener('keyboardDidShow', e => {
        kbShownRef.current = true;
        staleHidePendingRef.current = false;
        if (Platform.OS === 'android' && visibleRef.current) {
          kbOwnedSessionRef.current = openSessionRef.current;
        }
        if (Platform.OS === 'ios') {
          const winH = Dimensions.get('window').height;
          const targetH = Math.max(
            0,
            Math.min(winH, winH - e.endCoordinates.screenY),
          );
          // 兜底对齐终值（正常情况下 withTiming 已精确到达 targetH）
          if (
            !isClosingRef.current &&
            Math.abs(iosKbHeight.value - targetH) > 1
          ) {
            iosKbHeight.value = targetH;
          }
        }
        kbHeightSV.value = withTiming(e.endCoordinates.height, {
          duration: 180,
        });
      }),
      Keyboard.addListener('keyboardDidHide', () => {
        if (Platform.OS !== 'ios') {
          // Android：上一轮收起的 keyboardDidHide 可能在新会话打开后才晚到。
          // 本会话键盘尚未弹起（或绑定）前收到的 keyboardDidHide 属于旧键盘，直接忽略，不关新会话。
          staleHidePendingRef.current = false;
          if (kbOwnedSessionRef.current !== openSessionRef.current) {
            if (!visibleRef.current) {
              kbHeightSV.value = withTiming(0, { duration: 180 });
            }
            return;
          }
        }
        kbShownRef.current = false;
        kbHeightSV.value = withTiming(0, { duration: 180 });
        if (visibleRef.current) closeInput(true);
      }),
    ];
    return () => {
      subs.forEach(s => s.remove());
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
      if (focusTimerRef.current) clearTimeout(focusTimerRef.current);
      if (focusRetryTimerRef.current) clearTimeout(focusRetryTimerRef.current);
    };
  }, [closeInput, iosKbHeight, kbHeightSV, syncIosKeyboardFrame]);

  const handleOverlayLayout = useCallback(
    (e: LayoutChangeEvent) => {
      const h = e.nativeEvent.layout.height;
      if (h <= 0) return;
      if (Platform.OS !== 'android') {
        overlayHeightSV.value = h;
        return;
      }
      if (h > baseHeightSV.value) baseHeightSV.value = h;
      nativeLiftSV.value = Math.max(0, baseHeightSV.value - h);

      // Android ≤14 原生 adjustResize 下，输入法消费返回键开始收键盘时窗口高度逐帧恢复（onLayout
      // 比 keyboardDidHide 早约 200ms 到达）：剩余抬升高度降到 140dp 以下且仍在回升时提前触发关闭，
      // 让输入框跟着键盘一起收完最后一段（不依赖 keyboardDidHide 造成两段动画）。
      // 阈值 140dp 远低于正常键盘高度（220dp+），切换表情面板变矮不会误触。
      if (visibleRef.current && !isClosingRef.current && kbShownRef.current) {
        const prev = lastLayoutHRef.current;
        if (prev !== null && h - prev > 1 && baseHeightSV.value - h < 140) {
          closeInput(true);
        }
      }
      lastLayoutHRef.current = h;
    },
    [baseHeightSV, closeInput, nativeLiftSV, overlayHeightSV],
  );

  const handleDragDismiss = useCallback(() => {
    closeInput(false);
  }, [closeInput]);

  // 顶部手柄下拉关闭（对齐原 AppBottomSheet 的 enablePanDownToClose，只手柄响应不影响多行输入框滚动/选字）：
  // 松手未过阈值 → 弹回键盘上方继续输入；过阈值或快速下滑 → 输入框顺势下滑淡出并同步收键盘（不先回弹再关闭，避免两段动画）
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
    setText('');
    inputRef.current?.clear();
    closeInput(false);
  }, [closeInput, text]);

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: backdropProgress.value * BACKDROP_OPACITY,
  }));
  // iOS 遮罩底边与卡片底边/键盘顶边逐帧对齐：不再把键盘区域压暗、不干扰玻璃键盘底色
  const backdropHeightStyle = useAnimatedStyle(() => ({
    height: Math.max(
      0,
      overlayHeightSV.value - iosKbHeight.value + dragOffset.value,
    ),
  }));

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
          // 非受控：不能绑定 value，也不能让 defaultValue 随输入变化
          //（TextInput 会把 defaultValue 当文本同步源，变化就重设文本+光标，摧毁拼音组合态，RN #52552）；
          // 输入只经 onChangeText 记录，发送/关闭时用 ref.clear() 清空；限长走 JS slice
          //（原生 maxLength 会把拼音组合字母计入字数提前截断）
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
    <View
      style={StyleSheet.absoluteFill}
      pointerEvents={visible && pointerEnabled ? 'auto' : 'none'}
      onLayout={handleOverlayLayout}
    >
      <Animated.View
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
            onPress={() => closeInput(false)}
          />
        </Animated.View>
      </Animated.View>
      {Platform.OS === 'ios' ? (
        <IOSKeyboardCard
          cardOpacity={cardOpacity}
          dragOffset={dragOffset}
          kbHeight={iosKbHeight}
        >
          {cardBody}
        </IOSKeyboardCard>
      ) : USE_INSETS_KEYBOARD ? (
        <SyncedCard cardOpacity={cardOpacity} dragOffset={dragOffset}>
          {cardBody}
        </SyncedCard>
      ) : (
        <ResizeCard
          cardOpacity={cardOpacity}
          dragOffset={dragOffset}
          kbHeight={kbHeightSV}
          nativeLift={nativeLiftSV}
        >
          {cardBody}
        </ResizeCard>
      )}
    </View>
  );
});

export default CommentInputSheet;

const styles = StyleSheet.create({
  backdropClip: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
  },
  backdrop: {
    backgroundColor: '#000000',
  },
  card: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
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
