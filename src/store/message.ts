import { create } from 'zustand';
import { API } from '@/api';
import { setIconBadge } from '@/native/JPush';
import { useUserStore } from '@/store/user';

/** 逐账号未读（含个人号与有效运营号，保留零未读账号） */
export interface AccountUnread {
  userId: number;
  unreadCount: number;
}

interface MessageUnreadState {
  /** 当前身份未读总数（私信+系统+互动，/message/badge 的 currentUnreadCount），驱动底部 tab 红点 */
  unreadCount: number;
  /** 账号组其余账号未读合计（切号入口红点） */
  otherUnreadCount: number;
  /** 账号组逐账号未读（切号弹窗行展示备用） */
  accounts: AccountUnread[];
  /** 拉取角标快照并同步桌面角标（未登录时清零，静默失败保留上次数字） */
  fetchUnread: () => Promise<void>;
  /** 本地直接修正（如「全部已读」后即时清零对应部分前的兜底） */
  setUnread: (count: number) => void;
}

/** 桌面角标 = 账号组未读合计（极光原生上限 99） */
function applyIconBadge(badgeCount: number): void {
  setIconBadge(Math.min(99, Math.max(0, badgeCount)));
}

/** 请求序号：换号/退出后丢弃过期返回，防止旧请求恢复旧角标（JPUSH-BADGE-GUIDE §4） */
let fetchSeq = 0;

export const useMessageUnreadStore = create<MessageUnreadState>()(set => ({
  unreadCount: 0,
  otherUnreadCount: 0,
  accounts: [],
  fetchUnread: async () => {
    if (!useUserStore.getState().token) {
      set({ unreadCount: 0, otherUnreadCount: 0, accounts: [] });
      applyIconBadge(0);
      return;
    }
    const seq = ++fetchSeq;
    try {
      const res = await API.message.badge();
      if (seq !== fetchSeq || !useUserStore.getState().token) return;
      if (res.code !== '200' || !res.data) return;
      const badgeCount = Number(res.data.badgeCount) || 0;
      set({
        unreadCount: Number(res.data.currentUnreadCount) || 0,
        otherUnreadCount: Number(res.data.otherUnreadCount) || 0,
        accounts: Array.isArray(res.data.accounts) ? res.data.accounts : [],
      });
      applyIconBadge(badgeCount);
    } catch {
      // 静默：失败保留上次数字，恢复网络后由轮询/回前台触发刷新
    }
  },
  setUnread: count => set({ unreadCount: Math.max(0, count) }),
}));

// 退出登录（token 由有到无）即清零并擦除桌面角标
useUserStore.subscribe((state, prev) => {
  if (prev.token && !state.token) {
    fetchSeq++;
    useMessageUnreadStore.setState({ unreadCount: 0, otherUnreadCount: 0, accounts: [] });
    applyIconBadge(0);
  }
});
