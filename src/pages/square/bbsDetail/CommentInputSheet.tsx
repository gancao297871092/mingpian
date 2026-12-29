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
  KeyboardState,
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
/** 关闭滑出/淡出收尾时长（略大于动画时长） */
const UNMOUNT_DELAY = FADE_DURATION + 30;
/** 关闭态卡片向下移出屏幕底部的位移（远大于卡片最大高度，彻底移出屏幕且不影响原生可见性/交互标志） */
const HIDDEN_OFFSET = 480;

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
 * - 键盘被系统侧收起（IME 收起键 / 下滑手势）时，CLOSING 第一帧即通知 RN 关闭浮层，与键盘同步下落，
 *   不等 keyboardDidHide（动画结束才触发）导致卡片滞留屏幕底部。
 */
function AndroidKeyboardCard({
  dragOffset,
  kbHeightMirror,
  onClosing,
  children,
}: PositionCardProps & {
  kbHeightMirror: SharedValue<number>;
  onClosing: () => void;
}) {
  const keyboard = useAnimatedKeyboard({
    isStatusBarTranslucentAndroid: true,
    isNavigationBarTranslucentAndroid: true,
  });

  // 把 UI 线程实时键盘高度同步到共享镜像，供 JS 侧重试判断「键盘是否已在升起途中」
  useAnimatedReaction(
    () => keyboard.height.value,
    h => {
      'worklet';
      kbHeightMirror.value = h;
    },
    [kbHeightMirror],
  );

  useAnimatedReaction(
    () => keyboard.state.value,
    (state, prev) => {
      'worklet';
      if (
        state === KeyboardState.CLOSING &&
        prev !== KeyboardState.CLOSING
      ) {
        scheduleOnRN(onClosing);
      }
    },
    [onClosing],
  );

  const style = useAnimatedStyle(() => ({
    transform: [{ translateY: -keyboard.height.value + dragOffset.value }],
  }));

  return <Animated.View style={[styles.card, style]}>{children}</Animated.View>;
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
 * 1. 安卓「有时键盘要弹 2 次」根因：旧实现 140ms/340ms 查 Keyboard.isVisible() 未 true 就 blur()+focus()。
 *    而 RN 的 isVisible() 要等 keyboardDidShow（键盘 ~300ms 升起动画结束）才变 true，中途检查必为 false，
 *    blur() 原生会 hideSoftInput，把正在升起的键盘收掉再重弹，导致一次弹窗变成连续弹 2 次。
 *    现改为：TextInput 常驻挂载、close 仅在 onPress 触摸事件分发内同步 focus 一次；兜底重试绝不 blur，
 *    只在键盘确实未弹起时补调 focus（原生 focus 每次都会 showSoftInput，已弹起时为幂等空操作）。
 *
 * 2. iOS「有时键盘弹不出」根因：旧实现外层容器 pointerEvents 在 'none'/'auto' 间切换（iOS 对应父视图
 *    userInteractionEnabled 的 YES/NO），在 useLayoutEffect 里 focus 时 Fabric 原生 props 尚未提交，
 *    UITextView 在 userInteractionEnabled=NO 下短暂成为第一响应者后被 UIKit 撤回，随即触发 keyboardWillHide
 *    把输入框关掉，连重试也被 isClosingRef 拦住。
 *    现改为：输入框及全部祖先容器 pointerEvents 恒为 'box-none'/'auto'（永不为 'none'），关闭态仅通过外层
 *    translateY 把卡片整体移到屏幕下方 480px 处（视觉与触摸完全隐藏，但 userInteractionEnabled 恒为 YES、
 *    始终在 window 内），openInput 在 onPress 手势回调里当帧同步 focus 即可一次成功。
 *
 * 3. 迟到键盘事件隔离（快速关开不互杀）：
 *    - closeInput 第一行即把 visibleRef 置 false，本轮关闭引发的 keyboardWillHide/keyboardDidHide 到达时直接忽略；
 *    - 重开时若上一轮 hide 事件晚于 openInput 才到 JS：iOS 利用原生通知严格按序派发（旧 willHide 必先于新 willShow）
 *      判断「本会话 open 之后是否已收到 show」，未收到 show 前的 willHide 一律视为旧会话迟到事件忽略；
 *      Android 同理用 kbShownSeqRef 只接受本会话 keyboardDidShow 之后的 keyboardDidHide。
 */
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
  const canSend = text.trim().length > 0;

  const inputRef = useRef<TextInput>(null);
  const visibleRef = useRef(false);
  const isClosingRef = useRef(false);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryTimer1Ref = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryTimer2Ref = useRef<ReturnType<typeof setTimeout> | null>(null);

  const openSessionRef = useRef(0);
  /** iOS：本会话 open 的时间戳 */
  const openedAtRef = useRef(0);
  /** iOS：最近一次「键盘正在/已经升起」事件时间戳（keyboardWillShow / 有高度 willChangeFrame / didShow） */
  const lastShowAtRef = useRef(0);
  /** Android：最近一次收到 keyboardDidShow 时所属的 openSession（防止旧 keyboardDidHide 关新会话） */
  const kbShownSeqRef = useRef(-1);
  /** Android：上一次 closeInput 的时间戳（区分键盘稳定展开与仍在下落途中） */
  const lastCloseAtRef = useRef(0);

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
  /** 关闭态卡片整体向屏幕下方偏移的距离（打开=0，关闭→480 滑出屏幕外） */
  const hiddenOffset = useSharedValue(HIDDEN_OFFSET);
  const dragOffset = useSharedValue(0);
  /** iOS 键盘当前可见高度（由 keyboardWillChangeFrame 驱动，初始 0） */
  const iosKbHeight = useSharedValue(0);
  /** iOS 遮罩可用高度上限（浮层高度，用于让遮罩底边贴着键盘顶） */
  const overlayHeightSV = useSharedValue(Dimensions.get('window').height);
  /** Android 实时键盘高度镜像（由 AndroidKeyboardCard 的 useAnimatedKeyboard 在 UI 线程逐帧写入） */
  const kbHeightSV = useSharedValue(0);

  const clearOpenTimers = useCallback(() => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (retryTimer1Ref.current) {
      clearTimeout(retryTimer1Ref.current);
      retryTimer1Ref.current = null;
    }
    if (retryTimer2Ref.current) {
      clearTimeout(retryTimer2Ref.current);
      retryTimer2Ref.current = null;
    }
  }, []);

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

  /**
   * 唯一关闭入口（幂等）：
   * 遮罩点击、发送、安卓返回键、键盘被系统收起——全部走这里。
   * 第一帧即置 visibleRef=false，后续本轮关闭产生的 keyboardWillHide / keyboardDidHide 都不会重复进入。
   */
  const closeInput = useCallback(
    (fromKeyboard = false) => {
      if (!visibleRef.current) {
        if (!fromKeyboard) Keyboard.dismiss();
        return;
      }
      visibleRef.current = false;
      isClosingRef.current = true;
      lastCloseAtRef.current = Date.now();
      clearRetryTimers();

      // 必须 blur（部分安卓 ROM 只 dismiss 键盘不清焦点，下次 focus 不会重弹键盘）；
      // 安卓 blur 内部已调 hideSoftInput，iOS blur 会触发 keyboardWillHide（此时 visibleRef 已为 false 不会重入）
      inputRef.current?.blur();
      if (!fromKeyboard) Keyboard.dismiss();
      inputRef.current?.clear();
      setText('');

      setClosingPlaceholder(placeholderRef.current);
      // 立即停止遮罩触摸拦截与返回键占用（输入框本身 pointerEvents 不动，只随 hiddenOffset 滑出屏外）
      setVisible(false);

      backdropProgress.value = withTiming(0, {
        duration: FADE_DURATION,
        easing: Easing.out(Easing.cubic),
      });
      hiddenOffset.value = withTiming(HIDDEN_OFFSET, {
        duration: FADE_DURATION,
        easing: Easing.out(Easing.cubic),
      });

      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
      closeTimerRef.current = setTimeout(() => {
        closeTimerRef.current = null;
        isClosingRef.current = false;
        setClosingPlaceholder(null);
      }, UNMOUNT_DELAY);

      // 立即同步一次业务侧清理（清空 replyTarget），保证下一次发送不会带上过期回复目标
      onCloseRef.current?.();
    },
    [backdropProgress, clearRetryTimers, hiddenOffset],
  );

  /** 打开输入框：必须在 onPress 用户手势回调中同步调用，当帧完成 focus */
  const openInput = useCallback(() => {
    openSessionRef.current += 1;
    const session = openSessionRef.current;
    clearOpenTimers();
    isClosingRef.current = false;
    visibleRef.current = true;
    openedAtRef.current = Date.now();

    if (Platform.OS === 'android') {
      // 若打开时键盘已稳定展开（非上一轮关闭下落途中），直接归属本会话，防止中途漏发 didShow；
      // 若上一轮正在收键盘（isVisible 尚未随 didHide 归零），不绑定，等本轮真正的 keyboardDidShow
      kbShownSeqRef.current =
        Keyboard.isVisible() && Date.now() - lastCloseAtRef.current > 450
          ? session
          : -1;
    }

    setClosingPlaceholder(null);
    dragOffset.value = 0;
    // 从当前隐藏位移平滑收拢到 0（关闭静止时为 480、关闭途中重开时为当前值）：
    // 卡片贴着键盘顶边从屏幕下沿随键盘一起升起，绝不先在屏幕底部/半空闪一下再跳位
    hiddenOffset.value = withTiming(0, {
      duration: FADE_DURATION,
      easing: Easing.out(Easing.cubic),
    });
    backdropProgress.value = withTiming(1, {
      duration: FADE_DURATION,
      easing: Easing.out(Easing.cubic),
    });
    setVisible(true);

    // 关键：TextInput 常驻原生窗口、祖先链 pointerEvents 恒非 'none'，在 onPress 触摸分发内同步 focus 一次成功
    inputRef.current?.focus();

    // 非打断式兜底（绝不 blur！）：仅当键盘确实仍未弹起（kbHeight<=5 且 isVisible=false）才补 focus。
    // 键盘已在升起途中（kbHeight>5，即便 keyboardDidShow 尚未到达 isVisible 仍为 false）绝不重复 focus，
    // 避免重复 showSoftInput 打断当前正在播放的键盘动画。
    const retryIfNeeded = () => {
      if (!visibleRef.current || isClosingRef.current) return;
      if (openSessionRef.current !== session) return;
      if (Platform.OS === 'ios') {
        if (!inputRef.current?.isFocused()) inputRef.current?.focus();
      } else if (kbHeightSV.value <= 5 && !Keyboard.isVisible()) {
        inputRef.current?.focus();
      }
    };
    retryTimer1Ref.current = setTimeout(retryIfNeeded, 280);
    retryTimer2Ref.current = setTimeout(retryIfNeeded, 600);
  }, [
    backdropProgress,
    clearOpenTimers,
    dragOffset,
    hiddenOffset,
    kbHeightSV,
  ]);

  useImperativeHandle(
    ref,
    () => ({
      present: openInput,
      dismiss: () => closeInput(false),
    }),
    [openInput, closeInput],
  );

  // 安卓返回键：输入框打开期间一律消费返回事件，同时收起键盘和输入框，绝不穿透给导航退页。
  useAndroidBackClose(visible, () => closeInput(false));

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
        // 因果时序过滤：若本会话 open 之后还没收到过任何键盘升起事件（willShow/willChangeFrame>0/didShow），
        // 这条 willHide 必是上一轮收键盘迟到的通知（原生严格按序派发，旧 willHide 一定先于新 willShow 到达）。
        // 迟到 hide 既不关闭新会话，也不能改 iosKbHeight（否则输入框会无故往下一沉）。
        if (lastShowAtRef.current < openedAtRef.current) return;
        syncIosKeyboardFrame(e);
        closeInput(true);
      }),
      Keyboard.addListener('keyboardDidShow', e => {
        if (Platform.OS === 'android') {
          if (visibleRef.current) {
            kbShownSeqRef.current = openSessionRef.current;
          }
          return;
        }
        lastShowAtRef.current = Date.now();
        const winH = Dimensions.get('window').height;
        const targetH = Math.max(
          0,
          Math.min(winH, winH - e.endCoordinates.screenY),
        );
        // 兜底对齐终值（正常情况下 withTiming 已精确到达 targetH）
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
          // 兜底：正常路径已由 AndroidKeyboardCard 在 CLOSING 第一帧触发 closeInput。
          // 只接受本会话弹起过键盘后的 keyboardDidHide，上一轮迟到的 didHide 绝不关新会话。
          if (
            visibleRef.current &&
            !isClosingRef.current &&
            kbShownSeqRef.current === openSessionRef.current
          ) {
            closeInput(true);
          }
          return;
        }
        if (visibleRef.current && !isClosingRef.current) {
          // iOS 兜底：个别路径只发 didHide 未发 willHide
          if (lastShowAtRef.current >= openedAtRef.current) closeInput(true);
        }
      }),
    ];
    return () => {
      subs.forEach(s => s.remove());
      clearOpenTimers();
    };
  }, [clearOpenTimers, closeInput, iosKbHeight, syncIosKeyboardFrame]);

  /** Android 键盘被系统侧收起（CLOSING 第一帧回调）：随键盘同步关闭输入浮层 */
  const handleAndroidKeyboardClosing = useCallback(() => {
    if (Platform.OS !== 'android') return;
    if (!visibleRef.current || isClosingRef.current) return;
    // 若本次 open 后键盘从未在本会话升起（上一轮的 CLOSING 残留回调），不关闭新会话
    if (
      kbShownSeqRef.current !== openSessionRef.current &&
      !Keyboard.isVisible()
    ) {
      return;
    }
    closeInput(true);
  }, [closeInput]);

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
    transform: [{ translateY: hiddenOffset.value }],
  }));
  // iOS 遮罩底边与卡片底边/键盘顶边逐帧对齐：不把键盘区域压暗、不干扰玻璃键盘底色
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
        pointerEvents={visible ? 'auto' : 'none'}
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
      {/* 卡片槽位：常驻 box-none，仅在外层叠加 translateY 移出屏幕外；内部输入框容器永不改 pointerEvents/透明度 */}
      <Animated.View
        pointerEvents="box-none"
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
            onClosing={handleAndroidKeyboardClosing}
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
