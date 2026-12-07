import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import AppImage from '@/components/AppImage';
import Toast from 'react-native-toast-message';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { BottomSheetModal } from '@gorhom/bottom-sheet';
import SafeView from '@/components/SafeView';
import EmptyState from '@/components/EmptyState';
import CommentInputSheet from '@/pages/square/bbsDetail/CommentInputSheet';
import { useMessageUnreadStore } from '@/store/message';
import { API } from '@/api';
import { ensureInteractVerified } from '@/utils/interactGuard';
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
 * bbsCover/isRead 为后端改造项（wanq-app MESSAGE-CENTER-CHANGES.md 3.5），未上线时降级。
 */
export default function CommentReplyList() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const myId = useUserStore(s => s.userInfo?.wqUser?.id);

  const [list, setList] = useState<any[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [pageNum, setPageNum] = useState(1);
  const [pages, setPages] = useState(1);
  /** 本地点赞状态覆盖（commentId → {liked, count}） */
  const [likeOverride, setLikeOverride] = useState<Record<string, { liked: boolean; count: number }>>({});
  /** 行内回复弹层：目标评论（与动态详情页 CommentInputSheet 同款交互） */
  const replySheetRef = useRef<BottomSheetModal>(null);
  const [replyTarget, setReplyTarget] = useState<{ name: string; bbsId: number; parentId: number; replyToUserId: number } | null>(null);
  const openingReplyRef = useRef(false);
  /** 下拉刷新中 */
  const [refreshing, setRefreshing] = useState(false);

  const fetchList = useCallback(async (pn: number, append: boolean) => {
    try {
      const res = await API.interaction.commentList({ pageNum: pn, pageSize: 20 });
      const records = res.data?.list ?? [];
      setList(prev => (append ? [...prev, ...records] : records));
      setPageNum(res.data?.pageNum ?? pn);
      setPages(res.data?.pages ?? 1);
    } catch {
      // 拦截器已提示
    } finally {
      setLoaded(true);
    }
  }, []);

  /** 整组已读：后端把本组通知置已读 + 同步底部 tab 红点（退出页面/下拉刷新时调用） */
  const markGroupRead = useCallback(async () => {
    try {
      await API.message.interactionRead({ group: 'comment' });
      useMessageUnreadStore.getState().fetchUnread();
    } catch {
      // 静默
    }
  }, []);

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
    const current = likeOverride[key] ?? { liked: false, count: item.likeCount ?? 0 };
    const nextLiked = !current.liked;
    // 乐观更新
    setLikeOverride(prev => ({
      ...prev,
      [key]: { liked: nextLiked, count: Math.max(0, current.count + (nextLiked ? 1 : -1)) },
    }));
    try {
      await API.bbsComment.like({ commentId: item.id, status: nextLiked ? 1 : 0 });
    } catch {
      setLikeOverride(prev => ({ ...prev, [key]: current }));
    }
  }, [likeOverride]);

  /** 点击消息：本地清除该条小红点并跳转动态详情（figma 38 批注 2「本次浏览」） */
  const goBbs = useCallback(
    (item: any) => {
      if (item.bbsId == null) return;
      setList(prev => prev.map(it => (String(it.id) === String(item.id) && it.isRead === 0 ? { ...it, isRead: 1 } : it)));
      navigation.navigate('bbsDetail', { id: String(item.bbsId) });
    },
    [navigation],
  );

  /** 行内回复：弹出输入框（与动态详情页同款 CommentInputSheet） */
  const openReply = useCallback(async (item: any, name: string) => {
    if (item.bbsId == null || openingReplyRef.current) return;
    openingReplyRef.current = true;
    try {
      // 与动态详情页一致：先过合规守卫（未实名/未绑手机走绑定流程），取消则不打开
      if (!(await ensureInteractVerified())) return;
      setReplyTarget({
        name,
        bbsId: Number(item.bbsId),
        // 该消息本身是二级回复时挂到它所属一级评论下，否则它即一级评论
        parentId: Number(item.parentId || item.id),
        replyToUserId: Number(item.userId ?? item.userInfoVo?.userId ?? 0),
      });
      replySheetRef.current?.present();
    } finally {
      openingReplyRef.current = false;
    }
  }, []);

  const onSendReply = useCallback(
    (text: string) => {
      const target = replyTarget;
      if (!target) return;
      ensureInteractVerified()
        .then(ok => (ok
          ? API.bbsComment.add({
            bbsId: target.bbsId,
            parentId: target.parentId,
            replyToUserId: target.replyToUserId,
            content: text,
          })
          : Promise.reject(new Error('bind cancelled'))))
        .then(res => {
          if (String(res.code) !== '200') return;
          Toast.show({ type: 'success', text1: '回复成功' });
        })
        .catch(() => { });
    },
    [replyTarget],
  );

  const renderItem = useCallback(
    ({ item, index }: { item: any; index: number }) => {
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
            <MsgAvatar uri={item.userInfoVo?.avatar} name={name} showDot={item.isRead === 0} />
            <View style={styles.itemBody}>
              <Text style={styles.name} numberOfLines={1}>
                {name}
              </Text>
              <Text style={styles.content} numberOfLines={2}>
                <Text style={styles.contentPrefix}>{isReply ? '回复: ' : '评论了你: '}</Text>
                {item.content || ''}
              </Text>
              <View style={styles.actionRow}>
                <Text style={styles.time}>{formatListTime(item.createTime)}</Text>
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
              </View>
            </View>
            {item.bbsCover ? (
              <AppImage
                source={{ uri: item.bbsCover }}
                recyclingKey={item.bbsCover}
                style={styles.bbsCover}
                contentFit="cover"
                transition={150}
              />
            ) : (
              <View style={[styles.bbsCover, styles.bbsCoverEmpty]} />
            )}
          </TouchableOpacity>
          {index < list.length - 1 ? <View style={styles.divider} /> : null}
        </View>
      );
    },
    [myId, likeOverride, list.length, goBbs, openReply, onToggleLike],
  );

  return (
    <SafeView backgroundColor="#FFFFFF">
      <FlatList
        data={list}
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
            <EmptyState variant="comment" title="暂无评论与回复" style={styles.emptyBox} />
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
      />
    </SafeView>
  );
}

const styles = StyleSheet.create({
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
  name: {
    fontSize: setSpText(15),
    color: TEXT_MAIN,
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
    color: TEXT_SUB,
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
  bbsCoverEmpty: {},
  divider: {
    height: 1,
    backgroundColor: DIVIDER,
    marginLeft: scaleSizeW(77),
    marginRight: scaleSizeW(16),
    marginVertical: scaleSizeH(20),
  },
});
