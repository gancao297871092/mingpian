import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { AppTextInput as TextInput } from '@/components/AppTextInput';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import Svg, { Path } from 'react-native-svg';
import Toast from 'react-native-toast-message';
import SafeView from '@/components/SafeView';
import { KAV_BEHAVIOR } from '@/utils/keyboard';
import { API } from '@/api';
import { useUserStore } from '@/store/user';
import { scaleSizeH, scaleSizeW, setSpText } from '@/utils/screenUtils';
import type { RootStackParamList } from '@/route/map';
import { TipInfoIcon } from '../myIcons';

const PRIMARY = '#2962D4';
const GRAY = '#6C6C6C';

/**
 * 新建模式回传桥（避免路由 params 携带函数触发非序列化告警）：
 * 表单页 registerPositionsCallback 拿 key 随路由传入，本页保存时 consume 回执。
 */
const callbacks = new Map<string, (positions: string[]) => void>();
let cbSeed = 0;
export function registerPositionsCallback(cb: (positions: string[]) => void): string {
  const key = `posCb${cbSeed++}`;
  callbacks.set(key, cb);
  return key;
}
function consumePositionsCallback(key: string | undefined, positions: string[]) {
  if (!key) return;
  callbacks.get(key)?.(positions);
  callbacks.delete(key);
}

function CloseSmallIcon({ size = 10, color = '#999999' }: { size?: number; color?: string }) {
  const s = scaleSizeW(size);
  return (
    <Svg width={s} height={s} viewBox="0 0 10 10" fill="none">
      <Path d="M1 1l8 8M9 1l-8 8" stroke={color} strokeWidth={1.2} strokeLinecap="round" />
    </Svg>
  );
}

/** 头部右上「保存」（figma 4255:9069：60×44 白底圆角296 蓝字 15 Demibold；提交中转圈） */
function HeaderSaveButton({ onPress, loading }: { onPress: () => void; loading?: boolean }) {
  return (
    <TouchableOpacity activeOpacity={0.7} style={styles.saveBtn} onPress={onPress} disabled={loading}>
      {loading ? <ActivityIndicator size="small" color={PRIMARY} /> : <Text style={styles.saveText}>保存</Text>}
    </TouchableOpacity>
  );
}

interface PositionItem {
  key: string;
  value: string;
}

let keySeed = 0;
const newItem = (value = ''): PositionItem => ({ key: `p${keySeed++}`, value });

/**
 * 运营号职位编辑（figma 分组12「职位编辑」4255:9021；交互同成员管理编辑职位 companyApply type=3）。
 * - 编辑模式（传 operatorUserId）：保存调成员管理同款 /company/user/position/edit（替换语义）。
 *   不用 operator/update：当前部署版本解析数组入参有缺陷会静默丢职位，且业务异常以 HTTP 500 返回前端无提示；
 *   positionEdit 为线上成熟接口（影子号也是企业成员，职位关系同表），错误经拦截器正常弹框。不支持置空，空列表前端拦截。
 * - 新建模式（传 callbackKey）：保存仅回传职位列表给表单页，不落库。
 */
