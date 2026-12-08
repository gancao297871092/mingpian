import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import Toast from 'react-native-toast-message';
import SafeView from '@/components/SafeView';
import { AppTextInput } from '@/components/AppTextInput';
import { API } from '@/api';
import { scaleSizeH, scaleSizeW, setSpText } from '@/utils/screenUtils';
import type { RootStackParamList } from '@/route/map';
import { SettingArrowIcon } from '../settings/settingsIcons';
import OperatorMemberPicker, {
  type OperatorMemberPickerHandle,
  type PickMember,
} from './OperatorMemberPicker';
import { registerPositionsCallback } from './CompanyOperatorPositions';

const PRIMARY = '#2962D4';
const GRAY = '#6C6C6C';

/** 导航栏右侧「保存」按钮（figma 4255:8987：60×44 白底圆角296 蓝字；提交中转圈防重复点击） */
function HeaderSaveButton({ onPress, loading }: { onPress: () => void; loading?: boolean }) {
  return (
    <TouchableOpacity activeOpacity={0.7} style={styles.saveBtn} onPress={onPress} disabled={loading}>
      {loading ? <ActivityIndicator size="small" color={PRIMARY} /> : <Text style={styles.saveText}>保存</Text>}
    </TouchableOpacity>
  );
}

/**
 * 新建/编辑运营号表单页（figma 分组12「新建运营号」4255:7840，新建与编辑共用）。
 * - 新建模式（无 operatorUserId）：昵称必填；职位跳「职位编辑」页回传；绑定员工可暂不绑定（空置号）。
 * - 编辑模式（传 operatorUserId）：昵称/绑定人变更在保存时提交；职位在职位编辑页直接调 operator/update。
 *   超管席位（role=2）绑定行锁定——超管变更绑定人只能走「移交超管」（PRD 语义，保留留痕）。
 */
