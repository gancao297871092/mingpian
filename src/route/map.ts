import type { NavigatorScreenParams } from '@react-navigation/native';
import type { LocalDraft } from '@/utils/draftStore';
import type { SignalIntentDraft, TouchSummary } from '@/pages/link/signalDraft';

export type RootStackParamList = {
  MainTabs: NavigatorScreenParams<MainTabParamList> | undefined;
  login: undefined;
  otherLogin: undefined;
  agreement: { type: 'userSure' | 'privates' | 'cardSure' | 'cpSure' | 'communityGuidelines' | 'cancelNotice' | 'personalInfoCollect' | 'thirdInfoShare'; title?: string };
  cardDetail: { id: string | number; userId?: string | number };
  myCard: undefined;
  /** 名片夹（收藏的名片列表，左滑分享/删除） */
  cardList: undefined;
  editCard: { id?: string | number };
  /** 名片预览主页（创建/编辑流程最后一步，mode 区分按钮文案与确认弹窗） */
  viewCard: { id: string | number; mode?: 'add' | 'update' };
  addItem: { itemId?: string | number; cardId?: string | number; userId?: string | number; pjId?: string | number };
  richTextEdit: { initialHtml?: string; placeholder?: string; title?: string };
  /** 创建/编辑能力卡（figma 42.创建能力卡；传 id 为编辑） */
  capCardEdit: { id?: number } | undefined;
  publishLongText: { initialHtml?: string; insertOnMount?: string; simple?: boolean; hideTopic?: boolean; title?: string } | undefined;
  publish: { draft?: LocalDraft; editBbsId?: number } | undefined;
  publishCover: { videoUri: string; ratio?: '3:4' | '16:9'; title?: string };
  draftBox: undefined;
  /** 私密动态（我的-发布 tab 顶部入口；/my/bbs/list visibility=2） */
  privateBbs: undefined;
  bbsDetail: {
    id: string;
    isFollowed?: boolean;
    fromMy?: boolean;
    /** 外部跳转定位高亮的评论 id（如点赞列表点入）；为二级回复时 highlightParentId 带一级父评论 id */
    highlightCommentId?: string;
    highlightParentId?: string;
  };
  bbsShareImage: { id: string };
  search: { initialKeyword?: string } | undefined;
  editProfile: undefined;
  userHome: { userId?: number; preview?: boolean } | undefined;
  settings: undefined;
  accountSecurity: undefined;
  accountCancelWarning: undefined;
  /** 注销账号-条件检测（入参为 cancel/check 返回的各 passed 项，0=未通过，仅展示未通过卡） */
  accountCancelCheck: { punishPassed?: number; superAdminPassed?: number; onlyMemberPassed?: number; operatorPassed?: number } | undefined;
  accountCancelVerify: undefined;
  verifyIdentity: { scene?: 'changePhone' | 'resetPassword' } | undefined;
  changePhoneVerify: { scene?: 'changePhone' | 'resetPassword' } | undefined;
  bindPhone: { ticket?: string; mode?: 'bind' } | undefined;
  changePassword: { hasPassword?: boolean } | undefined;
  certificationCenter: undefined;
  generalSettings: undefined;
  defaultHomeSetting: undefined;
  privacySettings: undefined;
  helpCenter: undefined;
  aboutUs: undefined;
  wechatAuth: { code?: string } | undefined;
  wechatBoundOther: { code?: string } | undefined;
  wechatBindSuccess: undefined;
  editName: undefined;
  editBio: undefined;
  reportBbs: { id: string };
  companyPage: { id: string | number; userId?: string | number };
  /** 企业官网（figma 10/企业官网普通版 2932:6801 / 企业官网升级版 2932:6699；按 mainType 渲染免费/升级版） */
  companyWebsite: { id: string | number; userId?: string | number; fromShare?: number | string };
  certification: { openIndex?: number };
  follows: { tab?: 'mutual' | 'follow' | 'fans'; userId?: number; nickname?: string; followShow?: number; fansShow?: number } | undefined;
  workbench: undefined;
  touchTasks: { tab?: 'todo' | 'sent' | 'viewed' } | undefined;
  touchTaskDetail: { id: string | number };
  browseHistory: undefined;
  browseHistorySearch: undefined;
  companyManage: undefined;
  /** 解散企业-重要提醒（超管） */
  enterpriseCancelWarning: undefined;
  /** 解散企业-身份验证（超管） */
  enterpriseCancelVerify: undefined;
  companyInfo: undefined;
  /** 模块编辑：id 为模块 mdId（新增时先调 moduleAdd 拿到 id 再进入） */
  companyModuleEdit: { id?: number | string } | undefined;
  /** 联系方式编辑：无按 id 查询接口，列表项字段带入回显（对齐小程序 editContact） */
  companyContactEdit: { id?: number | string; name?: string; position?: string; phone?: string } | undefined;
  companyMembers: undefined;
  companyMemberAudit: undefined;
  /** 运营者管理（超管运营者专属；PRD V3.0） */
  companyOperators: undefined;
  /** 新建/编辑运营号（figma 4255:7840；传 operatorUserId 为编辑模式，role=2 超管席位绑定行锁定） */
  companyOperatorCreate:
    | {
        operatorUserId?: number;
        nickname?: string;
        positions?: string[];
        role?: number;
        bindUserId?: number;
        bindName?: string;
        bindAvatar?: string;
      }
    | undefined;
  /** 运营号职位编辑（figma 职位编辑 4255:9021；新建模式经 callbackKey 回传，编辑模式直接调 operator/update） */
  companyOperatorPositions: { operatorUserId?: number; initial?: string[]; callbackKey?: string };
  companyCapCards: undefined;
  companyJoin: undefined;
  /** 对齐小程序 apply.vue：type=1申请职位 2职位变更申请 3编辑职位（2/3 需 position 回显，3 需 userId） */
  companyApply: { cpId: string | number; type?: '1' | '2' | '3'; position?: string; userId?: string | number };
  companyRealName: undefined;
  companyCert: undefined;
  /** 企业查询（快启API）：未入驻企业信息入口 */
  companySearch: undefined;
  /** 未入驻企业信息（figma 1954:6162）：source=api 时 id 为快启API企业id；source=collect 时 id 为采集记录id */
  unjoinedCompanyInfo: { id: string | number; source?: 'api' | 'collect' };
  /** 高级版企业信息：已认证企业（cpSource=AUTH_SUCCESS） */
  companyAdvancedInfo: { id: string | number; userId?: string | number };
  /** 普通版企业信息：已录入未认证企业（占位） */
  companyNormalInfo: { id: string | number; name?: string };
  /** 我要纠错：collectId 为企业采集记录id */
  companyErrorCorrection: { collectId?: number } | undefined;
  /** 创建合作信号（figma 51.创建合作信号 2793:6959；传 id 为编辑模式，标题变为编辑合作信号并回显） */
  createCooperationSignal: { id?: string } | undefined;
  /** 创建合作意向书（figma 40.创建合作意向书 251:1945 / 44.已填写 262:2127）：draft=true 时只保存到信号草稿；intent 为编辑回显 */
  createCooperationIntent: {
    opportunityId?: number | string;
    receiverCpId?: number | string;
    draft?: boolean;
    intent?: SignalIntentDraft;
  } | undefined;
  /** 选择动态（figma 1291:4985）：企业主页动态最多选 3 条关联，cpId 缺省取当前用户企业 */
  selectBbs: { cpId?: number | string } | undefined;
  /** 搜索动态（figma 1599:5270）：企业主页动态按 search 关键词搜索并多选 */
  selectBbsSearch: { cpId?: number | string } | undefined;
  /** 合作信号预览（figma 53.合作信号预览2 2793:7116） */
  cooperationSignalPreview: { id?: string; targetDesc: string; intent?: SignalIntentDraft } | undefined;
  /** 我的信号（figma 50.我的信号 2805:8180） */
  mySignals: undefined;
  /** 信号进展·触达中（figma 2805:7992） */
  signalProgress: { id: string };
  /** 查看结果记录·已结束（figma 2805:8070） */
  signalResult: { id: string };
  /** 合作中心/我的商机（figma 56.我的商机 2793:6369 等 5 态；tab 指定显示企业合作池 pool 或我的合作 mine，缺省 pool） */
  myOpportunities: { tab?: 'pool' | 'mine' } | undefined;
  /** 商机详情（figma 62.商机详情 402:2051） */
  opportunityDetail: { opportunityId?: number | string } | undefined;
  /** AI发现-方向推荐（figma 5.AI发现 53:911） */
  aiDiscoveries: undefined;
  /** AI洞察（figma 516:3407）：动态详情「AI识别到N个合作商机」入口；feed* 为来源动态信息，items 为详情接口 aiInsight 直传 */
  aiInsight: {
    bbsId: string;
    feedTitle?: string;
    feedAuthor?: string;
    feedCompany?: string;
    feedCover?: string;
    items?: { opportunityId: number; title: string; stage?: string; analysis?: string }[];
  } | undefined;
  /** 产业正在发生（figma 61.产业正在发生 387:2375） */
  industryHappening: undefined;
  /** 产业正在发生-搜索合作机会（46.搜索-筛选/搜索结果，仅关键词查询；keyword 预填并直接搜索） */
  happeningSearch: { keyword?: string } | undefined;
  /** 申请平台协助（figma 63.申请平台协助 402:2577） */
  platformAssist: { opportunityId?: number | string; signalId?: number | string } | undefined;
  /** 潜在合作方向-方向详情（figma 49.潜在合作方向 295:2760） */
  directionDetail: { opportunityId?: number | string } | undefined;
  /** 合作意向书-查看（figma 37.合作意向书 222:1542）：intentId 走详情接口，signalId 为信号预览态；taskId/deliveryId 为分享来源可选透传参数 */
  cooperationIntentView: { intentId?: number | string; signalId?: string; showShare?: boolean; taskId?: number | string; deliveryId?: number | string } | undefined;
  /** 修改触达摘要（figma 54.修改触达摘要 327:2236） */
  editTouchSummary: { summary?: TouchSummary } | undefined;
  /** 填写说明（figma 55.填写说明 329:2395） */
  fillGuide: undefined;
  /** 32.消息详情（留言模式会话；userId=对方用户ID，msgNumber=已有会话号可选） */
  messageDetail: { userId: number; msgNumber?: number; name?: string; avatar?: string } | undefined;
  /** 38.评论与回复（互动消息详情，figma 234:1448） */
  interactionComment: { invisible?: boolean } | undefined;
  /** 39.点赞与收藏（互动消息详情，figma 251:1790） */
  interactionLike: undefined;
  /** 新增关注（互动消息详情，由点赞与关注拆出；/interaction/follow/list） */
  interactionFollow: undefined;
  /** 系统消息详情（figma 31 卡片「查看详情」；item 为列表项直传用于首屏渲染） */
  sysMessageDetail: { id: number | string; item?: any };
};

export type MainTabParamList = {
  home: undefined;
  link: undefined;
  /** 消息中心；tab 指定初始子 tab（推送点击跳转用：interaction 互动 / system 系统 / private 私信） */
  message: { tab?: 'private' | 'interaction' | 'system' } | undefined;
  my: undefined;
};
