import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { storage, storageUtils } from '@/utils/storage';

const mmkvStorage = {
  getItem: (name: string) => storage.getString(name) ?? null,
  setItem: (name: string, value: string) => storage.set(name, value),
  removeItem: (name: string) => storage.remove(name),
};

export interface WqUser {
  id?: number;
  lcNo?: string | null;
  username?: string;
  nickname?: string;
  avatar?: string;
  des?: string;
  /** 后端实为 Integer（0/1），历史类型写成 boolean；判定请用真值（!!x 或 Number(x)===1） */
  authRealCard?: number | boolean;
  /** 实名认证通过时间（身份标识「认证账号」弹窗用；sql/54 起后端下发，历史数据为空） */
  authRealTime?: string;
  /** 后端实为 Integer（0/1），历史类型写成 boolean；判定请用真值（!!x），不要用 === true */
  authCompany?: number | boolean;
  authPosition?: boolean;
  userType?: number;
  province?: string;
  city?: string;
  district?: string;
  address?: string;
  email?: string;
  /** 手机号（/user/base/info 返回，登录手机号自动绑定落库 wq_user.mobile） */
  mobile?: string;
  /** 微信小程序/APP 微信 openid（非空即已绑定微信；无昵称字段，仅作绑定态展示） */
  xcxOpenid?: string;
  position?: string;
  nameZh?: string;
  nameEn?: string;
  /** 性别：0未知 1男 2女 */
  gender?: number;
  /** 生日（秒级时间戳，后端暂不持久化修改） */
  birthday?: number;
  cpId?: number;
  cpName?: string;
  /** 所属企业 Logo（待后端在用户聚合信息中补充） */
  cpAvatar?: string;
  /** 隐私开关（1公开 0关闭）：我的动态 */
  bbsShow?: number;
  /** 我的点赞 */
  isLikePrivate?: number;
  /** 我的收藏 */
  isFavoritePrivate?: number;
  /** 我的关注 */
  isFollowShow?: number;
  /** 我的粉丝 */
  isFansShow?: number;
  /** AI产业连接开关（主开关）：0关 1开（默认），控制新发动态默认参与AI分析 */
  aiConnectDefault?: number;
  /** 分析我的公开动态开关：0关 1开（默认） */
  aiAnalyzeBbs?: number;
  /** 为我推荐企业与机会开关：0关 1开（默认） */
  aiRecommendOpp?: number;
  /** 实名认证状态：0未认证 1已认证 2待审核 3未通过（小程序认证中心以此为判断依据） */
  authStatus?: number;
  /** 真实姓名（实名认证通过后返回） */
  realName?: string;
}

export interface UserInfo {
  wqUser?: WqUser;
  followCount?: number;
  fansCount?: number;
  /** 互关数（后端暂未返回时前端展示 '-'） */
  mutualFollowCount?: number;
  bbsCount?: number;
  likeCount?: number;
  favoriteCount?: number;
  /** 我的名片数量（有效名片 status=1） */
  cardCount?: number;
  /** 名片总数量上限（base_config USER_MAX_LIMIT，未配置或非法时为 0） */
  cardMaxLimit?: number;
  /** 收藏的名片数量 */
  favoriteCardCount?: number;
  /** 发布的动态总数量（不含草稿与已删除） */
  bbsTotalCount?: number;
  /** 动态获得的总点赞数量 */
  totalLikeCount?: number;
  /** 动态被收藏的总数量 */
  totalFavoriteCount?: number;
  cpId?: number;
  cpName?: string;
  /** 所属企业 Logo */
  cpAvatar?: string;
  /** 所属企业已通过实地核查=1（金V判定） */
  cpLocationVerified?: number;
  /** 员工加入企业时间（wq_company_user.create_time，「认证账号」弹窗员工变体用） */
  cpJoinTime?: string;
  /** 企业认证状态（1已认证；后端 UserInfoVo 已补，Redis 缓存最长 12h 生效） */
  cpCheckStatus?: number;
  /** 是否企业管理员（1是 0否） */
  isManager?: number;
  /** 是否企业超级管理员（1是 0否） */
  isMaster?: number;
  /** 是否业务员：0否 1一级业务员 2二级业务员（万企分公司员工，/user/base/info 返回；
   *  业务员工作台入口按此显隐，对齐小程序 moreSets 的展客管理判断） */
  isYwy?: number;
  /** 企业内职位名称 */
  position?: string;
  /** 企业名片公开开关（1公开 0关闭） */
  isCpShow?: number;
}

