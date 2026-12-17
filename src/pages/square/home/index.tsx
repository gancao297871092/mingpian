import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppState,
  Image,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import SafeView from '@/components/SafeView';
import ListFooter from '@/components/ListFooter';
import WaterfallCard, { WaterfallItem } from '@/components/WaterfallCard';
import { badgeUserFromVo } from '@/components/badge/UserBadge';
import WaterfallSkeleton from './WaterfallSkeleton';
import EmptyState from '@/components/EmptyState';
import { API } from '@/api';
import { isLongFormBbs } from '@/utils/bbsContent';
import { useBbsInteractionStore } from '@/store/bbsInteraction';
import { useUserStore } from '@/store/user';
import { setDetailCache } from '@/utils/detailCache';
import { usePageList } from '@/hooks/usePageList';
import { scaleSizeH, scaleSizeW, setSpText } from '@/utils/screenUtils';
import type { PageList } from '@/utils/request';
import type { RootStackParamList } from '@/route/map';

interface FetchParams {
  pageNum: number;
  pageSize: number;
  tab?: string;
}

function ossVideoSnapshot(videoUrl: string): string {
  if (!videoUrl) return '';
  return `${videoUrl}?x-oss-process=video/snapshot,t_0,f_jpg,w_388,h_640,m_fast`;
}

function transformBbsToItem(bbs: any, cardWidth: number): WaterfallItem {
  const media = bbs.mediaLinkList?.[0]?.media;
  const isVideo = media?.fileType === 'video';
  const useLongCover = isLongFormBbs(bbs) && !!bbs.coverUrl;
  const imageUrl = useLongCover
    ? bbs.coverUrl
    : isVideo
      ? (bbs.posterUrl || bbs.coverUrl || ossVideoSnapshot(media?.mdUrl || ''))
      : (media?.mdUrl || bbs.posterUrl || bbs.coverUrl || '');
  // 独立封面没有宽高信息，不使用正文首图的尺寸。
  const originalWidth = !useLongCover && media?.width ? parseInt(media.width, 10) : 194;
  const originalHeight = !useLongCover && media?.height ? parseInt(media.height, 10) : 200;
  // 高度按原始宽高比折算到实际列宽（设备 px），最大高度对齐原 320 逻辑值
  const imageHeight = Math.min(Math.round((cardWidth * originalHeight) / originalWidth), scaleSizeW(320));

  return {
    id: String(bbs.id),
    imageUrl,
    imageHeight,
    title: bbs.title?.trim() || (bbs.content || '')
      .replace(/<[^>]*>/g, '')
      .replace(/&nbsp;/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 50),
    avatarUrl: bbs.userInfoVo?.avatar || '',
    userName: bbs.userInfoVo?.nickname || bbs.userInfoVo?.username || '',
    badgeUser: badgeUserFromVo(bbs.userInfoVo),
    likeCount: bbs.countLike || 0,
    isLiked: bbs.userIsZan === 1,
    hasVideo: isVideo,
    isFollowed: Number(bbs.isFollow ?? bbs.currentUserIsFollow) === 1,
    isFaved: bbs.userIsFavorites === 1,
    favCount: bbs.countFavorite || 0,
    raw: bbs,
  };
}

type HomeTab = 'recommend' | 'follow';

