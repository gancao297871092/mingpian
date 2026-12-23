import React, { forwardRef, useCallback, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Platform, StyleSheet, Text, TouchableOpacity, View, type TextInput } from 'react-native';
import {
  BottomSheetBackdrop,
  BottomSheetFlashList,
  BottomSheetModal,
  type BottomSheetBackdropProps,
} from '@gorhom/bottom-sheet';
import { Easing } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';
import { AppBottomSheetTextInput } from '@/components/AppTextInput';
import AppImage from '@/components/AppImage';
import EmptyState from '@/components/EmptyState';
import { API } from '@/api';
import { scaleSizeH, scaleSizeW, setSpText } from '@/utils/screenUtils';
import { useBottomSheetModalBack } from '@/utils/modalBack';
import { HistorySearchIcon } from '../myIcons';

const PRIMARY = '#2962D4';
const GRAY = '#6C6C6C';

/** 可选员工（/company/user/list 自然人成员，is_shadow=0 后端已过滤影子号） */
export interface PickMember {
  id: number;
  userId: number;
  avatar?: string;
  realName?: string;
  position?: string;
}

export interface OperatorMemberPickerHandle {
  present: () => void;
  dismiss: () => void;
}

interface Props {
  /** 选中员工回调 */
  onSelect: (m: PickMember) => void;
  /** 运营者管理中排除已绑定运营号的员工 */
  excludedUserIds?: ReadonlySet<number>;
  title?: string;
  /** 当前绑定人 userId（选中行右侧蓝色勾选，figma 4152:8578） */
  selectedUserId?: number;
  /** 是否展示右上角「暂不绑定」（新建可空置；编辑=换绑不可置空） */
  allowEmpty?: boolean;
  /** 点「暂不绑定」回调 */
  onEmpty?: () => void;
}

