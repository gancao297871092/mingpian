import React from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import AppImage from '@/components/AppImage';
import { UserIdentityBadges, badgeUserFromVo, type BadgeUser } from '@/components/badge/UserBadge';
import { scaleSizeH, scaleSizeW, setSpText } from '@/utils/screenUtils';
import { formatLikeCount } from '@/utils/format';
import { formatPushTime } from '@/pages/square/bbsDetail/detailTransform';
import { CardEyeIcon, CardLikeIcon } from '../myIcons';

/** 列表首屏加载占位 */
export function ListLoading() {
  return (
    <View style={tabStyles.loadingPad}>
      <ActivityIndicator color="#2962D4" />
    </View>
  );
}

/** 瀑布流草稿卡片的伪 id */
export const DRAFT_ITEM_ID = '__draft__';

export interface TabHandle {
  onRefresh: () => Promise<void>;
  onEndReached: () => Promise<void> | void;
  /** 未加载过时拉取第一页（tab 切换时主动调用） */
  ensureLoaded: () => void;
  /** 自滚动模式：调整列表滚动位置（企业官网切 tab 吸顶共享用），非自滚动模式可不实现 */
  scrollTo?: (y: number) => void;
}

export interface TabState<T = any> {
  list: T[];
  page: number;
  pages: number;
  loading: boolean;
  loaded: boolean;
}

export const initialTabState = <T,>(): TabState<T> => ({
  list: [],
  page: 0,
  pages: 1,
  loading: false,
  loaded: false,
});

export interface PostCardData {
  id: string;
  imageUrl: string;
  imageHeight: number;
  title: string;
  date: string;
  likeCount: number;
  /** 当前用户是否已点赞（广场同源：userIsZan） */
  isLiked?: boolean;
  /** 浏览数（我的-发布卡片底部展示，countBrowse） */
  browseCount?: number;
  /** 1已发布 3待审核 4未通过（沿用老项目 pageItem 语义；2草稿已改本地存储，不会出现） */
  status?: number;
  /** 作者头像/昵称（收藏、点赞 tab 展示他人动态时用，与广场卡片一致） */
  avatar?: string;
  userName?: string;
  /** @deprecated 全站身份标识改造：不再展示企业名文字 */
  companyName?: string;
  /** 昵称后身份标识（V标+企业Logo） */
  badgeUser?: BadgeUser;
  raw?: any;
}

export interface CommentCardData {
  id: string;
  bbsId: number;
  avatar: string;
  name: string;
  /** @deprecated 全站身份标识改造：不再展示企业名文字 */
  company?: string;
  /** 昵称后身份标识（V标+企业Logo） */
  badgeUser?: BadgeUser;
  content: string;
  time: string;
  bbsTitle: string;
}

/** figma 88：我点赞的评论 */
export interface LikedCommentData {
  id: string;
  bbsId: number;
  avatar: string;
  name: string;
  commenterUsername?: string;
  /** 评论者 userId（点头像/昵称跳他人主页） */
  commenterUserId?: number;
  /** 二级评论的一级父评论 id（跳详情高亮定位用）；一级评论为空 */
  parentId?: string;
  content: string;
  bbsTitle: string;
  likeCount: number;
  /** 评论状态：1正常 0已删除 */
  commentStatus?: number;
  /** 动态状态：1正常可见 0已删除或不可见（不可点击跳转） */
  bbsStatus?: number;
}

export function mapLikedComment(c: any): LikedCommentData {
  return {
    id: String(c?.commentId ?? Math.random()),
    bbsId: Number(c?.bbsId ?? 0),
    avatar: c?.commenterAvatar || '',
    name: c?.commenterNickname || '',
    commenterUsername: c?.commenterUsername,
    commenterUserId: c?.commenterUserId != null ? Number(c.commenterUserId) : undefined,
    parentId: c?.parentId ? String(c.parentId) : undefined,
    content: c?.content || (c?.commentStatus === 0 ? '该评论已删除' : ''),
    bbsTitle: c?.bbsTitle || '',
    likeCount: Number(c?.likeCount ?? 0),
    commentStatus: c?.commentStatus,
    bbsStatus: c?.bbsStatus,
  };
}

