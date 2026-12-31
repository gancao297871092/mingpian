import React from 'react';
import {
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import AppImage from '@/components/AppImage';
import { UserIdentityBadges, type BadgeUser } from '@/components/badge/UserBadge';
import { scaleSizeH, scaleSizeW, setSpText } from '@/utils/screenUtils';
import { formatLikeCount } from '@/utils/format';
import Svg, { Path } from 'react-native-svg';

export interface WaterfallItem {
  id: string;
  imageUrl: string;
  imageHeight: number;
  title: string;
  avatarUrl: string;
  userName: string;
  /** @deprecated 全站身份标识改造：卡片不再展示企业名文字，保留仅为兼容旧赋值 */
  companyName?: string;
  /** 昵称后身份标识（V标+企业Logo），badgeUserFromVo(userInfoVo) 生成 */
  badgeUser?: BadgeUser;
  likeCount: number;
  isLiked: boolean;
  hasVideo?: boolean;
  isFollowed?: boolean;
  isFaved?: boolean;
  favCount?: number;
  /** 列表项原始数据（跳转详情时写入缓存，详情页优先渲染） */
  raw?: any;
}

export const CARD_WIDTH = scaleSizeW(194);

interface CardProps {
  item: WaterfallItem;
  thumbnailUrl?: string;
  prioritizeCover?: boolean;
  onToggleLike: (id: string) => void;
  onPress?: (id: string) => void;
  /** 固定图片高度（px），用于横滑区等需要统一尺寸的场景 */
  imageHeightPx?: number;
  /** 固定卡片整体高度（px） */
  cardHeight?: number;
  /** 固定卡片宽度（px）：FlashList masonry 下容器宽度可能未强制，需显式定宽防止卡片收缩 */
  cardWidth?: number;
  /** 固定图片宽度（px）：与 cardWidth 配套，避免 '100%' 在 masonry 测量时回退为图片固有尺寸 */
  imageWidthPx?: number;
  /** 隐藏标题（横滑区对齐小程序：只展示图片+信息） */
  hideTitle?: boolean;
}

export default function WaterfallCard({
  item,
  thumbnailUrl,
  prioritizeCover,
  onToggleLike,
  onPress,
  imageHeightPx,
  cardHeight,
  cardWidth,
  imageWidthPx,
  hideTitle,
}: CardProps) {
  const [failedThumb, setFailedThumb] = React.useState<string>();
  const useThumb = thumbnailUrl && thumbnailUrl !== failedThumb;
  const cover = useThumb ? thumbnailUrl : item.imageUrl;
  return (
    <TouchableOpacity
      activeOpacity={0.9}
      style={[styles.card, cardWidth ? { width: cardWidth } : null, cardHeight ? { height: cardHeight } : null]}
      onPress={() => onPress?.(item.id)}
    >
      {!!item.imageUrl && (
        <AppImage
          source={{ uri: cover }}
          onError={useThumb ? () => setFailedThumb(thumbnailUrl) : undefined}
          style={[
            styles.cardImage,
            imageWidthPx ? { width: imageWidthPx } : null,
            { height: imageHeightPx ?? scaleSizeH(item.imageHeight) },
          ]}
          contentFit="cover"
          transition={prioritizeCover ? 0 : 200}
          cachePolicy="memory-disk"
          recyclingKey={cover}
          priority={prioritizeCover ? 'high' : 'low'}
        />
      )}
      {item.hasVideo && !!item.imageUrl && (
        <View style={styles.videoBadge}>
          <Svg width={scaleSizeW(10)} height={scaleSizeW(10)} viewBox="0 0 10 10">
            <Path d="M2.5 1.5L8 5L2.5 8.5Z" fill="#FFFFFF" />
          </Svg>
          <Text style={styles.videoBadgeText}>含视频</Text>
        </View>
      )}
      <View style={styles.cardContent}>
        {!hideTitle && !!item.title ? (
          <Text style={styles.cardTitle} numberOfLines={2}>
            {item.title}
          </Text>
        ) : null}
        <View style={styles.cardMeta}>
          <AppImage
            source={{ uri: item.avatarUrl }}
            style={styles.avatar}
            contentFit="cover"
            transition={150}
            cachePolicy="memory-disk"
            recyclingKey={item.avatarUrl}
          />
          <View style={styles.metaText}>
            <View style={styles.nameRow}>
              {/* 空间不足优先级：点赞数 > Logo > V > 昵称（昵称收缩省略） */}
              <Text style={styles.userName} numberOfLines={1}>
                {item.userName}
              </Text>
              <UserIdentityBadges user={item.badgeUser} />
            </View>
          </View>
          <TouchableOpacity activeOpacity={0.7} style={styles.likeBtn} onPress={() => onToggleLike(item.id)} hitSlop={6}>
            <Svg width={scaleSizeW(16)} height={scaleSizeW(16)} viewBox="0 0 16 16" fill="none">
              <Path
                d="M9.71497 6.3755C9.97464 5.2155 10.156 4.3765 10.2593 3.85683C10.5193 2.5485 9.84414 1.3335 8.50597 1.3335C7.2993 1.3335 6.6933 1.93316 6.33597 3.13183L6.3268 3.16683C6.1123 4.1365 5.7843 4.88816 5.35014 5.426C5.12422 5.70656 4.83974 5.93438 4.51659 6.09352C4.19344 6.25266 3.83942 6.33929 3.4793 6.34733L3.13697 6.35466C2.32064 6.37216 1.66797 7.04416 1.66797 7.86733V12.8335C1.66797 13.846 2.48214 14.6668 3.48664 14.6668H9.9323C11.2563 14.6668 12.4381 13.8298 12.8873 12.5743L14.2263 8.83083C14.567 7.87833 14.0773 6.82766 13.1325 6.48416C12.9347 6.41226 12.7259 6.37549 12.5155 6.3755H9.71497ZM8.5053 2.3335C9.11864 2.3335 9.43497 2.9035 9.2848 3.6605C9.16647 4.2565 8.9413 5.29216 8.60947 6.76466C8.53897 7.0775 8.77447 7.3755 9.09247 7.3755H12.5091C12.6045 7.3755 12.6991 7.39216 12.789 7.425C13.2178 7.581 13.4401 8.05866 13.2855 8.49166L11.9485 12.235C11.6416 13.0943 10.8341 13.6668 9.92947 13.6668H3.49347C3.03747 13.6668 2.66797 13.2937 2.66797 12.8335V7.86733C2.66797 7.58816 2.88897 7.36033 3.1653 7.3545L3.50697 7.34716C4.01059 7.3358 4.50563 7.21445 4.95741 6.99161C5.40918 6.76878 5.80677 6.44984 6.1223 6.05716C6.65897 5.3915 7.04647 4.5055 7.29214 3.40283C7.53414 2.59916 7.8068 2.3335 8.50547 2.3335H8.5053Z"
                fill={item.isLiked ? '#FE2B55' : '#9E9E9E'}
              />
            </Svg>
            <Text style={[styles.likeCount, item.isLiked && styles.likeCountActive]}>{formatLikeCount(item.likeCount)}</Text>
          </TouchableOpacity>
        </View>
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: scaleSizeW(4),
    overflow: 'hidden',
    marginHorizontal: scaleSizeW(2),
    marginBottom: scaleSizeH(5),
  },
  cardImage: {
    width: '100%',
    backgroundColor: '#f5f5f5',
  },
  videoBadge: {
    position: 'absolute',
    top: scaleSizeH(10),
    right: scaleSizeW(5),
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(3),
    height: scaleSizeH(20),
    paddingHorizontal: scaleSizeW(5),
    borderRadius: scaleSizeW(10),
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
  },
  videoBadgeText: {
    fontSize: setSpText(10),
    fontWeight: '500',
    lineHeight: scaleSizeH(10),
    color: '#FFFFFF',
  },
  cardContent: {
    paddingHorizontal: scaleSizeW(11),
    // 视觉留白口径（设计师反馈：图片→标题文字→头像→卡片底 均为 10px）：
    // 15px 字号 + 21px 行高时文字上下自带约 4pt 行高内空白，故 paddingTop 给 6pt → 图片底到首行字顶视觉为 10pt
    paddingTop: scaleSizeH(6),
    // 底部行高=头像19pt，头像底即行盒底，paddingBottom 直接对应底部视觉留白 10pt
    paddingBottom: scaleSizeH(10),
  },
  cardTitle: {
    fontSize: setSpText(15),
    fontWeight: '500',
    color: '#333333',
    lineHeight: scaleSizeH(21),
    includeFontPadding: false,
  },
  cardMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    // 视觉「末行字底 → 头像顶」= 10px(30px@3x)：末行字底到行盒底有 11px 行高留白，需 marginTop=19px；
    // 注意 scaleSizeH 内部 Math.round 会把 6.33 取整成 6（实测只有 29px），故用 scaleSizeW(19)/3 保留 6.333dp
    marginTop: scaleSizeW(19) / 3,
  },
  avatar: {
    // figma 19.广场：头像 19×19（原 27×27）
    width: scaleSizeW(19),
    height: scaleSizeW(19),
    borderRadius: scaleSizeW(9.5),
    backgroundColor: '#f5f5f5',
    borderWidth: 0.5,
    borderColor: '#F5F5F5',
  },
  metaText: {
    flex: 1,
    marginLeft: scaleSizeW(5),
    justifyContent: 'center',
  },
  userName: {
    fontSize: setSpText(12),
    fontWeight: '400',
    // figma 19.广场：昵称色 #616161（原 #333333）
    color: '#616161',
    // figma 标注行高 12px，但 RN 1.0× 行高会裁切 g/y/p 与下划线「_」降部，保留 17 居中显示
    lineHeight: scaleSizeH(17),
    // 空间不足时昵称收缩省略，优先保住 点赞数 > Logo > V标
    flexShrink: 1,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  likeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: scaleSizeW(8),
  },
  likeCount: {
    fontSize: setSpText(12),
    fontWeight: '400',
    color: '#616161',
    marginLeft: scaleSizeW(2),
    // 行高小于头像 19pt，保证底部行高度=19pt（头像顶/底与行盒对齐，不被文字行高撑出上下悬空）
    lineHeight: scaleSizeH(17),
  },
  likeCountActive: {
    color: '#FE2B55',
  },
});
