import React, { useMemo } from 'react';
import { StyleSheet, Text, type TextStyle } from 'react-native';
import { normalizeNewlines } from '@/utils/bbsContent';

/**
 * 话题解析口径：# 起、到空白符或下一个 # 止（允许 #话题# 闭合写法）。
 * 连续多个 #（如 ####…#名字）只有最后一个 # 与名字构成话题，
 * 避免把整串 # 当成一个超长话题全部高亮。
 */
const TAG_RE = /#([^\s#]+)#?/g;

interface TextPart {
  type: 'text' | 'tag';
  value: string;
  raw?: string;
}

function parseTags(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = TAG_RE.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push({ type: 'text', value: text.slice(lastIndex, match.index) });
    }
    parts.push({ type: 'tag', value: match[1], raw: match[0] });
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    parts.push({ type: 'text', value: text.slice(lastIndex) });
  }

  return parts;
}

interface RichTextProps {
  content: string;
  style?: TextStyle;
  tagStyle?: TextStyle;
  onTagPress?: (tagName: string) => void;
}

export default function RichText({ content, style, tagStyle, onTagPress }: RichTextProps) {
  // 先归一换行表示（\r\n、<br> 等），保证正文换行在纯文本渲染下不丢失
  const text = useMemo(() => normalizeNewlines(content), [content]);
  const parts = useMemo(() => parseTags(text), [text]);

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
