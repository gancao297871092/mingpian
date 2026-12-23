import React, { forwardRef, useCallback, useMemo, useRef } from 'react';
import { Platform, StyleSheet } from 'react-native';
import {
  BottomSheetBackdrop,
  BottomSheetModal,
  BottomSheetScrollView,
  BottomSheetView,
  type BottomSheetBackdropProps,
} from '@gorhom/bottom-sheet';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { WithSpringConfig, WithTimingConfig } from 'react-native-reanimated';
import { scaleSizeH, scaleSizeW } from '@/utils/screenUtils';
import { useBottomSheetModalBack } from '@/utils/modalBack';

export interface AppBottomSheetProps {
  onClose?: () => void;
  children: React.ReactNode;
  backgroundColor?: string;
  showHandle?: boolean;
  backdropOpacity?: number;
  enablePanDownToClose?: boolean;
  bottomGap?: boolean;
  /** 内容超长时可滚动（内部使用 BottomSheetScrollView，弹层高度由 heightRatio 决定） */
  scrollable?: boolean;
  /**
   * 弹层固定高度占比（0~1）。scrollable 模式下默认 0.85；
   * 非 scrollable 模式下传了则弹层固定该高度（children 布局自控，可在内部嵌滚动容器），
   * 不传则动态高度（内容多高弹层多高）。
   */
  heightRatio?: number;
  /** scrollable 模式下的吸顶子节点下标（如头部固定、列表滚动时传 [0]） */
  stickyHeaderIndices?: number[];
  /** 键盘行为（含输入框的弹层传 'interactive'，配合 BottomSheetTextInput） */
  keyboardBehavior?: 'interactive' | 'extend' | 'fillParent';
  keyboardBlurBehavior?: 'none' | 'restore';
  /** 弹层落位回调（index>=0 表示已展开；输入框手动聚焦应在此时进行，过早聚焦会破坏输入法组合态） */
  onChange?: (index: number) => void;
  /** 弹层开始动画回调（toIndex>=0 表示展开中；此刻弹层窗口已挂载，聚焦输入框是安全的，
   *  且能让键盘随弹层动画同步升起，避免「弹层落位→再聚焦」两段动画串行的慢感） */
  onAnimate?: (fromIndex: number, toIndex: number) => void;
  /** 开/关动画配置（默认 spring 偏慢；输入类弹层建议传 timing 250ms 左右更干脆） */
  animationConfigs?: WithTimingConfig | WithSpringConfig;
  /** 内容区拖动手势。含输入框的弹层建议关闭：iOS 上内容拖动手势会破坏输入法组合态（拼音直接上屏） */
  enableContentPanningGesture?: boolean;
}

const AppBottomSheet = forwardRef<BottomSheetModal, AppBottomSheetProps>(function Sheet(
  {
    onClose,
    children,
    backgroundColor = '#F6F7FB',
    showHandle = true,
    backdropOpacity = 0.25,
    enablePanDownToClose = true,
    bottomGap = true,
    scrollable = false,
    heightRatio,
    stickyHeaderIndices,
    keyboardBehavior,
    keyboardBlurBehavior,
    onChange,
    onAnimate,
    animationConfigs,
    enableContentPanningGesture,
  },
  ref,
) {
  const insets = useSafeAreaInsets();
  const innerRef = useRef<BottomSheetModal>(null);
  const setRefs = useCallback(
    (node: BottomSheetModal | null) => {
      innerRef.current = node;
      if (typeof ref === 'function') {
        ref(node);
      } else if (ref) {
        (ref as React.MutableRefObject<BottomSheetModal | null>).current = node;
      }
    },
    [ref],
  );
  // 安卓返回键优先关闭当前弹层（onDismiss 走原 onClose，业务状态同步逻辑不变）
  const sheetBack = useBottomSheetModalBack(innerRef, { onChange, onDismiss: onClose });

  const snapPoints = useMemo(() => [`${Math.round((heightRatio ?? 0.85) * 100)}%`], [heightRatio]);
  /** 固定高度：scrollable 或显式传了 heightRatio；否则动态高度（内容自适应） */
  const fixedHeight = scrollable || heightRatio != null;

  const renderBackdrop = useCallback(
    (props: BottomSheetBackdropProps) => (
      <BottomSheetBackdrop
        {...props}
        appearsOnIndex={0}
        disappearsOnIndex={-1}
        opacity={backdropOpacity}
        pressBehavior="close"
      />
    ),
    [backdropOpacity],
  );

  const contentStyle = {
    paddingBottom: bottomGap ? insets.bottom + scaleSizeH(20) : scaleSizeH(20),
  };

  return (
    <BottomSheetModal
      ref={setRefs}
      enableDynamicSizing={!fixedHeight}
      snapPoints={fixedHeight ? snapPoints : undefined}
      enablePanDownToClose={enablePanDownToClose}
      onDismiss={sheetBack.onDismiss}
      backdropComponent={renderBackdrop}
      handleComponent={showHandle ? undefined : null}
      handleIndicatorStyle={styles.handle}
      backgroundStyle={[styles.background, { backgroundColor }]}
      keyboardBehavior={keyboardBehavior}
      keyboardBlurBehavior={keyboardBlurBehavior}
      // Android 15+（API≥35）强制 edge-to-edge，窗口 adjustResize 不再生效，弹层
      // 会被键盘遮挡；gorhom v5 在 adjustResize 下会关闭自身的 JS 键盘顶起逻辑。
      // 这里改用 adjustPan 重新启用 JS 顶起（RN Keyboard 事件走 WindowInsets.ime，
      // 新系统仍正常上报）；老系统维持原生 resize 顶起，行为不变。
      android_keyboardInputMode={
        Platform.OS === 'android' && Platform.Version >= 35
          ? 'adjustPan'
          : 'adjustResize'
      }
      onChange={sheetBack.onChange}
      onAnimate={onAnimate}
      animationConfigs={animationConfigs}
      enableContentPanningGesture={enableContentPanningGesture}
    >
      {scrollable ? (
        <BottomSheetScrollView
          contentContainerStyle={[styles.content, contentStyle]}
          showsVerticalScrollIndicator={false}
          stickyHeaderIndices={stickyHeaderIndices}
        >
          {children}
        </BottomSheetScrollView>
      ) : (
        <BottomSheetView style={[styles.content, contentStyle]}>{children}</BottomSheetView>
      )}
    </BottomSheetModal>
  );
});

export default AppBottomSheet;

const styles = StyleSheet.create({
  background: {
    borderTopLeftRadius: scaleSizeW(20),
    borderTopRightRadius: scaleSizeW(20),
  },
  handle: {
    width: scaleSizeW(34),
    height: scaleSizeH(6),
    borderRadius: scaleSizeW(10),
    backgroundColor: '#A3A3A3',
  },
  content: {
    paddingHorizontal: scaleSizeW(16),
  },
});