export default function Home() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const token = useUserStore(s => s.token);
  const { width: windowWidth } = useWindowDimensions();
  /** 瀑布流卡片定宽：列表左右留白 5、卡片左右外边距 2（对齐 402 设计稿列宽 192），防止 masonry 下卡片宽度未强制导致撑满/收缩 */
  const cardWidth = (windowWidth - scaleSizeW(10)) / 2 - scaleSizeW(4);
  const [activeTab, setActiveTab] = useState<HomeTab>('recommend');
  const [followUnread, setFollowUnread] = useState(0);
  const params = useMemo(() => ({ tab: activeTab }), [activeTab]);

  /** 首拉失败标记（iOS 新装包网络授权弹窗期间请求会失败），供自动重试使用 */
  const fetchFailedRef = useRef(false);
  const fetchWaterfallList = useCallback((p: FetchParams): Promise<PageList<WaterfallItem>> => {
    return API.square.feed(p).then((res) => {
      fetchFailedRef.current = false;
      const data = res.data;
      // 后端随 /square/feed 返回关注流未读数（登录态才有），用于关注 tab 角标
      if (typeof data.followUnreadCount === 'number') {
        setFollowUnread(Math.max(0, data.followUnreadCount));
      }
      return {
        code: res.code,
        msg: res.msg,
        data: {
          list: data.list.map((bbs: any) => transformBbsToItem(bbs, cardWidth)),
          total: data.total,
          pageNum: data.pageNum,
          pages: data.pages,
        },
      };
    }).catch(err => {
      fetchFailedRef.current = true;
      throw err;
    });
  }, [cardWidth]);

  /** 关注 tab 需要登录：未登录直接进入登录页，不切换 */
  const onPressFollowTab = useCallback(() => {
    if (!token) {
      navigation.navigate('login');
      return;
    }
    setActiveTab('follow');
  }, [token, navigation]);

  /** 搜索需要登录：未登录直接进入登录页 */
  const onPressSearch = useCallback(() => {
    if (!token) {
      navigation.navigate('login');
      return;
    }
    navigation.navigate('search');
  }, [token, navigation]);

  const {
    list,
    setList,
    fetching,
    refresh,
    loadMore,
    isLastPage,
  } = usePageList<WaterfallItem, FetchParams>(fetchWaterfallList, params, 8, true);

  // iOS 新装包：网络授权弹窗期间首拉失败会停在「暂无内容」（该弹窗不触发 AppState 事件，
  // 回前台重拉的兜底不生效），改为失败后自动重试，授权后自动恢复（间隔 2s、最多 5 次）
  const [retryTick, setRetryTick] = useState(0);
  useEffect(() => {
    if (!fetchFailedRef.current || fetching || list.length > 0 || retryTick >= 5) return;
    const timer = setTimeout(() => {
      fetchFailedRef.current = false;
      setRetryTick(t => t + 1);
      refresh();
    }, 2000);
    return () => clearTimeout(timer);
  }, [fetching, list.length, retryTick, refresh]);

  // 拿到内容后重置重试计数
  useEffect(() => {
    if (list.length > 0) setRetryTick(0);
  }, [list.length]);

  const likeMap = useBbsInteractionStore(s => s.likeMap);
  const favMap = useBbsInteractionStore(s => s.favMap);
  const deletedMap = useBbsInteractionStore(s => s.deletedMap);

  // 首次系统授权弹窗（网络权限等）会让 App 短暂切到后台，授权完成回前台后列表为空则重拉
  const needRefreshRef = useRef(false);
  const appStateRef = useRef(AppState.currentState);
  const listEmptyRef = useRef(list.length === 0);
  listEmptyRef.current = list.length === 0;
  useEffect(() => {
    const sub = AppState.addEventListener('change', nextState => {
      const prev = appStateRef.current;
      appStateRef.current = nextState;
      console.log('SQ_REFRESH appstate', prev, '->', nextState, 'empty=', listEmptyRef.current);
      if (nextState === 'active' && prev !== 'active' && listEmptyRef.current) {
        needRefreshRef.current = true;
      }
    });
    return () => sub.remove();
  }, []);

  // 请求空闲时统一消费待刷新标记（fetching 中直接 refresh 会被 usePageList 丢弃）
  useEffect(() => {
    if (needRefreshRef.current && !fetching) {
      console.log('SQ_REFRESH trigger refresh');
      needRefreshRef.current = false;
      refresh();
    }
  }, [fetching, refresh]);

  // 详情页删除动态后，推荐/关注流同步移除
  useEffect(() => {
    setList(prev => prev.filter(item => !deletedMap[item.id]));
  }, [deletedMap, setList]);

  useEffect(() => {
    setList(prev =>
      prev.map(item => {
        const like = likeMap[item.id];
        const fav = favMap[item.id];
        if (!like && !fav) return item;
        return {
          ...item,
          isLiked: like?.isLiked ?? item.isLiked,
          likeCount: like?.likeCount ?? item.likeCount,
          isFaved: fav?.isFaved ?? item.isFaved,
          favCount: fav?.favCount ?? item.favCount,
        };
      }),
    );
  }, [likeMap, favMap, setList]);

  const onToggleLike = (id: string) => {
    if (!token) {
      navigation.navigate('login');
      return;
    }
    const target = list.find(item => item.id === id);
    if (!target) return;
    const next = !target.isLiked;
    const likeCount = target.likeCount + (next ? 1 : -1);
    setList((prev) =>
      prev.map((item) =>
        item.id === id
          ? {
            ...item,
            isLiked: next,
            likeCount,
          }
          : item,
      ),
    );
    API.bbs
      .like({ bbsId: Number(id), status: next ? 1 : 0 })
      .then(() => {
        useBbsInteractionStore.getState().setLike(id, { isLiked: next, likeCount });
      })
      .catch(() => {
        setList((prev) =>
          prev.map((item) =>
            item.id === id
              ? {
                ...item,
                isLiked: !next,
                likeCount: item.likeCount + (next ? -1 : 1),
              }
              : item,
          ),
        );
      });
  };

  const onEndReached = useCallback(() => {
    if (!fetching && !isLastPage) {
      loadMore();
    }
  }, [fetching, isLastPage, loadMore]);

  // 关注 tab 上登出：切回推荐
  useEffect(() => {
    if (!token && activeTab === 'follow') setActiveTab('recommend');
  }, [token, activeTab]);

  const renderHeader = () => (
    <View style={styles.header}>
      <View style={styles.headerTop}>
        <View style={styles.tabRow}>
          <TouchableOpacity activeOpacity={0.7} onPress={() => setActiveTab('recommend')}>
            <View style={styles.tabItem}>
              <Text style={[styles.tabText, activeTab === 'recommend' && styles.tabTextActive]}>推荐</Text>
              {activeTab === 'recommend' && <View style={styles.tabIndicator} />}
            </View>
          </TouchableOpacity>
          <TouchableOpacity activeOpacity={0.7} onPress={onPressFollowTab}>
            <View style={styles.tabItem}>
              <Text style={[styles.tabText, activeTab === 'follow' && styles.tabTextActive]}>关注</Text>
              {!!token && followUnread > 0 && (
                <View style={styles.tabBadge}>
                  <Text style={styles.tabBadgeText}>{followUnread > 99 ? '99+' : followUnread}</Text>
                </View>
              )}
              {activeTab === 'follow' && <View style={styles.tabIndicator} />}
            </View>
          </TouchableOpacity>
        </View>
        <TouchableOpacity activeOpacity={0.7} style={styles.msgBtn} onPress={onPressSearch}>
          <Image source={require('@/assets/tab-icons/search-icon.png')} style={styles.msgIcon} resizeMode="contain" />
        </TouchableOpacity>
      </View>
      <View style={styles.divider} />
    </View>
  );

  const showSkeleton = fetching && list.length === 0;

  return (
    <SafeView backgroundColor="#fff" disableTop={false}>
      {renderHeader()}
      {showSkeleton ? (
        <View style={styles.skeletonWrap}>
          <WaterfallSkeleton />
        </View>
      ) : (
        <FlashList
          data={list}
          keyExtractor={(item: WaterfallItem) => item.id}
          masonry
          numColumns={2}
          renderItem={({ item }: { item: WaterfallItem }) => (
            <WaterfallCard
              item={item}
              cardWidth={cardWidth}
              imageWidthPx={cardWidth}
              imageHeightPx={item.imageHeight}
              onToggleLike={onToggleLike}
              onPress={(id) => { setDetailCache(id, item.raw); navigation.navigate('bbsDetail', { id, isFollowed: item.isFollowed }); }}
            />
          )}
          showsVerticalScrollIndicator={false}
          refreshing={fetching && list.length > 0}
          onRefresh={refresh}
          onEndReached={onEndReached}
          onEndReachedThreshold={0.3}
          ListEmptyComponent={!fetching ? <EmptyState variant="content" title="暂无内容" /> : null}
          ListFooterComponent={<ListFooter fetching={fetching} isLastPage={isLastPage} listLength={list.length} />}
          contentContainerStyle={[{
            backgroundColor: list.length > 0
              ? '#F5F5F5'
              : 'transparent'
          }, styles.listContent]}
        />
      )}
    </SafeView>
  );
}

