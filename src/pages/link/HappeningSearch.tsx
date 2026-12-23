import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Keyboard,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import SafeView from '@/components/SafeView';
import EmptyState from '@/components/EmptyState';
import ListFooter from '@/components/ListFooter';
import { NavBackButton } from '@/components/NavHeader';
import { API } from '@/api';
import type { LinkOpportunityItem } from '@/api';
import { scaleSizeH, scaleSizeW, setSpText } from '@/utils/screenUtils';
import { storageUtils } from '@/utils/storage';
import type { RootStackParamList } from '@/route/map';
import { formatBasis } from './linkFormat';
import { useOpenOpportunityDetail } from './useOpportunityDetail';
import { ChevronRightIcon, DiamondIcon, FeedRemoveIcon, SearchIcon } from './icons';

const PURPLE = '#7B5BD6';
const GREEN = '#36BE69';
const TEXT_SUB = '#6C6C6C';
const PAGE_SIZE = 10;
const MAX_KEYWORD = 30;
/** 搜索历史最多保留条数（对齐原型） */
const MAX_HISTORY = 10;
/** 搜索历史 MMKV key（持久化，同广场搜索 square_search_history 惯例） */
const HISTORY_KEY = 'happening_search_history';

interface HappeningItem {
  id: string;
  opportunityId: number;
  title: string;
  desc: string;
  evidence: string;
  stage: string;
}

/** 接口 → 卡片模型（与产业正在发生页同口径） */
function toHappeningItem(item: LinkOpportunityItem): HappeningItem {
  const opp = item.opportunity ?? ({} as LinkOpportunityItem['opportunity']);
  return {
    id: String(opp.id),
    opportunityId: opp.id,
    title: opp.title || '未命名商机',
    desc: opp.aiAnalysis || [opp.region, opp.scale].filter(Boolean).join(' · ') || 'AI 正在解读该商机',
    evidence: formatBasis((item.basisList ?? []).map(b => b.label)),
    stage: item.stage || 'AI研判',
  };
}

/**
 * 46.搜索-筛选 / 搜索结果（figma 分组10）：产业正在发生的合作机会搜索。
 * 仅关键词查询（≤30字），筛选项（地区/行业/状态/类型/时间）本期不做；
 * 搜索前展示搜索历史，搜索后展示结果列表 + 「平台帮你继续找」。
 */
