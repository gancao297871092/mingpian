import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import AppImage from '@/components/AppImage';
import { UserIdentityBadges, badgeUserFromVo } from '@/components/badge/UserBadge';
import Toast from 'react-native-toast-message';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import Svg, { Path, SvgXml } from 'react-native-svg';
import { deletedImageSvg, invisibleIconSvg } from '@/assets/message/invisibleIcons';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import SafeView from '@/components/SafeView';
import EmptyState from '@/components/EmptyState';
import CommentInputSheet, { type CommentInputSheetHandle } from '@/pages/square/bbsDetail/CommentInputSheet';
import { useMessageUnreadStore } from '@/store/message';
import { API } from '@/api';
import { ensureInteractVerified, isInteractVerified } from '@/utils/interactGuard';
import { useUserStore } from '@/store/user';
import { scaleSizeH, scaleSizeW, setSpText } from '@/utils/screenUtils';
import type { RootStackParamList } from '@/route/map';
import {
  BORDER,
  DIVIDER,
  MsgAvatar,
  PRIMARY,
  TEXT_DESC,
  TEXT_MAIN,
  TEXT_SUB,
  formatListTime,
} from './common';

/**
 * 38.评论与回复（互动消息详情）
 * 数据：GET /v1/interaction/comment/list（我的动态下他人评论，含楼中楼）；
 * invisible 路由参数切换不可见消息，仅正常页退出/刷新时整组已读。
 */