export default function CompanyOperatorPositions() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<RootStackParamList, 'companyOperatorPositions'>>();
  const { operatorUserId, initial, callbackKey } = route.params;
  const isEdit = !!operatorUserId;
  /** 企业 ID（超管运营号身份快照；positionEdit 必传） */
  const cpId = useUserStore(s => s.operatorAccount?.cpId ?? s.userInfo?.cpId);

  const [items, setItems] = useState<PositionItem[]>(() =>
    initial?.length ? initial.map(newItem) : [newItem()],
  );
  const [submitting, setSubmitting] = useState(false);

  const onChange = (key: string, value: string) =>
    setItems(prev => prev.map(i => (i.key === key ? { ...i, value: value.trim() } : i)));
  const onAdd = () => setItems(prev => [...prev, newItem()]);
  const onRemove = (key: string) => setItems(prev => (prev.length > 1 ? prev.filter(i => i.key !== key) : prev));

  const onSave = useCallback(async () => {
    if (submitting) return;
    const list = items.map(i => i.value.trim()).filter(Boolean);
    // 编辑模式：成员管理同款职位变更接口（替换语义；该接口空职位报参数错误，前端先拦）
    if (isEdit) {
      if (!list.length) {
        Toast.show({ type: 'error', text1: '请至少填写一个职位' });
        return;
      }
      if (!cpId) return;
      setSubmitting(true);
      try {
        const res = await API.company.positionEdit({
          cpId,
          submitPosition: list.join(','),
          userId: operatorUserId!,
        });
        if (res.code !== '200') return;
        Toast.show({ type: 'success', text1: '已保存' });
        // 同步表单页展示（接口已落库，回传仅更新本地态）
        consumePositionsCallback(callbackKey, list);
        navigation.goBack();
      } catch {
        // 拦截器弹错
      } finally {
        setSubmitting(false);
      }
      return;
    }
    // 新建模式：回传表单页（不落库）
    consumePositionsCallback(callbackKey, list);
    navigation.goBack();
  }, [submitting, isEdit, items, operatorUserId, callbackKey, navigation, cpId]);

  const saveRef = useRef(onSave);
  saveRef.current = onSave;
  const renderHeaderRight = useCallback(
    () => <HeaderSaveButton loading={submitting} onPress={() => saveRef.current()} />,
    [submitting],
  );
  useLayoutEffect(() => {
    navigation.setOptions({ headerRight: renderHeaderRight });
  }, [navigation, renderHeaderRight]);

  return (
    <SafeView backgroundColor="#F6F7FB">
      <KeyboardAvoidingView style={styles.flex} behavior={KAV_BEHAVIOR}>
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.tip}>
            <TipInfoIcon />
            <Text style={styles.tipText}>温馨提示：支持同时填写多个职位</Text>
          </View>
          {items.map((item, index) => (
            <View key={item.key} style={styles.card}>
              <Text style={styles.cardLabel}>职位{index + 1}</Text>
              <TextInput
                style={styles.cardInput}
                value={item.value}
                onChangeText={v => onChange(item.key, v.slice(0, 20))}
                placeholder="请输入职位名称"
                placeholderTextColor="rgba(153, 153, 153, 0.6)"
              />
              {index !== 0 && (
                <TouchableOpacity activeOpacity={0.7} hitSlop={10} style={styles.cardRemove} onPress={() => onRemove(item.key)}>
                  <CloseSmallIcon />
                </TouchableOpacity>
              )}
            </View>
          ))}
          <TouchableOpacity activeOpacity={0.7} style={styles.addBtn} onPress={onAdd}>
            <Text style={styles.addText}>+ 继续添加</Text>
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeView>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  saveBtn: {
    height: scaleSizeH(44),
    minWidth: scaleSizeW(60),
    paddingHorizontal: scaleSizeW(14),
    borderRadius: scaleSizeW(22),
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveText: {
    fontSize: setSpText(15),
    fontWeight: '600',
    color: PRIMARY,
  },
  content: {
    padding: scaleSizeW(16),
    paddingBottom: scaleSizeH(20),
  },
  tip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(4),
    backgroundColor: '#E3EDFF',
    borderRadius: scaleSizeW(10),
    paddingHorizontal: scaleSizeW(12),
    paddingVertical: scaleSizeH(10),
    marginTop: scaleSizeH(4),
    marginBottom: scaleSizeH(16),
  },
  tipText: {
    flex: 1,
    fontSize: setSpText(12),
    lineHeight: setSpText(16),
    color: PRIMARY,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: scaleSizeW(10),
    height: scaleSizeH(76),
    paddingHorizontal: scaleSizeW(14),
    justifyContent: 'center',
    gap: scaleSizeH(5),
    marginBottom: scaleSizeH(10),
  },
  cardLabel: {
    fontSize: setSpText(12),
    lineHeight: setSpText(19),
    color: GRAY,
  },
  cardInput: {
    padding: 0,
    paddingRight: scaleSizeW(24),
    fontSize: setSpText(15),
    color: '#000000',
  },
  cardRemove: {
    position: 'absolute',
    top: scaleSizeH(19),
    right: scaleSizeW(14),
  },
  addBtn: {
    backgroundColor: '#FFFFFF',
    borderRadius: scaleSizeW(10),
    height: scaleSizeH(55),
    alignItems: 'center',
    justifyContent: 'center',
  },
  addText: {
    fontSize: setSpText(15),
    lineHeight: setSpText(15),
    color: PRIMARY,
  },
});