/** 选中卡右侧勾选（figma 4255:8830：20×20 蓝圆 + 10×8 白勾） */
function SelectedCheckIcon() {
  const s = scaleSizeW(20);
  return (
    <Svg width={s} height={s} viewBox="0 0 20 20" fill="none">
      <Circle cx="10" cy="10" r="10" fill={PRIMARY} />
      <Path d="M5.5 10.5l3 3 6-6.5" stroke="#FFFFFF" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

/** 卡片间距（figma：卡距 10；模块级组件避免渲染期新建组件类型） */
function CardGap() {
  return <View style={styles.cardGap} />;
}

/**
 * 运营号绑定员工选择弹层（figma 分组12 新建运营号选绑定人 4152:8454：搜索框 + 员工卡列表）。
 * 运营者管理主页「绑定员工」与新建运营号页共用。
 * 结构：BottomSheetModal 直组（不走 AppBottomSheet）——员工多时需要真滚动，
 * 头部/搜索条固定 + BottomSheetFlashList 占满剩余高度（gorhom 手势接管，下拉可关弹层）。
 */
const OperatorMemberPicker = forwardRef<OperatorMemberPickerHandle, Props>(function PickerInner(
  { onSelect, excludedUserIds, title = '绑定在职员工', selectedUserId, allowEmpty, onEmpty },
  ref,
) {
  const insets = useSafeAreaInsets();
  const sheetRef = useRef<BottomSheetModal>(null);
  const sheetBack = useBottomSheetModalBack(sheetRef);
  const inputRef = useRef<TextInput>(null);
  const [keyword, setKeyword] = useState('');
  const [list, setList] = useState<PickMember[]>([]);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);

  /** 弹层半屏（figma 428/874≈0.49） */
  const snapPoints = useMemo(() => ['50%'], []);
  const listContentStyle = useMemo(
    () => ({
      paddingTop: scaleSizeH(20),
      paddingBottom: insets.bottom + scaleSizeH(20),
      paddingHorizontal: scaleSizeW(16),
    }),
    [insets.bottom],
  );
  const renderBackdrop = useCallback(
    (props: BottomSheetBackdropProps) => (
      <BottomSheetBackdrop
        {...props}
        appearsOnIndex={0}
        disappearsOnIndex={-1}
        opacity={0.25}
        pressBehavior="close"
      />
    ),
    [],
  );

  useImperativeHandle(ref, () => ({
    present: () => {
      // 重置上次搜索词：弹层内容常驻挂载，非受控输入框的原生文本需手动清
      inputRef.current?.clear();
      setKeyword('');
      sheetRef.current?.present();
      fetchList('');
    },
    dismiss: () => sheetRef.current?.dismiss(),
  }));

  const fetchList = useCallback(async (name: string) => {
    setLoading(true);
    try {
      // 绑定场景一页拉全（席位绑定只选 1 人；企业成员量级百内，pageSize 放大免分页）
      const res = await API.company.memberList({ name: name || undefined, pageNum: 1, pageSize: 200 });
      if (res.code === '200') {
        setList(res.data?.list ?? []);
      }
    } catch {
      // 静默：空态兜底
    } finally {
      setLoading(false);
      setLoaded(true);
    }
  }, []);

  return (
    <BottomSheetModal
      ref={sheetRef}
      onChange={sheetBack.onChange}
      onDismiss={sheetBack.onDismiss}
      snapPoints={snapPoints}
      // 关键：固定半屏高度。gorhom v5 默认动态高度（按内容撑），flex:1 列表在动态模式下量不出高度会把弹层压矮、员工被裁
      enableDynamicSizing={false}
      enablePanDownToClose
      backdropComponent={renderBackdrop}
      handleIndicatorStyle={styles.handle}
      backgroundStyle={styles.background}
      // 含搜索框：弹层随键盘上移（interactive），失焦回原位；关闭内容拖动手势防打断输入法组合态
      keyboardBehavior="interactive"
      keyboardBlurBehavior="restore"
      enableContentPanningGesture={false}
      // 同 AppBottomSheet：Android 15+（API≥35）adjustResize 失效，改 adjustPan 启用 JS 顶起
      android_keyboardInputMode={
        Platform.OS === 'android' && Platform.Version >= 35 ? 'adjustPan' : 'adjustResize'
      }
      animationConfigs={{ duration: 220, easing: Easing.out(Easing.cubic) }}
    >
      <View style={styles.container}>
        {/* figma 4152:8458/4255:8067：左标题 17 Medium 黑，右「暂不绑定」17 Regular #6C6C6C */}
        <View style={styles.header}>
          <Text style={styles.title}>{title}</Text>
          {allowEmpty ? (
            <TouchableOpacity
              activeOpacity={0.7}
              hitSlop={8}
              onPress={() => {
                sheetRef.current?.dismiss();
                onEmpty?.();
              }}
            >
              <Text style={styles.emptyText}>暂不绑定</Text>
            </TouchableOpacity>
          ) : null}
        </View>
        <View style={styles.searchBar}>
          <HistorySearchIcon size={16} color="#AFB1BB" />
          {/* 非受控：iOS 受控 value 回写会摧毁拼音组合态（RN #52552，同 CommentInputSheet）；仅 onChangeText 记录，清空走 ref.clear() */}
          <AppBottomSheetTextInput
            ref={inputRef}
            style={styles.searchInput}
            onChangeText={setKeyword}
            placeholder="输入员工名称进行搜索"
            placeholderTextColor="#AFB1BB"
            returnKeyType="search"
            onSubmitEditing={() => fetchList(keyword)}
          />
          <TouchableOpacity activeOpacity={0.8} style={styles.searchBtn} onPress={() => fetchList(keyword)}>
            <Text style={styles.searchBtnText}>搜索</Text>
          </TouchableOpacity>
        </View>
        {/* 成员卡列表（figma：白卡 370×76 圆角10，卡距10，选中卡 1px 蓝描边+右侧蓝勾）；员工多时列表真滚动 */}
        <BottomSheetFlashList
          style={styles.list}
          data={excludedUserIds ? list.filter(member => !excludedUserIds.has(member.userId)) : list}
          keyExtractor={(item: PickMember) => String(item.userId)}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={listContentStyle}
          renderItem={({ item }: { item: PickMember }) => {
            const selected = item.userId === selectedUserId;
            return (
              <TouchableOpacity
                activeOpacity={0.7}
                style={[styles.card, selected && styles.cardSelected]}
                onPress={() => {
                  sheetRef.current?.dismiss();
                  onSelect(item);
                }}
              >
                <AppImage
                  source={{ uri: item.avatar }}
                  style={styles.avatar}
                  contentFit="cover"
                  transition={150}
                  recyclingKey={item.avatar}
                />
                <View style={styles.cardText}>
                  <Text style={styles.cardName} numberOfLines={1}>{item.realName || ''}</Text>
                  <Text style={styles.cardPosition} numberOfLines={1}>
                    {item.position || ''}
                  </Text>
                </View>
                {selected && <SelectedCheckIcon />}
              </TouchableOpacity>
            );
          }}
          ItemSeparatorComponent={CardGap}
          ListEmptyComponent={
            loaded && !loading ? (
              <EmptyState
                variant="content"
                title={keyword ? '未找到相关员工' : excludedUserIds ? '暂无可绑定员工' : '暂无员工'}
              />
            ) : null
          }
        />
      </View>
    </BottomSheetModal>
  );
});

export default OperatorMemberPicker;

const styles = StyleSheet.create({
  /** 同 AppBottomSheet：把手 34×6 #A3A3A3、背景上圆角 20 */
  handle: {
    width: scaleSizeW(34),
    height: scaleSizeH(6),
    borderRadius: scaleSizeW(10),
    backgroundColor: '#A3A3A3',
  },
  background: {
    borderTopLeftRadius: scaleSizeW(20),
    borderTopRightRadius: scaleSizeW(20),
    backgroundColor: '#F6F7FB',
  },
  container: {
    flex: 1,
  },
  /** 列表占满头部/搜索条之外的剩余高度（员工多时内部滚动） */
  list: {
    flex: 1,
  },
  /** 头部（figma：标题 y36、暂不绑定右对齐；距搜索条 y70 间距 20） */
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: scaleSizeW(16),
    paddingTop: scaleSizeH(6),
    paddingBottom: scaleSizeH(20),
  },
  title: {
    flexShrink: 1,
    fontSize: setSpText(17),
    fontWeight: '500',
    color: '#000000',
  },
  emptyText: {
    fontSize: setSpText(17),
    color: GRAY,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    height: scaleSizeH(40),
    borderRadius: scaleSizeW(90),
    backgroundColor: '#FFFFFF',
    marginHorizontal: scaleSizeW(16),
    paddingLeft: scaleSizeW(14),
    paddingRight: scaleSizeW(4),
    gap: scaleSizeW(6),
  },
  searchInput: {
    flex: 1,
    padding: 0,
    fontSize: setSpText(14),
    lineHeight: setSpText(18),
    color: '#000000',
  },
  searchBtn: {
    paddingHorizontal: scaleSizeW(13),
    paddingVertical: scaleSizeH(6),
    borderRadius: scaleSizeW(90),
    backgroundColor: PRIMARY,
  },
  searchBtnText: {
    fontSize: setSpText(14),
    fontWeight: '600',
    lineHeight: setSpText(16),
    color: '#FFFFFF',
  },
  /** 成员卡（figma：x16 370×76 白底圆角10，padding 14，选中 1px #2962D4 描边；水平 16 由列表 contentContainer 给） */
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    height: scaleSizeH(76),
    paddingHorizontal: scaleSizeW(14),
    borderRadius: scaleSizeW(10),
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: 'transparent',
  },
  cardSelected: {
    borderColor: PRIMARY,
  },
  cardGap: {
    height: scaleSizeH(10),
  },
  /** 头像 48 圆 + #D9D9D9 描边（figma layout_60de0a81） */
  avatar: {
    width: scaleSizeW(48),
    height: scaleSizeW(48),
    borderRadius: scaleSizeW(24),
    borderWidth: 1,
    borderColor: '#D9D9D9',
    backgroundColor: '#F5F5F5',
  },
  cardText: {
    flex: 1,
    marginLeft: scaleSizeW(10),
    gap: scaleSizeH(6),
  },
  /** 名字 15 Medium 黑（figma style_e737dbc8） */
  cardName: {
    fontSize: setSpText(15),
    fontWeight: '500',
    color: '#000000',
  },
  /** 职位 12 Regular #6C6C6C（figma style_d1acd311） */
  cardPosition: {
    fontSize: setSpText(12),
    color: GRAY,
  },
});