export default function CompanyOperatorCreate() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<RootStackParamList, 'companyOperatorCreate'>>();
  const params = route.params;
  const isEdit = !!params?.operatorUserId;
  /** 超管席位绑定行锁定（移交超管专属流程） */
  const bindLocked = isEdit && params?.role === 2;

  const [nickname, setNickname] = useState(params?.nickname ?? '');
  const [positions, setPositions] = useState<string[]>(params?.positions ?? []);
  const [bindMember, setBindMember] = useState<PickMember | null>(
    params?.bindUserId
      ? { id: 0, userId: params.bindUserId, realName: params.bindName, avatar: params.bindAvatar }
      : null,
  );
  const [submitting, setSubmitting] = useState(false);
  const pickerRef = useRef<OperatorMemberPickerHandle>(null);

  useLayoutEffect(() => {
    if (isEdit) navigation.setOptions({ title: '编辑运营号' });
  }, [navigation, isEdit]);

  /** 跳职位编辑页：编辑模式直调接口，新建模式 callbackKey 回传；两种模式都回传同步表单展示 */
  const onPositionsPress = () => {
    // 先收键盘：昵称输入焦点未失焦时跳转，键盘会压住跳转页
    Keyboard.dismiss();
    const callbackKey = registerPositionsCallback(setPositions);
    navigation.navigate('companyOperatorPositions', {
      operatorUserId: isEdit ? params?.operatorUserId : undefined,
      initial: positions,
      callbackKey,
    });
  };

  const onSave = async () => {
    if (submitting) return;
    const name = nickname.trim();
    if (!name) {
      Toast.show({ type: 'info', text1: '请填写运营号昵称' });
      return;
    }
    setSubmitting(true);
    try {
      if (!isEdit) {
        // 新建：一次性提交（positions 空数组传 undefined）
        const res = await API.company.operator.create({
          nickname: name,
          positions: positions.length ? positions : undefined,
          bindUserId: bindMember?.userId,
        });
        if (res.code !== '200') return;
        Toast.show({
          type: 'success',
          text1: bindMember ? `已创建并绑定 ${bindMember.realName || '该员工'}` : '已创建空置运营号',
        });
        navigation.goBack();
        return;
      }
      // 编辑：仅提交有变化的项（职位由职位编辑页自行提交）
      const operatorUserId = params!.operatorUserId!;
      const nicknameChanged = name !== (params?.nickname ?? '');
      const bindChanged = !bindLocked && (bindMember?.userId ?? 0) !== (params?.bindUserId ?? 0);
      if (nicknameChanged) {
        const res = await API.company.operator.update({ operatorUserId, nickname: name });
        if (res.code !== '200') return;
      }
      if (bindChanged && bindMember) {
        const res = await API.company.operator.bind({ operatorUserId, bindUserId: bindMember.userId });
        if (res.code !== '200') return;
      }
      Toast.show({ type: 'success', text1: nicknameChanged || bindChanged ? '已保存' : '未做修改' });
      navigation.goBack();
    } catch {
      // 失败文案由拦截器 toast（重名/满员/员工已绑其他号等）
    } finally {
      setSubmitting(false);
    }
  };

  /** onSave 的最新引用（避免闭包过期）；submitting 变化时重注册 headerRight 以刷新 loading 态 */
  const saveRef = useRef(onSave);
  saveRef.current = onSave;
  const renderHeaderRight = useCallback(
    () => <HeaderSaveButton loading={submitting} onPress={() => saveRef.current()} />,
    [submitting],
  );
  useLayoutEffect(() => {
    navigation.setOptions({ headerRight: renderHeaderRight });
  }, [navigation, renderHeaderRight]);

  const positionText = positions.join(' / ');

  return (
    <SafeView backgroundColor="#F6F7FB">
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {/* 卡1：运营号昵称（figma：标签 15 Medium 黑 + 输入值 15 Regular #6C6C6C） */}
        <View style={styles.card}>
          <Text style={styles.cardLabel}>运营号昵称</Text>
          <AppTextInput
            style={styles.cardInput}
            value={nickname}
            onChangeText={setNickname}
            placeholder="请输入运营号昵称"
            placeholderTextColor="#AFB1BB"
            maxLength={20}
          />
        </View>

        {/* 卡2：职位（跳职位编辑页，多个「 / 」连接） */}
        <TouchableOpacity activeOpacity={0.7} style={styles.card} onPress={onPositionsPress}>
          <Text style={styles.cardLabel}>职位</Text>
          <View style={styles.cardValueRow}>
            <Text style={[styles.cardValue, !positionText && styles.cardPlaceholder]} numberOfLines={1}>
              {positionText || '请设置职位'}
            </Text>
            <SettingArrowIcon />
          </View>
        </TouchableOpacity>

        {/* 卡3：绑定在职员工（超管席位锁定；其余跳选人弹层） */}
        <TouchableOpacity
          activeOpacity={bindLocked ? 1 : 0.7}
          style={styles.card}
          disabled={bindLocked}
          onPress={() => {
            // 先收键盘：弹层从底部升起，键盘不收会遮挡弹层
            Keyboard.dismiss();
            pickerRef.current?.present();
          }}
        >
          <Text style={styles.cardLabel}>绑定在职员工</Text>
          <View style={styles.cardValueRow}>
            <Text style={[styles.cardValue, !bindMember && styles.cardPlaceholder]} numberOfLines={1}>
              {bindMember ? bindMember.realName || '' : '暂不绑定（先建空置运营号备用）'}
            </Text>
            {!bindLocked && <SettingArrowIcon />}
          </View>
        </TouchableOpacity>
      </ScrollView>

      {/* 绑定员工选择弹层（新建可「暂不绑定」；编辑=换绑，不可置空——解绑请回运营者管理） */}
      <OperatorMemberPicker
        ref={pickerRef}
        title="绑定在职员工"
        selectedUserId={bindMember?.userId}
        allowEmpty={!isEdit}
        onEmpty={() => setBindMember(null)}
        onSelect={setBindMember}
      />
    </SafeView>
  );
}

const styles = StyleSheet.create({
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
    paddingHorizontal: scaleSizeW(16),
    paddingTop: scaleSizeH(30),
    paddingBottom: scaleSizeH(30),
  },
  /** 卡片 370×80 圆角10 padding14，间距10（figma y135/225/315） */
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: scaleSizeW(10),
    minHeight: scaleSizeH(80),
    paddingHorizontal: scaleSizeW(14),
    paddingVertical: scaleSizeH(14),
    marginBottom: scaleSizeH(10),
    justifyContent: 'center',
  },
  cardLabel: {
    fontSize: setSpText(15),
    fontWeight: '500',
    lineHeight: setSpText(20),
    color: '#000000',
  },
  cardInput: {
    padding: 0,
    marginTop: scaleSizeH(9),
    fontSize: setSpText(15),
    // 注意：iOS TextInput 设 lineHeight 会裁切文字（RN 已知问题），勿加
    color: GRAY,
  },
  cardValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: scaleSizeH(9),
    gap: scaleSizeW(8),
  },
  cardValue: {
    flex: 1,
    fontSize: setSpText(15),
    lineHeight: setSpText(23),
    color: GRAY,
  },
  cardPlaceholder: {
    color: '#AFB1BB',
  },
});
