import { useSyncExternalStore } from 'react';
import { storage, storageUtils } from '@/utils/storage';
import { messageNow, messageTime } from '@/utils/messageClock';
import { selectIsOperator, type useUserStore } from './user';

export function messageOwner(state: ReturnType<typeof useUserStore.getState>) {
  const id = state.userInfo?.wqUser?.id;
  return state.token && id ? `${selectIsOperator(state) ? 'operator' : 'personal'}:${id}` : '';
}

export interface PrivatePeer {
  jsUserId: number;
  msgNumber?: number;
  sendUserNickname?: string;
  sendUserAvatar?: string;
}

export interface PrivateRow extends PrivatePeer {
  id?: number;
  userId?: number;
  msgType?: number;
  msgTime?: string;
  msgTimeMs?: number;
  sendStatus?: 1 | 2;
  clientMsgId?: string;
  content?: string;
  beMsgStatus?: number;
  noReadCount?: number;
  sendUserRealName?: string;
  sendUsername?: string;
  sendUserType?: number;
  sendAuthRealCard?: number;
  sendCpId?: number;
  sendCpAvatar?: string;
  sendCpLocationVerified?: number;
  pinned?: boolean;
}

export interface FailedMessage {
  localId: string;
  content: string;
  msgType: 1 | 2;
  failedAt: number;
  /** 网络失败的原请求标识，重试沿用。海报生成失败时还未发出请求。 */
  clientMsgId?: string;
  previousId?: number;
}

// 接口 msgTime 只到秒。同秒有更大的服务端消息 ID 时，优先显示随后到来的有效消息。
export function failureIsLatest(failure: FailedMessage, last: number, id?: number) {
  if (failure.previousId != null && id && Math.floor(last / 1000) === Math.floor(failure.failedAt / 1000)) {
    return id <= failure.previousId;
  }
  return failure.failedAt > last;
}

interface LocalThread extends PrivatePeer {
  draft?: { text: string; savedAt: number };
  failures: FailedMessage[];
}

type Threads = Record<number, LocalThread>;
const empty: Threads = {};
const snapshots = new Map<string, Threads>();
const listeners = new Set<() => void>();
const keyFor = (owner: string) => `private.threads.v1.${owner}`;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function localThreads(owner: string): Threads {
  if (!owner) return empty;
  const cached = snapshots.get(owner);
  if (cached) return cached;
  const key = keyFor(owner);
  const threads = storageUtils.getObject<Threads>(key) ?? {};
  // 旧版 key 已按当前身份的用户 ID 区分。旧草稿没有保存时间，沿用会话原排序。
  const prefix = `chat_draft_${owner.split(':')[1]}_`;
  const legacy = storage.getAllKeys().filter(k => k.startsWith(prefix));
  for (const old of legacy) {
    const id = Number(old.slice(prefix.length));
    const text = storageUtils.getString(old);
    if (id && text?.trim() && !threads[id]?.draft) {
      threads[id] = { ...(threads[id] ?? { jsUserId: id, failures: [] }), draft: { text, savedAt: 0 } };
    }
  }
  if (legacy.length) {
    storageUtils.setObject(key, threads);
    legacy.forEach(storageUtils.remove);
  }
  snapshots.set(owner, threads);
  return threads;
}

export function useLocalThreads(owner: string) {
  return useSyncExternalStore(subscribe, () => localThreads(owner));
}

function writeThread(owner: string, peer: PrivatePeer, draft: LocalThread['draft'], failures: FailedMessage[]) {
  if (!owner || !peer.jsUserId) return;
  const next = { ...localThreads(owner) };
  const id = peer.jsUserId;
  const prev = next[id];
  if (!draft && !failures.length) delete next[id];
  else next[id] = {
    jsUserId: id, draft, failures,
    msgNumber: peer.msgNumber ?? prev?.msgNumber,
    sendUserNickname: peer.sendUserNickname || prev?.sendUserNickname,
    sendUserAvatar: peer.sendUserAvatar || prev?.sendUserAvatar,
  };
  if (Object.keys(next).length) storageUtils.setObject(keyFor(owner), next);
  else storageUtils.remove(keyFor(owner));
  snapshots.set(owner, next);
  listeners.forEach(notify => notify());
}

