import React, { forwardRef, useCallback, useEffect, useId, useRef } from 'react';
import {
  findNodeHandle,
  InputAccessoryView,
  Keyboard,
  Platform,
  StyleSheet,
  Text,
  TextInput as NativeTextInput,
  TouchableOpacity,
  View,
  type NativeSyntheticEvent,
  type TargetedEvent,
  type TextInputProps,
} from 'react-native';
import { useBottomSheetInternal } from '@gorhom/bottom-sheet';

/** iOS「完成」只结束输入，不调用表单提交或清空内容。 */
function useKeyboardCompletion(props: TextInputProps, doneAccessory: boolean) {
  const id = useId();
  const accessoryId = `input-completion-${id}`;
  if (Platform.OS !== 'ios') return { inputProps: props, accessory: null };

  const multiline = !!props.multiline;
  // 数字键盘类（无 return 键）：returnKeyType 设为 default，避免 RN 原生自动生成「完成」工具栏
  // （RN 触发条件=数字键盘类 + returnKeyType 为 done/go/next 等，见 RCTTextInputComponentView.mm）
  const padKeyboard = ['number-pad', 'phone-pad', 'decimal-pad', 'numbers-and-punctuation'].includes(
    props.keyboardType ?? '',
  );
  return {
    inputProps: {
      ...props,
      returnKeyType: multiline || padKeyboard ? 'default' as const : 'done' as const,
      submitBehavior: multiline ? 'newline' as const : 'blurAndSubmit' as const,
      // 调用方显式传了 onSubmitEditing 时尊重之（如发布页转载来源：完成=确认并返回上一层弹窗），否则只收键盘
      onSubmitEditing: multiline ? undefined : (props.onSubmitEditing ?? Keyboard.dismiss),
      inputAccessoryViewID: multiline && doneAccessory ? accessoryId : undefined,
    },
    accessory: multiline && doneAccessory ? (
      <InputAccessoryView nativeID={accessoryId} backgroundColor="#F6F7F9">
        <View style={styles.toolbar}>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="完成，收起键盘"
            onPress={Keyboard.dismiss}
            style={styles.done}
          >
            <Text style={styles.doneText}>完成</Text>
          </TouchableOpacity>
        </View>
      </InputAccessoryView>
    ) : null,
  };
}

/** 扩展属性：iOS 多行输入框默认带「完成」辅助栏，个别页面（发布正文展开态）不需要，可关掉。 */
export type AppTextInputProps = TextInputProps & {
  hideDoneAccessory?: boolean;
};

const Input = forwardRef<NativeTextInput, AppTextInputProps>(function InputWithCompletion(
  { hideDoneAccessory, ...props },
  ref,
) {
  const { inputProps, accessory } = useKeyboardCompletion(props, !hideDoneAccessory);
  return (
    <>
      <NativeTextInput {...inputProps} ref={ref} />
      {accessory}
    </>
  );
});

/** 保留原生 ref 和 State，供焦点定位、滚动避让使用。 */
export type AppTextInput = NativeTextInput;
export const AppTextInput = Object.assign(Input, { State: NativeTextInput.State });

/**
 * 底部弹层输入框：不用 @gorhom/bottom-sheet 的 BottomSheetTextInput——它内部套的是
 * react-native-gesture-handler v3 的 TextInput（NativeDetector 每个按键重建手势），
 * iOS 上会打断中文输入法组合态（拼音直接上屏、无法成词）。
 * 这里用 RN 原生 TextInput 复刻 gorhom 的焦点/键盘追踪（textInputNodesRef + animatedKeyboardState），
 * 弹层 keyboardBehavior/keyboardBlurBehavior 行为与官方组件一致。
 */
const SheetTextInput = forwardRef<NativeTextInput, TextInputProps>(function SheetTextInputImpl(
  { onFocus, onBlur, ...rest },
  providedRef,
) {
  const ref = useRef<NativeTextInput | null>(null);
  const { animatedKeyboardState, textInputNodesRef } = useBottomSheetInternal();

  const handleOnFocus = useCallback(
    (e: NativeSyntheticEvent<TargetedEvent>) => {
      animatedKeyboardState.set(state => ({ ...state, target: e.nativeEvent.target }));
      onFocus?.(e);
    },
    [onFocus, animatedKeyboardState],
  );

  const handleOnBlur = useCallback(
    (e: NativeSyntheticEvent<TargetedEvent>) => {
      const keyboardState = animatedKeyboardState.get();
      // RN 0.86 类型声明里 currentlyFocusedInput 的返回值不在 findNodeHandle 形参联合类型中（运行时可收），收窄绕过
      const currentFocusedInput = findNodeHandle(NativeTextInput.State.currentlyFocusedInput() as never);
      const shouldRemoveCurrentTarget = keyboardState.target === e.nativeEvent.target;
      const shouldIgnoreBlurEvent = !!currentFocusedInput && textInputNodesRef.current.has(currentFocusedInput);
      if (shouldRemoveCurrentTarget && !shouldIgnoreBlurEvent) {
        animatedKeyboardState.set(state => ({ ...state, target: undefined }));
      }
      onBlur?.(e);
    },
    [onBlur, animatedKeyboardState, textInputNodesRef],
  );

  useEffect(() => {
    const nodes = textInputNodesRef.current;
    const node = findNodeHandle(ref.current);
    if (node) nodes.add(node);
    return () => {
      const n = findNodeHandle(ref.current);
      if (!n) return;
      const keyboardState = animatedKeyboardState.get();
      if (keyboardState.target === n) {
        animatedKeyboardState.set(state => ({ ...state, target: undefined }));
      }
      nodes.delete(n);
    };
  }, [textInputNodesRef, animatedKeyboardState]);

  return (
    <NativeTextInput
      {...rest}
      ref={input => {
        ref.current = input;
        if (typeof providedRef === 'function') providedRef(input);
        else if (providedRef) providedRef.current = input;
      }}
      onFocus={handleOnFocus}
      onBlur={handleOnBlur}
    />
  );
});

export const AppBottomSheetTextInput = forwardRef<NativeTextInput, AppTextInputProps>(
  function SheetInputWithCompletion({ hideDoneAccessory, ...props }, ref) {
    const { inputProps, accessory } = useKeyboardCompletion(props, !hideDoneAccessory);
    return (
      <>
        <SheetTextInput {...inputProps} ref={ref} />
        {accessory}
      </>
    );
  },
);

const styles = StyleSheet.create({
  toolbar: {
    height: 44,
    flexDirection: 'row',
    justifyContent: 'flex-end',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#D9DCE1',
  },
  done: {
    minWidth: 64,
    paddingHorizontal: 16,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  doneText: {
    color: '#2962D4',
    fontSize: 16,
    fontWeight: '500',
  },
});
