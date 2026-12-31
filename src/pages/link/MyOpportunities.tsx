import React, { useCallback, useRef, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import AppImage from '@/components/AppImage';
import { useFocusEffect, useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import SafeView from '@/components/SafeView';
import EmptyState from '@/components/EmptyState';
import ListFooter from '@/components/ListFooter';
import { API } from '@/api';
import { useCompanyStore } from '@/store/company';
import type { LinkLead, LinkLeadItem, LinkLeadPoolItem } from '@/api';
import { scaleSizeH, scaleSizeW, setSpText } from '@/utils/screenUtils';
import type { RootStackParamList } from '@/route/map';
import { formatRelativeTime } from './linkFormat';
import { InfoIcon } from './icons';
import { CompanyVBadge, companyBadgeOf } from '@/components/badge/UserBadge';

const PRIMARY = '#2962D4';
const ORANGE = '#F2722C';
const TEXT_SUB = '#6C6C6C';
const PAGE_SIZE = 10;

type TopTab = 'pool' | 'mine';
type PoolSub = 'pending' | 'docked';
type MineSub = 'waiting' | 'chatting';

interface OpportunityItem {
  id: string;
  company: string;
  logo?: string;
  /** 企业 V 标：gold=已实地核查 blue=正常企业 none=采集/影子/脱敏（无标） */
  badge?: 'gold' | 'blue' | 'none';
  sub: string;
  statusTag: string;
  statusTone: 'blue' | 'orange';
  sourceTag: string;
  timeTag: string;
  /** 卡片消息行（原型 lc-opps-message）：我方触达=「来源信号：xxx」，对方申请=「对方正在寻找「xxx」开展合作…」（信号标题需后端下发 lead.sourceSignalTitle） */
  message?: string;
  actionText?: string;
  actionTone?: 'light' | 'solid';
  /** 意向书 ID（source=1 取 lead.sourceId；我方信号触达行取后端下发的 intentId） */
  intentId?: number;
  /** 我方信号触达的来源信号 ID（intentId 为空时兜底按信号预览合作意向书） */
  signalId?: number;
  /** 我方信号触达的投放明细 ID（分享链接透传用） */
  deliveryId?: number;
  /** 已对接未同意时在方式标签后追加「等待对方」（原型批注） */
  showWaitingTag?: boolean;
  /** 线索 ID（接手/沟通等后续动作） */
  leadId?: number;
  /** 沟通对象用户 ID（「继续沟通」跳留言会话） */
  peerUserId?: number;
  contactStage?: string;
}

/**
 * 方式标签（设计口径：只有「我方触达」和「对方申请」，没有「信号匹配」）。
 * pool（企业合作池）：deliveryId 非空=我方运营号发出的信号触达 →「我方触达」；对方发来并入池的申请 →「对方申请」。
 * mine（合作中心）：pool=1 是企业池接手来的（对方发来的）→「对方申请」；其余我方发出的 →「我方触达」。
 */
function sourceLabel(isOurTouch: boolean): string {
  return isOurTouch ? '我方触达' : '对方申请';
}

/** 合作池卡片：待接手=本企业收到的申请；已对接=我方触达（deliveryId 非空，脱敏）+ 已接手的对方申请（明文） */
function toPoolItem(item: LinkLeadPoolItem, sub: PoolSub): OpportunityItem {
  const lead: LinkLead = item.lead ?? ({} as LinkLead);
  const deliveryId = item.deliveryId ?? lead.deliveryId ?? undefined;
  const signalId = item.signalId ?? lead.signalId ?? undefined;
  const isOurTouch = deliveryId != null || Number(lead.pool) === 0;
  const signalTitle = lead.sourceSignalTitle || lead.title || '';
  return {
    // 我方触达行可能尚未生成 wq_lead（lead.id 为 null），优先用 deliveryId 保证 key 唯一
    id: deliveryId != null ? `delivery_${deliveryId}` : `lead_${lead.id ?? ''}`,
    leadId: lead.id ?? undefined,
    company: item.targetCompanyName || lead.title || '合作企业',
    logo: item.targetCompanyLogo || undefined,
    badge: companyBadgeOf(item.targetCompanyKind, item.targetCompanyLocationVerified),
    sub: item.targetCompanyTypes || '',
    statusTag: sub === 'docked' ? (item.ownerUserName ? `${item.ownerUserName}负责` : '已对接') : '待接手',
    statusTone: 'blue',
    sourceTag: sourceLabel(isOurTouch),
    showWaitingTag: sub === 'docked' && Number(lead.status ?? 0) === 0,
    timeTag: formatRelativeTime(lead.updateTime || lead.createTime),
    message: isOurTouch
      ? `来源信号：${signalTitle || '合作信号'}`
      : `对方正在寻找「${signalTitle || '合作机会'}」开展合作，您可能符合其合作方向。`,
    actionText: sub === 'pending' ? '查看详情' : undefined, // 已对接仅作企业内部台账，无按钮（产品口径/原型批注）
    actionTone: 'light',
    intentId: (lead.source === 1 ? lead.sourceId : item.intentId ?? lead.intentId) ?? undefined,
    signalId,
    deliveryId,
  };
}

/** 合作中心卡片：我发出的合作申请 / 跟进中的连接 */
function toMineItem(item: LinkLeadItem, sub: MineSub): OpportunityItem {
  const lead: LinkLead = item.lead ?? ({} as LinkLead);
  const stage = item.contactStage;
  const isConnected = lead.status === 3;
  /** 对方发来的（企业池接手，pool=1）；否则我方发出的 */
  const isPeerApply = lead.pool === 1;
  const deliveryId = item.deliveryId ?? lead.deliveryId ?? undefined;
  const signalId = item.signalId ?? lead.signalId ?? undefined;
  // 信号触达行 lead.source=2 且 lead.sourceId 是信号回应 ID（未回应时为 null），意向书 ID 须读下发的 intentId
  const intentId = (item.intentId ?? lead.intentId ?? (lead.source === 1 ? lead.sourceId : undefined)) ?? undefined;
  let message: string | undefined;
  if (isPeerApply) {
    // 对方发来的：显示对方信号标题（来源信号）
    message = lead.sourceSignalTitle
      ? `对方正在寻找 ${lead.sourceSignalTitle} 开展合作，您可能符合其合作方向。`
      : `对方希望就「${lead.title || '合作方向'}」开展合作，您可能符合其合作方向。`;
  } else if (lead.sourceSignalTitle) {
    // 我方发出的：显示我方信号名
    message = `来源信号：${lead.sourceSignalTitle}`;
  } else if (sub === 'waiting') {
    message = '你已向对方发送合作申请，等待对方查看并回应。';
  }
  return {
    id: deliveryId != null ? `delivery_${deliveryId}` : `lead_${lead.id ?? ''}`,
    leadId: lead.id ?? undefined,
    company: item.targetCompanyName || lead.title || '合作企业',
    logo: item.targetCompanyLogo || undefined,
    badge: companyBadgeOf(item.targetCompanyKind, item.targetCompanyLocationVerified),
    sub: isConnected ? `${stage ?? '待联系'}` : item.targetCompanyTypes || '',
    statusTag: sub === 'waiting' ? '等待对方' : '沟通中',
    statusTone: 'blue',
    sourceTag: sourceLabel(!isPeerApply),
    timeTag: formatRelativeTime(lead.updateTime || lead.createTime),
    message,
    actionText: sub === 'waiting' ? '查看申请' : '继续沟通',
    actionTone: 'solid',
    intentId,
    signalId,
    deliveryId,
    peerUserId: lead.targetUserId ?? undefined,
    contactStage: stage,
  };
}

const POOL_SUBS: { key: PoolSub; label: string }[] = [
  { key: 'pending', label: '待接手' },
  { key: 'docked', label: '已对接' },
];

const MINE_SUBS: { key: MineSub; label: string }[] = [
  { key: 'waiting', label: '等待对方' },
  { key: 'chatting', label: '沟通中' },
];

const NOTICES: Record<TopTab, string> = {
  pool: '这里展示企业当前的全部合作机会，包含对方发来的申请和我方信号产生的匹配结果',
  mine: '你已发出合作申请，等待对方回应。对方同意后可进入私信沟通。',
};

const MINE_SUB_NOTICES: Record<MineSub, string> = {
  waiting: '你已发出合作申请，等待对方回应。对方同意后可进入私信沟通。',
  chatting: '正在跟进中的合作，可继续私信沟通。',
};

function OpportunityCard({ item }: { item: OpportunityItem }) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  return (
    <View style={styles.card}>
      <View style={styles.companyRow}>
        <AppImage
          source={item.logo ? { uri: item.logo } : require('@/assets/link/mock-avatar.png')}
          style={styles.companyAvatar}
          contentFit="cover"
        />
        <View style={styles.companyInfo}>
          <View style={styles.companyNameRow}>
            <Text style={styles.companyName} numberOfLines={1}>{item.company}</Text>
            {/* 写死蓝标 → 动态 V 标（金=实地核查/蓝=正常企业；采集/影子/脱敏无标） */}
            {item.badge !== 'none' && <CompanyVBadge gold={item.badge === 'gold'} size={13} />}
          </View>
          <Text style={styles.companySub}>{item.sub}</Text>
        </View>
      </View>
      <View style={styles.divider} />
      <View style={styles.tagsRow}>
        <View style={[styles.tag, item.statusTone === 'orange' ? styles.tagOrange : styles.tagBlue]}>
          <Text style={[styles.tagText, item.statusTone === 'orange' ? styles.tagTextOrange : styles.tagTextBlue]}>
            {item.statusTag}
          </Text>
        </View>
        <View style={[styles.tag, styles.tagBlue]}>
          <Text style={[styles.tagText, styles.tagTextBlue]}>{item.sourceTag}</Text>
        </View>
        {!!item.showWaitingTag && (
          <View style={[styles.tag, styles.tagBlue]}>
            <Text style={[styles.tagText, styles.tagTextBlue]}>等待对方</Text>
          </View>
        )}
        {!!item.timeTag && (
          <View style={[styles.tag, styles.tagGray]}>
            <Text style={[styles.tagText, styles.tagTextGray]}>{item.timeTag}</Text>
          </View>
        )}
      </View>
      {!!item.message && <Text style={styles.cardDesc}>{item.message}</Text>}
      {!!item.actionText && (
        <TouchableOpacity
          activeOpacity={0.85}
          style={[styles.cardBtn, item.actionTone === 'solid' ? styles.cardBtnSolid : styles.cardBtnLight]}
          onPress={() => {
            if (item.actionText === '查看详情' || item.actionText === '查看申请') {
              const isApply = item.actionText === '查看申请';
              if (item.intentId) {
                // 原型批注：仅「等待对方」（查看申请）来源显示意向书分享按钮
                navigation.navigate('cooperationIntentView', {
                  intentId: item.intentId,
                  showShare: isApply,
                  ...(item.deliveryId ? { deliveryId: item.deliveryId } : {}),
                });
              } else if (isApply && item.signalId) {
                // 历史触达尚未生成意向书时，按来源信号预览合作意向书（本人发出的信号，有权限查看）
                navigation.navigate('cooperationIntentView', {
                  signalId: String(item.signalId),
                  showShare: true,
                  ...(item.deliveryId ? { deliveryId: item.deliveryId } : {}),
                });
              } else {
                console.log('go: 线索详情', item.leadId);
              }
            } else {
              // 「继续沟通」跳留言会话（对方用户ID 由 lead.targetUserId 下发；缺失时兜底回消息 tab）
              if (item.peerUserId) {
                navigation.navigate('messageDetail', { userId: item.peerUserId });
              } else {
                navigation.navigate('MainTabs', { screen: 'message' });
              }
            }
          }}
        >
          <Text style={item.actionTone === 'solid' ? styles.cardBtnSolidText : styles.cardBtnLightText}>
            {item.actionText}
          </Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

/** 56.我的商机/合作中心（figma 2793:6369 等待/待接手，2793:6427 已对接，2793:6526 等待对方，2793:6748 待联系，2793:6686 沟通中） */
export default function MyOpportunities() {
  const { params } = useRoute<RouteProp<RootStackParamList, 'myOpportunities'>>();
  /** 由外部参数决定显示企业合作池还是我的合作（缺省企业合作池） */
  const topTab: TopTab = params?.tab ?? 'pool';
  const [poolSub, setPoolSub] = useState<PoolSub>('pending');
  const [mineSub, setMineSub] = useState<MineSub>('waiting');
  const [list, setList] = useState<OpportunityItem[]>([]);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [errorText, setErrorText] = useState('');
  const loadingRef = useRef(false);

  const subs = topTab === 'pool' ? POOL_SUBS : MINE_SUBS;
  const activeSub = topTab === 'pool' ? poolSub : mineSub;
  const notice = errorText || (topTab === 'pool' ? NOTICES.pool : MINE_SUB_NOTICES[mineSub]);

  const fetchList = useCallback(
    async (tab: TopTab, sub: string, pageNum: number, append: boolean, isRefresh = false) => {
      if (loadingRef.current) return;
      loadingRef.current = true;
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      try {
        let items: OpportunityItem[] = [];
        let totalPages = 1;
        let currentPage = pageNum;
        if (tab === 'pool') {
          const res = await API.lead.pool({
            tab: sub as PoolSub,
            pageNum,
            pageSize: PAGE_SIZE,
          });
          items = (res.data.list ?? []).map(item => toPoolItem(item, sub as PoolSub));
          totalPages = Math.max(res.data.pages || 1, 1);
          currentPage = res.data.pageNum || pageNum;
          useCompanyStore.getState().setPoolCount(res.data.counts?.pending ?? 0);
          setCounts({
            pending: res.data.counts?.pending ?? 0,
            docked: res.data.counts?.docked ?? 0,
          });
          setErrorText('');
        } else {
          // 合作中心定稿 2 tab（后端 2026-10-30）：waiting 等待对方 / chatting 沟通中（对方已同意合并），
          // 按筛选项传 tab 一次请求，列表分页与 counts{waiting, chatting} 同响应下发
          const res = await API.lead.list({ tab: sub, pageNum, pageSize: PAGE_SIZE });
          items = (res.data.list ?? []).map(item => toMineItem(item, sub as MineSub));
          totalPages = Math.max(res.data.pages || 1, 1);
          currentPage = res.data.pageNum || pageNum;
          const c = res.data.counts ?? {};
          setCounts({ waiting: c.waiting ?? 0, chatting: c.chatting ?? 0 });
          setErrorText('');
        }
        setList(prev => (append ? [...prev, ...items] : items));
        setPage(currentPage);
        setPages(totalPages);
      } catch (e) {
        const reason = e as { msg?: string; message?: string };
        const text = reason?.msg || reason?.message;
        if (tab === 'pool' && text) setErrorText(text);
        if (!append) {
          setList([]);
          setPage(1);
          setPages(1);
        }
      } finally {
        loadingRef.current = false;
        setLoading(false);
        setRefreshing(false);
        setLoaded(true);
      }
    },
    [],
  );

  useFocusEffect(
    useCallback(() => {
      setLoaded(false);
      setErrorText('');
      fetchList(topTab, activeSub, 1, false);
    }, [topTab, activeSub, fetchList]),
  );

  const onRefresh = useCallback(() => {
    fetchList(topTab, activeSub, 1, false, true);
  }, [topTab, activeSub, fetchList]);

  const onEndReached = useCallback(() => {
    if (!loadingRef.current && page < pages) {
      fetchList(topTab, activeSub, page + 1, true);
    }
  }, [topTab, activeSub, fetchList, page, pages]);

  return (
    <SafeView backgroundColor="#F6F7FB">
      {/* 白色头部区：子 tab（固定不跟随滚动；主 tab 由外部参数决定，页面内不展示切换） */}
      <View style={styles.headerBand}>
        <View style={styles.subTabs}>
          {subs.map(item => {
            const active = activeSub === item.key;
            return (
              <TouchableOpacity
                key={item.key}
                activeOpacity={0.7}
                onPress={() =>
                  topTab === 'pool' ? setPoolSub(item.key as PoolSub) : setMineSub(item.key as MineSub)
                }
              >
                <Text style={[styles.subTabText, active ? styles.subTabActive : styles.subTabInactive]}>
                  {item.label} {counts[item.key] ?? 0}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      <FlatList
        data={list}
        keyExtractor={item => item.id}
        renderItem={({ item }) => <OpportunityCard item={item} />}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.content, list.length === 0 && styles.contentEmpty]}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={PRIMARY} colors={[PRIMARY]} />
        }
        onEndReached={onEndReached}
        onEndReachedThreshold={0.3}
        ListHeaderComponent={
          <View style={styles.notice}>
            <InfoIcon />
            <Text style={styles.noticeText}>{notice}</Text>
          </View>
        }
        ListEmptyComponent={
          loaded ? <EmptyState variant="content" title="暂无合作机会" style={styles.emptyBox} /> : null
        }
        ListFooterComponent={<ListFooter fetching={loading} isLastPage={page >= pages} listLength={list.length} />}
      />
    </SafeView>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingBottom: scaleSizeH(20),
  },
  contentEmpty: {
    flexGrow: 1,
  },
  emptyBox: {
    paddingTop: scaleSizeH(60),
  },
  headerBand: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: scaleSizeW(16),
    paddingTop: scaleSizeH(6),
    marginBottom: scaleSizeH(9),
    borderBottomWidth: 1,
    borderBottomColor: '#EBEBEB',
  },
  subTabs: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(34),
    paddingVertical: scaleSizeH(12),
  },
  subTabText: {
    fontSize: setSpText(13),
    letterSpacing: -0.4,
  },
  subTabActive: {
    color: '#000000',
  },
  subTabInactive: {
    color: TEXT_SUB,
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(4),
    backgroundColor: '#E3EDFF',
    borderRadius: scaleSizeW(10),
    paddingHorizontal: scaleSizeW(12),
    paddingVertical: scaleSizeH(10),
    marginHorizontal: scaleSizeW(16),
    marginBottom: scaleSizeH(10),
  },
  noticeText: {
    flex: 1,
    fontSize: setSpText(12),
    lineHeight: setSpText(18),
    color: PRIMARY,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: scaleSizeW(10),
    paddingHorizontal: scaleSizeW(14),
    paddingTop: scaleSizeH(14),
    paddingBottom: scaleSizeH(15),
    marginHorizontal: scaleSizeW(16),
    marginBottom: scaleSizeH(10),
  },
  companyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(10),
  },
  companyAvatar: {
    width: scaleSizeW(40),
    height: scaleSizeW(40),
    borderRadius: scaleSizeW(20),
    borderWidth: 1,
    borderColor: '#EAEAEA',
  },
  companyInfo: {
    gap: scaleSizeH(5),
  },
  companyNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(3),
  },
  companyName: {
    fontSize: setSpText(14),
    fontWeight: '500',
    color: '#000000',
  },
  companySub: {
    fontSize: setSpText(12),
    color: TEXT_SUB,
  },
  divider: {
    height: 1,
    backgroundColor: '#F6F7FB',
    marginTop: scaleSizeH(11),
  },
  tagsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(5),
    marginTop: scaleSizeH(10),
  },
  tag: {
    borderRadius: scaleSizeW(10),
    paddingHorizontal: scaleSizeW(10),
    paddingVertical: scaleSizeH(5),
  },
  tagBlue: {
    backgroundColor: '#F2F6FF',
  },
  tagOrange: {
    backgroundColor: '#FFE8DC',
  },
  tagGray: {
    backgroundColor: '#F6F7FB',
  },
  tagText: {
    fontSize: setSpText(12),
    fontWeight: '500',
  },
  tagTextBlue: {
    color: PRIMARY,
  },
  tagTextOrange: {
    color: ORANGE,
  },
  tagTextGray: {
    color: TEXT_SUB,
  },
  cardDesc: {
    marginTop: scaleSizeH(10),
    fontSize: setSpText(14),
    lineHeight: setSpText(20),
    color: '#333333',
  },
  cardBtn: {
    marginTop: scaleSizeH(15),
    height: scaleSizeH(35),
    borderRadius: 90,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardBtnLight: {
    backgroundColor: '#F2F6FF',
  },
  cardBtnLightText: {
    fontSize: setSpText(14),
    fontWeight: '500',
    color: PRIMARY,
  },
  cardBtnSolid: {
    backgroundColor: PRIMARY,
  },
  cardBtnSolidText: {
    fontSize: setSpText(14),
    fontWeight: '500',
    color: '#FFFFFF',
  },
});
