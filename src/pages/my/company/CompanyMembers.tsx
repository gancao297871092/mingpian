import React, { useCallback, useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { AppAlert } from '@/components/AppAlert';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { FlashList } from '@shopify/flash-list';
import AppImage from '@/components/AppImage';
import SwipeableRow, { type SwipeableRowHandle } from '@/components/SwipeableRow';
import Toast from 'react-native-toast-message';
import SafeView from '@/components/SafeView';
import { NavBackButton } from '@/components/NavHeader';
import EmptyState from '@/components/EmptyState';
import ListFooter from '@/components/ListFooter';
import { API } from '@/api';
import { scaleSizeH, scaleSizeW, setSpText } from '@/utils/screenUtils';
import { useUserStore, selectIsMasterOperator } from '@/store/user';
import type { RootStackParamList } from '@/route/map';
import { HistorySearchIcon } from '../myIcons';
import { ClearIcon } from '@/pages/card/cardList/icons';

const PRIMARY = '#2962D4';
const GRAY = '#6C6C6C';
const PAGE_SIZE = 20;
const ACTION_W = scaleSizeW(71);

/** 企业成员（/company/user/list，对齐小程序 personManage；V3.0 起仅返回自然人，影子号不出现） */
interface Member {
  /** 企业用户关系 id（操作接口的 cuId） */
  id: number;
  userId: number;
  cpId?: number;
  avatar?: string;
  realName?: string;
  position?: string;
  /** 超管 */
  isMaster?: number;
  /** 管理员（旧体系字段，V3.0 个人号不再设管理员，存量数据仅展示） */
  isManager?: number;
  /** 客服 */
  isKf?: number;
  defaultCardId?: number;
  /** 名下绑定的运营号角色：1 普通运营者 / 2 超管运营者（设计稿「已绑普通/超管运营号」标签数据源） */
  bindOperatorRole?: number;
}

interface Action {
  label: string;
  color: string;
  onPress: () => void;
}

function roleBadge(m: Member): { text: string; color: string } | null {
  if (m.isMaster === 1) return { text: '超管', color: '#F2722C' };
  if (m.isManager === 1) return { text: '管理员', color: '#36BE69' };
  if (m.isKf === 1) return { text: '客服', color: PRIMARY };
  return null;
}

/** 成员管理（figma 分组12 成员管理 4152:8730；PRD V3.0：仅超管运营者可进，左滑=踢出/编辑职位/客服，管理员与移交超管已下线移至「运营者管理」） */
export default function CompanyMembers() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { userInfo } = useUserStore();
  const isMasterOperator = useUserStore(selectIsMasterOperator);
  const myId = userInfo?.wqUser?.id ?? 0;
  /** 管理权：超管运营者身份（兼容存量个人号超管 isMaster=1，selector 已含兜底） */
  const myIsMaster = isMasterOperator;

  const [list, setList] = useState<Member[]>([]);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [keyword, setKeyword] = useState('');

  const fetchPage = useCallback(async (pageNum: number, name: string) => {
    setLoading(true);
    try {
      const res = await API.company.memberList({ name: name || undefined, pageNum, pageSize: PAGE_SIZE });
      if (res.code === '200') {
        const newList: Member[] = res.data?.list || [];
        setList((prev) => (pageNum === 1 ? newList : [...prev, ...newList]));
        setPage(res.data?.pageNum || pageNum);
        setPages(res.data?.pages || 1);
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
      setLoaded(true);
    }
  }, []);

  // 每次进入刷新（编辑职位等操作返回后同步）
  useFocusEffect(
    useCallback(() => {
      fetchPage(1, '');
    }, [fetchPage]),
  );

  const onEndReached = useCallback(() => {
    if (loading || page >= pages) return;
    fetchPage(page + 1, keyword);
  }, [loading, page, pages, keyword, fetchPage]);

  const refresh = useCallback(() => fetchPage(1, keyword), [fetchPage, keyword]);

  /** 操作统一入口（对齐小程序 onBtn：操作成功后刷新列表） */
  const runAction = useCallback(
    async (fn: () => Promise<any>, successText?: string) => {
      try {
        const res = await fn();
        if (res.code !== '200') return;
        if (successText) Toast.show({ type: 'success', text1: successText });
        refresh();
      } catch {
        Toast.show({ type: 'error', text1: '操作失败' });
      }
    },
    [refresh],
  );

  const onEditPosition = (m: Member, closeRow: () => void) => {
    closeRow();
    navigation.navigate('companyApply', {
      cpId: m.cpId ?? userInfo?.cpId ?? '',
      type: '3',
      userId: m.userId,
      position: m.position || '',
    });
  };

  const onToggleKf = (m: Member, closeRow: () => void) => {
    closeRow();
    const params = { cuId: m.id, toUserId: m.userId };
    if (m.isKf === 1) {
      runAction(() => API.company.memberDelKf(params));
      return;
    }
    // 设客服前检查：已有客服时需确认是否移交
    (async () => {
      try {
        const check = await API.company.memberSetKfCheck(params);
        if (check.code !== '200') return;
        if (!check.data) {
          AppAlert.alert('提示', `是否将客服移交给${m.realName || '该成员'}？`, [
            { text: '取消', style: 'cancel' },
            { text: '确认', onPress: () => runAction(() => API.company.memberSetKf(params), '设置成功') },
          ]);
          return;
        }
        runAction(() => API.company.memberSetKf(params), '设置成功');
      } catch {
        Toast.show({ type: 'error', text1: '操作失败' });
      }
    })();
  };

  const buildActions = (m: Member, closeRow: () => void): Action[] => {
    // 自己：只能编辑职位
    if (myId === m.userId) {
      return [{ label: '编辑\n职位', color: '#8B5CF6', onPress: () => onEditPosition(m, closeRow) }];
    }
    const params = { cuId: m.id, toUserId: m.userId };
    // PRD V3.0：仅超管运营者有管理操作；「设/取消管理员」「移交超管」接口已下线（移交超管改去「运营者管理」）
    if (myIsMaster) {
      const actions: Action[] = [
        {
          label: '踢出',
          color: '#EF4444',
          onPress: () => {
            closeRow();
            // 后端联动：绑普通运营号自动解绑回空置；绑超管运营号拦截（文案直接 toast）
            AppAlert.alert('踢出成员', `确认将「${m.realName || ''}」移出企业？\n若其名下绑定了运营号，将自动解绑回空置。`, [
              { text: '取消', style: 'cancel' },
              { text: '踢出', style: 'destructive', onPress: () => runAction(() => API.company.memberDel(params), '已踢出') },
            ]);
          },
        },
        { label: '编辑\n职位', color: '#8B5CF6', onPress: () => onEditPosition(m, closeRow) },
        {
          label: m.isKf === 1 ? '取消\n客服' : '设为\n客服',
          color: PRIMARY,
          onPress: () => onToggleKf(m, closeRow),
        },
      ];
      // 绑定超管运营号的自然人成员不可踢出；需先在运营者管理中移交超管。
      return Number(m.bindOperatorRole) === 2
        ? actions.filter(action => action.label !== '踢出')
        : actions;
    }
    return [];
  };

  const renderItem = ({ item }: { item: Member }) => {
    let rowRef: SwipeableRowHandle | null = null;
    const closeRow = () => rowRef?.close();
    const actions = buildActions(item, closeRow);
    const badge = roleBadge(item);
    const positions = (item.position || '').split(/[,，]/).filter(Boolean);
    return (
      <SwipeableRow
        ref={(ref) => {
          rowRef = ref;
        }}
      >
        <View style={styles.hiddenRow}>
          {actions.map((a) => (
            <TouchableOpacity
              key={a.label}
              activeOpacity={0.8}
              style={[styles.actionBtn, { backgroundColor: a.color }]}
              onPress={a.onPress}
            >
              <Text style={styles.actionText}>{a.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
        <TouchableOpacity
          activeOpacity={0.8}
          style={styles.row}
          disabled={!item.defaultCardId}
          onPress={() => item.defaultCardId && navigation.navigate('cardDetail', { id: item.defaultCardId, userId: item.userId })}
        >
          <View style={styles.avatarWrap}>
            <AppImage
              source={{ uri: item.avatar }}
              style={styles.avatar}
              contentFit="cover"
              transition={150}
              recyclingKey={item.avatar}
            />
            {badge && (
              <View style={[styles.roleBadge, { backgroundColor: badge.color }]}>
                <Text style={styles.roleBadgeText}>{badge.text}</Text>
              </View>
            )}
          </View>
          <View style={styles.rowText}>
            <View style={styles.rowNameWrap}>
              <Text style={styles.rowName} numberOfLines={1}>{item.realName || ''}</Text>
              {!!item.bindOperatorRole && (
                <View style={[styles.bindTag, item.bindOperatorRole === 2 ? styles.bindTagMaster : styles.bindTagNormal]}>
                  <Text style={[styles.bindTagText, item.bindOperatorRole === 2 ? styles.bindTagTextMaster : styles.bindTagTextNormal]}>
                    {item.bindOperatorRole === 2 ? '已绑超管运营号' : '已绑普通运营号'}
                  </Text>
                </View>
              )}
            </View>
            {/* 职位过长时单行省略，避免撑开多行挤压列表 */}
            <Text style={styles.rowPosition} numberOfLines={1}>
              {positions.map((p, i) => (
                <Text key={p}>{i > 0 || item.isKf === 1 ? `·${p}` : p}</Text>
              ))}
              {item.isKf === 1 && <Text style={styles.positionService}>{positions.length ? '·企业客服' : '企业客服'}</Text>}
            </Text>
          </View>
        </TouchableOpacity>
      </SwipeableRow>
    );
  };

  return (
    <SafeView backgroundColor="#FFFFFF" disableTop={false}>
      <View style={styles.header}>
        <NavBackButton color="#1A1A1A" onPress={() => navigation.goBack()} />
        <View style={styles.searchBar}>
          <HistorySearchIcon size={16} color="#AFB1BB" />
          <TextInput
            style={styles.searchInput}
            value={keyword}
            onChangeText={setKeyword}
            placeholder="输入名称搜索"
            placeholderTextColor="#AFB1BB"
            returnKeyType="search"
            onSubmitEditing={() => fetchPage(1, keyword)}
          />
          {!!keyword && (
            <TouchableOpacity
              activeOpacity={0.7}
              hitSlop={8}
              onPress={() => {
                setKeyword('');
                fetchPage(1, '');
              }}
            >
              <ClearIcon />
            </TouchableOpacity>
          )}
          <TouchableOpacity activeOpacity={0.8} style={styles.searchBtn} onPress={() => fetchPage(1, keyword)}>
            <Text style={styles.searchBtnText}>搜索</Text>
          </TouchableOpacity>
        </View>
      </View>
      <Text style={styles.hint}>左滑进行更多操作</Text>
      <FlashList
        data={list}
        keyExtractor={(item: Member) => String(item.id)}
        renderItem={renderItem}
        showsVerticalScrollIndicator={false}
        onEndReached={onEndReached}
        onEndReachedThreshold={0.3}
        ItemSeparatorComponent={() => <View style={styles.divider} />}
        ListEmptyComponent={loaded && !loading ? <EmptyState variant="content" title="暂无内容" /> : null}
        ListFooterComponent={<ListFooter fetching={loading} isLastPage={page >= pages} listLength={list.length} />}
      />
    </SafeView>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: scaleSizeW(8),
    paddingRight: scaleSizeW(16),
    paddingTop: scaleSizeH(2),
    paddingBottom: scaleSizeH(7),
    gap: scaleSizeW(17),
  },
  searchBar: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    height: scaleSizeH(40),
    borderRadius: scaleSizeW(90),
    backgroundColor: '#F4F4F4',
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
  hint: {
    fontSize: setSpText(12),
    lineHeight: setSpText(19),
    color: GRAY,
    marginHorizontal: scaleSizeW(16),
    marginTop: scaleSizeH(8),
    marginBottom: scaleSizeH(10),
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    height: scaleSizeH(78),
    paddingHorizontal: scaleSizeW(16),
    backgroundColor: '#FFFFFF',
  },
  avatarWrap: {
    width: scaleSizeW(48),
  },
  avatar: {
    width: scaleSizeW(48),
    height: scaleSizeW(48),
    borderRadius: scaleSizeW(24),
    borderWidth: 1,
    borderColor: '#D9D9D9',
    backgroundColor: '#F5F5F5',
  },
  roleBadge: {
    position: 'absolute',
    bottom: scaleSizeH(-3),
    left: 0,
    width: scaleSizeW(48),
    height: scaleSizeH(16),
    borderRadius: scaleSizeW(90),
    alignItems: 'center',
    justifyContent: 'center',
  },
  roleBadgeText: {
    fontSize: setSpText(10),
    fontWeight: '500',
    lineHeight: setSpText(12),
    color: '#FFFFFF',
  },
  rowText: {
    flex: 1,
    marginLeft: scaleSizeW(12),
    gap: scaleSizeH(5),
  },
  rowName: {
    fontSize: setSpText(15),
    lineHeight: setSpText(16),
    color: '#000000',
    flexShrink: 1,
  },
  rowNameWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(5),
  },
  /** 「已绑运营号」标签（figma 分组12 成员管理 4223:7880/7883：实色胶囊无描边，padding 2×5；
   *  超管=橙底#FFF0E7橙字#F2722C，普通=淡蓝底#F2F6FF蓝字#2962D4） */
  bindTag: {
    borderRadius: scaleSizeW(90),
    paddingHorizontal: scaleSizeW(5),
    paddingVertical: scaleSizeH(2),
  },
  bindTagMaster: {
    backgroundColor: '#FFF0E7',
  },
  bindTagNormal: {
    backgroundColor: '#F2F6FF',
  },
  bindTagText: {
    fontSize: setSpText(10),
    lineHeight: setSpText(14),
  },
  bindTagTextMaster: {
    color: '#F2722C',
  },
  bindTagTextNormal: {
    color: PRIMARY,
  },
  rowPosition: {
    fontSize: setSpText(14),
    lineHeight: setSpText(19),
    color: GRAY,
  },
  positionService: {
    color: PRIMARY,
  },
  divider: {
    height: 1,
    backgroundColor: '#EBEBEB',
    marginLeft: scaleSizeW(77),
  },
  hiddenRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  actionBtn: {
    width: ACTION_W,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionText: {
    fontSize: setSpText(14),
    fontWeight: '500',
    lineHeight: setSpText(18),
    color: '#FFFFFF',
    textAlign: 'center',
  },
});
