import { API } from '@/api';

export interface ContactInfo {
  name: string;
  title: string;
  /** 名片封面图 URL（封面相片，不是用户头像） */
  cover: string;
}

interface CardPositionSource {
  position?: string | null;
  positionList?: Array<{ name?: string | null; isCheck?: number | boolean | null } | null> | null;
}

/**
 * 名片职位文案：/card/detail 的 positionList 含未勾选的企业职位（isCheck=0），只取 isCheck=1 的已选职位；
 * 无勾选职位时回退名片 position 列（个人名片直接存 position）。绝不回退 alias（名片别名「名片1」）。
 */
export function cardPositionText(card?: CardPositionSource | null): string {
  if (!card) return '';
  const list = Array.isArray(card.positionList) ? card.positionList : [];
  const checkedNames = list
    .filter(o => !!o && (o.isCheck === true || Number(o.isCheck) === 1))
    .map(o => (o?.name || '').trim())
    .filter(Boolean);
  if (checkedNames.length > 0) return checkedNames.join('、');
  return (card.position || '').trim();
}

/**
 * 名片封面 URL：优先 mediaLinkList 中 isIndex=1 的封面（无勾选取第一张），无 media 内嵌地址时按 mdId 查素材 URL，
 * 最后回退 cardPoster。
 */
export async function cardCoverUrl(card?: {
  cardPoster?: string | null;
  mediaLinkList?: any[] | null;
} | null): Promise<string> {
  if (!card) return '';
  const links = Array.isArray(card.mediaLinkList) ? card.mediaLinkList : [];
  if (links.length > 0) {
    const cover = links.find(o => Number(o?.isIndex) === 1) || links[0];
    const direct = cover?.media?.mdUrl || cover?.mdUrl;
    if (direct) return direct;
    if (cover?.mdId) {
      try {
        const mediaRes = await API.file.mediaStatus({ mediaId: Number(cover.mdId) });
        if (mediaRes.data?.url) return mediaRes.data.url;
      } catch {
        // 素材地址查询失败继续回退 cardPoster
      }
    }
  }
  return card.cardPoster || '';
}

/**
 * 按名片 ID 拉取对接人真实姓名 / 职位 / 名片封面。
 * 走 /card/detail（直查库、不增加名片浏览量、不受 7 天详情缓存影响）+ /file/media/status（按 mdId 取封面图 URL）。
 * 失败返回 null，由调用方回退草稿快照。
 */
export async function fetchContactByCardId(cardId?: number | null): Promise<ContactInfo | null> {
  if (!cardId) return null;
  try {
    const cardRes = await API.card.detail({ cardId });
    const card = cardRes.data;
    if (!card) return null;

    return {
      name: card.nameZh || card.alias || '',
      title: cardPositionText(card),
      cover: await cardCoverUrl(card),
    };
  } catch {
    return null;
  }
}