export function saveDraft(owner: string, peer: PrivatePeer, text: string) {
  const thread = localThreads(owner)[peer.jsUserId];
  const value = text.trim() ? text : '';
  if ((thread?.draft?.text ?? '') === value) return;
  writeThread(owner, peer, value ? { text, savedAt: messageNow() } : undefined, thread?.failures ?? []);
}

export function clearPrivateThread(owner: string, peerId: number) {
  writeThread(owner, { jsUserId: peerId }, undefined, []);
}

export function clearDeletedConversation(owner: string, msgNumber: number, peerId?: number) {
  const id = peerId ?? Object.values(localThreads(owner)).find(row => row.msgNumber === msgNumber)?.jsUserId;
  if (id) clearPrivateThread(owner, id);
  refreshPrivateMessages();
}

export function recordFailure(owner: string, peer: PrivatePeer, failure: FailedMessage, sentDraft?: LocalThread['draft']) {
  const thread = localThreads(owner)[peer.jsUserId];
  const failures = (thread?.failures ?? []).filter(f => f.localId !== failure.localId);
  // 失败正文已移入可重发气泡。只能移走本次提交的草稿，保留随后输入的内容。
  writeThread(owner, peer, thread?.draft === sentDraft ? undefined : thread?.draft, [...failures, failure]);
}

export function finishSend(owner: string, peer: PrivatePeer, sentDraft?: LocalThread['draft'], retryId?: string) {
  const thread = localThreads(owner)[peer.jsUserId];
  if (!thread) return;
  const failures = thread.failures.filter(f => f.localId !== retryId);
  writeThread(owner, peer, thread.draft === sentDraft ? undefined : thread.draft, failures);
}

/** 已有确切回执才移除断网气泡，不能按正文匹配（允许连续发送相同文字）。 */
export function reconcileReceipts(owner: string, peer: PrivatePeer, events: { clientMsgId?: string }[]) {
  const thread = localThreads(owner)[peer.jsUserId];
  if (!thread?.failures.length) return;
  const receipts = new Set(events.map(m => m.clientMsgId).filter(Boolean));
  const pending = thread.failures.filter(f => !receipts.has(f.clientMsgId ?? f.localId));
  if (pending.length !== thread.failures.length) writeThread(owner, peer, thread.draft, pending);
}

function preview(content = '', type?: number) {
  if (type === 2 || content.includes('<custom-card>') || (!type && /^\d+&https?:\/\//.test(content))) return '[名片]';
  return content.replace(/[\r\n]+/g, ' ');
}

export function privateConversations(rows: PrivateRow[], threads: Threads, myId?: number) {
  const peers = new Map<number, PrivateRow>();
  for (const row of rows) {
    if (row.msgType != null && row.msgType !== 1 && row.msgType !== 2) continue;
    const id = Number(row.jsUserId);
    if (!peers.has(id)) peers.set(id, row);
  }
  for (const local of Object.values(threads)) {
    if (!peers.has(local.jsUserId)) peers.set(local.jsUserId, local);
  }
  return Array.from(peers.values(), row => {
    const local = threads[row.jsUserId];
    const draft = local?.draft;
    const failure = local?.failures[local.failures.length - 1];
    const last = row.msgTimeMs ?? messageTime(row.msgTime);
    const failed = !!failure && failureIsLatest(failure, last, row.id);
    const activeAt = Math.max(last, failed ? failure.failedAt : 0, draft?.savedAt ?? 0);
    const read = myId != null && Number(row.userId) === myId && row.beMsgStatus === 1;
    const kind = draft ? 'draft' : failed || row.sendStatus === 2 ? 'failed' : read ? 'read' : 'normal';
    const summary = draft ? draft.text.replace(/[\r\n]+/g, ' ') : failed
      ? preview(failure.content, failure.msgType) : preview(row.content, row.msgType);
    return { ...row, kind, summary, activeAt };
  }).sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.activeAt - a.activeAt ||
    (b.id ?? 0) - (a.id ?? 0) || b.jsUserId - a.jsUserId);
}

export type PrivateConversation = ReturnType<typeof privateConversations>[number];

const refreshListeners = new Set<(incoming: boolean) => void>();
export function onPrivateRefresh(listener: (incoming: boolean) => void) {
  refreshListeners.add(listener);
  return () => { refreshListeners.delete(listener); };
}
export function refreshPrivateMessages(incoming = false) {
  refreshListeners.forEach(refresh => refresh(incoming));
}
