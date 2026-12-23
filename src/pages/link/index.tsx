import React, { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import AppImage from '@/components/AppImage';
import LinearGradient from 'react-native-linear-gradient';
import Toast from 'react-native-toast-message';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import SafeView from '@/components/SafeView';
import { storageUtils } from '@/utils/storage';
import { API } from '@/api';
import type { LinkHomeSummary, LinkOpportunityItem } from '@/api';
import { useUserStore } from '@/store/user';
import { SCREEN_WIDTH, isIOS, scaleSizeH, scaleSizeW, setSpText } from '@/utils/screenUtils';
import type { RootStackParamList } from '@/route/map';
import { useOpenOpportunityDetail } from './useOpportunityDetail';
import { useCompanyGate } from './useCompanyGate';
import {
  ArrowCtaIcon,
  BuildingIcon,
  ChevronRightIcon,
  CompassIcon,
  DiamondIcon,
  HiBubbleIcon,
  OppIcon,
  SearchIcon,
  SignalIcon,
} from './icons';

const PRIMARY = '#2962D4';
const GREEN = '#36BE69';
const ORANGE = '#F2722C';
const PURPLE = '#7B5BD6';
const TEXT_SUB = '#6C6C6C';

interface Opportunity {
  id: string;
  opportunityId: number;
  title: string;
  tag: 'AI研判' | '明确表达';
  city: string;
  /** 无企业版富列表：描述（opportunity.aiAnalysis）与依据（basisList） */
  desc: string;
  basisList: { label: string }[];
}

const PAGE_SIZE = 10;

type LinkRole = 'NONE' | 'STAFF' | 'OPERATOR';

/**
 * linkRole 按用户缓存（MMKV）：链接页三版式（超管/员工/无企业）由接口 linkRole 决定，
 * 接口返回前先按本地身份兜底会出现「一版跳另一版」。缓存后再次进 tab 即刻命中正确版式；
 * 首访（无缓存）在版式确定前显示轻加载，不渲染任何一版。
 */
const ROLE_CACHE_PREFIX = 'linkRoleCache:';
function readCachedRole(userId?: number | string | null): LinkRole | null {
  if (userId == null) return null;
  const v = storageUtils.getString(`${ROLE_CACHE_PREFIX}${userId}`);
  return v === 'NONE' || v === 'STAFF' || v === 'OPERATOR' ? v : null;
}
function writeCachedRole(userId: number | string | null | undefined, role?: string) {
  if (userId == null) return;
  if (role === 'NONE' || role === 'STAFF' || role === 'OPERATOR') {
    storageUtils.set(`${ROLE_CACHE_PREFIX}${userId}`, role);
  }
}

/** 接口 → 列表项模型（homeSummary.happening 与 /ai/happening/list 分页共用） */
function mapOpportunity(item: LinkOpportunityItem): Opportunity {
  const opp = item.opportunity ?? ({} as typeof item.opportunity);
  return {
    id: String(opp.id),
    opportunityId: opp.id,
    title: opp.title || '未命名商机',
    tag: item.stage === '明确表达' || opp.confirmStatus === 1 ? '明确表达' : 'AI研判',
    city: opp.region || '',
    desc: opp.aiAnalysis || '',
    basisList: item.basisList ?? [],
  };
}

/**
 * 4.连接（分组12 新稿三版式）：
 * - 超管 4186:14320：发合作信号 Hero + 我的信号/合作中心 + 方向推荐/企业库（裸两卡）+ 产业正在发生
 * - 普通员工 4098:7978：合作发现渐变 Hero（标题+方向推荐/企业库两卡）+ 产业正在发生
 * - 无企业人员 4102:8688：产业正在发生大标题 + Hi~气泡 + 搜索合作机会 + 富列表（描述/依据/查看详情）
 *   上滑后折叠头部（4102:8868 上滑稿：居中标题 + 右侧搜索图标）
 * 「产业正在发生」列表三版式统一走 /ai/happening/list 分页（首页由 Top2 扩为首屏 10 条）：
 *   三版式均可下拉刷新；超管/员工版首页只放首屏、更多走「查看更多」，无企业版首页即完整列表支持上拉加载
 */
export default function LinkPage() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const openOpportunityDetail = useOpenOpportunityDetail();
  const companyGate = useCompanyGate();
  const [summary, setSummary] = useState<LinkHomeSummary | null>(null);
  /** 产业正在发生分页列表（/ai/happening/list，三版式共用：超管/员工简单卡、无企业富卡） */
  const [happenList, setHappenList] = useState<Opportunity[]>([]);
  const [happenPage, setHappenPage] = useState(1);
  const [happenPages, setHappenPages] = useState(1);
  const [refreshing, setRefreshing] = useState(false);
  /** homeSummary 是否已请求完成（成败都算）：版式判定的兜底锚点 */
  const [summaryLoaded, setSummaryLoaded] = useState(false);
  /** 上滑折叠头部（无企业版）：大标题滚走后显示居中标题+搜索图标 */
  const [collapsed, setCollapsed] = useState(false);
  const loadingRef = useRef(false);

  const loadSummary = useCallback(() => {
    // homeSummary 需登录（后端 mustGetLoginUserId）；游客态不调，避免无效请求
    if (!useUserStore.getState().token) return;
    API.aiDiscovery
      .homeSummary()
      .then(res => {
        setSummary(res.data);
        // linkRole 按用户缓存：下次进 tab 版式即刻确定（userId 取最新值，用户信息可能晚于本请求加载）
        writeCachedRole(useUserStore.getState().userInfo?.wqUser?.id, res.data?.linkRole);
      })
      .catch(() => {
        // 拦截器已提示错误
      })
      .finally(() => setSummaryLoaded(true));
  }, []);

  const fetchHappenList = useCallback(async (pageNum: number, append: boolean, isRefresh = false) => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    if (isRefresh) setRefreshing(true);
    try {
      const res = await API.aiDiscovery.happening({ pageNum, pageSize: PAGE_SIZE });
      const items = (res.data.list ?? []).map(mapOpportunity);
      setHappenList(prev => (append ? [...prev, ...items] : items));
      setHappenPage(res.data.pageNum || pageNum);
      setHappenPages(Math.max(res.data.pages || 1, 1));
    } catch {
      // 拦截器已提示错误
    } finally {
      loadingRef.current = false;
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadSummary();
      // 三版式首页都渲染分页列表（超管/员工版由 Top2 预览扩为整页），每次入页回第一页
      fetchHappenList(1, false);
    }, [loadSummary, fetchHappenList]),
  );

  /** 下拉刷新：分页回第一页 + 刷新 summary 计数 */
  const onRefresh = useCallback(() => {
    loadSummary();
    fetchHappenList(1, false, true);
  }, [loadSummary, fetchHappenList]);

  /** 上拉加载更多 */
  const loadMore = useCallback(() => {
    if (happenPage < happenPages) fetchHappenList(happenPage + 1, true);
  }, [fetchHappenList, happenPage, happenPages]);
  const expressCount = summary?.directionCounts?.confirmed ?? 0;
  const aiCount = summary?.directionCounts?.pending ?? 0;

  /**
   * 链接页分级（PRD V3.0）：接口 linkRole > 按用户缓存 > 本地身份兜底——
   * 运营号 OPERATOR、有企业的个人号 STAFF、其余 NONE。
   */
  const userId = useUserStore(s => s.userInfo?.wqUser?.id);
  const cachedRole = readCachedRole(userId);
  const linkRole: LinkRole = (() => {
    if (summary?.linkRole) return summary.linkRole;
    if (cachedRole) return cachedRole;
    const s = useUserStore.getState();
    if (s.currentAccount === 'operator' || s.userInfo?.wqUser?.userType === 1) return 'OPERATOR';
    if (s.userInfo?.cpId) return 'STAFF';
    return 'NONE';
  })();
  /** 版式是否已确定：接口已返回（成败均可）或命中缓存。未定前不渲染任何一版，避免两版式跳变 */
  const roleSettled = summaryLoaded || cachedRole != null;
  const isOperator = linkRole === 'OPERATOR';
  const isStaff = linkRole === 'STAFF';
  /** 超管/员工版：分页首屏未返回前先用 summary.happening Top2 兜底（避免空白），返回后整页滚动加载 */
  const opportunities: Opportunity[] =
    isStaff || isOperator
      ? happenList.length > 0
        ? happenList
        : (summary?.happening ?? []).map(mapOpportunity)
      : happenList;

  /** 产业正在发生标题行（17px Demibold + 查看更多 + AI 提示副标题） */
  const renderSectionHeader = () => (
    <>
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>产业正在发生</Text>
        <TouchableOpacity
          activeOpacity={0.7}
          style={styles.sectionMore}
          onPress={() => navigation.navigate('industryHappening')}
        >
          <Text style={styles.sectionMoreText}>查看更多</Text>
          <ChevronRightIcon size={12} />
        </TouchableOpacity>
      </View>
      <Text style={styles.aiSectionSub}>以下合作机会内容由AI生成，仅供参考</Text>
    </>
  );

  /** 简单列表项（超管/员工版：菱形+标题+标签+城市+chevron，370×81） */
  const renderSimpleOpp = (item: Opportunity) => (
    <TouchableOpacity
      key={item.id}
      activeOpacity={0.85}
      style={styles.oppCard}
      onPress={() => openOpportunityDetail(item.opportunityId)}
    >
      <View style={styles.oppMain}>
        <View style={styles.oppTitleRow}>
          <DiamondIcon />
          <Text style={styles.oppTitle} numberOfLines={1}>
            {item.title}
          </Text>
        </View>
        <View style={styles.oppTagsRow}>
          <View style={[styles.oppTag, item.tag === 'AI研判' ? styles.tagAi : styles.tagExpress]}>
            <Text style={[styles.oppTagText, item.tag === 'AI研判' ? styles.tagAiText : styles.tagExpressText]}>
              {item.tag}
            </Text>
          </View>
          {!!item.city && (
            <View style={[styles.oppTag, styles.oppCityTag]}>
              <Text style={[styles.oppTagText, styles.oppCityTagText]}>{item.city}</Text>
            </View>
          )}
        </View>
      </View>
      <ChevronRightIcon size={16} />
    </TouchableOpacity>
  );

  /** 富列表项（无企业版 4102:8826：标题15 Medium + 标签圆角10 + 描述 + 依据行 + 分割线 + 查看详情） */
  const renderRichOpp = (item: Opportunity, index: number) => (
    <TouchableOpacity
      key={item.id}
      activeOpacity={0.85}
      style={[styles.richCard, index > 0 && styles.richCardGap]}
      onPress={() => openOpportunityDetail(item.opportunityId)}
    >
      <View style={styles.richTitleRow}>
        <DiamondIcon size={12} />
        <Text style={styles.richTitle} numberOfLines={2}>
          {item.title}
        </Text>
        <View style={[styles.richTag, item.tag === 'AI研判' ? styles.richTagAi : styles.richTagExpress]}>
          <Text style={[styles.richTagText, item.tag === 'AI研判' ? styles.tagAiText : styles.tagExpressText]}>
            {item.tag}
          </Text>
        </View>
      </View>
      {!!item.desc && (
        <Text style={styles.richDesc} numberOfLines={2}>
          {item.desc}
        </Text>
      )}
      {item.basisList.length > 0 && (
        <View style={styles.richBasisRow}>
          <View style={styles.richBasisPill}>
            <Text style={styles.richBasisText} numberOfLines={1}>
              {`依据：${item.basisList
                .slice(0, 2)
                .map(b => b.label)
                .join(' · ')} 等${item.basisList.length}条依据`}
            </Text>
          </View>
        </View>
      )}
      <View style={styles.richDivider} />
      <View style={styles.richFooter}>
        <Text style={styles.richFooterText}>查看详情</Text>
        <ChevronRightIcon size={10} />
      </View>
    </TouchableOpacity>
  );

  /** 方向推荐/企业库 两卡内容（超管裸两卡 180×120 与员工渐变容器内 166×120 共用；卡片 minHeight 防安卓行高溢出） */
  const renderDiscoverPair = (wrapperStyle: object) => (
    <View style={[styles.discoverPairRow, wrapperStyle]}>
      <TouchableOpacity
        activeOpacity={0.85}
        style={styles.discoverPairCard}
        onPress={() => companyGate(() => navigation.navigate('aiDiscoveries'))}
      >
        <View style={styles.entryTitleRow}>
          <CompassIcon />
          <Text style={styles.entryTitle}>方向推荐</Text>
        </View>
        <Text style={styles.discoverPairDesc}>AI 从你的企业信息中，发现值得拓展的合作方向</Text>
        <View style={styles.discoverPills}>
          <View style={[styles.discoverPill, styles.discoverPillLeft, styles.tagExpress]}>
            <Text style={[styles.entryPillText, styles.tagExpressText]}>明确表达 {expressCount}</Text>
          </View>
          <View style={[styles.discoverPill, styles.discoverPillRight, styles.tagAi]}>
            <Text style={[styles.entryPillText, styles.tagAiText]}>AI研判 {aiCount}</Text>
          </View>
        </View>
        <View style={styles.entryChevron}>
          <ChevronRightIcon size={14} />
        </View>
      </TouchableOpacity>
      {/* 企业库：即将上线，点击提示开发中 */}
      <TouchableOpacity
        activeOpacity={0.85}
        style={styles.discoverPairCard}
        onPress={() => Toast.show({ type: 'info', text1: '企业库开发中，敬请期待' })}
      >
        <View style={styles.entryTitleRow}>
          <BuildingIcon />
          <Text style={styles.entryTitle}>企业库</Text>
        </View>
        <Text style={styles.discoverPairDesc}>按行业、地区、产品与上下游关系，查找合作企业</Text>
        <View style={styles.discoverPills}>
          <View style={[styles.discoverPill, styles.pillSoon]}>
            <Text style={[styles.entryPillText, styles.pillSoonText]}>即将上线</Text>
          </View>
        </View>
      </TouchableOpacity>
    </View>
  );

  // 版式未定（首访无缓存、homeSummary 未返回）：轻加载占位，不渲染任何一版，避免「从一版跳到另一版」
  if (!roleSettled) {
    return (
      <SafeView backgroundColor="#F6F7FB">
        <AppImage
          source={require('@/assets/link/hero-bg.png')}
          style={[styles.heroBg, { height: (SCREEN_WIDTH * 218) / 402 }]}
          contentFit="cover"
        />
        <View style={styles.loadingWrap}>
          <ActivityIndicator color={PRIMARY} />
        </View>
      </SafeView>
    );
  }

  return (
    <SafeView backgroundColor="#F6F7FB">
      <AppImage
        source={require('@/assets/link/hero-bg.png')}
        style={[styles.heroBg, { height: (SCREEN_WIDTH * 218) / 402 }]}
        contentFit="cover"
      />
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentInsetAdjustmentBehavior="never"
        // iOS：顶部 inset 交给 contentInset（RefreshControl 菊花落在状态栏下方，而非 y=0 被状态栏遮挡）；
        // 安卓：contentInset 无效，仍用 paddingTop 占位
        contentInset={isIOS ? { top: insets.top } : undefined}
        alwaysBounceVertical
        contentContainerStyle={[styles.content, { paddingTop: (isIOS ? 0 : insets.top) + scaleSizeH(14) }]}
        scrollEventThrottle={16}
        onScroll={({ nativeEvent }) => {
          const { layoutMeasurement, contentOffset, contentSize } = nativeEvent;
          if (linkRole !== 'NONE') return;
          // 无企业版：大标题滚走后切折叠头部
          // iOS 带 contentInset 时静止 y=-insets.top，补上后再比较阈值
          setCollapsed(contentOffset.y + (isIOS ? insets.top : 0) > scaleSizeH(90));
          // 仅无企业版上拉加载（其首页即完整列表）；超管/员工版只放首屏，更多走「查看更多」
          if (layoutMeasurement.height + contentOffset.y >= contentSize.height - 200) {
            loadMore();
          }
        }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={PRIMARY}
            // 安卓菊花颜色走 colors（tintColor 仅 iOS 有效，缺省浅色在浅底上不可见）
            colors={[PRIMARY]}
            // 安卓菊花默认从 y=0（状态栏后）弹出，下移避开
            progressViewOffset={isIOS ? 0 : insets.top + scaleSizeH(10)}
          />
        }
      >
        {/* ============ 超管版：发合作信号 Hero ============ */}
        {isOperator && (
          <View style={styles.heroWrap}>
            <LinearGradient
              colors={['#C6D9FF', '#FFFFFF', '#FFFFFF']}
              locations={[0, 0.46, 1]}
              style={styles.heroCard}
            >
              <View style={styles.heroTextWrap}>
                <Text style={styles.heroTitle}>告诉平台，您想找到谁</Text>
                <Text style={styles.heroSub}>基于企业动态与企业画像，识别值得连接的合作线索</Text>
              </View>
              <TouchableOpacity
                activeOpacity={0.85}
                style={styles.heroCta}
                onPress={() => companyGate(() => navigation.navigate('createCooperationSignal'))}
              >
                <Text style={styles.heroCtaText}>下达合作匹配指令</Text>
                <View style={styles.heroCtaArrow}>
                  <ArrowCtaIcon />
                </View>
              </TouchableOpacity>
            </LinearGradient>
            <View style={styles.heroBadge}>
              <Text style={styles.heroBadgeText}>发合作信号</Text>
            </View>
            <AppImage source={require('@/assets/link/link-hero-mascot.png')} style={styles.heroMascot} contentFit="cover" />
          </View>
        )}

        {/* 我的信号 / 合作中心（仅超管） */}
        {isOperator && (
          <View style={styles.entryRow}>
            <TouchableOpacity
              activeOpacity={0.85}
              style={styles.entryCard}
              onPress={() => companyGate(() => navigation.navigate('mySignals'))}
            >
              <View style={styles.entryTitleRow}>
                <SignalIcon />
                <Text style={styles.entryTitle}>我的信号</Text>
              </View>
              <Text style={styles.entryDesc}>查看匹配、触达与反馈</Text>
              <View style={[styles.entryPill, styles.pillSignal]}>
                <Text numberOfLines={1} style={[styles.entryPillText, styles.pillSignalText]}>{summary?.signalDeliveringCount ?? 0}条触达中</Text>
              </View>
              <View style={styles.entryChevron}>
                <ChevronRightIcon size={14} />
              </View>
            </TouchableOpacity>
            <TouchableOpacity
              activeOpacity={0.85}
              style={styles.entryCard}
              onPress={() => companyGate(() => navigation.navigate('myOpportunities', { tab: 'mine' }))}
            >
              <View style={styles.entryTitleRow}>
                <OppIcon />
                <Text style={styles.entryTitle}>合作中心</Text>
              </View>
              <Text style={styles.entryDesc}>管理已形成的合作跟进</Text>
              <View style={[styles.entryPill, styles.pillOpp]}>
                <Text numberOfLines={1} style={[styles.entryPillText, styles.pillOppText]}>{summary?.pendingResponseCount ?? 0}条待我回应</Text>
              </View>
              <View style={styles.entryChevron}>
                <ChevronRightIcon size={14} />
              </View>
            </TouchableOpacity>
          </View>
        )}

        {/* 超管版：方向推荐/企业库（裸两卡 180×120，无容器标题，在产业正在发生之前） */}
        {isOperator && renderDiscoverPair(styles.discoverPairOperator)}

        {/* ============ 员工版：合作发现渐变 Hero（370×188 圆角10 #BCD2FF→白） ============ */}
        {isStaff && (
          <View style={styles.staffHeroWrap}>
            <LinearGradient colors={['#BCD2FF', '#FFFFFF']} style={[styles.staffHeroCard, {paddingTop: scaleSizeH(0), paddingBottom: scaleSizeH(0)}]}>
              <View style={styles.staffHeroCard}>
                <View style={styles.staffHeroHeader}>
                  <Text style={styles.staffHeroTitle}>合作发现</Text>
                  <Text style={styles.staffHeroSub}>发现方向 · 查找企业</Text>
                </View>
                {renderDiscoverPair(styles.discoverPairStaff)}
              </View>
            </LinearGradient>
            <AppImage
              source={require('@/assets/link/link-mascot-staff.png')}
              style={styles.staffHeroMascot}
              contentFit="cover"
            />
          </View>
        )}

        {/* ============ 无企业版：大标题 + Hi~气泡 + 搜索 ============ */}
        {linkRole === 'NONE' && (
          <View style={styles.noneHero}>
            {/* 吉祥物（标题行右侧 119×119；设计稿为水平翻转朝标题，scaleX -1；
                在搜索框之前渲染——figma 层级搜索框在上，吉祥物下缘被搜索框遮住） */}
            <AppImage
              source={require('@/assets/link/link-mascot-none.png')}
              style={styles.noneMascot}
              contentFit="cover"
            />
            <View style={styles.noneTitleRow}>
              <Text style={styles.noneTitle}>产业正在发生</Text>
              <View style={styles.noneBubble}>
                <HiBubbleIcon />
                <Text style={styles.noneBubbleText}>Hi~</Text>
              </View>
            </View>
            <Text style={styles.noneSub}>基于产业动态与企业信息，由AI生成合作机会分析，仅供参考。</Text>
            <TouchableOpacity
              activeOpacity={0.85}
              style={styles.noneSearch}
              onPress={() => navigation.navigate('happeningSearch', undefined)}
            >
              <SearchIcon size={16} color="#AFB1BB" />
              <Text style={styles.noneSearchPlaceholder}>搜索合作机会</Text>
              <View style={styles.noneSearchBtn}>
                <Text style={styles.noneSearchBtnText}>搜索</Text>
              </View>
            </TouchableOpacity>
          </View>
        )}

        {/* 产业正在发生（超管/员工版标题行；无企业版大标题已充当，不重复） */}
        {linkRole !== 'NONE' && renderSectionHeader()}
        {linkRole === 'NONE'
          ? opportunities.map(renderRichOpp)
          : opportunities.map(renderSimpleOpp)}
      </ScrollView>

      {/* 无企业版·上滑折叠头部（4102:8868 上滑稿：白底，居中标题 + 右侧搜索图标） */}
      {linkRole === 'NONE' && collapsed && (
        <View style={[styles.collapsedBar, { paddingTop: insets.top }]}>
          <Text style={styles.collapsedTitle}>产业正在发生</Text>
          <TouchableOpacity
            activeOpacity={0.7}
            style={[styles.collapsedSearch, { top: insets.top }]}
            onPress={() => navigation.navigate('happeningSearch', undefined)}
          >
            <SearchIcon size={20} color="#1A1A1A" />
          </TouchableOpacity>
        </View>
      )}
    </SafeView>
  );
}

