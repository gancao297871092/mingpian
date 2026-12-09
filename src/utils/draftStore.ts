import { useUserStore, type UserInfo } from '@/store/user';
import { storageUtils } from './storage';

export type DraftOwnerId = `personal:${number}` | `operator:${number}`;

type DraftIdentity = {
  token: string | null;
  currentAccount: 'personal' | 'operator';
  operatorAccount: { targetUserId: number } | null;
  personalUserInfo?: UserInfo | null;
  userInfo: UserInfo | null;
};

/** 运营号用切号快照；个人号用个人快照或已恢复的个人资料，拒绝运营号残留资料。 */
export function selectDraftOwnerId(state: DraftIdentity): DraftOwnerId | null {
  if (!state.token) return null;
  const personalUser = state.personalUserInfo?.wqUser ?? state.userInfo?.wqUser;
  const id = state.currentAccount === 'operator'
    ? state.operatorAccount?.targetUserId
    : personalUser?.userType === 1 ? undefined : personalUser?.id;
  if (!id || !Number.isSafeInteger(id) || id <= 0) return null;
  return `${state.currentAccount}:${id}`;
}

export function getDraftOwnerId(): DraftOwnerId | null {
  return selectDraftOwnerId(useUserStore.getState());
}

export interface LocalDraft {
  id: string;
  ownerId: DraftOwnerId;
  draftType: 0 | 1 | 2;
  title: string;
  content: string;
  /** 已上传图片 url 列表（与后端 images 字段一致） */
  images: string[];
  videoUri?: string;
  videoUrl?: string;
  videoCover?: string;
  videoRatio?: '3:4' | '16:9';
  coverTransform?: { tx: number; ty: number; scale: number } | null;
  /** 长文封面 url（draftType=2） */
  cover?: string;
  /** 来源动态 id（编辑动态时存入，从草稿发布走更新） */
  bbsId?: number;
  updatedAt: number;
}

/** 旧 publishDrafts 没有归属证据，原样保留隔离，禁止按首次登录者认领。 */
const KEY_PREFIX = 'publishDrafts:v2:';

export function listDrafts(ownerId: DraftOwnerId | null = getDraftOwnerId()): LocalDraft[] {
  if (!ownerId) return [];
  const drafts = storageUtils.getObject<LocalDraft[]>(KEY_PREFIX + ownerId);
  return Array.isArray(drafts) ? drafts.filter(item => item?.ownerId === ownerId) : [];
}

/** 必须显式传入编辑开始时的归属，异步操作不能重新推断当前账号。 */
export function saveDraft(draft: LocalDraft): boolean {
  if (!draft.ownerId || draft.ownerId !== getDraftOwnerId()) return false;
  const list = listDrafts(draft.ownerId).filter(item => item.id !== draft.id);
  list.unshift(draft);
  storageUtils.setObject(KEY_PREFIX + draft.ownerId, list);
  return true;
}

export function deleteDraft(id: string, ownerId: DraftOwnerId) {
  storageUtils.setObject(KEY_PREFIX + ownerId, listDrafts(ownerId).filter(item => item.id !== id));
}

/** 仅个人账号正式注销成功调用；退出、切号、登录过期不得调用。 */
export function clearPersonalDrafts(ownerId: DraftOwnerId) {
  if (ownerId.startsWith('personal:')) storageUtils.remove(KEY_PREFIX + ownerId);
}

export function formatDraftTime(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
