import { create } from 'zustand';
import { API } from '@/api';
import { useUserStore } from '@/store/user';

interface CompanyState {
  /** 成员审核待处理数（仅超管运营者有意义；/company/manager/tips companyUserAuthCount） */
  memberAuditCount: number;
  /** 企业合作池待接手数量（/company/manager/tips companyWorkCount） */
  poolCount: number;
  memberKeyword: string;
  /** 业务员工作台待触达数（/sales/task/count pending，我的页入口角标） */
  workbenchTodo: number;
  setMemberAuditCount: (count: number) => void;
  setPoolCount: (count: number) => void;
  setMemberKeyword: (keyword: string) => void;
  setWorkbenchTodo: (count: number) => void;
  /** 拉取「我的」tab 红点所需角标（企业管理审核数 + 业务员工作台待触达），未登录/无身份清零 */
  fetchMineBadges: () => Promise<void>;
}

/**
 * 企业管理入口与底部「我的」红点共用内部待处理数量。
 * PRD V3.0 角标公式：超管运营者=成员审核+合作池待接手；普通运营者=合作池待接手；个人号无企业角标。
 */
export const selectCompanyPendingCount = (state: CompanyState) =>
  state.memberAuditCount + state.poolCount;

export const useCompanyStore = create<CompanyState>(set => ({
  memberAuditCount: 0,
  poolCount: 0,
  memberKeyword: '',
  workbenchTodo: 0,
  setMemberAuditCount: memberAuditCount => set({ memberAuditCount }),
  setPoolCount: poolCount => set({ poolCount }),
  setMemberKeyword: memberKeyword => set({ memberKeyword }),
  setWorkbenchTodo: workbenchTodo => set({ workbenchTodo }),
  fetchMineBadges: async () => {
    const { token, userInfo, currentAccount } = useUserStore.getState();
    const isOperator = currentAccount === 'operator' || userInfo?.wqUser?.userType === 1;
    if (!token) {
      set({ memberAuditCount: 0, poolCount: 0, workbenchTodo: 0 });
      return;
    }
    // 企业管理角标：仅运营号身份拉取（PRD V3.0：成员审核/合作池均收敛至运营号；个人号无企业角标）
    if (isOperator && userInfo?.cpId) {
      try {
        const r = await API.company.managerTips();
        if (r.code === '200' && r.data) {
          set({
            memberAuditCount: r.data.companyUserAuthCount ?? 0,
            poolCount: r.data.companyWorkCount ?? 0,
          });
        }
      } catch {
        // 静默：角标失败不影响主流程
      }
    } else {
      set({ memberAuditCount: 0, poolCount: 0 });
    }
    // 工作台待触达：仅个人号业务员拉取（运营号无业务员工作台），非业务员清零
    if (!isOperator && userInfo?.isYwy) {
      try {
        const r = await API.salesTask.count();
        set({ workbenchTodo: r.data?.pending ?? 0 });
      } catch {
        // 静默
      }
    } else {
      set({ workbenchTodo: 0 });
    }
  },
}));