const styles = StyleSheet.create({
  loadingWrap: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  heroBg: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: SCREEN_WIDTH,
    opacity: 0.3,
  },
  content: {
    paddingBottom: scaleSizeH(100),
  },
  // ---------- 超管 Hero（4186:14338：370×192 渐变 #C6D9FF→白46% 圆角20） ----------
  heroWrap: {
    marginHorizontal: scaleSizeW(16),
    position: 'relative',
  },
  heroCard: {
    borderRadius: scaleSizeW(20),
    alignItems: 'center',
  },
  heroMascot: {
    position: 'absolute',
    left: -scaleSizeW(5),
    top: -scaleSizeH(19),
    width: scaleSizeW(75),
    height: scaleSizeW(75),
  },
  /** 「发合作信号」绿标签（x:45 y:91 → hero 内 left 29 top 15，padding 0×8 高20 圆角90） */
  heroBadge: {
    position: 'absolute',
    left: scaleSizeW(39),
    top: scaleSizeH(15),
    height: scaleSizeH(20),
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: GREEN,
    borderRadius: 90,
    paddingHorizontal: scaleSizeW(8),
  },
  heroBadgeText: {
    fontSize: setSpText(12),
    lineHeight: setSpText(20),
    fontWeight: '600',
    color: '#FFFFFF',
    paddingLeft: scaleSizeW(14),
  },
  heroTextWrap: {
    paddingTop: scaleSizeH(55),
  },
  heroTitle: {
    fontSize: setSpText(22),
    lineHeight: setSpText(26),
    fontWeight: '600',
    color: '#000000',
    textAlign: 'center',
  },
  heroSub: {
    marginTop: scaleSizeH(4),
    fontSize: setSpText(12),
    lineHeight: setSpText(20),
    color: TEXT_SUB,
    textAlign: 'center',
  },
  heroCta: {
    marginTop: scaleSizeH(20),
    marginBottom: scaleSizeH(27),
    width: scaleSizeW(262),
    height: scaleSizeH(40),
    borderRadius: 90,
    backgroundColor: PRIMARY,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#CADBFF',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 1,
    shadowRadius: 4,
    elevation: 4,
  },
  heroCtaArrow: {
    position: 'absolute',
    right: scaleSizeW(10),
  },
  heroCtaText: {
    fontSize: setSpText(14),
    lineHeight: setSpText(20),
    fontWeight: '500',
    color: '#FFFFFF',
  },
  // ---------- 我的信号 / 合作中心（4186:14360/14361：180×100） ----------
  entryRow: {
    flexDirection: 'row',
    gap: scaleSizeW(10),
    marginHorizontal: scaleSizeW(16),
    marginTop: scaleSizeH(10),
  },
  entryCard: {
    flex: 1,
    height: scaleSizeH(100),
    backgroundColor: '#FFFFFF',
    borderRadius: scaleSizeW(10),
    paddingLeft: scaleSizeW(14),
    paddingTop: scaleSizeH(11),
  },
  entryTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(5),
  },
  entryTitle: {
    fontSize: setSpText(14),
    fontWeight: '500',
    color: '#000000',
  },
  entryDesc: {
    marginTop: scaleSizeH(7),
    fontSize: setSpText(12),
    color: 'rgba(108, 108, 108, 0.8)',
  },
  entryPill: {
    alignSelf: 'flex-start',
    marginTop: scaleSizeH(13),
    // 不定宽：数字变多位/大字体机型下 90 宽会挤压文案换行（Mi10 实测「应」字掉行），最小宽保持设计观感
    minWidth: scaleSizeW(90),
    alignItems: 'center',
    borderRadius: 90,
    paddingHorizontal: scaleSizeW(10),
    paddingVertical: scaleSizeH(3),
  },
  entryPillText: {
    fontSize: setSpText(12),
    // 显式行高：安卓默认行高含 fontPadding 偏大，pill 内容总高超设计
    lineHeight: setSpText(16),
    fontWeight: '500',
  },
  entryChevron: {
    position: 'absolute',
    right: scaleSizeW(12),
    top: scaleSizeH(14),
  },
  // ---------- 方向推荐/企业库 两卡（超管 180×120 裸卡 / 员工容器内 166×120，flex 自适应） ----------
  discoverPairRow: {
    flexDirection: 'row',
    gap: scaleSizeW(10),
  },
  /** 超管版：页面直排（4186:14404 x:16 y:388，上距信号卡 10） */
  discoverPairOperator: {
    marginHorizontal: scaleSizeW(16),
    marginTop: scaleSizeH(10),
  },
  /** 员工版：渐变容器内（4098:8140 x:29 y:124 → 容器内 13/上16） */
  discoverPairStaff: {
    marginHorizontal: scaleSizeW(13),
    marginTop: scaleSizeH(16),
  },
  discoverPairCard: {
    flex: 1,
    // 不写死高度（设计 120 为 402 屏内容撑开后的视觉值）：安卓行高/系统字体放大不可控，
    // 固定高或 minHeight 都可能把 pills 挤出卡底；由内容撑高 + row 默认 stretch 拉齐两卡
    backgroundColor: '#FFFFFF',
    borderRadius: scaleSizeW(10),
    paddingLeft: scaleSizeW(11),
    paddingTop: scaleSizeH(14),
    paddingBottom: scaleSizeH(12),
  },
  discoverPairDesc: {
    marginTop: scaleSizeH(11),
    marginRight: scaleSizeW(11),
    fontSize: setSpText(12),
    lineHeight: setSpText(17),
    color: 'rgba(108, 108, 108, 0.8)',
  },
  discoverPills: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: scaleSizeH(12),
    alignSelf: 'flex-start',
  },
  discoverPill: {
    paddingHorizontal: scaleSizeW(10),
    paddingVertical: scaleSizeH(3),
  },
  discoverPillLeft: {
    borderTopLeftRadius: 90,
    borderBottomLeftRadius: 90,
  },
  discoverPillRight: {
    borderTopRightRadius: 90,
    borderBottomRightRadius: 90,
  },
  pillSignal: {
    backgroundColor: '#D8E5FF',
  },
  pillSignalText: {
    color: PRIMARY,
  },
  pillOpp: {
    backgroundColor: '#FFE8DB',
  },
  pillOppText: {
    color: ORANGE,
  },
  pillSoon: {
    backgroundColor: '#EDEDED',
    borderRadius: 90,
  },
  pillSoonText: {
    color: TEXT_SUB,
  },
  // ---------- 员工版 合作发现渐变 Hero（4098:8139：370×188 #BCD2FF→白 圆角10） ----------
  staffHeroWrap: {
    marginHorizontal: scaleSizeW(16),
    position: 'relative',
  },
  staffHeroCard: {
    borderRadius: scaleSizeW(10),
    paddingTop: scaleSizeH(15),
    paddingBottom: scaleSizeH(20),
  },
  staffHeroMascot: {
    position: 'absolute',
    left: -scaleSizeW(3),
    top: -scaleSizeH(11),
    width: scaleSizeW(64),
    height: scaleSizeW(64),
    // 设计稿吉祥物朝向标题（原图朝左，水平翻转）
    transform: [{ scaleX: -1 }],
  },
  staffHeroHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(10),
    // 标题行容器内 x:65（figma 4098:8166 x:81 - 容器 x:16），避开左侧 64 宽吉祥物
    marginLeft: scaleSizeW(65),
  },
  staffHeroTitle: {
    fontSize: setSpText(15),
    fontWeight: '600',
    color: '#000000',
  },
  staffHeroSub: {
    fontSize: setSpText(12),
    color: TEXT_SUB,
  },
  // ---------- 无企业版 上滑折叠头部 ----------
  collapsedBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 10,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
  },
  collapsedTitle: {
    height: scaleSizeH(50),
    lineHeight: setSpText(50),
    fontSize: setSpText(17),
    fontWeight: '600',
    color: '#000000',
  },
  collapsedSearch: {
    position: 'absolute',
    right: scaleSizeW(16),
    height: scaleSizeH(50),
    justifyContent: 'center',
    paddingHorizontal: scaleSizeW(4),
  },
  // ---------- 无企业版 Hero（4102:8688） ----------
  noneHero: {
    marginHorizontal: scaleSizeW(16),
    marginTop: scaleSizeH(11),
  },
  noneTitleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  noneTitle: {
    fontSize: setSpText(22),
    lineHeight: setSpText(24),
    fontWeight: '600',
    color: '#000000',
    letterSpacing: -0.4,
  },
  /** Hi~ 气泡（x:247 y:90 → 相对标题 right 117 top 3；气泡 38×28 内文字 左10 上6） */
  noneBubble: {
    position: 'absolute',
    right: scaleSizeW(117),
    top: scaleSizeH(3),
    width: scaleSizeW(38),
    height: scaleSizeW(28),
  },
  noneBubbleText: {
    position: 'absolute',
    left: scaleSizeW(10),
    top: scaleSizeH(6),
    fontSize: setSpText(14),
    fontWeight: '500',
    color: '#FFFFFF',
  },
  /** 吉祥物：相对 noneHero 定位（figma 4102:8825 x:273 y:74 → noneHero 内 right -6 top -13），
      先于搜索框渲染，下缘被搜索框遮住 */
  noneMascot: {
    position: 'absolute',
    right: -scaleSizeW(6),
    top: -scaleSizeH(13),
    width: scaleSizeW(119),
    height: scaleSizeW(119),
    // 设计稿吉祥物朝向标题（原图朝右，水平翻转）
    transform: [{ scaleX: -1 }],
  },
  noneSub: {
    marginTop: scaleSizeH(10),
    width: scaleSizeW(235),
    fontSize: setSpText(12),
    lineHeight: setSpText(20),
    color: TEXT_SUB,
    letterSpacing: -0.4,
  },
  /** 搜索框（4102:8914：370×47 半透白 圆角90 白描边；按钮 padding 6×13 主色圆角90） */
  noneSearch: {
    marginTop: scaleSizeH(10),
    height: scaleSizeH(47),
    borderRadius: 90,
    backgroundColor: 'rgba(255, 255, 255, 0.8)',
    borderWidth: 1,
    borderColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: scaleSizeW(14),
    paddingRight: scaleSizeW(8),
  },
  noneSearchPlaceholder: {
    marginLeft: scaleSizeW(7),
    flex: 1,
    fontSize: setSpText(14),
    color: '#AFB1BB',
  },
  noneSearchBtn: {
    backgroundColor: PRIMARY,
    borderRadius: 90,
    paddingHorizontal: scaleSizeW(13),
    paddingVertical: scaleSizeH(6),
  },
  noneSearchBtnText: {
    fontSize: setSpText(14),
    fontWeight: '600',
    color: '#FFFFFF',
  },
  // ---------- 产业正在发生 标题行 + 简单列表项（超管/员工版） ----------
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginHorizontal: scaleSizeW(16),
    marginTop: scaleSizeH(20),
  },
  aiSectionSub: {
    marginHorizontal: scaleSizeW(16),
    marginTop: scaleSizeH(4),
    fontSize: setSpText(12),
    lineHeight: setSpText(18),
    color: TEXT_SUB,
  },
  sectionTitle: {
    fontSize: setSpText(17),
    fontWeight: '600',
    color: '#000000',
  },
  sectionMore: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(2),
  },
  sectionMoreText: {
    fontSize: setSpText(12),
    color: TEXT_SUB,
  },
  oppCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: '#FFFFFF',
    borderRadius: scaleSizeW(10),
    marginHorizontal: scaleSizeW(16),
    marginTop: scaleSizeH(14),
    paddingLeft: scaleSizeW(14),
    paddingRight: scaleSizeW(14),
    paddingTop: scaleSizeH(15),
    paddingBottom: scaleSizeH(16),
    gap: scaleSizeW(8),
  },
  oppMain: {
    flex: 1,
    gap: scaleSizeH(10),
  },
  oppTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(6),
  },
  oppTitle: {
    flex: 1,
    fontSize: setSpText(14),
    color: '#000000',
  },
  oppTagsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(5),
  },
  oppTag: {
    borderRadius: 90,
    paddingHorizontal: scaleSizeW(10),
    paddingVertical: scaleSizeH(3),
  },
  oppCityTag: {
    backgroundColor: '#F6F7FB',
  },
  oppCityTagText: {
    color: TEXT_SUB,
  },
  tagAi: {
    backgroundColor: '#EEE8FF',
  },
  tagAiText: {
    color: PURPLE,
  },
  tagExpress: {
    backgroundColor: '#E7FFF2',
  },
  tagExpressText: {
    color: GREEN,
  },
  oppTagText: {
    fontSize: setSpText(12),
    fontWeight: '500',
  },
  // ---------- 无企业版 富列表项（4102:8826：标题15 Medium + 描述14 + 依据行 + 查看详情） ----------
  richCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: scaleSizeW(10),
    borderWidth: 1,
    borderColor: '#FFFFFF',
    marginHorizontal: scaleSizeW(16),
    marginTop: scaleSizeH(20),
    paddingTop: scaleSizeH(18),
  },
  richCardGap: {
    marginTop: scaleSizeH(11),
  },
  richTitleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: scaleSizeW(14),
    gap: scaleSizeW(5),
  },
  richTitle: {
    flex: 1,
    fontSize: setSpText(15),
    fontWeight: '500',
    lineHeight: setSpText(20),
    color: '#000000',
    marginTop: -scaleSizeH(2),
  },
  /** 标签（高22 padding 3×10 圆角10；AI研判 #EFE9FF/#7B5BD6、明确表达 #E7FFF2/#36BE69） */
  richTag: {
    height: scaleSizeH(22),
    borderRadius: scaleSizeW(10),
    paddingHorizontal: scaleSizeW(10),
    paddingVertical: scaleSizeH(3),
    justifyContent: 'center',
  },
  richTagAi: {
    backgroundColor: '#EFE9FF',
  },
  richTagExpress: {
    backgroundColor: '#E7FFF2',
  },
  richTagText: {
    fontSize: setSpText(12),
    lineHeight: setSpText(16),
    fontWeight: '500',
  },
  richDesc: {
    marginTop: scaleSizeH(14),
    paddingHorizontal: scaleSizeW(14),
    fontSize: setSpText(14),
    lineHeight: setSpText(20),
    color: TEXT_SUB,
  },
  richBasisRow: {
    marginTop: scaleSizeH(14),
    paddingHorizontal: scaleSizeW(14),
    flexDirection: 'row',
  },
  richBasisPill: {
    backgroundColor: '#F6F7FB',
    borderRadius: scaleSizeW(10),
    paddingHorizontal: scaleSizeW(10),
    paddingVertical: scaleSizeH(5),
    flexShrink: 1,
  },
  richBasisText: {
    fontSize: setSpText(12),
    fontWeight: '500',
    color: TEXT_SUB,
  },
  richDivider: {
    marginTop: scaleSizeH(14),
    marginHorizontal: scaleSizeW(14),
    height: 1,
    backgroundColor: '#EEEEEE',
  },
  richFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: scaleSizeW(14),
    paddingTop: scaleSizeH(10),
    paddingBottom: scaleSizeH(19),
  },
  richFooterText: {
    fontSize: setSpText(14),
    fontWeight: '500',
    color: '#000000',
  },
});