const styles = StyleSheet.create({
  header: {
    backgroundColor: '#FFFFFF',
  },
  headerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: scaleSizeW(16),
    height: scaleSizeH(48),
  },
  tabRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(36),
  },
  tabItem: {
    alignItems: 'center',
  },
  tabText: {
    fontSize: setSpText(17),
    fontWeight: 'normal',
    color: '#6c6c6c',
    lineHeight: scaleSizeH(23),
  },
  tabTextActive: {
    fontWeight: '600',
    color: '#000000',
  },
  tabIndicator: {
    width: scaleSizeW(34),
    height: scaleSizeH(2),
    backgroundColor: '#2962D4',
    borderRadius: scaleSizeH(1),
    marginTop: scaleSizeH(2),
  },
  tabBadge: {
    position: 'absolute',
    right: -scaleSizeW(14),
    top: -scaleSizeH(3),
    height: scaleSizeH(14),
    paddingHorizontal: scaleSizeW(5),
    borderRadius: scaleSizeW(90),
    backgroundColor: '#EF4444',
    justifyContent: 'center',
    alignItems: 'center',
  },
  tabBadgeText: {
    fontSize: setSpText(10),
    fontWeight: '500',
    lineHeight: scaleSizeH(12),
    color: '#FFFFFF',
  },
  msgBtn: {
    width: scaleSizeW(20),
    height: scaleSizeW(20),
    justifyContent: 'center',
    alignItems: 'center',
  },
  msgIcon: {
    width: scaleSizeW(20),
    height: scaleSizeW(20),
    tintColor: '#000000',
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: '#e6e6e6',
  },
  skeletonWrap: {
    flex: 1,
    backgroundColor: '#F5F5F5',
    paddingTop: 5,
  },
  listContent: {
    // flexGrow 让内容不足一屏时背景仍铺满，避免露出页面底层（部分 Android 机型为黑色）
    flexGrow: 1,
    paddingHorizontal: scaleSizeW(5),
    paddingTop: scaleSizeH(5),
    paddingBottom: scaleSizeH(100),
  },
});
