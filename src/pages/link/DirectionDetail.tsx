import React, { useCallback, useState } from 'react';
import { ScrollView, StatusBar, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import AppImage from '@/components/AppImage';
import LinearGradient from 'react-native-linear-gradient';
import Toast from 'react-native-toast-message';
import { useFocusEffect, useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import SafeView from '@/components/SafeView';
import { API } from '@/api';
import type { LinkBasisItem, LinkDirectionDetail, LinkDirectionSection } from '@/api';
import { selectIsOperator, useUserStore } from '@/store/user';
import { scaleSizeH, scaleSizeW, setSpText } from '@/utils/screenUtils';
import type { RootStackParamList } from '@/route/map';
import { splitAnalysis } from './linkFormat';
import { canOpenBasis, openBasis } from './linkNavigation';
import { AnalysisIcon, ChevronLeftIcon, ChevronRightIcon } from './icons';
import { CompanyVBadge, companyBadgeOf } from '@/components/badge/UserBadge';

const TEXT_SUB = '#6C6C6C';

interface DirectionCompanyItem {
  id: string;
  companyId?: number;
  name: string;
  sub: string;
  logo?: string;
  /** 企业 V 标：gold=已实地核查 blue=正常企业 none=采集/影子（无标） */
  badge?: 'gold' | 'blue' | 'none';
}

interface DirectionData {
  title: string;
  stage: string;
  analysis: string;
  /** 结构化分节（有值优先渲染；figma 4087:7547：• 粗体黑标题 + 灰正文，节间空一行） */
  sections: LinkDirectionSection[];
  evidences: LinkBasisItem[];
  companies: DirectionCompanyItem[];
  canConfirm: boolean;
}

const EMPTY: DirectionData = {
  title: '',
  stage: '',
  analysis: '',
  sections: [],
  evidences: [],
  companies: [],
  canConfirm: false,
};

/** 49.潜在合作方向-方向详情（figma 295:2760）：深色渐变头 + 自定义玻璃返回钮 */
export default function DirectionDetail() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<RootStackParamList, 'directionDetail'>>();
  const opportunityId = route.params?.opportunityId;
  const [data, setData] = useState<DirectionData>(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  /** 是否运营号身份（PRD V3.0：明确/撤回方向仅运营号，普通员工只读） */
  const isOperator = useUserStore(selectIsOperator);
  /** AI匹配理由展开状态：按企业 id 记录，默认收起（2 行截断） */
  const [expandedReasons, setExpandedReasons] = useState<Record<string, boolean>>({});

  const load = useCallback(async () => {
    if (!opportunityId) {
      setLoaded(true);
      return;
    }
    try {
      const res = await API.aiDiscovery.directions({ opportunityId, offset: 0, size: 3 });
      const direction = (res.data.direction ?? {}) as LinkDirectionDetail;
      setData({
        title: direction.directionName ?? '',
        stage: direction.stage ?? '',
        analysis: direction.directionDesc ?? '',
        sections: direction.sections ?? [],
        evidences: direction.basisList ?? [],
        companies: (res.data.companies ?? []).map((c, i) => ({
          id: String(c.companyId ?? c.matchId ?? i),
          companyId: c.companyId ?? undefined,
          name: c.companyName ?? '',
          sub: c.companyTypes || c.matchReason || '',
          logo: c.companyLogo || undefined,
          badge: companyBadgeOf(c.companyKind, c.companyLocationVerified),
        })),
        canConfirm: direction.canConfirm !== false,
      });
    } catch {
      // 拦截器已提示错误，保留当前内容
    } finally {
      setLoaded(true);
    }
  }, [opportunityId]);

  const onConfirm = useCallback(async () => {
    if (!opportunityId || submitting) return;
    const action = data.stage === '明确表达' ? 'withdraw' : 'confirm';
    setSubmitting(true);
    try {
      await API.aiDiscovery.confirm({ opportunityId, action });
      Toast.show({ type: 'success', text1: action === 'confirm' ? '已明确该方向' : '已撤回' });
      await load();
    } catch {
      // 拦截器已提示错误
    } finally {
      setSubmitting(false);
    }
  }, [data.stage, load, opportunityId, submitting]);

  useFocusEffect(
    useCallback(() => {
      StatusBar.setBarStyle('light-content');
      load();
      return () => StatusBar.setBarStyle('dark-content');
    }, [load]),
  );

  const analysis = splitAnalysis(data.analysis);

  return (
    <SafeView backgroundColor="#E8EFFF">
      <LinearGradient colors={['#2962D4', '#E8EFFF']} style={styles.headerBg} pointerEvents="none" />

      {/* 自定义头部 */}
      <View style={[styles.navbar, { paddingTop: insets.top + scaleSizeH(10) }]}>
        <TouchableOpacity activeOpacity={0.85} style={styles.glassBtn} onPress={() => navigation.goBack()}>
          <ChevronLeftIcon size={18} />
        </TouchableOpacity>
        <Text style={styles.navTitle}>方向详情</Text>
        <View style={styles.navPlaceholder} />
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: scaleSizeH(20),
            // 底部固定「明确该方向」栏显示时预留高度，避免遮挡内容
            paddingBottom: loaded && data.canConfirm
              ? scaleSizeH(130) + insets.bottom
              : scaleSizeH(30),
          },
        ]}
      >
        <View style={styles.titleCardWrap}>
          {/* 方向标题卡 */}
          <View style={styles.titleCard}>
            <Text style={styles.titleText}>{data.title}</Text>
            <View style={styles.aiPill}>
              <Text style={styles.aiPillText}>{data.stage}</Text>
            </View>
          </View>
        </View>

        {/* 方向分析：蓝色横幅头部 + 吉祥物压角 + 下方方顶角白卡（对齐机会详情「商机分析」） */}
        <View style={styles.analysisWrap}>
          <AppImage
            style={{ width: width - scaleSizeH(32), height: (width - scaleSizeH(32)) * 0.181 }}
            source={require('@/assets/link/link.png')}
          />
          <View style={styles.analysisHeader}>
            <AnalysisIcon />
            <Text style={styles.analysisTitle}>方向分析</Text>
            <Text style={styles.analysisHint}>AI解读生成，仅供参考</Text>
          </View>
          <AppImage
            source={require('@/assets/link/analysis-mascot.png')}
            style={styles.analysisMascot}
            contentFit="cover"
          />
          <View style={styles.analysisCard}>
            {data.sections.length > 0 ? (
              // 结构化分节渲染（figma 4087:7547：• 粗体黑标题 + 灰正文，节间距=一空行 24）
              data.sections.map((sec, i) => (
                <View key={`${sec.title}-${i}`} style={i > 0 ? styles.sectionItem : undefined}>
                  <Text style={styles.sectionTitle}>• {sec.title}</Text>
                  {!!sec.content && <Text style={styles.sectionContent}>{sec.content}</Text>}
                </View>
              ))
            ) : (
              // 旧数据兜底：directionDesc 引导句 + 正文
              <>
                {!!analysis.lead && <Text style={styles.analysisLead}>{analysis.lead}</Text>}
                {!!analysis.body && <Text style={styles.analysisBody}>{analysis.body}</Text>}
              </>
            )}
          </View>
        </View>

        {/* 判断依据 */}
        <View style={styles.plainCard}>
          <Text style={styles.cardLabel}>判断依据</Text>
          <View style={styles.evidenceWrap}>
            {data.evidences.map((item, i) => (
              <TouchableOpacity
                key={`${item.type}-${item.refId ?? i}`}
                activeOpacity={0.7}
                style={styles.evidencePill}
                disabled={!canOpenBasis(item)}
                onPress={() => openBasis(navigation, item)}
              >
                <Text style={styles.evidenceText}>{item.label}</Text>
                {canOpenBasis(item) && <ChevronRightIcon size={10} />}
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* 相关企业：居中分隔文案 + 每家企业一张卡（figma 49：AI匹配理由可展开/收起） */}
        {data.companies.length > 0 && (
          <>
            <Text style={styles.relatedTitle}>- 相关企业 -</Text>
            {data.companies.map(item => {
              const expanded = !!expandedReasons[item.id];
              return (
                <View key={item.id} style={styles.companyCard}>
                  <TouchableOpacity
                    activeOpacity={0.85}
                    style={styles.companyRow}
                    onPress={() => {
                      if (item.companyId) navigation.navigate('companyPage', { id: item.companyId });
                    }}
                  >
                    <AppImage
                      source={item.logo ? { uri: item.logo } : require('@/assets/link/mock-avatar.png')}
                      style={styles.companyAvatar}
                      contentFit="cover"
                    />
                    <View style={styles.companyNameRow}>
                      <Text style={styles.companyName} numberOfLines={1}>{item.name}</Text>
                      {/* 写死蓝标 → 动态 V 标（金=实地核查/蓝=正常企业；采集/影子无标） */}
                      {item.badge !== 'none' && <CompanyVBadge gold={item.badge === 'gold'} size={14} />}
                    </View>
                    <ChevronRightIcon size={12} />
                  </TouchableOpacity>
                  {!!item.sub && (
                    <View style={styles.reasonBox}>
                      <TouchableOpacity
                        activeOpacity={0.7}
                        style={styles.reasonHeader}
                        onPress={() =>
                          setExpandedReasons(prev => ({ ...prev, [item.id]: !expanded }))
                        }
                      >
                        <Text style={styles.reasonLabel}>匹配理由（AI生成）</Text>
                        <View style={{ transform: [{ rotate: expanded ? '-90deg' : '90deg' }] }}>
                          <ChevronRightIcon size={10} color="#6C6C6C" />
                        </View>
                      </TouchableOpacity>
                      <Text style={styles.reasonText} numberOfLines={expanded ? undefined : 2}>
                        {item.sub}
                      </Text>
                    </View>
                  )}
                </View>
              );
            })}
          </>
        )}

        {/* 无相关企业：按老 UI 显示「相关企业 / 暂无」空卡片 */}
        {loaded && data.companies.length === 0 && (
          <View style={styles.plainCard}>
            <Text style={styles.cardLabel}>相关企业</Text>
            <Text style={styles.emptyRelatedText}>暂无</Text>
          </View>
        )}
      </ScrollView>

      {/* 底部固定「明确该方向」栏（figma 49 Frame 1271）：接口返回且可流转才渲染，避免「从有到无」闪烁；
          PRD V3.0：普通员工只读（操作需切换运营号，后端 confirm 也有身份校验兜底） */}
      {loaded && data.canConfirm && isOperator && (
        <View style={[styles.footer, { paddingBottom: insets.bottom + scaleSizeH(10) }]}>
          <TouchableOpacity
            activeOpacity={0.85}
            style={styles.confirmBtn}
            disabled={submitting}
            onPress={onConfirm}
          >
            <Text style={styles.confirmBtnText}>{data.stage === '明确表达' ? '撤回' : '明确该方向'}</Text>
          </TouchableOpacity>
          <Text style={styles.confirmTip}>
            {data.stage === '明确表达'
              ? '该方向已作为明确合作方向展示，并用于匹配相关企业'
              : '明确后，该方向将作为明确合作方向展示，并用于匹配相关企业'}
          </Text>
        </View>
      )}
    </SafeView>
  );
}

const styles = StyleSheet.create({
  headerBg: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: scaleSizeH(520),
  },
  navbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: scaleSizeW(16),
    paddingBottom: scaleSizeH(10),
  },
  glassBtn: {
    width: scaleSizeW(44),
    height: scaleSizeW(44),
    borderRadius: scaleSizeW(22),
    backgroundColor: 'rgba(255,255,255,0.65)',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOpacity: 0.12,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
    // 不给 elevation：Android 上半透明背景 + elevation 会被阴影渗色成脏灰块；iOS 阴影走 shadow* 不受影响
  },
  navTitle: {
    fontSize: setSpText(17),
    fontWeight: '600',
    color: '#FFFFFF',
  },
  navPlaceholder: {
    width: scaleSizeW(44),
  },
  content: {
  },
  titleCardWrap: {
    borderRadius: scaleSizeH(10),
    overflow: 'hidden',
    marginHorizontal: scaleSizeW(16),
  },
  titleCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: scaleSizeW(10),
    backgroundColor: 'rgba(255,255,255,0.9)',
    borderWidth: 1,
    borderColor: '#FFFFFF',
    paddingHorizontal: scaleSizeW(13),
    paddingVertical: scaleSizeH(20),
  },
  titleText: {
    flex: 1,
    fontSize: setSpText(17),
    fontWeight: '500',
    color: '#000000',
  },
  aiPill: {
    backgroundColor: '#EEE8FF',
    borderRadius: 90,
    paddingHorizontal: scaleSizeW(10),
    paddingVertical: scaleSizeH(3),
  },
  aiPillText: {
    fontSize: setSpText(12),
    fontWeight: '500',
    color: '#7B5BD6',
  },
  analysisWrap: {
    zIndex: 2,
    position: 'relative',
    marginTop: scaleSizeH(16),
    paddingHorizontal: scaleSizeW(16),
  },
  analysisCard: {
    overflow: 'hidden',
    backgroundColor: 'rgba(255,255,255,0.8)',
    borderRadius: scaleSizeW(10),
    // 顶角方形：与上方蓝色横幅图无缝拼接（对齐机会详情）
    borderTopLeftRadius: 0,
    borderTopRightRadius: 0,
    paddingHorizontal: scaleSizeW(14),
    paddingBottom: scaleSizeH(20),
  },
  analysisHeader: {
    position: 'absolute',
    top: scaleSizeH(17),
    left: scaleSizeH(30),
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(5),
  },
  analysisTitle: {
    fontSize: setSpText(14),
    fontWeight: '500',
    color: '#000000',
  },
  analysisHint: {
    marginLeft: scaleSizeW(4),
    fontSize: setSpText(12),
    color: TEXT_SUB,
  },
  analysisLead: {
    fontSize: setSpText(14),
    color: '#000000',
  },
  analysisBody: {
    marginTop: scaleSizeH(10),
    fontSize: setSpText(14),
    lineHeight: setSpText(24),
    color: TEXT_SUB,
  },
  /** 方向分析分节（figma 4087:7547：全文 14px/24，标题粗体黑，正文灰 #6C6C6C，节间空一行） */
  sectionItem: {
    marginTop: scaleSizeH(24),
  },
  sectionTitle: {
    fontSize: setSpText(14),
    lineHeight: setSpText(24),
    fontWeight: '600',
    color: '#000000',
  },
  sectionContent: {
    fontSize: setSpText(14),
    lineHeight: setSpText(24),
    color: TEXT_SUB,
  },
  analysisMascot: {
    position: 'absolute',
    top: scaleSizeH(-16),
    right: scaleSizeW(14),
    width: scaleSizeW(76),
    height: scaleSizeW(75),
  },
  plainCard: {
    marginHorizontal: scaleSizeW(16),
    marginTop: scaleSizeH(10),
    backgroundColor: 'rgba(255,255,255,0.8)',
    borderWidth: 1,
    borderColor: '#FFFFFF',
    borderRadius: scaleSizeW(10),
    paddingHorizontal: scaleSizeW(14),
    paddingTop: scaleSizeH(15),
    paddingBottom: scaleSizeH(15),
  },
  cardLabel: {
    fontSize: setSpText(14),
    color: '#000000',
  },
  emptyRelatedText: {
    marginTop: scaleSizeH(10),
    fontSize: setSpText(14),
    color: '#999999',
  },
  evidenceWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: scaleSizeW(10),
    marginTop: scaleSizeH(15),
  },
  evidencePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(5),
    backgroundColor: '#E8EFFF',
    borderRadius: scaleSizeW(10),
    paddingHorizontal: scaleSizeW(10),
    paddingVertical: scaleSizeH(5),
  },
  evidenceText: {
    fontSize: setSpText(12),
    fontWeight: '500',
    color: TEXT_SUB,
  },
  relatedTitle: {
    marginTop: scaleSizeH(16),
    textAlign: 'center',
    fontSize: setSpText(12),
    color: TEXT_SUB,
  },
  companyCard: {
    marginHorizontal: scaleSizeW(16),
    marginTop: scaleSizeH(10),
    backgroundColor: '#FFFFFF',
    borderRadius: scaleSizeW(10),
    padding: scaleSizeW(14),
  },
  companyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(5),
  },
  companyAvatar: {
    width: scaleSizeW(36),
    height: scaleSizeW(36),
    borderRadius: scaleSizeW(18),
    borderWidth: 1,
    borderColor: '#EAEAEA',
  },
  companyNameRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(2),
  },
  companyName: {
    fontSize: setSpText(14),
    lineHeight: setSpText(19),
    fontWeight: '500',
    color: '#000000',
  },
  reasonBox: {
    marginTop: scaleSizeH(10),
    backgroundColor: '#F6F7FB',
    borderRadius: scaleSizeW(10),
    padding: scaleSizeW(10),
  },
  reasonHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  reasonLabel: {
    fontSize: setSpText(12),
    color: '#000000',
  },
  reasonText: {
    marginTop: scaleSizeH(5),
    fontSize: setSpText(12),
    lineHeight: setSpText(20),
    color: TEXT_SUB,
  },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: scaleSizeW(16),
    paddingTop: scaleSizeH(20),
  },
  confirmBtn: {
    height: scaleSizeH(48),
    borderRadius: scaleSizeH(24),
    backgroundColor: '#2962D4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmBtnText: {
    fontSize: setSpText(15),
    fontWeight: '500',
    color: '#FFFFFF',
  },
  confirmTip: {
    marginTop: scaleSizeH(10),
    textAlign: 'center',
    fontSize: setSpText(12),
    color: TEXT_SUB,
  },
});
