import React from 'react';
import {
  Image,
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
  onToggleLike,
  onPress,
  imageHeightPx,
  cardHeight,
  cardWidth,
  imageWidthPx,
  hideTitle,
}: CardProps) {
  return (
    <TouchableOpacity
      activeOpacity={0.9}
      style={[styles.card, cardWidth ? { width: cardWidth } : null, cardHeight ? { height: cardHeight } : null]}
      onPress={() => onPress?.(item.id)}
    >
      {!!item.imageUrl && (
        <AppImage
          source={{ uri: item.imageUrl }}
          style={[
            styles.cardImage,
            imageWidthPx ? { width: imageWidthPx } : null,
            { height: imageHeightPx ?? scaleSizeH(item.imageHeight) },
          ]}
          contentFit="cover"
          transition={200}
          cachePolicy="memory-disk"
          recyclingKey={item.imageUrl}
          priority="low"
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
          <TouchableOpacity activeOpacity={0.7} style={styles.likeBtn} onPress={() => onToggleLike(item.id)}>
            <Image
              source={require('@/assets/tab-icons/like-heart.png')}
              style={[styles.likeIcon, item.isLiked && styles.likeIconActive]}
              resizeMode="contain"
            />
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
    paddingTop: scaleSizeH(6),
    paddingBottom: scaleSizeH(12),
  },
  cardTitle: {
    fontSize: setSpText(15),
    fontWeight: '500',
    color: '#333333',
    lineHeight: scaleSizeH(21),
  },
  cardMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: scaleSizeH(12),
  },
  avatar: {
    width: scaleSizeW(27),
    height: scaleSizeW(27),
    borderRadius: scaleSizeW(14),
    backgroundColor: '#f5f5f5',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#f5f5f5',
  },
  metaText: {
    flex: 1,
    marginLeft: scaleSizeW(5),
    justifyContent: 'center',
  },
  userName: {
    fontSize: setSpText(12),
    fontWeight: '400',
    color: '#333333',
    // 行高不能等于字号：1.0× 行高会裁切 g/y/p 等拉丁字母降部（"Ying" 的 g 底部缺一块）；
    // 17（≈1.4×）与 my/tabs/common.tsx 对齐设计稿的 authorName 一致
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
  likeIcon: {
    width: scaleSizeW(16),
    height: scaleSizeW(16),
    tintColor: '#666666',
  },
  likeIconActive: {
    tintColor: '#FE2B55',
  },
  likeCount: {
    fontSize: setSpText(12),
    fontWeight: '400',
    color: '#616161',
    marginLeft: scaleSizeW(2),
    lineHeight: scaleSizeH(21),
  },
  likeCountActive: {
    color: '#FE2B55',
  },
});
