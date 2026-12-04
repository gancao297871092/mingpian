import React, { forwardRef, useCallback, useRef, useState } from 'react';
import {
  Keyboard,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { BottomSheetModal } from '@gorhom/bottom-sheet';
import { AppBottomSheetTextInput as BottomSheetTextInput } from '@/components/AppTextInput';
import { Easing } from 'react-native-reanimated';
import AppBottomSheet from '@/components/AppBottomSheet';
import { scaleSizeH, scaleSizeW, setSpText } from '@/utils/screenUtils';

const BLUE = '#2962D4';

export interface CommentInputSheetProps {
  placeholder?: string;
  /** 输入字数上限（不传不限制） */
  maxLength?: number;
  onSend?: (text: string) => void;
  onClose?: () => void;
}

const CommentInputSheet = forwardRef<BottomSheetModal, CommentInputSheetProps>(function Sheet(
  { placeholder = '留下你的看法', maxLength, onSend, onClose },
  ref,
) {
  const [text, setText] = useState('');
  const canSend = text.trim().length > 0;
  const inputRef = useRef<TextInput>(null);
  /** 每次弹层打开只手动聚焦一次 */
  const focusedOnceRef = useRef(false);

  const handleSend = useCallback(() => {
    if (!canSend) return;
    onSend?.(text.trim());
    setText('');
    // 非受控输入框：手动清空原生侧文本
    inputRef.current?.clear();
    // 先收键盘再关弹层：键盘与弹层动画并行，避免串行的拖沓感
    Keyboard.dismiss();
    (ref as React.RefObject<BottomSheetModal>)?.current?.dismiss();
  }, [canSend, onSend, ref, text]);

  // 弹层开始展开动画时即聚焦（此刻窗口已挂载，不会破坏输入法组合态）：
  // 键盘随弹层一起升起；若等弹层落位（onChange）再聚焦，两段动画串行会明显慢
  const onSheetAnimate = useCallback((_fromIndex: number, toIndex: number) => {
    if (toIndex >= 0 && !focusedOnceRef.current) {
      focusedOnceRef.current = true;
      inputRef.current?.focus();
    }
  }, []);

  return (
    <AppBottomSheet
      ref={ref}
      backgroundColor="#FFFFFF"
      bottomGap={false}
      // 弹层跟随键盘上移、只占底部一段（fillParent 会撑满全屏导致布局错乱）
      keyboardBehavior="interactive"
      keyboardBlurBehavior="restore"
      enableContentPanningGesture={false}
      onAnimate={onSheetAnimate}
      // 开/关动画换干脆的 timing（默认 spring 回弹慢、体感拖沓）
      animationConfigs={{ duration: 220, easing: Easing.out(Easing.cubic) }}
      onClose={() => {
        setText('');
        focusedOnceRef.current = false;
        onClose?.();
      }}
    >
      <View style={styles.inputBox}>
        <BottomSheetTextInput
          ref={inputRef}
          style={styles.input}
          multiline
          placeholder={placeholder}
          placeholderTextColor="#999999"
          selectionColor={BLUE}
          // 非受控：不能绑定 value，也不能让 defaultValue 随输入变化
          //（TextInput 会把 defaultValue 当文本同步源，变化就重设文本+光标，摧毁拼音组合态，RN #52552）；
          // 输入只经 onChangeText 记录，发送时用 ref.clear() 清空；限长走 JS slice
          //（原生 maxLength 会把拼音组合字母计入字数提前截断）
          onChangeText={v => setText(maxLength ? v.slice(0, maxLength) : v)}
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
    </AppBottomSheet>
  );
});

export default CommentInputSheet;

const styles = StyleSheet.create({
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