export default function CommentReplyList() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<RootStackParamList, 'interactionComment'>>();
  const invisible = route.params?.invisible === true;
  const myId = useUserStore(s => s.userInfo?.wqUser?.id);
  const [invisibleSummary, setInvisibleSummary] = useState({ count: 0, content: '', time: '' });
  const fetchingRef = useRef(false);

  const [list, setList] = useState<any[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [pageNum, setPageNum] = useState(1);
  const [pages, setPages] = useState(1);
  /** 本地点赞状态覆盖（commentId → {liked, count}） */
  const [likeOverride, setLikeOverride] = useState<Record<string, { liked: boolean; count: number }>>({});
  /** 行内回复弹层：目标评论（与动态详情页 CommentInputSheet 同款交互） */
  const replySheetRef = useRef<CommentInputSheetHandle>(null);
  const [replyTarget, setReplyTarget] = useState<{ name: string; bbsId: number; parentId: number; replyToUserId: number; replyToCommentId: number } | null>(null);
  const openingReplyRef = useRef(false);
  /** 下拉刷新中 */
  const [refreshing, setRefreshing] = useState(false);

  const fetchList = useCallback(async (pn: number, append: boolean) => {
    if (append && fetchingRef.current) return;
    fetchingRef.current = true;
    try {
      const res = await API.interaction.commentList({ pageNum: pn, pageSize: 20, invisible });
      const records = res.data?.list ?? [];
      setList(prev => (append ? [...prev, ...records] : records));
      if (!append) setLikeOverride({});
      setInvisibleSummary({
        count: res.data?.invisibleCount ?? 0,
        content: res.data?.invisibleLastContent ?? '',
        time: res.data?.invisibleLastTime ?? '',
      });
      setPageNum(res.data?.pageNum ?? pn);
      setPages(res.data?.pages ?? 1);
    } catch {
      // 拦截器已提示
    } finally {
      fetchingRef.current = false;
      setLoaded(true);
    }
  }, [invisible]);

  /** 整组已读：后端把本组通知置已读 + 同步底部 tab 红点（退出页面/下拉刷新时调用） */
  const markGroupRead = useCallback(async () => {
    if (invisible) return;
    try {
      await API.message.interactionRead({ group: 'comment' });
      useMessageUnreadStore.getState().fetchUnread();
    } catch {
      // 静默
    }
  }, [invisible]);

  // 红点规则（figma 38 批注 2）：进入时按 isRead 展示小红点，不在进入时整组已读；
  // 退出页面（返回消息首页卸载）时整组已读——再次进入仅对上次退出后新增的消息显示红点
  useEffect(() => {
    fetchList(1, false);
    return () => {
      markGroupRead();
    };
  }, [fetchList, markGroupRead]);

  /** 下拉刷新：先整组已读（清除刷新前所有消息的小红点），再拉最新；拉到的新消息显示红点 */
  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await markGroupRead();
    await fetchList(1, false);
    setRefreshing(false);
  }, [fetchList, markGroupRead]);

  /** 点赞/取消点赞该条评论（figma 38 行内「点赞」） */
  const onToggleLike = useCallback(async (item: any) => {
    const key = String(item.id);
    const current = likeOverride[key] ?? { liked: !!(item.isLike ?? item.userIsZan), count: item.likeCount ?? 0 };
    const nextLiked = !current.liked;
    // 乐观更新
    setLikeOverride(prev => ({
      ...prev,
      [key]: { liked: nextLiked, count: Math.max(0, current.count + (nextLiked ? 1 : -1)) },
    }));
    try {
      const res = await API.bbsComment.like({ commentId: item.id, status: nextLiked ? 1 : 0 });
      if (String(res.code) !== '200') throw new Error('Like failed');
    } catch {
      setLikeOverride(prev => ({ ...prev, [key]: current }));
      await fetchList(1, false);
    }
  }, [likeOverride, fetchList]);

  /** 点击消息：本地清除该条小红点并跳转动态详情（figma 38 批注 2「本次浏览」） */
  const goBbs = useCallback(
    (item: any) => {
      if (item.bbsId == null || item.bbsStatus === 0 || (invisible && item.bbsStatus !== 1)) return;
      setList(prev => prev.map(it => (String(it.id) === String(item.id) && it.isRead === 0 ? { ...it, isRead: 1 } : it)));
      navigation.navigate('bbsDetail', { id: String(item.bbsId) });
    },
    [navigation, invisible],
  );

  /** 行内回复：弹出输入框（与动态详情页同款 CommentInputSheet） */
  const openReply = useCallback(async (item: any, name: string) => {
    if (item.bbsId == null || openingReplyRef.current) return;
    const target = {
      name,
      bbsId: Number(item.bbsId),
      // 该消息本身是二级回复时挂到它所属一级评论下，否则它即一级评论
      parentId: Number(item.parentId || item.id),
      replyToUserId: Number(item.userId ?? item.userInfoVo?.userId ?? 0),
      replyToCommentId: Number(item.id),
    };
    if (isInteractVerified()) {
      setReplyTarget(target);
      replySheetRef.current?.present();
      return;
    }
    openingReplyRef.current = true;
    try {
      // 与动态详情页一致：先过合规守卫（未实名/未绑手机走绑定流程），取消则不打开
      if (!(await ensureInteractVerified())) return;
      setReplyTarget(target);
      replySheetRef.current?.present();
    } finally {
      openingReplyRef.current = false;
    }
  }, []);

  const onSendReply = useCallback(
    async (text: string) => {
      const target = replyTarget;
      if (!target) return;
      try {
        if (!(await ensureInteractVerified())) return;
        const res = await API.bbsComment.add({
          bbsId: target.bbsId,
          parentId: target.parentId,
          replyToUserId: target.replyToUserId,
          replyToCommentId: target.replyToCommentId,
          content: text,
        });
        if (String(res.code) !== '200') throw new Error('Reply failed');
        Toast.show({ type: 'success', text1: '回复成功' });
      } catch {
        setReplyTarget(null);
        replySheetRef.current?.dismiss();
        await fetchList(1, false);
      }
    },
    [replyTarget, fetchList],
  );

  // 聚合消息参与倒序时间线；尚未加载到其时间位置时，等待后续分页。
  const timeline = [...list];
  if (!invisible && invisibleSummary.count > 0) {
    const latestTime = new Date(invisibleSummary.time.replace(' ', 'T')).getTime();
    const insertionIndex = list.findIndex(item => new Date(String(item.createTime).replace(' ', 'T')).getTime() <= latestTime);
    if (insertionIndex >= 0 || pageNum >= pages || list.length === 0) {
      timeline.splice(insertionIndex >= 0 ? insertionIndex : list.length, 0, { id: 'invisible-summary', isInvisibleSummary: true });
    }
  }

  const renderItem = useCallback(
    ({ item }: { item: any }) => {
      if (item.isInvisibleSummary) {
        return (
          <TouchableOpacity activeOpacity={0.75} style={styles.invisibleEntry}
            onPress={() => navigation.push('interactionComment', { invisible: true })}>
            <SvgXml xml={invisibleIconSvg} width={scaleSizeW(48)} height={scaleSizeW(48)} />
            <View style={styles.itemBody}>
              <Text style={styles.name}>已收起不可见的评论</Text>
              <Text style={[styles.content, styles.contentPrefix]} numberOfLines={1}>{invisibleSummary.content}</Text>
              <Text style={[styles.time, styles.summaryTime]}>{formatListTime(invisibleSummary.time)}</Text>
            </View>
            <Svg width={scaleSizeW(16)} height={scaleSizeW(16)} viewBox="0 0 16 16" fill="none">
              <Path d="m6 3 5 5-5 5" stroke={TEXT_SUB} strokeWidth={1.5} />
            </Svg>
          </TouchableOpacity>
        );
      }
      const name = item.userInfoVo?.nickname || item.userInfoVo?.username || '访客';
      // 楼中楼且被回复对象是我 →「回复:」（回复我的一级评论时 replyToUserId 归空，靠 parentUserId 识别）；否则 →「评论了你:」
      const isReply = !!item.parentId &&
        ((item.replyToUserId != null && Number(item.replyToUserId) === Number(myId)) ||
          (item.parentUserId != null && Number(item.parentUserId) === Number(myId)));
      // 兜底读接口返回的已点赞状态（isLike/userIsZan 两种字段名都兼容），本地有覆盖时以覆盖为准
      const likeState = likeOverride[String(item.id)] ??
        { liked: !!(item.isLike ?? item.userIsZan), count: item.likeCount ?? 0 };
      return (
        <View>
          <TouchableOpacity activeOpacity={0.75} style={styles.itemRow} onPress={() => goBbs(item)}>
            <MsgAvatar uri={item.userInfoVo?.avatar} name={name} showDot={!invisible && item.isRead === 0} />
            <View style={styles.itemBody}>
              <View style={styles.nameRow}>
                <Text style={styles.name} numberOfLines={1}>
                  {name}
                </Text>
                <UserIdentityBadges user={badgeUserFromVo(item.userInfoVo)} />
              </View>
              {invisible ? (
                <View style={styles.unavailableContent}>
                  <Text style={styles.unavailablePrefix}>{isReply ? '回复: ' : '评论了你: '}</Text>
                  <View style={styles.unavailableBadge}>
                    <Text style={styles.unavailableText}>
                      {{ bbs_deleted: '此动态已删除', comment_deleted: '此评论已删除', parent_deleted: '原评论已删除' }[
                        item.unavailableReason as 'bbs_deleted' | 'comment_deleted' | 'parent_deleted'
                      ] ?? '此评论已删除'}
                    </Text>
                  </View>
                </View>
              ) : (
                <Text style={styles.content} numberOfLines={2}>
                  <Text style={styles.contentPrefix}>{isReply ? '回复: ' : '评论了你: '}</Text>
                  {item.content || ''}
                </Text>
              )}
              <View style={styles.actionRow}>
                <Text style={styles.time}>{formatListTime(item.createTime)}</Text>
                {!invisible && <>
                <TouchableOpacity
                  activeOpacity={0.7}
                  style={styles.actionBtn}
                  onPress={() => openReply(item, name)}
                >
                  <AppImage source={require('@/assets/message/icon_reply.png')} style={styles.actionIcon} />
                  <Text style={styles.actionText}>回复</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  activeOpacity={0.7}
                  style={styles.actionBtn}
                  onPress={() => onToggleLike(item)}
                >
                  <AppImage
                    source={require('@/assets/message/icon_thumb.png')}
                    style={[styles.actionIcon, likeState.liked && styles.actionIconLiked]}
                  />
                  <Text style={[styles.actionText, likeState.liked && styles.actionTextLiked]}>
                    {likeState.count > 0 ? likeState.count : '点赞'}
                  </Text>
                </TouchableOpacity>
                </>}
              </View>
            </View>
            {item.bbsCover && item.bbsStatus !== 0 && (!invisible || item.bbsStatus === 1) ? (
              <AppImage
                source={{ uri: item.bbsCover }}
                recyclingKey={item.bbsCover}
                style={styles.bbsCover}
                contentFit="cover"
                transition={150}
              />
            ) : (
              <SvgXml xml={deletedImageSvg} width={scaleSizeW(67)} height={scaleSizeH(90)} />
            )}
          </TouchableOpacity>

        </View>
      );
    },
    [myId, likeOverride, goBbs, openReply, onToggleLike, invisible, invisibleSummary, navigation],
  );

  return (
    <SafeView backgroundColor="#FFFFFF">
      <FlatList
        data={timeline}
        ItemSeparatorComponent={CommentDivider}
        keyExtractor={item => String(item.id)}
        renderItem={renderItem}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.listContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        onEndReachedThreshold={0.3}
        onEndReached={() => {
          if (loaded && pageNum < pages) fetchList(pageNum + 1, true);
        }}
        ListEmptyComponent={
          loaded ? (
            <EmptyState variant="comment" title={invisible ? '暂无不可见的评论' : '暂无评论与回复'} style={styles.emptyBox} />
          ) : (
            <ActivityIndicator style={styles.loading} color={PRIMARY} />
          )
        }
      />
      {/* 行内回复输入弹层（与动态详情页同款） */}
      <CommentInputSheet
        ref={replySheetRef}
        placeholder={replyTarget ? `回复 @${replyTarget.name}` : '留下你的看法'}
        onSend={onSendReply}
        onClose={() => setReplyTarget(null)}
      />
    </SafeView>
  );
}

