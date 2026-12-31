import type { WaterfallItem } from '@/components/WaterfallCard';
import { useBbsInteractionStore } from '@/store/bbsInteraction';
import { useUserStore } from '@/store/user';
import { storageUtils } from './storage';

export const FEED_PAGE_SIZE = 8;
const CACHE_NAME = 'square.feed.recommend.v1';
const PERSONALIZED_ENABLED_KEY = 'square.feed.personalizedEnabled';
const MAX_AGE = 24 * 60 * 60 * 1000;

/** 广场「推荐」个性化推荐开关（默认开启，与后端 /square/feed personalized 默认口径一致） */
export function getPersonalizedFeedEnabled(): boolean {
  return storageUtils.getBoolean(PERSONALIZED_ENABLED_KEY) ?? true;
}

export function setPersonalizedFeedEnabled(enabled: boolean): void {
  storageUtils.set(PERSONALIZED_ENABLED_KEY, enabled);
  clearSquareFeedCache();
}

interface Snapshot {
  owner: string;
  savedAt: number;
  cardWidth: number;
  items: WaterfallItem[];
}

// 只保留最近一个身份的推荐首屏。刚登录但用户资料尚未返回时不读写游客缓存。
export function feedOwner(state: ReturnType<typeof useUserStore.getState>) {
  if (!state.token) return 'guest';
  const uid = state.userInfo?.wqUser?.id;
  return uid ? `${state.currentAccount}:${uid}` : null;
}

export function clearSquareFeedCache() {
  storageUtils.remove(CACHE_NAME);
}

export function readSquareFeed(owner: string | null, cardWidth: number): WaterfallItem[] {
  if (!owner) return [];
  const cache = storageUtils.getObject<Snapshot>(CACHE_NAME);
  if (!cache || cache.owner !== owner || cache.cardWidth !== cardWidth ||
      !Number.isFinite(cache.savedAt) || Date.now() - cache.savedAt >= MAX_AGE ||
      !Array.isArray(cache.items) || cache.items.length > FEED_PAGE_SIZE) return [];
  return cache.items.filter(item => typeof item?.id === 'string' && typeof item.imageUrl === 'string' &&
    typeof item.title === 'string' && typeof item.userName === 'string' && Number.isFinite(item.imageHeight));
}

export function saveSquareFeed(owner: string | null, cardWidth: number, list: WaterfallItem[]) {
  if (!owner || owner !== feedOwner(useUserStore.getState())) return;
  if (!list.length) return clearSquareFeedCache();
  // 列表的 raw 含完整正文和全部媒体，仅供本次跳转详情使用。
  const items = list.slice(0, FEED_PAGE_SIZE).map(({ raw: _raw, ...card }) => card);
  storageUtils.setObject(CACHE_NAME, { owner, savedAt: Date.now(), cardWidth, items });
}

useUserStore.subscribe((state, prev) => {
  if (state.token === prev.token) return;
  if (!state.token) clearSquareFeedCache();
  useBbsInteractionStore.setState({ likeMap: {}, favMap: {} });
});

// 详情页操作也要同步到下次冷启动，且不能延长首屏缓存的有效期。
useBbsInteractionStore.subscribe((state, prev) => {
  if (state.likeMap === prev.likeMap && state.deletedMap === prev.deletedMap) return;
  const cache = storageUtils.getObject<Snapshot>(CACHE_NAME);
  if (!cache || cache.owner !== feedOwner(useUserStore.getState()) || !Array.isArray(cache.items)) return;
  const items = cache.items.filter(item => item && !state.deletedMap[item.id]).map(item => {
    const like = state.likeMap[item.id];
    return like && like !== prev.likeMap[item.id] ? { ...item, ...like } : item;
  });
  if (items.length !== cache.items.length || items.some((item, i) => item !== cache.items[i])) {
    storageUtils.setObject(CACHE_NAME, { ...cache, items });
  }
});
