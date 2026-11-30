import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { storage } from '@/utils/storage';
import { useUserStore } from '@/store/user';

const mmkvStorage = {
  getItem: (name: string) => storage.getString(name) ?? null,
  setItem: (name: string, value: string) => storage.set(name, value),
  removeItem: (name: string) => storage.remove(name),
};

export type DefaultHome = 'square' | 'link';

/** persist 的全局存储 key（历史版本 defaultHome 也存这里，现仅作升级迁移的回退来源） */
const LEGACY_STORAGE_KEY = 'setting-storage';

/** 默认首页按账号本地隔离：setting_default_home_<uid>；未登录（游客）用 guest */
const defaultHomeKey = (uid?: number) => `setting_default_home_${uid ?? 'guest'}`;

/**
 * 读取账号的默认首页：无账号级记录时回退历史全局值并转存到账号维度（升级迁移，此后各账号独立），
 * 最终兜底 'square'
 */
function loadDefaultHome(uid?: number): DefaultHome {
  const scoped = storage.getString(defaultHomeKey(uid));
  if (scoped === 'square' || scoped === 'link') return scoped;
  let fallback: DefaultHome = 'square';
  try {
    const raw = storage.getString(LEGACY_STORAGE_KEY);
    const legacy = raw ? JSON.parse(raw)?.state?.defaultHome : undefined;
    if (legacy === 'square' || legacy === 'link') fallback = legacy;
  } catch {
    // 历史数据解析失败按默认
  }
  storage.set(defaultHomeKey(uid), fallback);
  return fallback;
}

const currentUid = () => useUserStore.getState().userInfo?.wqUser?.id;

interface SettingState {
  /** 打开视频时默认静音 */
  videoMuted: boolean;
  /** 默认首页（按账号本地隔离存储，见 loadDefaultHome） */
  defaultHome: DefaultHome;
  /** 资料公开范围 */
  publicBbs: boolean;
  publicLike: boolean;
  publicFavorite: boolean;
  publicFollow: boolean;
  publicFans: boolean;
  /** AI 产业连接 */
  aiConnect: boolean;
  /** 分析我的公开动态 */
  analyzeBbs: boolean;
  /** 为我推荐企业与机会 */
  recommendCompany: boolean;
  setValue: <K extends keyof SettingValues>(key: K, value: SettingValues[K]) => void;
}

interface SettingValues {
  videoMuted: boolean;
  defaultHome: DefaultHome;
  publicBbs: boolean;
  publicLike: boolean;
  publicFavorite: boolean;
  publicFollow: boolean;
  publicFans: boolean;
  aiConnect: boolean;
  analyzeBbs: boolean;
  recommendCompany: boolean;
}

export const useSettingStore = create<SettingState>()(
  persist(
    set => ({
      videoMuted: false,
      defaultHome: loadDefaultHome(currentUid()),
      publicBbs: true,
      publicLike: false,
      publicFavorite: false,
      publicFollow: false,
      publicFans: false,
      aiConnect: true,
      analyzeBbs: true,
      recommendCompany: true,
      setValue: (key, value) => {
        // 默认首页按账号存本地，不随全局设置走
        if (key === 'defaultHome') {
          storage.set(defaultHomeKey(currentUid()), value);
        }
        set({ [key]: value });
      },
    }),
    {
      name: LEGACY_STORAGE_KEY,
      storage: createJSONStorage(() => mmkvStorage),
      version: 1,
      // v1：defaultHome 改为按账号存储，从全局持久化数据中剔除，避免回填覆盖账号级值
      migrate: (persisted: unknown) => {
        if (persisted && typeof persisted === 'object') {
          delete (persisted as Record<string, unknown>).defaultHome;
        }
        return persisted as SettingState;
      },
      // defaultHome 不写入全局存储（按账号 key 单独存，见 setValue/loadDefaultHome）
      partialize: state => {
        const rest: Partial<SettingState> = { ...state };
        delete rest.defaultHome;
        return rest as SettingState;
      },
    },
  ),
);

// 账号切换（登录/登出/换号）时加载对应账号的默认首页；uid 不变的用户信息刷新不触发
let lastUid = currentUid();
useUserStore.subscribe(s => {
  const uid = s.userInfo?.wqUser?.id;
  if (uid !== lastUid) {
    lastUid = uid;
    useSettingStore.setState({ defaultHome: loadDefaultHome(uid) });
  }
});
