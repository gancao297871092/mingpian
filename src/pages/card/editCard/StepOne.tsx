import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import {
  Image,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  TextInput
} from 'react-native';
import { type BottomSheetModal } from '@gorhom/bottom-sheet';
// import { AppTextInput as TextInput } from '@/components/AppTextInput';
import AppBottomSheet from '@/components/AppBottomSheet';
import Toast from 'react-native-toast-message';
import { API } from '@/api';
import { useUserStore } from '@/store/user';
import { scaleSizeH, scaleSizeW, setSpText } from '@/utils/screenUtils';
import { formatRegionText } from '@/utils/region';
import AreaPicker from '@/components/AreaPicker';
import { ChevronRightIcon } from '@/pages/square/bbsDetail/sheetIcons';
import type { StepHandle } from './types';

const BLUE = '#2962D4';

interface StepOneProps {
  cardId: number | null;
  data: Record<string, any>;
  onNext: (step: number, data?: any) => void;
  onInputFocus: () => void;
}

const validatePhone = (phone: string) => {
  if (!phone) return true;
  return /^(\+86)?1[3-9]\d{9}$/.test(phone.trim());
};

const validateEmail = (email: string) => {
  if (!email) return true;
  return /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(email.trim());
};

/** 传真：可选 3-4 位区号 + 横杠 + 7-8 位号，或整段 11 位纯数字 */
const validateFax = (fax: string) => {
  if (!fax) return true;
  return /^(\d{3,4}-)?\d{7,8}$|^\d{11}$/.test(fax.trim());
};

/** 座机：可选 3-4 位区号 + 横杠 + 7-8 位号（比传真少 11 位纯数字那一支） */
const validateTelNumber = (tel: string) => {
  if (!tel) return true;
  return /^(\d{3,4}-)?\d{7,8}$/.test(tel.trim());
};

/** 输入时即去空格的字段（页面说明：名片别名/姓名 maxlength=10，输入时去空格） */
const NO_SPACE_KEYS = new Set(['alias', 'nameZh']);