function CommentDivider() {
  return <View style={styles.divider} />;
}

const styles = StyleSheet.create({
  unavailableContent: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    flexWrap: 'wrap',
    marginTop: scaleSizeH(6),
    minHeight: scaleSizeH(38),
  },
  unavailablePrefix: {
    fontSize: setSpText(14),
    lineHeight: setSpText(20),
    color: TEXT_DESC,
  },
  unavailableBadge: {
    backgroundColor: '#F6F7FB',
    borderRadius: scaleSizeW(4),
    paddingHorizontal: scaleSizeW(5),
  },
  unavailableText: {
    fontSize: setSpText(12),
    lineHeight: setSpText(20),
    color: TEXT_DESC,
  },
  invisibleEntry: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(13),
    marginHorizontal: scaleSizeW(16),
    minHeight: scaleSizeH(70),
  },
  summaryTime: {
    marginTop: scaleSizeH(8),
  },
  listContent: {
    paddingTop: scaleSizeH(24),
    paddingBottom: scaleSizeH(24),
    flexGrow: 1,
  },
  loading: {
    marginTop: scaleSizeH(60),
  },
  emptyBox: {
    flex: 1,
    justifyContent: 'flex-start',
    paddingTop: scaleSizeH(80),
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingLeft: scaleSizeW(16),
    paddingRight: scaleSizeW(16),
    gap: scaleSizeW(13),
  },
  itemBody: {
    flex: 1,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  name: {
    fontSize: setSpText(15),
    color: TEXT_MAIN,
    flexShrink: 1,
  },
  content: {
    marginTop: scaleSizeH(6),
    fontSize: setSpText(14),
    lineHeight: setSpText(20),
    color: TEXT_MAIN,
  },
  contentPrefix: {
    color: TEXT_DESC,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: scaleSizeH(8),
    gap: scaleSizeW(20),
  },
  time: {
    fontSize: setSpText(12),
    color: '#999999',
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(2),
  },
  actionIcon: {
    width: scaleSizeW(16),
    height: scaleSizeW(16),
  },
  actionIconLiked: {
    tintColor: '#FE2955',
  },
  actionText: {
    fontSize: setSpText(12),
    lineHeight: setSpText(14),
    fontWeight: '500',
    color: TEXT_DESC,
  },
  actionTextLiked: {
    color: '#FE2955',
  },
  bbsCover: {
    width: scaleSizeW(67),
    height: scaleSizeH(90),
    borderRadius: scaleSizeW(4),
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: BORDER,
    backgroundColor: '#F5F5F5',
  },
  divider: {
    height: 1,
    backgroundColor: DIVIDER,
    marginLeft: scaleSizeW(77),
    marginRight: scaleSizeW(16),
    marginVertical: scaleSizeH(20),
  },
});