function ossVideoSnapshot(videoUrl: string): string {
  if (!videoUrl) return '';
  return `${videoUrl}?x-oss-process=video/snapshot,t_0,f_jpg,w_388,h_640,m_fast`;
}

export function mapPost(bbs: any): PostCardData {
  const media = bbs.mediaLinkList?.[0]?.media;
  const isVideo = media?.fileType === 'video';
  const imageUrl = isVideo
    ? bbs.posterUrl || bbs.coverUrl || ossVideoSnapshot(media?.mdUrl || '')
    : media?.mdUrl || bbs.posterUrl || bbs.coverUrl || '';
  const w = media?.width ? parseInt(media.width, 10) : 194;
  const h = media?.height ? parseInt(media.height, 10) : 237;
  const imageHeight = Math.min(Math.round((194 * h) / w), 320);
  return {
    id: String(bbs.id),
    imageUrl,
    imageHeight,
    title: bbs.title || (bbs.content || '').replace(/<[^>]*>/g, '').slice(0, 50),
    date: formatPushTime(bbs.pushTime || bbs.createTime).slice(0, 5),
    likeCount: bbs.countLike || 0,
    browseCount: bbs.countBrowse || 0,
    isLiked: bbs.userIsZan === 1,
    status: bbs.status,
    avatar: bbs.userInfoVo?.avatar || '',
    userName: bbs.userInfoVo?.nickname || bbs.userInfoVo?.username || '',
    badgeUser: badgeUserFromVo(bbs.userInfoVo),
    raw: bbs,
  };
}

export function mapComment(c: any): CommentCardData {
  const info = c.userInfoVo ?? {};
  return {
    id: String(c.id),
    bbsId: c.bbsId,
    avatar: info.avatar || '',
    name: info.nickname || info.username || '',
    badgeUser: badgeUserFromVo(info),
    content: c.content || '',
    time: formatPushTime(c.createTime),
    bbsTitle: c.bbsTitle || '',
  };
}

/** 状态角标：3待审核 4未通过（红底），展示在卡片图片左下角；草稿为本地伪 item，不走 status */
function StatusBadge({ status }: { status?: number }) {
  if (status !== 3 && status !== 4) return null;
  const label = status === 3 ? '待审核' : '未通过';
  return (
    <View style={[tabStyles.statusBadge, status === 4 && tabStyles.statusBadgeDanger]}>
      <Text style={tabStyles.statusBadgeText}>{label}</Text>
    </View>
  );
}

const DEFAULT_AVATAR = require('@/assets/ming/default-avatar.png');

export function PostCard({ item, onPress, onToggleLike, showAuthor }: { item: PostCardData; onPress: () => void; onToggleLike?: () => void; showAuthor?: boolean }) {
  const likeBtn = (
    <TouchableOpacity activeOpacity={0.7} style={[tabStyles.postLike, showAuthor && tabStyles.authorLikeBtn]} hitSlop={8} onPress={onToggleLike}>
      <CardLikeIcon color={item.isLiked ? '#FE2B55' : showAuthor ? '#9E9E9E' : '#666666'} />
      <Text style={[tabStyles.postDate, showAuthor && tabStyles.authorLikeText, item.isLiked && tabStyles.postDateLiked]}>{formatLikeCount(item.likeCount)}</Text>
    </TouchableOpacity>
  );
  return (
    <TouchableOpacity activeOpacity={0.9} style={tabStyles.postCard} onPress={onPress}>
      {!!item.imageUrl && (
        <View>
          <AppImage
            source={{ uri: item.imageUrl }}
            style={[tabStyles.postImage, { height: scaleSizeH(item.imageHeight) }]}
            contentFit="cover"
            transition={200}
            cachePolicy="memory-disk"
            recyclingKey={item.imageUrl}
          />
          <StatusBadge status={item.status} />
        </View>
      )}
      <View style={[tabStyles.postBody, showAuthor && tabStyles.authorPostBody]}>
        <Text style={[tabStyles.postTitle, showAuthor && tabStyles.authorTitle]} numberOfLines={2}>
          {item.title}
        </Text>
        {showAuthor ? (
          // 他人动态（收藏/点赞）：与广场卡片一致的作者行
          <View style={tabStyles.authorMeta}>
            <AppImage
              source={item.avatar ? { uri: item.avatar } : DEFAULT_AVATAR}
              style={tabStyles.authorAvatar}
              contentFit="cover"
              transition={150}
              cachePolicy="memory-disk"
              recyclingKey={item.avatar}
            />
            <View style={tabStyles.authorText}>
              {/* 去企业名文字行：昵称后挂 身份V标+企业Logo（空间不足昵称收缩） */}
              <View style={tabStyles.authorNameRow}>
                <Text style={tabStyles.authorName} numberOfLines={1}>{item.userName}</Text>
                <UserIdentityBadges user={item.badgeUser} />
              </View>
            </View>
            {likeBtn}
          </View>
        ) : (
          // 我的-发布：日期 + 点赞数 + 浏览数（figma 4439:8468 卡片底部，两组计数 gap 10）
          <View style={tabStyles.postMeta}>
            <Text style={tabStyles.postDate}>{item.date}</Text>
            <View style={tabStyles.postMetaCounts}>
              {likeBtn}
              <View style={tabStyles.postLike}>
                <CardEyeIcon />
                <Text style={tabStyles.postDate}>{formatLikeCount(item.browseCount ?? 0)}</Text>
              </View>
            </View>
          </View>
        )}
      </View>
    </TouchableOpacity>
  );
}