/**
 * 企业运营号（影子号）可切换账号项（/auth/switchList 返回）。
 * 影子号是 wq_user 真实行（userType=1），无手机号/微信，不能登录，只能由绑定人切号进入。
 */
export interface OperatorAccount {
  /** 影子号 userId，/auth/switchAccount 必传 */
  targetUserId: number;
  /** 所属企业 ID */
  cpId: number;
  /** 1 普通运营者 / 2 超管运营者 */
  role: number;
  roleName?: string;
  /** 展示名（影子号自有昵称，创建时录入，不跟随绑定人） */
  nickname?: string;
  realName?: string;
  avatar?: string;
  /** 影子号职位名列表（切号弹窗副标题「企业名·职位」数据源） */
  positions?: string[];
  /** 企业名称（用于拼接「@企业名」） */
  companyName?: string;
  /** 未读消息总数（留言+系统+互动，与 /message/count 同口径；弹窗行红点/数字） */
  unreadCount?: number;
}

interface UserState {
  /** 当前活跃 token（个人号或运营号；请求层只读它，对身份无感知） */
  token: string | null;
  userInfo: UserInfo | null;
  /** 个人号 token（切入运营号后暂存于此，切回时恢复；个人号身份时为 null） */
  personalToken: string | null;
  /** 切入运营号前保存个人资料，切回时立即恢复，避免短暂串号。 */
  personalUserInfo: UserInfo | null;
  /** 各运营号最近一次拉到的完整资料缓存（key=影子号 userId 字符串）：切号瞬间先恢复完整资料，接口返回后再覆盖 */
  operatorInfoCache: Record<string, UserInfo>;
  operatorSessionExpired: boolean;
  invalidateOperatorSession: () => void;
  /** 运营号 token（个人号身份时为 null） */
  operatorToken: string | null;
  /** 当前身份：personal 个人号 / operator 企业运营号 */
  currentAccount: 'personal' | 'operator';
  /** 当前运营号快照（切号时从 switchList 带入；个人号身份时为 null） */
  operatorAccount: OperatorAccount | null;
  /** 我可切换的运营号列表（/auth/switchList，个人号身份下维护） */
  switchList: OperatorAccount[];
  setToken: (token: string | null) => void;
  setUserInfo: (info: UserInfo | null) => void;
  setSwitchList: (list: OperatorAccount[]) => void;
  /** 切入运营号：保存个人号 token，换上运营号 token（/auth/switchAccount 成功后调用） */
  switchToOperator: (account: OperatorAccount, operatorToken: string) => void;
  /** 切回个人号：直接换回本号 token，无需调接口 */
  switchToPersonal: () => void;
  /** 登录个人号成功后调用：重置一切切号状态（新账号绑定关系以 switchList 重新拉取为准） */
  resetIdentity: () => void;
  /** 退出登录 = 设备整体登出：双 token 与身份状态全清 */
  logout: () => void;
}