const StepOne = forwardRef<StepHandle, StepOneProps>(function StepOneForm({ cardId, data, onNext, onInputFocus }, ref) {
  const [form, setForm] = useState<Record<string, any>>({
    alias: '',
    nameZh: '',
    nameEn: '',
    phone: '',
    fax: '',
    telNumber: '',
    email: '',
    province: '',
    city: '',
    district: '',
    address: '',
    profile: '',
    provinceCode: '',
    cityCode: '',
    districtCode: '',
    positionList: [],
    ...data,
  });
  const userCompanyId = useUserStore(s => s.userInfo?.cpId ?? s.userInfo?.wqUser?.cpId);
  const positionSheetRef = useRef<BottomSheetModal>(null);
  const [areaPickerVisible, setAreaPickerVisible] = useState(false);
  const [positionOptions, setPositionOptions] = useState<any[]>(data.positionList || []);
  const [selectedPositions, setSelectedPositions] = useState<number[]>([]);
  /** 职位弹层内的草稿勾选：打开时从已选拷贝，「保存」才写回（返回/下滑/点遮罩 = 放弃） */
  const [draftPositions, setDraftPositions] = useState<number[]>([]);
  const dataSynced = useRef(false);
  // 输入框非受控（受控 value 回写会摧毁 iOS 拼音组合态，RN #52552）。
  // 注意：defaultValue 也是 TextInput 的文本同步源（TextInput.js 会把它当作 text 下发），
  // 如果每次输入都更新 defaultValue，原生会重设文本+光标，同样打断拼音组合态。
  // 所以这里单独维护一份「初始值快照」：只在 data 回填时更新，配合 formVersion 重挂载生效。
  const [initialForm, setInitialForm] = useState<Record<string, any>>({ ...data });
  const [formVersion, setFormVersion] = useState(0);

  useEffect(() => {
    if (dataSynced.current) return;
    if (data && Object.keys(data).length > 0) {
      dataSynced.current = true;
      setForm((prev) => ({ ...prev, ...data }));
      setInitialForm((prev) => ({ ...prev, ...data }));
      setFormVersion(v => v + 1);
    }
  }, [data]);

  useEffect(() => {
    if (!Array.isArray(data.positionList)) return;
    setPositionOptions(data.positionList);
    setSelectedPositions(data.positionList
      .filter((o: any) => Number(o.isCheck) === 1)
      .map((o: any) => o.id));
  }, [data.positionList]);

  const updateField = useCallback((key: string, value: any) => {
    // 名片别名/姓名：输入时即去除空格
    const next =
      typeof value === 'string' && NO_SPACE_KEYS.has(key) ? value.replace(/\s/g, '') : value;
    setForm((prev) => ({ ...prev, [key]: next }));
  }, []);

  const positionText = selectedPositions.length > 0
    ? positionOptions
        .filter((o) => selectedPositions.includes(o.id))
        .map((o) => o.name)
        .join(',')
    : '';

  const toggleDraftPosition = (id: number) => {
    setDraftPositions((prev) =>
      prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id]
    );
  };

  /** 保存：草稿勾选写回已选并关闭弹层 */
  const confirmPositions = () => {
    setSelectedPositions(draftPositions);
    positionSheetRef.current?.dismiss();
  };

  /** 可选职位与勾选状态由名片接口返回；列表为空不代表用户未加入企业。 */
  const onPressPosition = () => {
    if (!Array.isArray(data.positionList)) {
      Toast.show({ type: 'info', text1: '名片资料尚未加载，请稍后重试' });
      return;
    }
    if (positionOptions.length === 0) {
      const hasCompany = Number(data.cpId ?? userCompanyId) > 0;
      Toast.show({ type: 'info', text1: hasCompany ? '暂无可选职位，请联系企业管理员' : '加入企业后才能选择职位' });
      return;
    }
    setDraftPositions(selectedPositions);
    positionSheetRef.current?.present();
  };

  const onSubmit = async () => {
    // 兜底：alias/nameZh 输入时已去空格，提交前再清理一次
    const alias = (form.alias || '').replace(/\s/g, '');
    const nameZh = (form.nameZh || '').replace(/\s/g, '');
    setForm((prev) => ({ ...prev, alias, nameZh }));

    // 至少填了姓名才能下一步，未填 toast 提示
    if (!nameZh) {
      Toast.show({ type: 'error', text1: '请输入姓名' });
      return;
    }
    if (!validatePhone(form.phone)) {
      Toast.show({ type: 'error', text1: '请输入正确的手机号码' });
      return;
    }
    if (!validateEmail(form.email)) {
      Toast.show({ type: 'error', text1: '请输入正确的邮箱地址' });
      return;
    }
    if (!validateFax(form.fax)) {
      Toast.show({ type: 'error', text1: '请输入正确的传真号码' });
      return;
    }
    if (!validateTelNumber(form.telNumber)) {
      Toast.show({ type: 'error', text1: '请输入正确的座机号码' });
      return;
    }
    if (form.profile && form.profile.length > 100) {
      Toast.show({ type: 'error', text1: '个性签名字符不能超过100' });
      return;
    }

    try {
      // 对齐小程序 /user/card/create/base 的 payload
      const payload = {
        id: cardId ?? null,
        alias,
        nameZh,
        nameEn: form.nameEn || '',
        phone: form.phone || '',
        telNumber: form.telNumber || '',
        fax: form.fax || '',
        email: form.email || '',
        provinceCode: form.provinceCode || '',
        province: form.province || '',
        cityCode: form.cityCode || '',
        city: form.city || '',
        districtCode: form.districtCode || '',
        district: form.district || '',
        address: form.address || '',
        profile: form.profile || '',
        isShow: form.isShow ?? 1,
        isAuth: form.isAuth || 0,
        positionList: positionOptions.map((o: any) => ({
          ...o,
          isCheck: selectedPositions.includes(o.id) ? 1 : 0,
        })),
      };
      const res = await API.card.save(payload);
      if (res.code === '200') {
        // 对齐小程序：创建时缓存 preId，res.data 整个传给下一步
        onNext(2, {
          ...res.data,
          preId: res.data?.preId ?? res.data?.id ?? cardId,
          positionList: payload.positionList,
        });
      }
    } catch (e: any) {
      Toast.show({ type: 'error', text1: e?.msg || '保存失败，请稍后重试' });
    }
  };

  useImperativeHandle(ref, () => ({ submit: onSubmit }));

  /** 输入行：左 label，右输入框（figma 创建名片1） */
  const renderInputRow = (
    label: string,
    key: string,
    options?: {
      required?: boolean;
      disabled?: boolean;
      keyboardType?: any;
      maxLength?: number;
      last?: boolean;
    },
  ) => {
    const { required, disabled, keyboardType, maxLength, last } = options || {};
    return (
      <View>
        <View style={styles.formRow}>
          <Text style={styles.formLabel}>
            {label}
            {required && <Text style={styles.requiredMark}>*</Text>}
          </Text>
          <TextInput
            // key 带 formVersion：data 回填后重挂载，defaultValue 才能生效（仅初始挂载读取）
            key={`${key}-${formVersion}`}
            style={styles.formInput}
            placeholder="请输入"
            onFocus={onInputFocus}
            placeholderTextColor="#999999"
            // 非受控：defaultValue 取初始值快照（不能取 form，否则每次输入都会重设文本打断拼音）
            defaultValue={initialForm[key] || ''}
            onChangeText={(text) => updateField(key, maxLength ? text.slice(0, maxLength) : text)}
            keyboardType={keyboardType}
            editable={!disabled}
            textAlign="right"
          />
        </View>
        {!last && <View style={styles.formDivider} />}
      </View>
    );
  };

  /** 选择行：左 label，右值 + 箭头 */
  const renderSelectRow = (
    label: string,
    value: string,
    onPress: () => void,
    options?: { last?: boolean },
  ) => (
    <View>
      <TouchableOpacity style={styles.formRow} activeOpacity={0.7} onPress={onPress}>
        <Text style={styles.formLabel}>{label}</Text>
        <View style={styles.selectValueRow}>
          <Text style={value ? styles.selectValue : styles.selectPlaceholder} numberOfLines={1}>
            {value || '请选择'}
          </Text>
          <ChevronRightIcon />
        </View>
      </TouchableOpacity>
      {!options?.last && <View style={styles.formDivider} />}
    </View>
  );

  return (
    <View style={styles.container}>
      <View style={styles.formCard}>
        {renderInputRow('名片别名', 'alias', { maxLength: 10, last: true })}
      </View>

      <View style={styles.formCard}>
        {renderInputRow('姓名', 'nameZh', { required: true, disabled: !!form.isAuth, maxLength: 10 })}
        {renderInputRow('其他名称', 'nameEn', { maxLength: 10 })}
        {renderSelectRow('职位', positionText, onPressPosition, { last: true })}
      </View>

      <View style={styles.formCard}>
        {renderInputRow('电话', 'phone', { keyboardType: 'phone-pad' })}
        {renderInputRow('传真', 'fax')}
        {renderInputRow('座机', 'telNumber')}
        {renderInputRow('邮箱', 'email', { keyboardType: 'email-address', last: true })}
      </View>

      <View style={styles.formCard}>
        {renderSelectRow(
          '地址',
          // 直辖市等省市同名场景展示去重：「重庆市-重庆市-九龙坡区」→「重庆市九龙坡区」
          form.province ? formatRegionText(form.province, form.city, form.district) : '',
          () => setAreaPickerVisible(true),
        )}
        {renderInputRow('详细地址', 'address', { last: true })}
      </View>

      <View style={styles.formCard}>
        {/* 个性签名：多行自适应；超过 50 字时在左侧「个性签名」下方显示 x/100，上限 100 字 */}
        <View style={styles.signRow}>
          <View style={styles.signSide}>
            <Text style={styles.formLabel}>个性签名</Text>
            {(form.profile || '').length > 50 && (
              <Text style={styles.signCount}>{(form.profile || '').length}/100</Text>
            )}
          </View>
          <TextInput
            key={`profile-${formVersion}`}
            style={[styles.formInput, styles.signInput]}
            placeholder="请输入"
            onFocus={onInputFocus}
            placeholderTextColor="#999999"
            // 非受控：同上，defaultValue 用初始值快照，避免每次输入重设文本打断拼音
            defaultValue={initialForm.profile || ''}
            onChangeText={(text) => updateField('profile', text.slice(0, 100))}
            multiline
            textAlign="right"
          />
        </View>
      </View>

      <View style={{ height: scaleSizeW(40) }} />

      {/* 职位选择（原型：头部返回 + 居中标题 + 右侧保存；勾选为草稿，保存才生效；固定 2/3 屏高，列表内部滚动、头部吸顶） */}
      <AppBottomSheet ref={positionSheetRef} scrollable heightRatio={2 / 3} stickyHeaderIndices={[0]}>
        <View style={styles.sheetHeaderBg}>
          <View style={styles.sheetHeader}>
            <TouchableOpacity
              style={[styles.sheetHeaderSide, styles.sheetHeaderLeft]}
              hitSlop={8}
              onPress={() => positionSheetRef.current?.dismiss()}
            >
              <Image source={require('@/assets/publish/back.png')} style={styles.sheetBackIcon} />
            </TouchableOpacity>
            <Text style={styles.sheetTitle}>选择职位</Text>
            <TouchableOpacity style={[styles.sheetHeaderSide, styles.sheetHeaderRight]} hitSlop={8} onPress={confirmPositions}>
              <Text style={styles.sheetSaveText}>保存</Text>
            </TouchableOpacity>
          </View>
        </View>
        <View style={styles.sheetList}>
          {positionOptions.map((item, i) => (
            <View key={item.id}>
              {i > 0 && <View style={styles.sheetDivider} />}
              <TouchableOpacity
                activeOpacity={0.7}
                style={styles.sheetRow}
                onPress={() => toggleDraftPosition(item.id)}
              >
                <Text style={styles.sheetRowText}>{item.name}</Text>
                {draftPositions.includes(item.id) ? (
                  <Image source={require('@/assets/publish/check.png')} style={styles.sheetCheck} />
                ) : (
                  <View style={styles.sheetUncheck} />
                )}
              </TouchableOpacity>
            </View>
          ))}
        </View>
      </AppBottomSheet>

      {/* 省市区选择 */}
      <AreaPicker
        visible={areaPickerVisible}
        onClose={() => setAreaPickerVisible(false)}
        defaultProvince={form.province}
        defaultCity={form.city}
        defaultDistrict={form.district}
        onConfirm={(province, city, district, provinceCode, cityCode, districtCode) => {
          setForm((prev) => ({
            ...prev,
            province,
            city,
            district,
            provinceCode,
            cityCode,
            districtCode,
          }));
        }}
      />
    </View>
  );
});