export function CommentCard({ item, onPress }: { item: CommentCardData; onPress: () => void }) {
  return (
    <TouchableOpacity activeOpacity={0.8} style={tabStyles.commentCard} onPress={onPress}>
      <View style={tabStyles.commentHead}>
        <AppImage source={{ uri: item.avatar }} style={tabStyles.commentAvatar} contentFit="cover" transition={150} />
        <View style={tabStyles.commentHeadText}>
          {/* 去企业名文字行：昵称后挂 身份V标+企业Logo */}
          <View style={tabStyles.commentNameRow}>
            <Text style={tabStyles.commentName} numberOfLines={1}>{item.name}</Text>
            <UserIdentityBadges user={item.badgeUser} />
          </View>
        </View>
        <Text style={tabStyles.commentTime}>{item.time}</Text>
      </View>
      <Text style={tabStyles.commentContent} numberOfLines={2}>{item.content}</Text>
      {!!item.bbsTitle && (
        <View style={tabStyles.commentOrigin}>
          <Text style={tabStyles.commentOriginText} numberOfLines={1}>{item.bbsTitle}</Text>
        </View>
      )}
    </TouchableOpacity>
  );
}

/** figma 88：点赞-评论子列表行（自带底部缩进分割线）
 *  头像/昵称 → 他人主页；点赞行 → 取消点赞；其余区域 → 原动态（高亮定位该评论） */
export function LikedCommentCard({
  item,
  onPress,
  onPressUser,
  onUnlike,
}: {
  item: LikedCommentData;
  onPress: () => void;
  onPressUser?: () => void;
  onUnlike?: () => void;
}) {
  return (
    <TouchableOpacity activeOpacity={0.8} onPress={onPress}>
      <View style={tabStyles.likedCommentRow}>
        <TouchableOpacity activeOpacity={0.7} disabled={!onPressUser} onPress={onPressUser}>
          {item.avatar ? (
            <AppImage source={{ uri: item.avatar }} style={tabStyles.likedCommentAvatar} contentFit="cover" transition={150} />
          ) : (
            <View style={[tabStyles.likedCommentAvatar, tabStyles.likedCommentAvatarPlaceholder]} />
          )}
        </TouchableOpacity>
        <View style={tabStyles.likedCommentBody}>
          <TouchableOpacity activeOpacity={0.7} disabled={!onPressUser} onPress={onPressUser} hitSlop={4}>
            <Text style={tabStyles.likedCommentName} numberOfLines={1}>{item.name || item.commenterUsername}</Text>
          </TouchableOpacity>
          <Text style={tabStyles.likedCommentContent} numberOfLines={2}>{item.content}</Text>
          {!!item.bbsTitle && (
            <Text style={tabStyles.likedCommentOrigin} numberOfLines={1}>来自动态·{item.bbsTitle}</Text>
          )}
          <TouchableOpacity
            activeOpacity={0.7}
            style={tabStyles.likedCommentLike}
            disabled={!onUnlike}
            onPress={onUnlike}
            hitSlop={8}
          >
            <CardLikeIcon color={item.bbsStatus === 1 ? '#FE2955' : '#666666'} />
            <Text style={tabStyles.likedCommentLikeText}>{item.likeCount}</Text>
          </TouchableOpacity>
        </View>
      </View>
      <View style={tabStyles.likedCommentDivider} />
    </TouchableOpacity>
  );
}

