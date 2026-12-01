import React, { forwardRef, useCallback, useRef, useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { BottomSheetModal } from '@gorhom/bottom-sheet';
import { AppBottomSheetTextInput as BottomSheetTextInput } from '@/components/AppTextInput';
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
    (ref as React.RefObject<BottomSheetModal>)?.current?.dismiss();
  }, [canSend, onSend, ref, text]);

  // 弹层落位后再聚焦输入框：autoFocus 会在弹窗窗口未就绪时创建 InputConnection，
  // 导致 Android 中文输入法组合态失效（拼音字母直接上屏、候选区空白，无法选词）
  const onSheetChange = useCallback((index: number) => {
    if (index >= 0 && !focusedOnceRef.current) {
      focusedOnceRef.current = true;
      inputRef.current?.focus();
    }
  }, []);

  return (
    <AppBottomSheet
      ref={ref}
      backgroundColor="#FFFFFF"
      bottomGap={false}
      keyboardBehavior="interactive"
      keyboardBlurBehavior="restore"
      onChange={onSheetChange}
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
          value={text}
          onChangeText={setText}
          maxLength={maxLength}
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