export default StepOne;

const styles = StyleSheet.create({
  container: {},
  formCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: scaleSizeW(10),
    paddingHorizontal: scaleSizeW(14),
    marginTop: scaleSizeW(10),
  },
  formRow: {
    height: scaleSizeW(55),
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  formLabel: {
    fontSize: setSpText(15),
    fontWeight: '400',
    color: '#000000',
  },
  requiredMark: {
    color: '#EF4444',
  },
  formInput: {
    flex: 1,
    marginLeft: scaleSizeW(16),
    fontSize: setSpText(15),
    fontWeight: '400',
    color: '#000000',
    padding: 0,
  },
  formDivider: {
    height: 1,
    backgroundColor: '#EDECEC',
  },
  /** 个性签名行：多行自适应高度，左侧标签列 + 右侧多行输入 */
  signRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    minHeight: scaleSizeW(55),
    paddingVertical: scaleSizeW(16),
  },
  signSide: {
    alignItems: 'flex-start',
    gap: scaleSizeW(8),
  },
  signCount: {
    fontSize: setSpText(11),
    color: '#999999',
  },
  signInput: {
    textAlignVertical: 'top',
  },
  selectValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(4),
    flexShrink: 1,
  },
  selectValue: {
    fontSize: setSpText(15),
    fontWeight: '400',
    color: '#6C6C6C',
    flexShrink: 1,
  },
  selectPlaceholder: {
    fontSize: setSpText(15),
    fontWeight: '400',
    color: '#999999',
  },
  /** 吸顶头部容器：与弹层底色一致，列表从其下方滚过时不透出 */
  sheetHeaderBg: {
    backgroundColor: '#F6F7FB',
    paddingBottom: scaleSizeH(14),
  },
  /** 职位弹层头部（对齐原型：左返回、居中标题、右保存；结构同发布页转载来源弹层） */
  sheetHeader: {
    height: scaleSizeH(40),
    justifyContent: 'center',
    alignItems: 'center',
  },
  sheetHeaderSide: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    justifyContent: 'center',
  },
  sheetHeaderLeft: {
    left: 0,
  },
  sheetHeaderRight: {
    right: 0,
  },
  sheetBackIcon: {
    width: scaleSizeW(24),
    height: scaleSizeW(24),
  },
  sheetTitle: {
    fontSize: scaleSizeW(17),
    fontWeight: '600',
    color: '#000000',
  },
  sheetSaveText: {
    fontSize: scaleSizeW(15),
    fontWeight: '600',
    color: BLUE,
  },
  sheetList: {
    backgroundColor: '#FFFFFF',
    borderRadius: scaleSizeW(10),
  },
  sheetRow: {
    height: scaleSizeH(55),
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: scaleSizeW(14),
  },
  sheetRowText: {
    fontSize: setSpText(14),
    fontWeight: '400',
    color: '#000000',
  },
  sheetCheck: {
    width: scaleSizeW(20),
    height: scaleSizeW(20),
  },
  sheetUncheck: {
    width: scaleSizeW(20),
    height: scaleSizeW(20),
    borderRadius: scaleSizeW(10),
    borderWidth: 1,
    borderColor: '#EEEEEE',
  },
  sheetDivider: {
    height: 1,
    backgroundColor: '#EDECEC',
    marginHorizontal: scaleSizeW(14),
  },
});
