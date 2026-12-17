import { badgeUserFromVo, type BadgeUser } from '@/components/badge/UserBadge';

export interface DetailData {
  id: string;
  title: string;
  content: string;
  /** 发布类型：0图文、1视频、2长文；历史动态可能未记录 */
  draftType: number | null;
  tags: string[];
  timeText: string;
  location: string;
  /** 内容声明：0无需 1原创 2转载 3含AI（原型批注：详情页 IP 位置后显示对应文案） */
  declaration: number;
  /** 转载来源（declaration=2 时发布页必填） */
  source: string;
  visibility: number;
  isLifeTop: boolean;
  /** 评论权限：0所有人 1粉丝 2互关 3仅自己 */
  commentScope: number;
  images: string[];
  authorName: string;
  /** @deprecated 全站身份标识改造：顶栏不再展示企业名文字（保留字段供分享文案等复用） */
  authorCompany: string;
  /** 昵称后身份标识（V标+企业Logo） */
  authorBadge?: BadgeUser;
  /** 作者所属企业 ID（点击企业名称跳企业主页） */
  authorCpId: number;
  authorAvatar: string;
  authorId: number;
  likeCount: number;
  favCount: number;
  isLiked: boolean;
  isFaved: boolean;
  isFollowed: boolean;
  mediaWidth: number;
  mediaHeight: number;
  isVideo: boolean;
  posterUrl: string;
  videoUrl: string;
}

export function ossVideoSnapshot(videoUrl: string, t = 0): string {
  if (!videoUrl) return '';
  return `${videoUrl}?x-oss-process=video/snapshot,t_${t},f_jpg,w_750,h_1000,m_fast`;
}

export function formatPushTime(t?: string): string {
  if (!t) return '';
  const m = t.match(/^\d{4}[-/](\d{2})[-/](\d{2})[T ](\d{2}):(\d{2})/);
  return m ? `${m[1]}-${m[2]} ${m[3]}:${m[4]}` : t;
}

export function parseTags(tags?: string): string[] {
  if (!tags) return [];
  return tags
    .split(/[,，\s]+/)
    .filter(Boolean)
    .map(t => (t.startsWith('#') ? t : `#${t}`));
}

export function joinRegion(province?: string, city?: string): string {
  if (!province) return city || '';
  if (!city || province === city) return province;
  return province + city;
}

/** 内容声明文案（原型批注：详情页 IP 位置后显示 已声明原创/内容转载于XXX/含AI生成内容；0=无需声明显示空） */
export function declarationLabel(declaration: number, source: string): string {
  if (declaration === 1) return '已声明原创';
  if (declaration === 2) return source ? `内容转载于${source}` : '内容转载';
  if (declaration === 3) return '含AI生成内容';
  return '';
}

export function transformDetail(bbs: any): DetailData {
  const mediaList: any[] = bbs.mediaLinkList ?? [];
  const firstMedia = mediaList[0]?.media;
  const images = mediaList
    .map(link => {
      const media = link?.media;
      if (!media?.mdUrl) return '';
      if (media.fileType === 'video') {
        return bbs.posterUrl || bbs.coverUrl || ossVideoSnapshot(media.mdUrl);
      }
      return media.mdUrl;
    })
    .filter(Boolean);
  return {
    id: String(bbs.id),
    title: bbs.title || '',
    content: bbs.content || '',
    draftType: bbs.draftType == null ? null : Number(bbs.draftType),
    tags: parseTags(bbs.tags),
    timeText: formatPushTime(bbs.pushTime),
    location: joinRegion(bbs.province, bbs.city) || bbs.ipLocation || '',
    declaration: Number(bbs.declaration) || 0,
    source: bbs.source || '',
    visibility: bbs.visibility ?? 0,
    isLifeTop: Number(bbs.isLifeTop) === 1,
    commentScope: bbs.commentScope ?? 0,
    images,
    authorName: bbs.userInfoVo?.nickname || bbs.userInfoVo?.username || '',
    authorCompany: bbs.userInfoVo?.cpName || '',
    authorBadge: badgeUserFromVo(bbs.userInfoVo),
    authorCpId: Number(bbs.userInfoVo?.cpId ?? bbs.cpId ?? 0),
    authorAvatar: bbs.userInfoVo?.avatar || '',
    authorId: bbs.userId || 0,
    likeCount: bbs.countLike || 0,
    favCount: bbs.countFavorite || 0,
    isLiked: bbs.userIsZan === 1,
    isFaved: bbs.userIsFavorites === 1,
    isFollowed: Number(bbs.userInfoVo?.isFollow ?? bbs.isFollow) === 1,
    mediaWidth: Number(firstMedia?.width) || 0,
    mediaHeight: Number(firstMedia?.height) || 0,
    isVideo: firstMedia?.fileType === 'video',
    posterUrl: bbs.posterUrl || '',
    videoUrl: firstMedia?.fileType === 'video' ? firstMedia?.mdUrl || '' : '',
  };
}
