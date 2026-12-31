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
import { useIsFocused, useNavigation } from '@react-navigation/native';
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
import { ossVideoSnapshot, OSS_ORIGIN, toOssOrigin } from '@/utils/videoUrl';
import { FEED_PAGE_SIZE, feedOwner, getPersonalizedFeedEnabled, readSquareFeed, saveSquareFeed } from '@/utils/squareFeedCache';
import type { PageList } from '@/utils/request';
import type { RootStackParamList } from '@/route/map';

interface FetchParams {
  pageNum: number;
  pageSize: number;
  tab?: string;
  personalized?: number;
}

function transformBbsToItem(bbs: any, cardWidth: number): WaterfallItem {
  const media = bbs.mediaLinkList?.[0]?.media;
  const isVideo = media?.fileType === 'video';
  const useLongCover = isLongFormBbs(bbs) && !!bbs.coverUrl;
  const imageUrl = useLongCover
    ? bbs.coverUrl
    : isVideo
      ? (bbs.posterUrl || bbs.coverUrl || ossVideoSnapshot(media?.mdUrl, 0, 388, 640))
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

// static CDN 忽略查询参数，缩略图直连 OSS。视频截帧、签名 URL 和外站图片原样使用。
function coverThumbnail(url: string) {
  const origin = toOssOrigin(url);
  if (!origin.startsWith(`${OSS_ORIGIN}/`) || !/^[^?#]+\.(jpe?g|png|webp)$/i.test(origin)) return undefined;
  return `${origin}?x-oss-process=image/resize,w_600/format,webp/quality,q_80`;
}

export default function Home() {
  const owner = useUserStore(feedOwner);
  return <SquareHome key={owner} owner={owner} />;
}

function SquareHome({ owner }: { owner: string | null }) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const token = useUserStore(s => s.token);
  const [activeTab, setActiveTab] = useState<HomeTab>('recommend');
  const [followUnread, setFollowUnread] = useState(0);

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

  return (
    <SafeView backgroundColor="#fff" disableTop={false}>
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
                {activeTab === 'follow' && <View style={styles.tabIndicator} />}
                {!!token && followUnread > 0 && (
                  <View style={styles.tabBadge}>
                    <Text style={styles.tabBadgeText}>{followUnread > 99 ? '99+' : followUnread}</Text>
                  </View>
                )}
              </View>
            </TouchableOpacity>
          </View>
          <TouchableOpacity activeOpacity={0.7} style={styles.msgBtn} onPress={onPressSearch}>
            <Image source={require('@/assets/tab-icons/search-icon.png')} style={styles.msgIcon} resizeMode="contain" />
          </TouchableOpacity>
        </View>
        <View style={styles.divider} />
      </View>
      <Feed key={activeTab} tab={activeTab} owner={owner} setFollowUnread={setFollowUnread} />
    </SafeView>
  );
}

function Feed({ tab, owner, setFollowUnread }: {
  tab: HomeTab;
  owner: string | null;
  setFollowUnread: (count: number) => void;
}) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const token = useUserStore(s => s.token);
  const { width } = useWindowDimensions();
  const cardWidth = (width - scaleSizeW(10)) / 2 - scaleSizeW(4);
  const isFocused = useIsFocused();
  const [personalizedEnabled, setPersonalizedEnabled] = useState(getPersonalizedFeedEnabled);
  // 从「隐私与权限」切换个性化推荐开关返回本页时重新读取并触发刷新
  useEffect(() => {
    if (isFocused) setPersonalizedEnabled(getPersonalizedFeedEnabled());
  }, [isFocused]);
  const params = useMemo(
    () => ({ tab, personalized: tab === 'recommend' && personalizedEnabled ? 1 : 0 }),
    [tab, personalizedEnabled],
  );
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const fetchFailedRef = useRef(false);
  const fetchWaterfallList = useCallback(async (p: FetchParams): Promise<PageList<WaterfallItem>> => {
    const before = useBbsInteractionStore.getState();
    try {
      const res = await API.square.feed(p);
      const { data } = res;
      const { deletedMap, likeMap } = useBbsInteractionStore.getState();
      const items = data.list.filter(bbs => !deletedMap[bbs.id]).map(bbs => {
        const item = transformBbsToItem(bbs, cardWidth);
        // 后台请求期间用户可能已经给缓存中的卡片点赞。
        const like = likeMap[item.id];
        return like && like !== before.likeMap[item.id] ? { ...item, ...like } : item;
      });
      fetchFailedRef.current = false;
      if (mounted.current && token === useUserStore.getState().token) {
        if (typeof data.followUnreadCount === 'number') setFollowUnread(Math.max(0, data.followUnreadCount));
        if (p.pageNum === 1 && tab === 'recommend' && personalizedEnabled) saveSquareFeed(owner, cardWidth, items);
      }
      return { ...res, data: { ...data, list: items } };
    } catch (err) {
      fetchFailedRef.current = true;
      throw err;
    }
  }, [cardWidth, owner, personalizedEnabled, setFollowUnread, tab, token]);

  const {
    list,
    setList,
    fetching,
    refreshing,
    refresh,
    loadMore,
    isLastPage,
    pageNum,
  } = usePageList<WaterfallItem, FetchParams>(
    fetchWaterfallList, params, FEED_PAGE_SIZE, true,
    () => (tab === 'recommend' && personalizedEnabled ? readSquareFeed(owner, cardWidth) : []),
  );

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

  // 网络授权结束或离线重回前台时，缓存仍可见也要补拉未成功的第一页。
  useEffect(() => {
    if (pageNum > 0 || fetching) return;
    const sub = AppState.addEventListener('change', nextState => {
      if (nextState === 'active') refresh();
    });
    return () => sub.remove();
  }, [fetching, pageNum, refresh]);

  // 详情页删除动态后，推荐/关注流同步移除
  useEffect(() => {
    if (!Object.keys(deletedMap).length) return;
    setList(prev => prev.filter(item => !deletedMap[item.id]));
  }, [deletedMap, setList]);

  useEffect(() => {
    if (!Object.keys(likeMap).length && !Object.keys(favMap).length) return;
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
        if (token !== useUserStore.getState().token) return;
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
    if (!fetching && pageNum > 0 && !isLastPage) {
      loadMore();
    }
  }, [fetching, pageNum, isLastPage, loadMore]);

  if (!list.length && (fetching || (!pageNum && !fetchFailedRef.current))) {
    return <View style={styles.skeletonWrap}><WaterfallSkeleton /></View>;
  }

  return (
    <FlashList
      data={list}
      keyExtractor={item => item.id}
      masonry
      numColumns={2}
      renderItem={({ item, index }) => (
        <WaterfallCard
          item={item}
          thumbnailUrl={coverThumbnail(item.imageUrl)}
          prioritizeCover={index < 4}
          cardWidth={cardWidth}
          imageWidthPx={cardWidth}
          imageHeightPx={item.imageHeight}
          onToggleLike={onToggleLike}
          onPress={id => {
            if (item.raw) setDetailCache(id, item.raw);
            navigation.navigate('bbsDetail', { id, isFollowed: item.isFollowed });
          }}
        />
      )}
      showsVerticalScrollIndicator={false}
      refreshing={refreshing}
      onRefresh={refresh}
      onEndReached={onEndReached}
      onEndReachedThreshold={0.3}
      ListEmptyComponent={<EmptyState variant="content" title="暂无内容" />}
      ListFooterComponent={<ListFooter fetching={fetching && !refreshing} isLastPage={isLastPage} listLength={list.length} />}
      contentContainerStyle={[styles.listContent, list.length ? styles.listBackground : null]}
    />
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
  listBackground: {
    backgroundColor: '#F5F5F5',
  },
  listContent: {
    // flexGrow 让内容不足一屏时背景仍铺满，避免露出页面底层（部分 Android 机型为黑色）
    flexGrow: 1,
    paddingHorizontal: scaleSizeW(5),
    paddingTop: scaleSizeH(5),
    paddingBottom: scaleSizeH(100),
  },
});
