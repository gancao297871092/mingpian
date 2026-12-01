import Toast from 'react-native-toast-message';
import { parseTopics } from '@/utils/bbsContent';

/** 话题最大长度（话题口径见 parseTopics，与 RichText / LongHtmlView 显示端一致） */
export const TOPIC_LIMIT = 20;

let topicTipLastAt = 0;

/** 话题超长提示（2 秒内不重复弹） */
export function tipTopicOverLimit() {
  const now = Date.now();
  if (now - topicTipLastAt < 2000) return;
  topicTipLastAt = now;
  Toast.show({ type: 'info', text1: `话题不能超过${TOPIC_LIMIT}个字` });
}

/**
 * 话题输入拦截（纯文本正文用）：超长话题截断到 TOPIC_LIMIT 字
 * （按码点计数，与字数统计口径一致）；clamped = 是否发生了截断（用于触发提示）
 */
export function clampTopics(input: string): { text: string; clamped: boolean } {
  if (!input.includes('#')) return { text: input, clamped: false };
  let clamped = false;
  // parseTopics 解析无损：未截断时拼接结果与原文一致
  const text = parseTopics(input)
    .map(p => {
      if (p.type !== 'tag') return p.value;
      const chars = [...p.value];
      if (chars.length <= TOPIC_LIMIT) return p.raw;
      clamped = true;
      // 保留闭合 #（若有）
      const closed = p.raw && p.raw.length > p.value.length + 1 ? '#' : '';
      return `#${chars.slice(0, TOPIC_LIMIT).join('')}${closed}`;
    })
    .join('');
  return { text, clamped };
}

/** 是否含超长话题（富文本 onHtmlChange 侧检测用：WebView 截断前的瞬时内容会带上来） */
export function hasOverlongTopic(text: string): boolean {
  if (!text.includes('#')) return false;
  return parseTopics(text).some(p => p.type === 'tag' && [...p.value].length > TOPIC_LIMIT);
}
