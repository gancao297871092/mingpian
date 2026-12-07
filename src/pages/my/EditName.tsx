import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { AppTextInput as TextInput } from '@/components/AppTextInput';
import Toast from 'react-native-toast-message';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import SafeView from '@/components/SafeView';
import { API } from '@/api';
import { useUserStore } from '@/store/user';
import { scaleSizeH, scaleSizeW, setSpText } from '@/utils/screenUtils';
import type { RootStackParamList } from '@/route/map';

const BLUE = '#2962D4';
const MAX_LEN = 20;
/** 昵称输入过滤：仅允许中文等各国字母与数字；空格、符号（_-·• 等）、表情一律丢弃，避免纯符号昵称 */
const NICKNAME_CHAR = /[\p{L}\p{N}]/u;
const sanitizeNickname = (text: string) => Array.from(text).filter(ch => NICKNAME_CHAR.test(ch)).join('');

export default function EditName() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { userInfo, setUserInfo } = useUserStore();
  const origin = userInfo?.wqUser?.username || userInfo?.wqUser?.nickname || '';
  const sanitizedOrigin = sanitizeNickname(origin);
  // 非受控：受控 value + maxLength 会让 iOS 拼音组合态被摧毁/提前截断（RN #52552，如「我们」打成 wom 就断）。
  // defaultValue 仅初始值，后续不回写；输入值用 ref 保存（保存时取），计数器用 state 显示。
  const inputRef = useRef<TextInput>(null);
  const inputValueRef = useRef(sanitizedOrigin);
  const [len, setLen] = useState(() => sanitizedOrigin.length);
  const [saving, setSaving] = useState(false);

  const trimmed = inputValueRef.current.trim();
  const valid = trimmed.length >= 2 && trimmed.length <= MAX_LEN;
  const canSave = valid && trimmed !== origin && !saving;

  useEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <TouchableOpacity
          activeOpacity={0.7}
          disabled={!canSave}
          onPress={() => {
            if (!canSave) return;
            setSaving(true);
            API.user
              .updateInfo({ username: trimmed })
              .then(() => {
                Toast.show({ type: 'success', text1: '已保存' });
                API.user.info().then(res => res.data && setUserInfo(res.data)).catch(() => {});
                navigation.goBack();
              })
              .catch(err => Toast.show({ type: 'error', text1: err?.msg || '保存失败' }))
              .finally(() => setSaving(false));
          }}
        >
          <Text style={[styles.saveText, !canSave && styles.saveTextDisabled]}>保存</Text>
        </TouchableOpacity>
      ),
    });
  }, [navigation, canSave, trimmed, setUserInfo]);

  return (
    <SafeView backgroundColor="#F6F7FB">
      <View style={styles.inputCard}>
        <TextInput
          ref={inputRef}
          style={styles.input}
          // 非受控：不回写 value，拼音组合态不被打断；去掉原生 maxLength（会把拼音字母计入字数提前截断），改由保存时 JS 截断到 20
          defaultValue={sanitizedOrigin}
          onChangeText={text => {
            const v = sanitizeNickname(text).slice(0, MAX_LEN);
            inputValueRef.current = v;
            setLen(v.length);
          }}
          placeholder="请输入昵称"
          placeholderTextColor="#999999"
          autoFocus
        />
        <Text style={styles.counter}>
          {len}/{MAX_LEN}
        </Text>
      </View>
      <Text style={styles.hint}>请设置2-20个字符，仅支持汉字、字母和数字。</Text>
    </SafeView>
  );
}

const styles = StyleSheet.create({
  inputCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: scaleSizeW(10),
    marginHorizontal: scaleSizeW(16),
    marginTop: scaleSizeH(20),
    height: scaleSizeH(55),
    paddingHorizontal: scaleSizeW(14),
  },
  input: {
    flex: 1,
    padding: 0,
    fontSize: setSpText(15),
    fontWeight: '500',
    color: '#000000',
  },
  counter: {
    fontSize: setSpText(12),
    fontWeight: '500',
    color: '#999999',
    marginLeft: scaleSizeW(10),
  },
  hint: {
    fontSize: setSpText(12),
    color: '#6C6C6C',
    lineHeight: scaleSizeH(14),
    marginHorizontal: scaleSizeW(16),
    marginTop: scaleSizeH(10),
  },
  saveText: {
    fontSize: setSpText(15),
    fontWeight: '500',
    color: BLUE,
    marginRight: scaleSizeW(4),
  },
  saveTextDisabled: {
    opacity: 0.3,
  },
});