export const useUserStore = create<UserState>()(
  persist(
    set => ({
      token: null,
      userInfo: null,
      personalToken: null,
      personalUserInfo: null,
      operatorInfoCache: {},
      operatorSessionExpired: false,
      invalidateOperatorSession: () => {
        storageUtils.remove('token');
        set({ token: null, operatorToken: null, operatorSessionExpired: true });
      },
      operatorToken: null,
      currentAccount: 'personal',
      operatorAccount: null,
      switchList: [],
      setToken: token => {
        if (token) {
          storageUtils.set('token', token);
        } else {
          storageUtils.remove('token');
        }
        set({ token });
      },
      setUserInfo: userInfo => {
        if (userInfo) {
          storageUtils.set('userInfo', JSON.stringify(userInfo));
        } else {
          storageUtils.remove('userInfo');
        }
        set(state => {
          if (!userInfo) return { userInfo };
          if (state.currentAccount === 'operator' && userInfo.wqUser?.id) {
            return {
              userInfo,
              operatorInfoCache: {
                ...(state.operatorInfoCache || {}),
                [String(userInfo.wqUser.id)]: userInfo,
              },
            };
          }
          // 个人号资料同步进个人快照，保证切回个人号时 localStorage/快照与当前一致
          if (state.currentAccount === 'personal' && Number(userInfo.wqUser?.userType) !== 1) {
            return { userInfo, personalUserInfo: userInfo };
          }
          return { userInfo };
        });
      },
      setSwitchList: switchList => set({ switchList }),
      switchToOperator: (account, operatorToken) => {
        set(state => {
          // 从个人号切入时暂存个人号 token/资料；运营号之间互切保留已有个人快照，不覆盖、不闪个人身份
          const personalToken = state.currentAccount === 'personal' ? state.token : state.personalToken;
          const personalUserInfo = state.currentAccount === 'personal' ? state.userInfo : state.personalUserInfo;
          // 先放目标运营号的乐观资料（switchList 快照 + 上次完整资料缓存），与 operatorToken 原子切换：
          // 既不展示旧账号资料，也绝不出现 token 有值但 userInfo=null 的「未登录/蓝底默认头像」空窗。
          const cached = state.operatorInfoCache?.[String(account.targetUserId)];
          const cachedWq = cached?.wqUser;
          const name = account.nickname || account.realName || cachedWq?.username || cachedWq?.nickname || '运营号';
          const avatar = account.avatar || cachedWq?.avatar;
          const position = account.positions?.[0] ?? cached?.position ?? cachedWq?.position;
          const optimisticInfo: UserInfo = {
            ...cached,
            wqUser: {
              ...cachedWq,
              id: account.targetUserId,
              username: name,
              nickname: account.nickname || cachedWq?.nickname || name,
              realName: account.realName ?? cachedWq?.realName,
              avatar,
              userType: 1,
              cpId: account.cpId ?? cachedWq?.cpId,
              cpName: account.companyName || cachedWq?.cpName,
              position,
            },
            cpId: account.cpId ?? cached?.cpId,
            cpName: account.companyName || cached?.cpName,
            position,
            isMaster: account.role === 2 ? 1 : 0,
          };
          if (operatorToken) {
            storageUtils.set('token', operatorToken);
          }
          storageUtils.setObject('userInfo', optimisticInfo);
          return {
            personalToken,
            personalUserInfo,
            userInfo: optimisticInfo,
            operatorSessionExpired: false,
            operatorToken,
            operatorAccount: account,
            currentAccount: 'operator' as const,
            token: operatorToken,
          };
        });
      },
      switchToPersonal: () => {
        set(state => {
          const personalToken = state.personalToken;
          if (personalToken) {
            storageUtils.set('token', personalToken);
          } else {
            storageUtils.remove('token');
          }
          const userInfo = state.personalUserInfo ?? null;
          if (userInfo) storageUtils.setObject('userInfo', userInfo);
          else storageUtils.remove('userInfo');
          return {
            token: personalToken,
            userInfo,
            personalUserInfo: null,
            operatorSessionExpired: false,
            personalToken: null,
            operatorToken: null,
            operatorAccount: null,
            currentAccount: 'personal' as const,
          };
        });
      },
      resetIdentity: () =>
        set({
          personalToken: null,
          personalUserInfo: null,
          operatorInfoCache: {},
          operatorSessionExpired: false,
          operatorToken: null,
          currentAccount: 'personal',
          operatorAccount: null,
          switchList: [],
        }),
      logout: () => {
        storageUtils.remove('token');
        storageUtils.remove('userInfo');
        set({
          token: null,
          userInfo: null,
          personalToken: null,
          personalUserInfo: null,
          operatorInfoCache: {},
          operatorSessionExpired: false,
          operatorToken: null,
          currentAccount: 'personal',
          operatorAccount: null,
          switchList: [],
        });
      },
    }),
    {
      name: 'user-storage',
      storage: createJSONStorage(() => mmkvStorage),
    },
  ),
);

/** 当前是否企业运营号（影子号）身份：以本地切号标记为准，userType=1 兜底（冷启动恢复后两者一致） */
export const selectIsOperator = (s: UserState) =>
  s.currentAccount === 'operator' || s.userInfo?.wqUser?.userType === 1;
/** 当前是否超管运营者身份（运营者管理/成员审核等超管专属入口的判定） */
export const selectIsMasterOperator = (s: UserState) =>
  selectIsOperator(s) && (s.operatorAccount?.role === 2 || s.userInfo?.isMaster === 1);
/** 当前是否普通运营者身份 */
export const selectIsNormalOperator = (s: UserState) =>
  selectIsOperator(s) && !selectIsMasterOperator(s);