export const CARD_W = scaleSizeW(194);

export const tabStyles = StyleSheet.create({
  loadingPad: {
    height: scaleSizeH(200),
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyBox: {
    marginTop: scaleSizeH(60),
  },
  masonryContent: {
    paddingHorizontal: scaleSizeW(5),
    paddingTop: scaleSizeH(5),
  },
  /** 「我的-发布」私密动态入口行（ListHeaderComponent，随列表滚动；figma 3531:6874：白卡 392×50 圆角10） */
  privateEntry: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(5),
    backgroundColor: '#FFFFFF',
    borderRadius: scaleSizeW(10),
    height: scaleSizeH(50),
    paddingHorizontal: scaleSizeW(11),
    marginTop: scaleSizeH(11),
    marginBottom: scaleSizeH(10),
  },
  privateEntryText: {
    flex: 1,
    fontSize: setSpText(14),
    color: '#6C6C6C',
  },
  /** 数量胶囊：灰底 #F6F7FB 圆角 90（figma 3531:7090） */
  privateEntryCount: {
    fontSize: setSpText(14),
    color: '#6C6C6C',
    backgroundColor: '#F6F7FB',
    borderRadius: 90,
    paddingHorizontal: scaleSizeW(10),
    paddingVertical: scaleSizeH(2),
    overflow: 'hidden',
  },
  postCard: {
    width: CARD_W,
    borderRadius: scaleSizeW(4),
    overflow: 'hidden',
    backgroundColor: '#FFFFFF',
    marginBottom: scaleSizeH(4),
  },
  postImage: {
    width: CARD_W,
  },
  statusBadge: {
    position: 'absolute',
    left: scaleSizeW(10),
    bottom: scaleSizeH(10),
    height: scaleSizeH(20),
    borderRadius: scaleSizeW(7.5),
    paddingHorizontal: scaleSizeW(9.5),
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusBadgeDanger: {
    backgroundColor: '#EE5757',
  },
  statusBadgeText: {
    fontSize: setSpText(10),
    fontWeight: '700',
    color: '#FFFFFF',
  },
  postBody: {
    paddingHorizontal: scaleSizeW(10),
    paddingVertical: scaleSizeH(10),
  },
  postTitle: {
    fontSize: setSpText(15),
    fontWeight: '500',
    color: '#333333',
    lineHeight: scaleSizeH(21),
    minHeight: scaleSizeH(42),
  },
  postMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: scaleSizeH(8),
  },
  /** 我的-发布卡片右下：点赞 + 浏览两计数（figma 4439:8569，gap 10） */
  postMetaCounts: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(10),
  },
  postDate: {
    fontSize: setSpText(12),
    color: '#616161',
  },
  // 同类型卡片（作者行形态）与广场 WaterfallCard 参数统一：头像19、昵称#616161、点赞icon #9E9E9E、视觉留白10/10/10
  authorPostBody: {
    paddingHorizontal: scaleSizeW(11),
    paddingTop: scaleSizeH(6),
    paddingBottom: scaleSizeH(10),
  },
  authorTitle: {
    // 作者行分支按标题实际行数自适应，不强制保留2行空白；去安卓默认字体上下留白保证视觉间距一致
    minHeight: 0,
    includeFontPadding: false,
  },
  authorLikeText: {
    lineHeight: scaleSizeH(17),
  },
  authorLikeBtn: {
    marginLeft: scaleSizeW(8),
  },
  authorMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    // 与 WaterfallCard 一致：marginTop 19px(6.333dp) + 标题行盒下沿留白 11px = 视觉 30px(10pt)，避开 scaleSizeH 取整
    marginTop: scaleSizeW(19) / 3,
  },
  authorAvatar: {
    width: scaleSizeW(19),
    height: scaleSizeW(19),
    borderRadius: scaleSizeW(9.5),
    backgroundColor: '#F5F5F5',
    borderWidth: 0.5,
    borderColor: '#F5F5F5',
  },
  authorText: {
    flex: 1,
    minWidth: 0,
    marginLeft: scaleSizeW(5),
    justifyContent: 'center',
  },
  authorNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  authorName: {
    fontSize: setSpText(12),
    color: '#616161',
    lineHeight: scaleSizeH(17),
    flexShrink: 1,
  },
  postDateLiked: {
    color: '#FE2B55',
  },
  postLike: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(2),
  },
  draftCard: {
    width: CARD_W,
    height: scaleSizeH(146),
    borderRadius: scaleSizeW(4),
    overflow: 'hidden',
    backgroundColor: '#E8EFFF',
    marginBottom: scaleSizeH(4),
    justifyContent: 'flex-start',
    alignItems: 'flex-start',
    padding: scaleSizeW(10),
  },
  draftCover: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  draftBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(5),
    backgroundColor: 'rgba(255,255,255,0.8)',
    borderWidth: 1,
    borderColor: '#FFFFFF',
    borderRadius: scaleSizeW(6),
    paddingHorizontal: scaleSizeW(8),
    paddingVertical: scaleSizeH(4),
  },
  draftBadgeText: {
    fontSize: setSpText(12),
    fontWeight: '500',
    color: '#000000',
  },
  commentList: {
    paddingHorizontal: scaleSizeW(16),
    paddingTop: scaleSizeH(10),
    gap: scaleSizeH(10),
  },
  commentCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: scaleSizeW(10),
    padding: scaleSizeW(12),
    marginBottom: scaleSizeH(10),
  },
  commentHead: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  commentAvatar: {
    width: scaleSizeW(34),
    height: scaleSizeW(34),
    borderRadius: scaleSizeW(17),
    backgroundColor: '#F5F5F5',
  },
  commentHeadText: {
    flex: 1,
    marginLeft: scaleSizeW(8),
  },
  commentNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  commentName: {
    fontSize: setSpText(14),
    fontWeight: '500',
    color: '#000000',
    flexShrink: 1,
  },
  commentTime: {
    fontSize: setSpText(12),
    color: '#999999',
  },
  commentContent: {
    fontSize: setSpText(14),
    color: '#333333',
    lineHeight: scaleSizeH(20),
    marginTop: scaleSizeH(8),
  },
  commentOrigin: {
    backgroundColor: '#F6F7FB',
    borderRadius: scaleSizeW(6),
    paddingHorizontal: scaleSizeW(8),
    paddingVertical: scaleSizeH(6),
    marginTop: scaleSizeH(8),
  },
  commentOriginText: {
    fontSize: setSpText(12),
    color: '#6C6C6C',
  },
  likedCommentRow: {
    flexDirection: 'row',
    paddingHorizontal: scaleSizeW(16),
    paddingVertical: scaleSizeH(13),
  },
  likedCommentAvatar: {
    width: scaleSizeW(37),
    height: scaleSizeW(37),
    borderRadius: scaleSizeW(18.5),
    borderWidth: 1,
    borderColor: '#D9D9D9',
  },
  likedCommentAvatarPlaceholder: {
    backgroundColor: '#F5F5F5',
  },
  likedCommentBody: {
    flex: 1,
    marginLeft: scaleSizeW(14),
  },
  likedCommentName: {
    fontSize: setSpText(13),
    color: '#000000',
    lineHeight: scaleSizeH(17),
  },
  likedCommentContent: {
    fontSize: setSpText(14),
    color: '#000000',
    lineHeight: scaleSizeH(20),
    marginTop: scaleSizeH(5),
  },
  likedCommentOrigin: {
    fontSize: setSpText(12),
    color: '#999999',
    marginTop: scaleSizeH(8),
  },
  likedCommentLike: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(2),
    marginTop: scaleSizeH(8),
  },
  likedCommentLikeText: {
    fontSize: setSpText(12),
    fontWeight: '500',
    lineHeight: scaleSizeH(12),
    color: '#616161',
  },
  likedCommentDivider: {
    height: 1,
    backgroundColor: '#EBEBEB',
    marginLeft: scaleSizeW(67),
  },
});
