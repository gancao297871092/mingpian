import React, { useMemo } from 'react';
import { StyleSheet, Text, type TextStyle } from 'react-native';
import { normalizeNewlines, parseTopics } from '@/utils/bbsContent';

interface RichTextProps {
  content: string;
  style?: TextStyle;
  tagStyle?: TextStyle;
  onTagPress?: (tagName: string) => void;
}

export default function RichText({ content, style, tagStyle, onTagPress }: RichTextProps) {
  // 先归一换行表示（\r\n、<br> 等），保证正文换行在纯文本渲染下不丢失
  const text = useMemo(() => normalizeNewlines(content), [content]);
  const parts = useMemo(() => parseTopics(text), [text]);

  if (parts.length === 0) {
    return <Text style={style}>{text}</Text>;
  }

  return (
    <Text style={style}>
      {parts.map((part, index) => {
        if (part.type === 'tag') {
          return (
            <Text
              key={index}
              style={[styles.tag, tagStyle]}
              onPress={onTagPress ? () => onTagPress(part.value) : undefined}
            >
              {part.raw}
            </Text>
          );
        }
        return <Text key={index}>{part.value}</Text>;
      })}
    </Text>
  );
}

const styles = StyleSheet.create({
  tag: {
    color: '#2962D4',
  },
});
