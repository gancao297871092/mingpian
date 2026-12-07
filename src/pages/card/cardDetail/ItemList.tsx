import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import AppImage from '@/components/AppImage';
import { scaleSizeW, setSpText } from '@/utils/screenUtils';
import EmptyState from '@/components/EmptyState';
import LongHtmlView from '@/components/LongHtmlView';
import { ChevronRightIcon } from '@/pages/square/bbsDetail/sheetIcons';

interface ItemListProps {
  project: any;
}

function stripHtml(html?: string): string {
  return (html || '')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .trim();
}

/** 价值亮点 tab（figma 预览2）：板块卡片，首个默认展开，其余点击展开 */
export default function ItemList({ project }: ItemListProps) {
  const items: any[] = project?.itemsList || [];
  const [expandedId, setExpandedId] = useState<number | string | null>(items[0]?.id ?? null);
  const { width: screenWidth } = useWindowDimensions();
  // 屏幕宽 - 列表 padding 16*2 - 卡片 padding 14*2
  const contentWidth = screenWidth - scaleSizeW(60);
  /** 图片网格：3 列等宽方块。单元格边长按实测内容宽计算（原固定 107 在部分屏宽下缩放取整溢出，
   *  wrap 退化成 2 列、右侧空档），保证每行恰好铺满 */
  const IMG_COLS = 3;
  const IMG_GAP = scaleSizeW(11);
  const imgCell = Math.floor((contentWidth - IMG_GAP * (IMG_COLS - 1)) / IMG_COLS);

  if (!items.length) {
    return <EmptyState variant="content" title="暂无内容" />;
  }

  return (
    <View style={styles.container}>
      {items.map((item, index) => {
        const expanded = (item.id ?? index) === expandedId;
        const images = (item.mediaLinkList || [])
          .map((o: any) => o?.media?.mdUrl || o?.mdUrl)
          .filter(Boolean);
        const contentText = stripHtml(item.itContent);
        return (
          <View key={item.id ?? index} style={styles.card}>
            <TouchableOpacity
              style={styles.cardHeader}
              activeOpacity={0.8}
              onPress={() => setExpandedId(expanded ? null : (item.id ?? index))}
            >
              <View style={styles.titleRow}>
                <View style={styles.titleSquare} />
                <Text style={styles.cardTitle} numberOfLines={1}>
                  {item.itTitle || '板块'}
                </Text>
              </View>
              <View style={expanded ? styles.chevronUp : styles.chevronDown}>
                <ChevronRightIcon />
              </View>
            </TouchableOpacity>
            {expanded && (
              <>
                <View style={styles.divider} />
                {!!contentText && (
                  <View style={styles.content}>
                    <LongHtmlView html={item.itContent} contentWidth={contentWidth} baseStyle={styles.richBase} />
                  </View>
                )}
                {images.length > 0 && (
                  <View style={[styles.imgGrid, { gap: IMG_GAP }]}>
                    {images.map((url: string, ix: number) => (
                      <AppImage
                        key={ix}
                        source={{ uri: url }}
                        style={[styles.img, { width: imgCell, height: imgCell }]}
                        contentFit="cover"
                        transition={150}
                      />
                    ))}
                  </View>
                )}
              </>
            )}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: scaleSizeW(16),
    paddingTop: scaleSizeW(20),
    gap: scaleSizeW(10),
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#EEEEEE',
    borderRadius: scaleSizeW(10),
    paddingHorizontal: scaleSizeW(14),
  },
  cardHeader: {
    height: scaleSizeW(55),
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(3),
    flex: 1,
  },
  titleSquare: {
    width: scaleSizeW(8),
    height: scaleSizeW(8),
    backgroundColor: '#2962D4',
    transform: [{ rotate: '45deg' }],
    marginHorizontal: scaleSizeW(1.5),
  },
  cardTitle: {
    fontSize: setSpText(14),
    fontWeight: '500',
    color: '#000000',
    flexShrink: 1,
  },
  chevronUp: {
    transform: [{ rotate: '-90deg' }],
  },
  chevronDown: {
    transform: [{ rotate: '90deg' }],
  },
  divider: {
    height: 1,
    backgroundColor: 'rgba(238,238,238,0.93)',
  },
  content: {
    marginTop: scaleSizeW(10),
  },
  richBase: {
    fontSize: setSpText(14),
    fontWeight: '400',
    color: '#000000',
    lineHeight: scaleSizeW(20),
  },
  imgGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginTop: scaleSizeW(12),
    marginBottom: scaleSizeW(14),
  },
  img: {
    borderRadius: scaleSizeW(10),
    backgroundColor: '#F5F5F5',
  },
});
