interface BbsContent {
  draftType?: number | string | null;
  content?: string | null;
}

/** 优先使用发布类型；仅缺失类型的旧接口数据兼容 HTML 展示，不回写推断结果。 */
export function isLongFormBbs(bbs: BbsContent): boolean {
  if (bbs.draftType != null) return Number(bbs.draftType) === 2;
  return /<\/?(p|img|video|strong|em|u|span|h[1-6])[ >]/i.test(bbs.content || '');
}

/**
 * 统一动态正文的换行展示：\r\n / \r 归一为 \n，HTML 的 <br> 换行标签转为 \n，
 * 保证纯文本渲染（RN Text 本身就按 \n 换行）时换行不丢失。
 * 后端会把上报的 <br> 包裹成 \n<br>\n 存储，故 <br> 连同紧邻的单个 \n 一并归一为一个换行。
 */
export function normalizeNewlines(text: string): string {
  return text.replace(/\r\n?/g, '\n').replace(/\n?<br\s*\/?>\n?/gi, '\n');
}

export interface TopicPart {
  type: 'text' | 'tag';
  /** text：原文片段；tag：话题名（不含 #） */
  value: string;
  /** tag 的原始片段（含开头 # 与可选的闭合 #） */
  raw?: string;
}

/**
 * 话题解析统一口径：# 起、到空白符或下一个 # 止（允许 #话题# 闭合写法）。
 * 相邻话题共享中间 #：话题体后的 # 若紧跟话题体字符，则同时是下一个话题的开头
 * （如 #111#222 两个话题都高亮）；若后接空白/结尾/#/终止符，则是本话题的闭合符（计入展示文本）。
 * 连续多个 #（如 ####名字）只有最后一个 # 与名字构成话题。
 * extraStopChars：额外的话题体终止字符（HTML 文本节点传 '<>'，避免跨标签匹配）。
 * 解析无损：所有 part 拼接结果 === 原文。
 */
export function parseTopics(text: string, extraStopChars = ''): TopicPart[] {
  const isStop = (ch: string) => /\s/.test(ch) || ch === '#' || extraStopChars.includes(ch);
  const parts: TopicPart[] = [];
  let last = 0;
  let i = 0;
  while (i < text.length) {
    if (text[i] !== '#') {
      i++;
      continue;
    }
    let j = i + 1;
    while (j < text.length && !isStop(text[j])) j++;
    if (j === i + 1) {
      // 裸 #（后无话题体）不是话题
      i++;
      continue;
    }
    // 话题体后的 #：仅当后接话题体字符时才让位给下一个话题，否则作为本话题闭合符
    let end = j;
    if (text[j] === '#') {
      const next = text[j + 1];
      if (next === undefined || isStop(next)) end = j + 1;
    }
    if (i > last) parts.push({ type: 'text', value: text.slice(last, i) });
    parts.push({ type: 'tag', value: text.slice(i + 1, j), raw: text.slice(i, end) });
    last = end;
    i = end;
  }
  if (last < text.length) parts.push({ type: 'text', value: text.slice(last) });
  return parts;
}

/** 从 HTML 提取指定标签的 src（仅 http(s) 资源） */
export function extractMediaSrcs(html: string, tag: 'img' | 'video'): string[] {

  const regex = new RegExp(`<${tag}[^>]+src=["']([^"']+)["']`, 'gi');
  const out: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = regex.exec(html)) !== null) {
    const src = m[1];
    // 兜底：img 里混入视频资源时按视频归类
    const isVideoSrc = /\.(mp4|mov|webm|m3u8)(\?|$)/i.test(src);
    if (!/^https?:\/\//.test(src)) continue;
    if (tag === 'img' && isVideoSrc) continue;
    if (tag === 'video' && !isVideoSrc) continue;
    out.push(src);
  }
  return out;
}