export default function HappeningSearch({ route, navigation }: Props) {
  const presetKeyword = route.params?.keyword ?? '';
  const openOpportunityDetail = useOpenOpportunityDetail();
  const [keyword, setKeyword] = useState(presetKeyword);
  /** 已生效的搜索词（点搜索/提交后才更新） */
  const [activeKeyword, setActiveKeyword] = useState('');
  const [list, setList] = useState<HappeningItem[]>([]);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [history, setHistory] = useState<string[]>(
    () => storageUtils.getObject<string[]>(HISTORY_KEY) ?? [],
  );
  const loadingRef = useRef(false);
  const activeKeywordRef = useRef('');
  const inputRef = useRef<TextInput>(null);

  /** 更新历史并落 MMKV（否则退出页面重进即丢失） */
  const persistHistory = useCallback((next: string[]) => {
    setHistory(next);
    storageUtils.setObject(HISTORY_KEY, next);
  }, []);

  const fetchList = useCallback(async (pageNum: number, append: boolean) => {
    const kw = activeKeywordRef.current.trim();
    if (loadingRef.current || !kw) return;
    loadingRef.current = true;
    setLoading(true);
    try {
      const res = await API.aiDiscovery.happening({ keyword: kw, pageNum, pageSize: PAGE_SIZE });
      const items = (res.data.list ?? []).map(toHappeningItem);
      setList(prev => (append ? [...prev, ...items] : items));
      setPage(res.data.pageNum || pageNum);
      setPages(Math.max(res.data.pages || 1, 1));
    } catch {
      // 拦截器已提示错误
    } finally {
      loadingRef.current = false;
      setLoading(false);
    }
  }, []);

  const doSearch = useCallback(
    (kw?: string) => {
      const text = (kw ?? keyword).trim().slice(0, MAX_KEYWORD);
      if (!text) return;
      Keyboard.dismiss();
      setKeyword(text);
      setActiveKeyword(text);
      activeKeywordRef.current = text;
      persistHistory([text, ...history.filter(h => h !== text)].slice(0, MAX_HISTORY));
      fetchList(1, false);
    },
    [keyword, history, persistHistory, fetchList],
  );

  // 带关键词进入（如从外部跳转）时直接搜索
  useEffect(() => {
    if (presetKeyword.trim()) doSearch(presetKeyword);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onEndReached = useCallback(() => {
    if (!loadingRef.current && page < pages) fetchList(page + 1, true);
  }, [fetchList, page, pages]);

  const renderCard = ({ item }: { item: HappeningItem }) => (
    // 整块卡片可点进详情（内部先做登录拦截，登录用户均可看）；「查看详情」为纯展示行
    <TouchableOpacity
      activeOpacity={0.85}
      style={styles.card}
      onPress={() => openOpportunityDetail(item.opportunityId)}
    >
      {/* 标题行：阶段标签（AI研判/明确表达）按示意图固定在标题右侧，与首行对齐 */}
      <View style={styles.cardTitleRow}>
        <View style={styles.diamondWrap}>
          <DiamondIcon />
        </View>
        <Text style={styles.cardTitle} numberOfLines={2}>{item.title}</Text>
        <View style={[styles.stagePill, item.stage === '明确表达' ? styles.stagePillExpress : styles.stagePillAi]}>
          <Text style={[styles.stagePillText, item.stage === '明确表达' ? styles.stageTextExpress : styles.stageTextAi]}>
            {item.stage}
          </Text>
        </View>
      </View>
      <Text style={styles.cardDesc}>{item.desc}</Text>
      <View style={styles.tagRow}>
        <View style={styles.evidencePill}>
          <Text style={styles.evidenceText} numberOfLines={1}>{item.evidence}</Text>
        </View>
      </View>
      <View style={styles.divider} />
      <View style={styles.detailRow}>
        <Text style={styles.detailText}>查看详情</Text>
        <ChevronRightIcon size={10} />
      </View>
    </TouchableOpacity>
  );

  const showHistory = !activeKeyword;

  return (
    <SafeView backgroundColor="#FFFFFF" disableTop={false}>
      {/* 头部：返回 + 搜索框 + 搜索按钮（对齐原型 search-toolbar） */}
      <View style={styles.header}>
        <NavBackButton onPress={() => navigation.goBack()} />
        <View style={styles.searchBar}>
          <SearchIcon size={16} color="#8490A2" />
          <TextInput
            ref={inputRef}
            style={styles.searchInput}
            placeholder="搜索合作机会"
            placeholderTextColor="#8490A2"
            value={keyword}
            onChangeText={v => setKeyword(v.slice(0, MAX_KEYWORD))}
            returnKeyType="search"
            autoFocus={!presetKeyword}
            onSubmitEditing={() => doSearch()}
          />
          {!!keyword && (
            <TouchableOpacity
              activeOpacity={0.85}
              style={styles.clearBtn}
              onPress={() => {
                setKeyword('');
                setActiveKeyword('');
                activeKeywordRef.current = '';
                setList([]);
                inputRef.current?.focus();
              }}
            >
              <FeedRemoveIcon size={10} color="#FFFFFF" />
            </TouchableOpacity>
          )}
        </View>
        <TouchableOpacity activeOpacity={0.85} onPress={() => doSearch()}>
          <Text style={styles.searchSubmit}>搜索</Text>
        </TouchableOpacity>
      </View>

      {showHistory ? (
        /* 搜索历史（对齐原型 history-panel） */
        <View style={styles.historyPanel}>
          <View style={styles.historyHead}>
            <Text style={styles.historyTitle}>搜索历史</Text>
            {history.length > 0 && (
              <TouchableOpacity activeOpacity={0.85} onPress={() => persistHistory([])}>
                <Text style={styles.historyClear}>清空</Text>
              </TouchableOpacity>
            )}
          </View>
          {history.length > 0 ? (
            <View style={styles.historyTags}>
              {history.map(h => (
                <TouchableOpacity
                  key={h}
                  activeOpacity={0.85}
                  style={styles.historyTag}
                  onPress={() => doSearch(h)}
                >
                  <Text style={styles.historyTagText} numberOfLines={1}>{h}</Text>
                </TouchableOpacity>
              ))}
            </View>
          ) : (
            <Text style={styles.historyEmpty}>暂无搜索历史</Text>
          )}
        </View>
      ) : (
        <FlatList
          data={list}
          keyExtractor={item => item.id}
          renderItem={renderCard}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          style={styles.listBg}
          contentContainerStyle={styles.listContent}
          onEndReached={onEndReached}
          onEndReachedThreshold={0.3}
          ListHeaderComponent={
            list.length > 0 ? <Text style={styles.aiListNote}>以下商机内容由AI生成，仅供参考</Text> : null
          }
          ListEmptyComponent={
            loading ? (
              <ActivityIndicator style={styles.loadingPad} size="small" color={PURPLE} />
            ) : (
              <EmptyState variant="search" style={styles.emptyBox} />
            )
          }
          ListFooterComponent={
            list.length > 0 ? (
              <ListFooter fetching={loading} isLastPage={page >= pages} listLength={list.length} />
            ) : null
          }
        />
      )}
    </SafeView>
  );
}

type Props = NativeStackScreenProps<RootStackParamList, 'happeningSearch'>;

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(10),
    paddingHorizontal: scaleSizeW(16),
    paddingVertical: scaleSizeH(8),
    backgroundColor: '#FFFFFF',
  },
  searchBar: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(7),
    height: scaleSizeH(34),
    borderRadius: scaleSizeW(18),
    backgroundColor: '#F3F5F8',
    paddingLeft: scaleSizeW(10),
    paddingRight: scaleSizeW(8),
  },
  searchInput: {
    flex: 1,
    padding: 0,
    fontSize: setSpText(13),
    color: '#17243A',
  },
  clearBtn: {
    width: scaleSizeW(18),
    height: scaleSizeW(18),
    borderRadius: scaleSizeW(9),
    backgroundColor: '#C5CCD6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchSubmit: {
    fontSize: setSpText(14),
    fontWeight: '600',
    color: '#17243A',
  },
  historyPanel: {
    paddingHorizontal: scaleSizeW(16),
    paddingTop: scaleSizeH(22),
    backgroundColor: '#FFFFFF',
    flex: 1,
  },
  historyHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: scaleSizeH(14),
  },
  historyTitle: {
    fontSize: setSpText(12),
    fontWeight: '500',
    color: '#999999',
  },
  historyClear: {
    fontSize: setSpText(12),
    color: '#999999',
  },
  historyTags: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: scaleSizeW(8),
  },
  historyTag: {
    borderRadius: scaleSizeW(90),
    backgroundColor: '#F3F5F8',
    paddingHorizontal: scaleSizeW(12),
    paddingVertical: scaleSizeH(6),
    maxWidth: scaleSizeW(200),
  },
  historyTagText: {
    fontSize: setSpText(13),
    color: '#17243A',
  },
  historyEmpty: {
    paddingVertical: scaleSizeH(36),
    fontSize: setSpText(13),
    color: '#98A2B1',
    textAlign: 'center',
  },
  listBg: {
    backgroundColor: '#F3F6FB',
  },
  listContent: {
    paddingTop: scaleSizeH(12),
    paddingBottom: scaleSizeH(24),
    flexGrow: 1,
  },
  aiListNote: {
    marginHorizontal: scaleSizeW(16),
    marginBottom: scaleSizeH(10),
    fontSize: setSpText(12),
    lineHeight: setSpText(16),
    color: TEXT_SUB,
  },
  loadingPad: {
    paddingVertical: scaleSizeH(60),
  },
  emptyBox: {
    paddingTop: scaleSizeH(60),
  },
  card: {
    backgroundColor: 'rgba(255,255,255,0.8)',
    borderWidth: 1,
    borderColor: '#FFFFFF',
    borderRadius: scaleSizeW(10),
    marginHorizontal: scaleSizeW(16),
    marginBottom: scaleSizeH(10),
    paddingHorizontal: scaleSizeW(14),
    paddingTop: scaleSizeH(18),
  },
  cardTitleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: scaleSizeW(6),
  },
  // 标题最长两行时，让星钻与右侧阶段标签仍与首行视觉居中（图标 20 / 行高 22）
  diamondWrap: {
    marginTop: scaleSizeH(1),
  },
  cardTitle: {
    flex: 1,
    fontSize: setSpText(15),
    fontWeight: '500',
    lineHeight: setSpText(22),
    color: '#000000',
  },
  // 阶段标签：AI研判 紫 / 明确表达 绿（配色同连接首页 tagAi/tagExpress）
  stagePill: {
    borderRadius: scaleSizeW(10),
    paddingHorizontal: scaleSizeW(10),
    paddingVertical: scaleSizeH(2),
  },
  stagePillAi: {
    backgroundColor: '#EFE9FF',
  },
  stagePillExpress: {
    backgroundColor: '#E7FFF2',
  },
  stagePillText: {
    fontSize: setSpText(12),
    fontWeight: '500',
    lineHeight: setSpText(17),
  },
  stageTextAi: {
    color: PURPLE,
  },
  stageTextExpress: {
    color: GREEN,
  },
  cardDesc: {
    marginTop: scaleSizeH(14),
    fontSize: setSpText(14),
    lineHeight: setSpText(20),
    color: TEXT_SUB,
  },
  tagRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: scaleSizeW(6),
    marginTop: scaleSizeH(11),
  },
  evidencePill: {
    borderRadius: scaleSizeW(10),
    backgroundColor: '#F6F7FB',
    paddingHorizontal: scaleSizeW(10),
    paddingVertical: scaleSizeH(5),
  },
  evidenceText: {
    fontSize: setSpText(12),
    fontWeight: '500',
    color: TEXT_SUB,
  },
  divider: {
    height: 1,
    backgroundColor: '#EEEEEE',
    marginTop: scaleSizeH(20),
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: scaleSizeH(11),
  },
  detailText: {
    fontSize: setSpText(14),
    fontWeight: '500',
    color: '#000000',
  },
});
