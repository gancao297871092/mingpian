import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, Platform } from 'react-native';
import type { BottomSheetModal } from '@gorhom/bottom-sheet';

/**
 * 安卓硬件返回键优先关闭弹层（消费事件 return true，避免穿透给 react-navigation 退页）。
 * 用于页面内自绘、不走原生 <Modal> 的浮层（如下拉筛选面板、浮层菜单等）。
 * BackHandler 按订阅逆序（LIFO）派发：后打开的浮层先收到返回，关闭注销后自动轮到上一层。
 */
export function useAndroidBackClose(visible: boolean, onClose: () => void, enabled = true): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (Platform.OS !== 'android' || !visible || !enabled) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onCloseRef.current();
      return true;
    });
    return () => sub.remove();
  }, [visible, enabled]);
}

interface SheetBackHandlers {
  onChange?: (index: number) => void;
  onDismiss?: () => void;
}

/**
 * 接管 @gorhom/bottom-sheet 的 BottomSheetModal 安卓返回键（库本身不监听 hardwareBackPress，
 * 直接返回会穿透退页）。在展开时注册监听、dismiss/收起/卸载时注销，天然支持多弹层按 LIFO 逐个关闭。
 * 返回的 onChange / onDismiss 需透传给 <BottomSheetModal>（内部会链式调用原回调）。
 */
export function useBottomSheetModalBack(
  sheetRef: { current: BottomSheetModal | null },
  handlers?: SheetBackHandlers,
): { onChange: (index: number) => void; onDismiss: () => void } {
  const [open, setOpen] = useState(false);
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  const onChange = useCallback((index: number) => {
    setOpen(index >= 0);
    handlersRef.current?.onChange?.(index);
  }, []);

  const onDismiss = useCallback(() => {
    setOpen(false);
    handlersRef.current?.onDismiss?.();
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'android' || !open) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      sheetRef.current?.dismiss();
      return true;
    });
    return () => sub.remove();
  }, [open, sheetRef]);

  return { onChange, onDismiss };
}
