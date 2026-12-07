/**
 * 富文本 HTML → 纯文本的统一口径（字数统计需与后端校验对齐）。
 *
 * 后端把 HTML 转纯文本时，段落/换行边界各计 1 个字符（Quill 插图是块级 embed，
 * 会把正文拆成多个 <p> 段落）。只剥标签不计分隔符会少算，导致「编辑器显示
 * 正好 10000 字、后端却判超」的发布失败。实体解码后按解码字符计数。
 */

const ENTITY_MAP: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

/** 单遍解码 HTML 实体（未识别的保留原样；单遍避免 &amp;lt; 被二次解码成 <） */
function decodeEntities(text: string): string {
  return text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (raw, name: string) => {
    const key = name.toLowerCase();
    if (key.startsWith('#x')) {
      const code = parseInt(key.slice(2), 16);
      return Number.isNaN(code) ? raw : String.fromCodePoint(code);
    }
    if (key.startsWith('#')) {
      const code = parseInt(key.slice(1), 10);
      return Number.isNaN(code) ? raw : String.fromCodePoint(code);
    }
    return ENTITY_MAP[key] ?? raw;
  });
}

/**
 * 富文本 → 纯文本：段落（</p>）与换行（<br>）转为 \n（与 Quill getText 口径一致，
 * 每个块计 1 个分隔符），其余标签剥离、实体解码。不做 trim，调用方按需处理。
 */
export function htmlToPlainText(html: string): string {
  return decodeEntities(
    (html || '')
      .replace(/<\/p>|<br[^>]*>/gi, '\n')
      .replace(/<[^>]*>/g, ''),
  );
}

/** 纯文本字数（trim 后按码点计数）：长文编辑器计数器与发布/保存校验统一使用 */
export function htmlToPlainLen(html: string): number {
  return [...htmlToPlainText(html).trim()].length;
}
