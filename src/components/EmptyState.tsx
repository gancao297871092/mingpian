import React from 'react';
import { Image, ImageSourcePropType, ImageStyle, StyleSheet, Text, TouchableOpacity, View, ViewStyle } from 'react-native';
import { useTheme } from '@/theme';
import { scaleSizeH, scaleSizeW, setSpText } from '@/utils/screenUtils';

const variantImages: Record<string, ImageSourcePropType> = {
  content: require('@/assets/empty-state/empty-content.png'),
  search: require('@/assets/empty-state/empty-search.png'),
  comment: require('@/assets/empty-state/empty-comment.png'),
  permission: require('@/assets/empty-state/empty-permission.png'),
  unavailable: require('@/assets/empty-state/empty-unavailable.png'),
  network: require('@/assets/empty-state/empty-network.png'),
  maintenance: require('@/assets/empty-state/empty-maintenance.png'),
  review: require('@/assets/empty-state/empty-review.png'),
  message: require('@/assets/empty-state/empty-message.png'),
  restricted: require('@/assets/empty-state/comment-restricted.png'),
};

const variantTitles: Record<string, string> = {
  content: '暂无内容',
  search: '暂无搜索结果',
  comment: '暂无评论',
  permission: '暂无权限',
  unavailable: '当前内容无法查看',
  network: '网络错误',
  maintenance: '系统维护中',
  review: '审核中',
  message: '暂无消息',
  restricted: '作者仅允许粉丝评论',
};

export interface EmptyStateProps {
  variant?: 'content' | 'search' | 'comment' | 'permission' | 'unavailable'
    | 'network' | 'maintenance' | 'review' | 'message' | 'restricted' | 'custom';
  image?: ImageSourcePropType;
  imageOpacity?: number;
  imageStyle?: ImageStyle;
  title?: string;
  description?: string;
  actionText?: string;
  onAction?: () => void;
  style?: ViewStyle;
}

export default function EmptyState({
  variant = 'content',
  image,
  imageOpacity = 1,
  imageStyle,
  title,
  description,
  actionText,
  onAction,
  style,
}: EmptyStateProps) {
  const theme = useTheme();

  const source = image ?? variantImages[variant] ?? variantImages.content;
  const displayTitle = title ?? variantTitles[variant] ?? '';

  return (
    <View style={[styles.container, style]}>
      <Image source={source} style={[styles.image, { opacity: imageOpacity }, imageStyle]} resizeMode="contain" />
      {displayTitle ? (
        <Text style={styles.title}>{displayTitle}</Text>
      ) : null}
      {description ? (
        <Text style={styles.description}>{description}</Text>
      ) : null}
      {actionText && onAction ? (
        <TouchableOpacity activeOpacity={0.8} onPress={onAction} style={[styles.actionButton, { backgroundColor: theme.primary }]}>
          <Text style={styles.actionText}>{actionText}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: scaleSizeH(40),
    paddingHorizontal: scaleSizeW(32),
  },
  image: {
    width: scaleSizeW(112),
    height: scaleSizeW(112),
    marginBottom: scaleSizeH(10),
  },
  title: {
    fontSize: setSpText(14),
    lineHeight: setSpText(20),
    color: '#C1C1C1',
    marginBottom: scaleSizeH(4),
  },
  description: {
    fontSize: setSpText(13),
    lineHeight: setSpText(20),
    color: '#C1C1C1',
    textAlign: 'center',
    marginBottom: scaleSizeH(16),
  },
  actionButton: {
    paddingVertical: scaleSizeH(10),
    paddingHorizontal: scaleSizeW(24),
    borderRadius: scaleSizeW(20),
  },
  actionText: {
    color: '#FFFFFF',
    fontSize: setSpText(14),
    fontWeight: '500',
  },
});
