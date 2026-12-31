import { request } from '@/utils/request';
import { clearDeletedConversation, messageOwner } from '@/store/privateMessages';
import { useUserStore } from '@/store/user';

export namespace API {
  export namespace auth {
    export interface LoginResult {
      token: string;
      userId: number;
    }

    export function wechatCode(data: { code: string }) {
      return request.post<LoginResult>(
        '/auth/wechat/code', data,
      );
    }

    export function smsSend(data: { phone: string }) {
      return request.post<{ authCode: string }>('/auth/sms/send', data);
    }
    export function login(data: { phone: string; authCode: string; code: string }) {
      return request.post<{ token: string; userId: number }>('/auth/login', data);
    }

    /** 阿里云一键登录：客户端 SDK 取到的认证 token 换登录态（后端 GetMobile 换手机号并自动注册）。
     *  后端需取号+登录/注册+写库，超时固定 15s（不随全局配置收紧），避免客户端先于后端超时 */
    export function oneclick(data: { token: string; userAuthorization?: string }) {
      return request.post<LoginResult>('/auth/oneclick', data, { timeout: 15000 });
    }

    /**
     * 首次绑定手机号（合规要求：未实名且未绑手机时，私信/评论/发布前引导绑定）
     * - 一键绑定：传 { token }（一键登录运营商 token，后端 GetMobile 换号，免短信）
     * - 短信绑定：传 { phone, authCode, code }（authCode 来自 /auth/sms/send）
     * 仅当前账号未绑定手机号时可用；已绑定/手机号被占用由后端 msg 提示。
     * 一键绑定同样涉及取号+写库，超时固定 15s（不随全局配置收紧），避免客户端先于后端超时
     */
    export function mobileBind(data: { token?: string; phone?: string; authCode?: string; code?: string }, authToken?: string) {
      return request.post<any>('/auth/mobile/bind', data, { timeout: 15000, authToken });
    }

    /** 我可切换的企业运营号列表（切号弹窗数据源；list 为空=没有可切换的运营号） */
    export function switchList(authToken?: string) {
      return request.get<{ list: import('@/store/user').OperatorAccount[] }>('/auth/switchList', { authToken });
    }
    /**
     * 切号：后端校验通过后签发影子号新 token。
     * authToken 可显式指定个人号凭证（运营号互切时直接携带暂存的 personalToken 调接口，无需先把当前身份切回个人号）。
     * 切回个人号无需调接口，直接换回本地保存的个人号 token（useUserStore.switchToPersonal）。
     * 失败 msg 由拦截器直接弹提示（目标非运营号/已停用/未绑定你/已离职）。
     */
    export function switchAccount(data: { targetUserId: number }, authToken?: string) {
      return request.post<{ token: string; userId: number; cpId: number }>(
        '/auth/switchAccount',
        data,
        authToken ? { authToken } : undefined,
      );
    }
  }

  export namespace message {
    export interface ChatEvent {
      id: number;
      msgNumber: number;
      userId: number;
      beUserId: number;
      content: string;
      msgTime: string;
      msgTimeMs?: number;
      msgType?: number;
      beMsgStatus?: number | null;
      sendStatus?: 1 | 2;
      failCode?: 'STRANGER_LIMIT' | 'BLOCKED_BY_OTHER' | 'BLOCKED_BY_ME';
      failReason?: string;
      replacesId?: number | null;
      clientMsgId?: string;
    }
    export interface ChatGate {
      showRuleTip?: boolean;
      ruleTip?: string;
      mobileBound?: boolean;
    }
    /** 打开留言会话（初始/加载更多共用：不传 lastId 拉最新一页，传 lastId 往前翻；pageSize 默认服务端 10，App 传 20；服务端顺带把己方未读置已读） */
    export function open(data: { userId?: number; msgNumber?: number; lastId?: number; pageSize?: number }) {
      return request.post<ChatEvent[]>('/message/open', data, { handleBusinessError: true });
    }
    /** 成功响应中 sendStatus=2 是仅发送方可见的失败事件。网络重试复用 clientMsgId。 */
    export function send(data: { beUserId: number; content: string; clientMsgId: string; msgType: 1 | 2 }) {
      return request.post<ChatEvent>('/message/send', data, { handleBusinessError: true });
    }
    export function resend(data: { messageId: number; clientMsgId: string }) {
      return request.post<ChatEvent>('/message/resend', data, { handleBusinessError: true });
    }
    /** 只在进入私信详情页时读取规则，额度和黑名单由发送接口实时判定。 */
    export function check(params: { beUserId: number | string }) {
      return request.get<ChatGate>('/message/check', { params, handleBusinessError: true });
    }
    /** 私信会话列表（figma 29.消息-私信；list 项含 cpName/sendUserNickname/sendUserAvatar/noReadCount/msgTime/content） */
    export function list(data?: { pageNum?: number; pageSize?: number }) {
      return request.post<{ list: any[]; total: number }>('/message/list', data ?? {});
    }
    /** 私信整页已读（头部「全部已读」私信 tab；后端改造项，见 wanq-app MESSAGE-CENTER-CHANGES.md 3.4） */
    export function readAllPrivate() {
      return request.get<any>('/message/readAllPrivate');
    }
    /** 删除私信会话（msgNumber 维度，服务端 del_ids 软删） */
    export async function del({ msgNumber, peerId }: { msgNumber: number; peerId?: number }) {
      const owner = messageOwner(useUserStore.getState());
      const result = await request.get<any>('/message/del', { params: { msgNumber } });
      clearDeletedConversation(owner, msgNumber, peerId);
      return result;
    }
    /** 互动 tab 聚合（评论与回复/点赞与收藏/关注 三组未读数+最新摘要） */
    export function interactionSummary() {
      return request.get<{
        commentUnread?: number;
        commentLastContent?: string | null;
        commentLastTime?: string | null;
        /** 点赞组未读（后端已收窄为只看点赞 type 3，不含关注） */
        likeUnread?: number;
        likeLastContent?: string | null;
        likeLastTime?: string | null;
        /** 关注组（新增）：未读数 + 最新摘要 + 时间 */
        followUnread?: number;
        followLastContent?: string | null;
        followLastTime?: string | null;
      }>('/message/interaction/summary');
    }
    /** 互动按组已读（group: comment 评论与回复 / like 点赞与收藏 / follow 关注） */
    export function interactionRead(data: { group: 'comment' | 'like' | 'follow' }) {
      return request.post<any>('/message/interaction/read', data);
    }
    /** 未读消息总数（底部 tab 红点；后端改造项 3.7 后含互动未读） */
    export function count() {
      return request.get<number>('/message/count');
    }
    /**
     * 角标快照（JPUSH-BADGE-GUIDE）：badgeCount 桌面角标（账号组=个人号+有效运营号求和）、
     * currentUnreadCount 当前身份未读（底部消息 tab）、otherUnreadCount 切号入口、accounts 逐账号（切号弹窗行）。
     */
    export function badge() {
      return request.get<{
        badgeCount: number;
        currentUnreadCount: number;
        otherUnreadCount: number;
        accounts: { userId: number; unreadCount: number }[];
      }>('/message/badge');
    }
    /** 系统消息未读数+最后一条 */
    export function sys() {
      return request.get<{ sysCount: number; lastMsg: SysMessage | null }>('/message/sys');
    }
    /** 系统消息分页（figma 31.消息-系统） */
    export function sysPage(data?: { pageNum?: number; pageSize?: number }) {
      return request.post<{ list: SysMessage[]; total: number; pageNum: number; pages: number }>(
        '/message/sysPage',
        data ?? {},
      );
    }
    /** 系统消息详情 */
    export function sysOne(params: { id: number | string }) {
      return request.get<SysMessage>('/message/sysOne', { params });
    }
    /** 系统消息单条已读 */
    export function sysReadOne(params: { id: number | string }) {
      return request.get<any>('/message/readOne', { params });
    }
    /** 系统消息全部已读 */
    export function sysReadAll() {
      return request.get<any>('/message/readAll');
    }
    /** 系统消息（sys_inner_message） */
    export interface SysMessage {
      id: number;
      msgCode?: string;
      /** 系统消息展示分类（枚举名，如 COMPANY_AUTH；旧消息按 msgCode 动态解析） */
      category?: string;
      /** 分类中文名（企业认证中心/企业管理/账号安全中心/内容管理/平台治理/意见反馈/供需通/商机中心/业务员工作台/系统通知） */
      categoryName?: string;
      msgTitle?: string;
      msgContent?: string;
      recipientId?: number;
      senderId?: number;
      senderName?: string;
      businessId?: number;
      businessType?: string;
      readStatus?: number;
      sendTime?: string;
      createTime?: string;
    }
  }

  export namespace common {
    /**
     * App 渠道激活上报（免登录，带 token 时后端自动回填 userId）。
     * 幂等：同 deviceId 只保留一行，重复上报仅累加启动次数并刷新版本/机型；channel 以首次写入为准。
     */
    export function activation(data: {
      deviceId: string;
      channel: string;
      appVersion?: string;
      os?: string;
      osVersion?: string;
      deviceModel?: string;
    }) {
      return request.post<any>('/common/activation', data);
    }
    /** 绑定极光推送 registrationId（免登录；带 token 时后端同时回填 userId，登录成功后再调一次即完成人-设备关联） */
    export function pushBind(data: { deviceId: string; registrationId: string; os?: string }) {
      return request.post<any>('/common/push/bind', data);
    }
    /** 解绑推送（免登录）：退出登录/切换账号时调用，解绑后该设备不再收到该账号推送 */
    export function pushUnbind(data: { deviceId: string }) {
      return request.post<any>('/common/push/unbind', data);
    }
    /** App 版本更新检查（免登录，后台「应用管理 → 版本管理」发布） */
    export function appVersion(params: { platform: 'ios' | 'android'; versionCode: number }) {
      return request.get<{
        hasUpdate: boolean;
        forceUpdate?: boolean;
        versionName?: string;
        versionCode?: number;
        releaseNotes?: string;
        downloadUrl?: string;
      }>('/common/appVersion', { params, timeout: 5000 });
    }
    /** 协议和信息清单。仅接受标有 App 版本的配置，避免沿用旧小程序正文。 */
    export function richText(apiUrl: string) {
      return request.get<{ comment?: string; htmls?: string }>(`/common/${apiUrl}`, { timeout: 3000 });
    }
    /** 发送短信验证码（通用，data 为 authCode 字符串） */
    export function msgSend(data: { phone: string; id?: number | null }) {
      return request.post<string>('/common/msg/send', data);
    }
    /** 查任意用户基础信息（用户名/头像/企业等，对齐小程序 /common/user/base/info） */
    export function userBaseInfo(params: { userId: number | string }) {
      return request.get<any>('/common/user/base/info', { params });
    }
    export function userSure() {
      return request.get<{ name: string; value: string; htmls: string }>('/common/userSure');
    }
    export function privates() {
      return request.get<{ name: string; value: string; htmls: string }>('/common/privates');
    }
    /** 名片风格列表 */
    export function cardStyle() {
      return request.get<{ styleList: any[]; colorList: any[] }>('/common/cardStyle');
    }
    /** 保存素材关系 */
    export function mediaLinkSave(data: any[]) {
      return request.post<any>('/common/media/link/save', data);
    }
    /** 企业行业树（搜索筛选） */
    export function companyIndustry() {
      return request.get<any[]>('/common/company-industry');
    }
    /** 企业荣誉列表（搜索筛选） */
    export function companyHonors() {
      return request.get<any[]>('/common/company-honors');
    }
    /** 更新素材封面索引 */
    export function mediaLinkUpdate(data: { mdId: number; isIndex: number }) {
      return request.post<any>('/common/media/link/update', data);
    }
    /** 删除素材 */
    export function mediaDel(params: { mediaId: number }) {
      return request.get<any>('/common/media/media/del', { params });
    }
    /** 企业信息纠错提交（collectId 为企业采集记录id，errorImg 多图逗号拼接） */
    export function companyError(data: {
      collectId: number;
      errorContent?: string;
      errorImg?: string;
      linkPhone?: string;
    }) {
      return request.post<any>('/common/company/error', data);
    }
  }

  export namespace user {
    export function info(authToken?: string) {
      return request.get<any>('/user/base/info', { authToken });
    }
    /** 基础字段更新（隐私开关：bbsShow/isLikePrivate/isFavoritePrivate/isFollowShow/isFansShow 等，1公开 0关闭） */
    export function baseUpdate(data: Record<string, number>) {
      return request.post<any>('/user/info/base/update', data);
    }
    /** 关注/取消关注（isFollow: 1关注 0取消） */
    export function followOperate(data: { targetUserId: number; isFollow: number }) {
      return request.post<any>('/user/follow/operate', data);
    }
    /** 关注列表（targetUserId 必填；对方关闭「我的关注」公开时返回空分页） */
    export function followList(data: { targetUserId: number; pageNum?: number; pageSize?: number }) {
      return request.post<{ list: any[]; total: number; pageNum: number; pages: number }>(
        '/user/follow/list',
        data,
      );
    }
    /** 粉丝列表（targetUserId 必填；对方关闭「我的粉丝」公开时返回空分页） */
    export function fansList(data: { targetUserId: number; pageNum?: number; pageSize?: number }) {
      return request.post<{ list: any[]; total: number; pageNum: number; pages: number }>(
        '/user/fans/list',
        data,
      );
    }
    /** 互相关注列表（仅登录用户查看自己，无需 targetUserId） */
    export function mutualList(data: { pageNum?: number; pageSize?: number }) {
      return request.post<{ list: any[]; total: number; pageNum: number; pages: number }>(
        '/user/follow/mutual/list',
        data,
      );
    }
    /** 用户主页信息（关注/粉丝/动态数 + 是否已关注） */
    export function homeInfo(data: { targetUserId: number }) {
      return request.post<any>('/user/home/info', data);
    }
    /** 个人资料修改（昵称≤20字，简介≤100字；birthday 后端暂不持久化） */
    export function updateInfo(data: {
      nickname?: string;
      username?: string;
      gender?: number;
      birthday?: number;
      province?: string;
      city?: string;
      district?: string;
      address?: string;
      des?: string;
      avatar?: string;
    }) {
      return request.post<any>('/user/info/base/update', data);
    }
    /** 实名认证预填信息（authStatus: 0未认证 1已认证 2待审核 3未通过） */
    export function idCardPre() {
      return request.get<{
        realCard?: string;
        realName?: string;
        authStatus?: number;
        auth?: { id?: number; authRemark?: string };
      }>('/auth/idCard/pre');
    }
    /** 实名认证提交（手机号三要素核验；人脸识别走 SDK 另接） */
    export function idCardVerify(data: {
      id?: number | null;
      realCard: string;
      realName: string;
      phone: string;
      authCode: string;
      code: string;
    }) {
      return request.post<any>('/auth/idCard/verifyV3', data);
    }
    /** 人脸核身 Plus：发起核身（返回 App SDK 启动参数；faceId 5 分钟有效） */
    export function faceidPrepare(data: { name: string; idCard: string }) {
      return request.post<{
        appId: string;
        orderNo: string;
        userId: string;
        version: string;
        nonce: string;
        sign: string;
        faceId: string;
        optimalDomain?: string;
      }>('/auth/faceid/prepare', data);
    }
    /** 人脸核身 Plus：查询结果（code=0 通过，服务端自动回写实名 authRealCard=1） */
    export function faceidResult(data: { orderNo: string }) {
      return request.post<{ code: string; msg: string; liveRate?: number; similarity?: number }>(
        '/auth/faceid/result',
        data,
      );
    }

    /** 注销账号条件检测（/user/cancel/check：passed=1 通过 0 未通过，allPassed=1 全部通过；V3.0 新增 operatorPassed 超管运营号检测） */
    export interface CancelCheckResult {
      punishPassed?: number;
      superAdminPassed?: number;
      onlyMemberPassed?: number;
      /** V3.0：名下未绑定超管运营号才通过（0=需先移交超管） */
      operatorPassed?: number;
      allPassed?: number;
    }
    export function cancelCheck() {
      return request.post<CancelCheckResult>('/user/cancel/check');
    }
    /** 注销账号提交（/user/cancel/submit：短信一次性校验→复检三项→清理→踢下线） */
    export function cancelSubmit(data: { authCode: string; code: string; phone: string }) {
      return request.post<any>('/user/cancel/submit', data);
    }
  }

  export namespace my {
    /** 我的动态列表（发布 tab；statusTab: all/publishing/published/rejected；boardType 板块筛选；
     *  visibility 可选：0公开/1仅关注可见/2仅自己可见（私密动态页传2），不传查全部；
     *  visibility 不传时响应附带 privateCount（私密动态数，「我的」页私密动态入口数量）） */
    export function bbsList(data: { statusTab?: string; boardType?: number; visibility?: number; pageNum?: number; pageSize?: number }) {
      return request.post<{ list: any[]; total: number; pageNum: number; pages: number; privateCount?: number }>('/my/bbs/list', data);
    }
    /** 点赞/收藏的动态列表（type: 1点赞 2收藏） */
    export function likeFavoritesList(data: { targetUserId: number; type: 1 | 2; pageNum?: number; pageSize?: number }) {
      return request.post<{ list: any[]; total: number; pageNum: number; pages: number }>(
        '/bbs/user/like-favorites/list',
        data,
      );
    }
  }

  export namespace interaction {
    /** 我收到的评论；invisible 默认 false，true 查询已删除动态/评论对应的消息。 */
    export function commentList(params: { targetUserId?: number; pageNum?: number; pageSize?: number; invisible?: boolean }) {
      return request.get<{
        list: Array<{
          [key: string]: any;
          unavailableReason?: 'bbs_deleted' | 'comment_deleted' | 'parent_deleted' | null;
          bbsStatus?: 0 | 1;
        }>;
        total: number;
        pageNum: number;
        pages: number;
        invisibleCount?: number;
        invisibleLastContent?: string | null;
        invisibleLastTime?: string | null;
      }>(
        '/interaction/comment/list',
        { params },
      );
    }
    /** 我点赞过的评论列表（按点赞时间倒序；评论/动态已删除时对应字段为 null、status=0） */
    export function likeCommentList(params: { pageNum?: number; pageSize?: number }) {
      return request.get<{ list: any[]; total: number; pageNum: number; pages: number }>(
        '/interaction/like/comment/list',
        { params },
      );
    }
    /**
     * 点赞与收藏列表（39：kind=1 赞动态 / kind=2 赞评论（带 commentId+commentContent+bbsId），时间倒序分页；
     * 右侧缩略图用 bbsCover（封面：视频封面→首张图片→海报）。kind=3 关注项已拆出到 /interaction/follow/list）
     */
    export function likeList(params: { pageNum?: number; pageSize?: number }) {
      return request.get<{ list: any[]; total: number; pageNum: number; pages: number }>(
        '/interaction/like/list',
        { params },
      );
    }
    /**
     * 关注列表（新增关注页；每项 {id, kind:3, userId, userInfoVo(头像/名称/企业), followedBack, isRead, createTime}，
     * 按关注时间倒序分页；followedBack=0/1 控制「回关/已关注」按钮态）
     */
    export function followList(params: { pageNum?: number; pageSize?: number }) {
      return request.get<{ list: any[]; total: number; pageNum: number; pages: number }>(
        '/interaction/follow/list',
        { params },
      );
    }
  }

  export namespace square {
    /** 全站搜索（searchType: all综合/company企业/bbs动态/user用户；无需登录） */
    export function search(data: {
      keyword: string;
      searchType: 'all' | 'company' | 'bbs' | 'user';
      industry?: string;
      honors?: string;
      provinceStr?: string;
      cityStr?: string;
      districtStr?: string;
      pageNum?: number;
      pageSize?: number;
    }) {
      return request.post<any>('/search', data);
    }
    /** 广场动态流（personalized：1 开默认，登录后个性化召回混排；0 关，退回置顶+时间倒序） */
    export function feed(data: {
      tab?: string;
      boardType?: number;
      pageNum?: number;
      pageSize?: number;
      personalized?: number;
    }) {
      return request.post<{
        list: any[];
        total: number;
        pageNum: number;
        pages: number;
        /** 关注流未读数（关注 tab 角标） */
        followUnreadCount?: number;
      }>('/square/feed', data);
    }
    /** 动态聚合详情（作者/媒体/点赞收藏状态/评论数；aiInsight 为该动态识别出的合作商机，仅 AI 连接+同步开关开启时返回） */
    export function bbsDetail(params: { bbsId: string | number }) {
      return request.get<{
        bbs: any;
        commentCount: number;
        isFollowed: 0 | 1;
        aiInsight?: { opportunityId: number; title: string; stage?: string; analysis?: string }[];
      }>('/square/bbs/detail', { params, handleContentUnavailable: true });
    }
  }

  export namespace card {
    /** 名片列表 */
    export function list(params?: { t?: number }) {
      return request.get<{ cardsList: any[] }>('/card/list', { params });
    }
    /** 删除名片（软删除，AppCardController /card/delete） */
    export function del(params: { cardId: string | number }) {
      return request.get<any>('/card/delete', { params });
    }
    /** 名片草稿字段（/card/prepare 与 /card/detail 均返回 WqUserCards） */
    export interface CardDraft {
      id?: number;
      cpId?: number;
      cpName?: string;
      alias?: string;
      nameZh?: string;
      nameEn?: string;
      phone?: string;
      telNumber?: string;
      fax?: string;
      email?: string;
      province?: string;
      city?: string;
      district?: string;
      address?: string;
      profile?: string;
      provinceCode?: string;
      cityCode?: string;
      districtCode?: string;
      isShow?: number;
      isAuth?: number;
      styleCode?: string;
      fontColor?: string;
      backColor?: string;
      positionList?: any[];
      mediaList?: any[];
      mediaLinkList?: any[];
      userId?: number;
    }
    /** 名片聚合详情（/bbs/cardDetail，免登录；返回 userCard/projectList/userInfo）；config 供名片详情传 handleContentUnavailable（已删除时页面接管交互） */
    export function aggregate(params: { cardId: string | number }, config?: { handleContentUnavailable?: boolean }) {
      return request.get<any>('/bbs/cardDetail', { params, ...config });
    }
    /** 收藏/取消名片（type: 1收藏 0取消） */
    export function favoriteDo(data: { cardId: string | number; type: number }) {
      return request.post<any>('/card/favorite/do', data);
    }
    /** 名片夹列表（/user/favorite/cards/list，对齐小程序 cardList） */
    export function favoriteCards(data: { nickname?: string; pageNum?: number; pageSize?: number }) {
      return request.post<any>('/user/favorite/cards/list', data);
    }
    /** 名片预创建：查找草稿（status=2），不存在则自动创建（AppCardController /card/prepare，无入参） */
    export function prepare() {
      return request.get<CardDraft>('/card/prepare');
    }
    /** 名片详情（含 mediaLinkList 媒体链接） */
    export function detail(params: { cardId: string | number }) {
      return request.get<CardDraft>('/card/detail', { params });
    }
    /** 保存名片基础信息 */
    export function save(data: any) {
      return request.post<{ cardId: number; preId?: number; id?: number }>('/card/save', data);
    }
    /** 发布名片 */
    export function push(params: { cardId: string | number }) {
      return request.get<any>('/card/create/push', { params });
    }
    /** 项目预览 */
    export function projectPre(params: { cardId: string | number }) {
      return request.get<any>('/card/create/project/pre', { params });
    }
    /** 保存项目/板块 */
    export function projectItemSave(data: any) {
      return request.post<any>('/card/create/project/itemSave', data);
    }
    /** 更新项目 */
    export function projectUpdate(data: any) {
      return request.post<any>('/card/create/project/update', data);
    }
    /** 删除项目子集 */
    export function projectItemDel(params: { itemId: string | number }) {
      return request.get<any>('/card/create/project/itemDel', { params });
    }
    /** 项目子集详情 */
    export function projectItemDetail(params: { itemId: string | number }) {
      return request.get<any>('/card/create/project/itemDetail', { params });
    }
    /** 项目子集更新 */
    export function projectItemUpdate(data: any) {
      return request.post<any>('/card/create/project/itemUpdate', data);
    }
    /** 保存样式 */
    export function styleCodeSave(data: any) {
      return request.post<any>('/card/create/styleCode/save', data);
    }
  }

  export namespace bbs {
    /** 作者删除自己的动态 */
    export function del(params: { bbsId: number }) {
      return request.get<any>('/bbs/user/del', { params });
    }
    /** 作者切换个人主页置顶状态 */
    export function top(params: { bbsId: number }) {
      return request.get<any>('/bbs/user/bbs/top', { params });
    }
    /** 他人主页的发布动态列表 */
    export function userMain(data: { targetUserId: number; pageNum?: number; pageSize?: number }) {
      return request.post<{ list: any[]; total: number; pageNum: number; pages: number }>('/bbs/user/main', data);
    }
    /** 点赞/取消（status: 1赞 0取消） */
    export function like(params: { bbsId: number; status: number }) {
      return request.get<any>('/bbs/like', { params });
    }
    export function bbsDetail(params: { bbsId: number }) {
      return request.get<any>('/my/bbs/detail', { params, handleContentUnavailable: true });
    }
    /** 发布动态（/publish/submit；draftType 必填，视频动态传 videoUrl） */
    export function push(data: {
      id?: number;
      draftType?: 0 | 1 | 2;
      content: string;
      title?: string;
      tags?: string;
      images?: string[];
      videoUrl?: string;
      videos?: string[];
      videoCover?: string;
      boardType?: number;
      isToLife?: number;
      aiConnectEnabled?: number;
      declaration?: number;
      /** 转载来源（名称或链接，declaration=2 时传） */
      source?: string;
      visibility?: number;
      commentScope?: number;
    }) {
      return request.post<any>('/publish/submit', data);
    }
    /** 编辑动态（/publish/update；媒体全量替换语义，传了就覆盖） */
    export function update(data: {
      bbsId: number;
      draftType?: 0 | 1 | 2;
      title?: string;
      content?: string;
      tags?: string;
      images?: string[];
      videoUrl?: string;
      videos?: string[];
      videoCover?: string;
      aiConnectEnabled?: number;
      declaration?: number;
      /** 转载来源（名称或链接，declaration=2 时传） */
      source?: string;
      visibility?: number;
      commentScope?: number;
      boardType?: number;
      isToLife?: number;
    }) {
      return request.post<any>('/publish/update', data);
    }
    /** 收藏/取消（status: 1收藏 0取消） */
    export function favorite(params: { bbsId: number; status: number }) {
      return request.get<any>('/bbs/favorite', { params });
    }
    /** 举报（reportedTargetType: 1=用户，2=动态，3=店铺，4=评论；reportType: 1-6） */
    export function reportSubmit(data: {
      reportedTargetId: number;
      reportedTargetType: number;
      reportType: number;
      reportReason?: string;
      reportImages?: string;
    }) {
      return request.post<any>('/bbs/report/submit', data);
    }
  }

  export namespace bbsComment {
    /** 发表评论/回复（parentId 空=一级） */
    export function add(data: { bbsId: number; parentId?: number; replyToUserId?: number; replyToCommentId?: number; content: string }) {
      return request.post<any>('/bbs/comment/publish', data);
    }
    /** total 仅用于一级分页，commentCount 包含全部有效二级回复。 */
    export function list(params: { bbsId: number; pageNum?: number; pageSize?: number }) {
      return request.get<{ list: any[]; total: number; commentCount: number; pageNum: number; pages: number }>(
        '/bbs/comment/list',
        { params },
      );
    }
    /** 单条评论查询（外部位跳详情高亮定位用）：一级返回 comment；二级附带 parent（一级父评论） */
    export function detail(params: { commentId: number }) {
      return request.get<{ comment: any; parent?: any }>('/bbs/comment/detail', { params });
    }
    /** 二级回复分页（时间正序） */
    export function replyList(params: { commentId: number; pageNum?: number; pageSize?: number }) {
      return request.get<{ list: any[]; total: number; pageNum: number; pages: number }>(
        '/bbs/comment/reply/list',
        { params },
      );
    }
    /** 删除评论（本人/动态作者；一级级联二级） */
    export function del(params: { commentId: number }) {
      return request.get<any>('/bbs/comment/del', { params });
    }
    /** 评论/回复点赞（status: 1点赞 0取消） */
    export function like(params: { commentId: number; status: number }) {
      return request.get<any>('/bbs/comment/like', { params });
    }
    /** 置顶/取消置顶（仅动态作者；已有置顶返回 needConfirm，确认后 force=1 重调） */
    export function top(params: { commentId: number; force?: number }) {
      return request.get<{ isTop?: number; needConfirm?: boolean; msg?: string }>(
        '/bbs/comment/top',
        { params },
      );
    }
  }

  /** 业务员工作台/触达任务（字段为预设，待后端联调确认） */
  export namespace touch {
    /** 工作台汇总（待触达/已发送/已查看数量） */
    export function summary() {
      return request.get<{ todoCount?: number; sentCount?: number; viewedCount?: number }>('/touch/task/summary');
    }
    /** 触达任务列表（status: todo待触达 sent已发送 viewed已查看） */
    export function taskList(data: { status: 'todo' | 'sent' | 'viewed'; pageNum?: number; pageSize?: number }) {
      return request.post<{ list: any[]; total: number; pageNum: number; pages: number }>('/touch/task/list', data);
    }
    /** 触达任务详情 */
    export function taskDetail(params: { id: string | number }) {
      return request.get<any>('/touch/task/detail', { params });
    }
  }

  /** 设置相关接口：字段为预设，待后端联调确认 */
  export namespace setting {
    /** 账号与安全信息 */
    export interface AccountSecurityInfo {
      /** 已绑定手机号（完整号，前端自行脱敏） */
      phone?: string;
      /** 是否已设置登录密码 */
      hasPassword?: boolean;
      /** 是否已绑定微信 */
      wechatBound?: boolean;
      /** 绑定的微信昵称 */
      wechatNickname?: string;
      /** 实名认证状态 */
      authReal?: boolean;
      /** 职业认证状态 */
      authPosition?: boolean;
      /** 企业认证状态（后端 wqUser.authCompany 实为 Integer 0/1，判定时用真值） */
      authCompany?: number | boolean;
    }

    /** 发送短信验证码（scene 仅作记录，后端统一走 /auth/sms/send 无 scene 白名单） */
    export function smsSend(data: { phone: string; scene: string }) {
      return request.post<{ authCode: string }>('/auth/sms/send', data);
    }

    /** 换绑手机号-第一步：原手机号验证（验证码用 /auth/sms/send 发到原手机号；通过后签发一次性换绑票据，10 分钟有效） */
    export function verifyOldPhone(data: { authCode: string; code: string }) {
      return request.post<{ ticket: string }>('/auth/mobile/verifyOld', data);
    }

    /** 换绑手机号-第二步：绑定新手机号（ticket 为第一步返回的换绑票据；验证码发到新手机号） */
    export function changePhone(data: { ticket: string; newPhone: string; authCode: string; code: string }) {
      return request.post<any>('/auth/mobile/change', data);
    }

    /** 修改/设置登录密码（未设置时 oldPassword 可不传） */
    export function updatePassword(data: { oldPassword?: string; newPassword: string }) {
      return request.post<any>('/setting/password/update', data);
    }

    /** 通用/隐私偏好设置 */
    export interface PreferenceSettings {
      /** 打开视频时默认静音 */
      videoMuted?: boolean;
      /** 默认首页：square 广场 / link 链接 */
      defaultHome?: 'square' | 'link';
      /** 资料公开：我的动态 */
      publicBbs?: boolean;
      /** 资料公开：我的点赞 */
      publicLike?: boolean;
      /** 资料公开：我的收藏 */
      publicFavorite?: boolean;
      /** 资料公开：我的关注 */
      publicFollow?: boolean;
      /** 资料公开：我的粉丝 */
      publicFans?: boolean;
      /** AI 产业连接（新发动态默认参与分析） */
      aiConnect?: boolean;
      /** 分析我的公开动态 */
      analyzeBbs?: boolean;
      /** 为我推荐企业与机会 */
      recommendCompany?: boolean;
    }
    export function preference() {
      return request.get<PreferenceSettings>('/setting/preference');
    }
    export function preferenceSave(data: PreferenceSettings) {
      return request.post<any>('/setting/preference/save', data);
    }

    /** 微信绑定状态（授权回调后查询） */
    export interface WechatBindInfo {
      /** 微信昵称 */
      nickname?: string;
      /** 微信头像 */
      avatar?: string;
      /** 该微信是否已绑定其他账号 */
      boundOther?: boolean;
      /** 原绑定账号昵称（boundOther 时返回） */
      otherNickname?: string;
      /** 原绑定账号头像 */
      otherAvatar?: string;
    }
    export function wechatBindInfo(params: { code: string }) {
      return request.get<WechatBindInfo>('/setting/wechat/bindInfo', { params });
    }
    /** 确认绑定微信（rebind=1 表示换绑） */
    export function wechatBind(data: { code: string; rebind?: number }) {
      return request.post<any>('/setting/wechat/bind', data);
    }
  }

  /** 企业相关 */
  export namespace company {
    /** 搜索企业（无分页，data 为企业数组） */
    export function query(data: { name: string }) {
      return request.post<any[]>('/user/company/query', data);
    }
    /** 预查询：我已申请的企业（含审核状态 checkStatus：0未通过 1通过 2待审核） */
    export function queryPre() {
      return request.get<any>('/user/company/queryPre');
    }
    /** 申请加入企业（type=1，submitPosition 多职位逗号分隔） */
    export function auth(data: { cpId: number | string; submitPosition: string; submitMsg?: string; userId?: number | string | null }) {
      return request.post<any>('/user/company/auth', data);
    }
    /** 职位变更申请（type=2） */
    export function positionChange(data: { cpId: number | string; submitPosition: string; submitMsg?: string; userId?: number | string | null }) {
      return request.post<any>('/user/company/position/change', data);
    }
    /** 编辑成员职位（type=3，管理员操作） */
    export function positionEdit(data: { cpId: number | string; submitPosition: string; submitMsg?: string; userId?: number | string | null }) {
      return request.post<any>('/company/user/position/edit', data);
    }
    /** 成员列表（/company/user/list，对齐小程序 personManage） */
    export function memberList(data: { name?: string; pageNum?: number; pageSize?: number }) {
      return request.post<any>('/company/user/list', data);
    }
    /** 踢出成员（V3.0 联动：绑普通运营号自动解绑回空置；绑超管运营号拦截） */
    export function memberDel(data: { cuId: number | string; toUserId: number | string }) {
      return request.post<any>('/company/user/del', data);
    }
    /** 设为客服 */
    export function memberSetKf(data: { cuId: number | string; toUserId: number | string }) {
      return request.post<any>('/company/user/setKf', data);
    }
    /** 取消客服 */
    export function memberDelKf(data: { cuId: number | string; toUserId: number | string }) {
      return request.post<any>('/company/user/delKf', data);
    }
    /** 设客服前检查：data 为 false 时需确认是否移交客服 */
    export function memberSetKfCheck(data: { cuId: number | string; toUserId: number | string }) {
      return request.post<any>('/company/user/setKf/check', data);
    }
    /** 成员审核列表（/company/auth/list，对齐小程序 persionExamine） */
    export function authList(data: { pageNum?: number; pageSize?: number }) {
      return request.post<any>('/company/auth/list', data);
    }
    /** 成员审核操作（status: 1通过 0拒绝） */
    export function authCheck(params: { authId: number | string; status: number }) {
      return request.get<any>('/company/auth/check', { params });
    }
    /** 查看管家（/company/manager/getManager，对齐小程序 moreSets viewManager） */
    export function managerGet() {
      return request.get<any[]>('/company/manager/getManager');
    }
    /** 退出企业（/company/user/liveOut，对齐小程序 moreSets exitCp） */
    export function liveOut() {
      return request.get<any>('/company/user/liveOut');
    }
    /** 企业管理角标（/company/manager/tips：companyUserAuthCount 成员审核数 / bbsCount 动态审核数，对齐小程序 getTips） */
    export function managerTips() {
      return request.get<{ bbsCount?: number; companyUserAuthCount?: number; companyWorkCount?: number; userAuth?: number }>(
        '/company/manager/tips',
      );
    }
    /** 企业名片公开开关（isShow: 1公开 0关闭） */
    export function bbsShow(isShow: number) {
      return request.get<any>(`/company/bbs/show?isShow=${isShow}`);
    }
    /** 企业认证-查询进行中的认证（有 data 则需回显） */
    export function certStepOne() {
      return request.get<any>('/company/auth/step/one');
    }
    /** 企业认证-回显主体信息 */
    export function certStepTwo(data: any) {
      return request.post<any>('/company/auth/step/two', data);
    }
    /** 企业认证-营业执照 OCR 识别 */
    export function certOcr(data: { id: number | string | null; businessLicense: string }) {
      return request.post<any>('/company/auth/step/ocr', data);
    }
    /** 企业认证-提交主体信息（返回 authUrl 委托书模板地址） */
    export function certBusiness(data: any) {
      return request.post<any>('/company/auth/step/business', data);
    }
    /** 企业认证-对公认证发送短信验证码（data 为 authCode） */
    export function certSendCode(data: any) {
      return request.post<any>('/company/auth/step/sendCode', data);
    }
    /** 企业认证-校验短信验证码 */
    export function certValidateCode(data: any) {
      return request.post<any>('/company/auth/step/validateCode', data);
    }
    /** 企业认证-提交授权委托书 */
    export function certAuthPng(data: any) {
      return request.post<any>('/company/auth/step/authPng', data);
    }
    /** 企业认证-法人人脸前置：企业四要素核验（点击开始验证时调用） */
    export function certValidateFourVer(data: { id: number | null; legalPerson: string; legalPersonCertCode: string }) {
      return request.post<any>('/company/auth/idCard/validateFourVer', data);
    }
    /** 企业认证-法人人脸核身结果确认（SDK 刷脸完成后调用，通过则企业标记人脸认证） */
    export function certFaceConfirm(data: { cpId: number | null; orderNo: string }) {
      return request.post<any>('/company/auth/face/confirm', data);
    }
    /** 企业认证-提交联系人信息 */
    export function certLink(data: any) {
      return request.post<any>('/company/auth/step/link', data);
    }
    /** 企业信息/相册预查询（对齐小程序 enterInfo：cpId、avatar、cardPoster、posterTitle、des、mediaList） */
    export function infoPosterPre() {
      return request.get<any>('/company/info/poster/pre');
    }
    /** 保存企业信息（简介/LOGO/海报封面/分享卡企业名，id 为 cpId） */
    export function infoSaveDes(data: {
      id: number | string;
      des: string;
      desTxt?: string;
      avatar: string;
      cardPoster?: string;
      posterTitle?: string;
    }) {
      return request.post<any>('/company/info/save/des', data);
    }
    /** 菜单模块预查询（moduleList 含 isMust 固定模块，需过滤） */
    export function modulePre() {
      return request.get<{ cpId: number | string; moduleList: any[] }>('/company/info/module/pre');
    }
    /** 新增菜单模块（返回新模块，随后进编辑页填内容） */
    export function moduleAdd(params: { cpId: number | string }) {
      return request.get<any>('/company/info/module/add', { params });
    }
    /** 删除菜单模块 */
    export function moduleDel(params: { mdId: number | string }) {
      return request.get<any>('/company/info/module/del', { params });
    }
    /** 菜单模块排序 */
    export function moduleSort(data: { id: number | string; mdSort: number }[]) {
      return request.post<any>('/company/info/module/sort', data);
    }
    /** 模块内容回显（content 可能为 null） */
    export function moduleContentPre(params: { mdId: number | string }) {
      return request.get<{ module: any; content: { id: number | string; content: string } | null }>(
        '/company/info/content/pre',
        { params },
      );
    }
    /** 保存模块名称与富文本内容（ctId 有则更新内容记录） */
    export function moduleContentSave(data: {
      ctId?: number | string | null;
      cpId: number | string;
      mdId: number | string;
      mdName: string;
      content: string;
    }) {
      return request.post<any>('/company/info/content/save', data);
    }
    /** 联系方式列表（data 可能是数组或 {list/records/rows} 包装） */
    export function contactList() {
      return request.get<any>('/company/contact/list');
    }
    /** 保存联系方式（传 id 为编辑，不传为新增） */
    export function contactSave(data: { id?: number | string; name: string; position?: string; phone: string }) {
      return request.post<any>('/company/contact/save', data);
    }
    /** 删除联系方式 */
    export function contactDel(params: { id: number | string }) {
      return request.get<any>('/company/contact/del', { params });
    }
    /** 企业主页详情（免登录，Redis 缓存 7 天；含 mediaLinkList 封面媒体、treeVOList 菜单树；每次调用浏览量+1） */
    export function main(params: { cpId: number | string }) {
      return request.get<any>('/company/main', { params });
    }
    /** 企业类型（mainType: 0 免费版官网 / 其他 升级版官网，对齐小程序 companyPage getMainType） */
    export function mainType(params: { cpId: number | string }) {
      return request.get<{ mainType: number }>('/company/mainType', { params });
    }
    /** 企业基本信息卡片（免登录；不含图片分组，走 /company/gallery） */
    export function infoBasic(params: { cpId: number | string }) {
      return request.get<any>('/company/info/basic', { params });
    }
    /** 可信档案图片分组（verifyStatus: 0未核验 1已核验；images: [{imageId,imageUrl,title}]） */
    export function gallery(params: { cpId: number | string }) {
      return request.get<{ groups: any[] }>('/company/gallery', { params });
    }
    /** 企业员工动态列表（企业主页-最新动态瀑布流；search 按标题/正文/标签搜索） */
    export function bbsMain(data: { cpId: number | string; pageNum?: number; pageSize?: number; search?: string }) {
      return request.post<any>('/company/bbs/main', data);
    }

    /** 企业解散状态（/company/dissolve/status：dissolveStatus 0正常 1冷静期 2已解散；到期惰性生效） */
    export interface DissolveStatusResult {
      dissolveStatus?: number;
      dissolveTime?: string | null;
    }
    export function dissolveStatus() {
      return request.get<DissolveStatusResult>('/company/dissolve/status');
    }
    /** 解散申请（/company/dissolve/apply：超管 + 短信校验 → 进入 3 天冷静期） */
    export function dissolveApply(data: { authCode: string; code: string; phone: string }) {
      return request.post<any>('/company/dissolve/apply', data);
    }
    /** 撤销解散（/company/dissolve/revoke：冷静期内清空冷静期标记） */
    export function dissolveRevoke() {
      return request.post<any>('/company/dissolve/revoke');
    }
    /** 强制直接解散（/company/dissolve/force：冷静期内跳过冷静期立即生效） */
    export function dissolveForce() {
      return request.post<any>('/company/dissolve/force');
    }

    /** 企业运营号（影子号）席位管理：全部接口仅超管运营号身份可调用，否则后端报错「仅超管运营者可操作，请先切换到超管运营号」 */
    export namespace operator {
      /** 运营号席位项（/company/operator/list 返回） */
      export interface OperatorItem {
        /** 影子号 userId（bind/unbind/transferMaster 用） */
        operatorUserId?: number;
        cpId?: number;
        /** 1 普通运营者 / 2 超管运营者 */
        role?: number;
        roleName?: string;
        /** 绑定人个人号 userId（可空） */
        bindUserId?: number | null;
        /** 1 空置 / 0 已绑定 */
        isVacant?: number;
        /** 绑定人展示名（真实姓名优先） */
        bindName?: string;
        bindAvatar?: string;
        /** 影子号展示名（创建时输入的自有昵称，不跟随绑定人） */
        shadowNickname?: string;
        shadowAvatar?: string;
        bindTime?: string;
        createTime?: string;
        /** 绑定人职位名列表（可空） */
        bindPositions?: string[];
        /** 影子号职位名列表（创建/编辑时录入） */
        positions?: string[];
        /** 影子号职位（逗号拼接单字段，席位卡展示用） */
        shadowPosition?: string;
      }
      /** 变更留痕项 */
      export interface OperatorLogItem {
        /** 1 绑定 / 2 解绑 / 3 换绑 / 4 移交超管 / 5 新建 */
        changeType?: number;
        fromUserId?: number;
        fromName?: string;
        toUserId?: number;
        toName?: string;
        remark?: string;
        createTime?: string;
      }
      /** 运营者席位列表返回（含配额字段，满员预判用 currentLimit） */
      export interface OperatorListResult {
        list?: OperatorItem[];
        /** 当前已绑定（非空置）数量 */
        boundCount?: number;
        /** 配额总上限（默认 3，网页后台可扩容） */
        totalLimit?: number;
        /** 同 totalLimit */
        currentLimit?: number;
        /** 免费上限（固定 3，扩容后不变） */
        freeLimit?: number;
      }
      /** 运营者席位列表（含空置席位与配额字段） */
      export function list() {
        return request.get<OperatorListResult>('/company/operator/list');
      }
      /**
       * 新建运营号：nickname 必填（影子号自有昵称，同企业运营号重名拒绝）；
       * positions 可选（可输入新职位名，后端自动建职位关联）；bindUserId 可选，不传=建空置号。
       * 固定创建普通运营者（超管只能由移交产生）。满员报错「运营号数量已达上限（N个），请联系平台扩容」。
       */
      export function create(data: { nickname: string; positions?: string[]; bindUserId?: number }) {
        return request.post<{ operatorUserId?: number }>('/company/operator/create', data);
      }
      /**
       * 编辑运营号：nickname 可选（同企业其他运营号重名拒绝，不传不修改）；
       * positions 可选，替换语义（停用全部旧职位关系后按新列表重建，不传不修改）。
       */
      export function update(data: { operatorUserId: number; nickname?: string; positions?: string[] }) {
        return request.post<any>('/company/operator/update', data);
      }
      /** 绑定/换绑在职员工（已绑过其他人=换绑；昵称自有不再覆盖，头像/实名跟随新绑定人，写换绑留痕） */
      export function bind(data: { operatorUserId: number; bindUserId: number }) {
        return request.post<any>('/company/operator/bind', data);
      }
      /** 解绑运营号（变空置，名下资产保留归企业；超管运营号需先移交超管后再解绑） */
      export function unbind(data: { operatorUserId: number }) {
        return request.post<any>('/company/operator/unbind', data);
      }
      /**
       * 移交超管：fromOperatorUserId 必须是当前登录人自己的超管席位；接收方须为已绑定在职员工的普通运营号。
       * 成功后当前 token 身份降级为普通运营号，前端需重新调 /auth/switchAccount 刷新身份（或切回个人号）。
       */
      export function transferMaster(data: { fromOperatorUserId: number; toOperatorUserId: number }) {
        return request.post<any>('/company/operator/transferMaster', data);
      }
      /** 操作留痕（倒序，最多 100 条） */
      export function logs() {
        return request.get<{ list?: OperatorLogItem[] }>('/company/operator/logs');
      }
    }
  }

  /** 业务采录（未入驻企业，数据来源快启API） */
  export namespace business {
    /** 企业模糊查询（data: {records: CompanyRecord[], total}，isExist=1 表示平台已存在） */
    export function collectQuery(data: { keywords: string }) {
      return request.post<{ records?: any[]; total?: number }>('/business/collect/query', data);
    }
    /** 企业（工商）详情：id 为快启API企业id */
    export function collectDetail(data: { id: string | number }) {
      return request.post<any>('/business/collect/detail', data);
    }
    /** 企业录入（认领企业）：提交完整企业信息 */
    export function collectAdd(data: any) {
      return request.post<any>('/business/collect/add', data);
    }
    /** 展客（已录入企业）列表 */
    export function collectList(data: { pageNum?: number; pageSize?: number; name?: string }) {
      return request.post<{ list?: any[]; total?: number }>('/user/collect/list', data);
    }
    /** 展客详情（已录入的企业采集记录，id 为采集记录id） */
    export function collectInfo(params: { id: string | number }) {
      return request.get<any>('/user/collect/detail', { params });
    }
  }

  /** 浏览历史（我的-浏览记录；动态详情登录时服务端自动记录） */
  export namespace history {
    export interface HistoryItem {
      id: number;
      targetType: number;
      targetId: number;
      targetTitle?: string;
      targetAvatar?: string;
      viewedAt?: string;
      authorName?: string;
      authorAvatar?: string;
      countLike?: number;
      /** 完整动态卡片（targetType=1/5 时回填，与 /square/feed 同构） */
      bbs?: any;
    }
    /** 记录一次浏览（targetType：1动态 2企业 3名片 4商机 5技术文章 6AI商机） */
    export function record(data: { targetType: number; targetId: number; title?: string; avatar?: string }) {
      return request.post<any>('/history/record', data);
    }
    /** 浏览历史分页（viewedAt 倒序；keyword 可选：动态/文章搜标题正文，其余搜标题快照） */
    export function list(data: { pageNum: number; pageSize: number; keyword?: string }) {
      return request.post<{ list: HistoryItem[]; total: number; pageNum: number; pages: number }>('/history/list', data);
    }
    /** 批量删除 */
    export function del(ids: number[]) {
      return request.post<{ deleted: number }>('/history/del', { ids });
    }
    /** 清空浏览历史 */
    export function clear() {
      return request.post<{ deleted: number }>('/history/clear');
    }
  }

  export namespace file {
    /** 图片上传（返回 WqUserMedia：id/mdUrl/mdUrlOss/width/height/fileType，无 url 字段） */
    export function upload(data: FormData) {
      return request.post<{ id: number; mdUrl: string; mdUrlOss?: string; url?: string; userId?: number; width: string; height: string }>('/file/uploadV2', data, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
    }
    /** 视频上传（异步转码，秒回 status=0） */
    export function uploadVideo(data: FormData) {
      return request.post<{ id: number; status: number; url: string }>('/file/uploadVideo', data, {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 600000,
      });
    }
    /** 视频转码状态查询（status=1 时 url 可播放） */
    export function mediaStatus(params: { mediaId: number }) {
      return request.get<{ mediaId: number; status: number; url: string; width?: string; height?: string }>(
        '/file/media/status',
        { params },
      );
    }
    /** OSS 直传签名 */
    export function ossSignature() {
      return request.get<{
        security_token?: string;
        signature: string;
        x_oss_date: string;
        x_oss_credential: string;
        x_oss_signature_version: string;
        policy: string;
        endpoint: string;
        bucket_name: string;
        cdn_domain: string;
        upload_prefix: string;
      }>('/generate_signature');
    }
  }

  /** 能力卡（AppCapabilityCardController：标题 + 富文本，保存后 AI 抽取五段回填） */
  export namespace capability {
    /** 新建/编辑（编辑传 id；企业卡需 ownerType=1 + cpId 且为管理员；cardName≤50、content≤20000 必填） */
    export function cardSave(data: {
      id?: number;
      ownerType?: number;
      cpId?: number | string;
      cardName: string;
      content: string;
      cardCover?: string;
      tags?: string;
      attachments?: string;
    }) {
      return request.post<{ cardId: number }>('/capability/card/save', data);
    }
    /** 我的/本企业能力卡列表（ownerType 0个人默认 1企业需 cpId；按更新时间倒序） */
    export function cardList(params: { ownerType?: number; cpId?: number | string }) {
      return request.get<{ list: any[] }>('/capability/card/list', { params });
    }
    /** 详情（编辑回显） */
    export function cardDetail(params: { id: number }) {
      return request.get<any>('/capability/card/detail', { params });
    }
    /** 删除（软删） */
    export function cardDelete(params: { id: number }) {
      return request.get<any>('/capability/card/delete', { params });
    }
  }

  /** 链接 · AI 商机 / 方向（AppAiDiscoveryController：/v1/ai/*） */
  export namespace aiDiscovery {
    /** 我的 AI 商机列表（方向推荐页；filter: all / confirmed明确表达 / pending AI研判；keyword 最多30字，counts 联动） */
    export function list(data: {
      filter?: 'all' | 'confirmed' | 'pending';
      keyword?: string;
      pageNum?: number;
      pageSize?: number;
    }) {
      return request.post<LinkDiscoveryPage>('/ai/discovery/list', data);
    }
    /** 首页「链接」聚合：投放中信号数 / 待回应线索数 / 最新方向 / 方向计数 / 正在发生Top2 */
    export function homeSummary() {
      return request.get<LinkHomeSummary>('/ai/home/summary');
    }
    /** AI 商机详情（来源动态+发布企业+相关企业Top5+判断依据+阶段） */
    export function detail(params: { opportunityId: number | string }) {
      return request.get<LinkOpportunityDetail>('/ai/opportunity/detail', { params });
    }
    /** 设置可见性（0公开即进入「」 / 1隐藏） */
    export function setVisible(data: { opportunityId: number | string; visibility: 0 | 1 }) {
      return request.post<any>('/ai/opportunity/visible', data);
    }
    /** 商机阶段流转：confirm 确认(AI研判→明确表达) / withdraw 撤回 / reject 驳回 */
    export function confirm(data: { opportunityId: number | string; action: 'confirm' | 'withdraw' | 'reject' }) {
      return request.post<any>('/ai/opportunity/confirm', data);
    }
    /** （公开商机流；oppType: purchase/supply/cooperation/talent/other；keyword 最多30字） */
    export function happening(data: { oppType?: string; keyword?: string; pageNum?: number; pageSize?: number }) {
      return request.post<LinkPageResult<LinkOpportunityItem>>('/ai/happening/list', data);
    }
    /**
     * 合作方向列表 / 方向详情
     * - 不传 directionId/opportunityId：T5 方向列表 { list, total }
     * - directionId：T5 单方向 { direction, companies }
     * - opportunityId（方向推荐点进来，优先）：{ direction{opportunityId,...canConfirm}, companies, total }，offset 递增=换一批
     */
    export function directions(data: {
      directionId?: number | string;
      opportunityId?: number | string;
      offset?: number;
      size?: number;
    }) {
      return request.post<LinkDirectionResult>('/ai/direction/list', data);
    }
    /** 他人名片的合作方向（仅名称+说明） */
    export function userDirections(params: { userId: number | string }) {
      return request.get<{ list: LinkDirectionBrief[]; total: number }>('/ai/direction/user', { params });
    }
    /** 商机相关企业分页（第1页额外返回 externalCompanies 平台外企业） */
    export function matchList(data: { opportunityId: number | string; pageNum?: number; pageSize?: number }) {
      return request.post<LinkMatchPage>('/ai/match/list', data);
    }
    /** 忽略推荐企业 */
    export function ignoreMatch(data: { matchId: number | string }) {
      return request.post<any>('/ai/match/ignore', data);
    }
    /** 企业档案（T10 五字段；不传 cpId 查本企业） */
    export function companyProfile(params?: { cpId?: number | string }) {
      return request.get<LinkCompanyProfileResult>('/ai/company/profile', { params });
    }
  }

  /** 链接 · AI 实时链路（T8 图片打标 / T2+T7 语义搜索 / 产业标签库） */
  export namespace aiRealtime {
    /** 产业标签库两级树（发布页/能力卡选标） */
    export function tags() {
      return request.post<{ tags: LinkIndustryTag[] }>('/ai/tags');
    }
    /** T8 图片打标（失败 tags 为空数组 → 手动选标） */
    export function imageTags(data: { imageUrl: string }) {
      return request.post<{ tags: LinkImageTag[]; description?: string; cached?: boolean }>('/ai/image/tags', data);
    }
    /** T2+T7 AI 语义搜索企业（degraded=true 表示走关键词/Milvus 降级） */
    export function search(data: { query: string }) {
      return request.post<LinkAiSearchResult>('/ai/search', data);
    }
  }

  /** 链接 · 合作信号（AppSignalController：/v1/signal/*） */
  export namespace signal {
    /** 创建信号（需已认证企业；创建即待审核 + 投递 T6 预分析） */
    export function create(data: {
      targetDesc: string;
      purpose?: string;
      abilityContent?: string;
      identityCardId?: number | string;
      reachConfig?: string | { cycle_days?: number; max_per_target?: number; regions?: string[] };
    }) {
      return request.post<{ signalId: number }>('/signal/create', data);
    }
    /** 我的信号列表（statusTab: all 全部 / review 审核中 / reaching 触达中 / failed 审核失败 / ended 已结束；返回 counts 各 tab 计数） */
    export function list(data: {
      statusTab?: 'all' | 'review' | 'reaching' | 'failed' | 'ended';
      pageNum?: number;
      pageSize?: number;
    }) {
      return request.post<LinkPageResult<LinkSignalItem>>('/signal/list', data);
    }
    /** 信号详情（编辑回显；feedList 为关联动态实时组装 [{bbsId,title,cover,desc 正文摘要}]，比 abilityContent 快照准） */
    export function detail(params: { signalId: number | string }) {
      return request.get<{
        signal: LinkSignal;
        company?: any;
        /** 企业已实地核查=1（金V判定） */
        companyLocationVerified?: number;
        feedList?: { bbsId?: number | string; title?: string; cover?: string; desc?: string }[];
      }>('/signal/detail', { params });
    }
    /** 修改并重新提交（可编辑：status=1 审核中/驳回 或 status=3 已暂停；保存后重置待审核并重跑 T6） */
    export function update(data: {
      signalId: number | string;
      targetDesc: string;
      purpose?: string;
      abilityContent?: string;
      identityCardId?: number | string;
      reachConfig?: string | { cycle_days?: number; max_per_target?: number; regions?: string[] };
    }) {
      return request.post<{ signalId: number }>('/signal/update', data);
    }
    /** 结束信号（投放中/已暂停 → 已结束） */
    export function finish(data: { signalId: number | string; endReason?: string }) {
      return request.post<any>('/signal/finish', data);
    }
    /** 信号进展（漏斗 + 投放企业明细分页） */
    export function progress(data: { signalId: number | string; pageNum?: number; pageSize?: number }) {
      return request.post<LinkSignalProgress>('/signal/progress', data);
    }
    /** 复制并再次发布（返回新 signalId） */
    export function copy(data: { signalId: number | string }) {
      return request.post<{ signalId: number }>('/signal/copy', data);
    }
    /** 收到的信号列表（目标企业视角，需已认证企业） */
    export function receivedList(data?: { pageNum?: number; pageSize?: number }) {
      return request.post<LinkPageResult<LinkReceivedSignalItem>>('/signal/received/list', data);
    }
    /** 收到的信号详情（首次查看回写 viewed_at + 漏斗已查看+1） */
    export function receivedDetail(params: { deliveryId: number | string }) {
      return request.get<{ delivery: LinkSignalDelivery; signal: LinkSignal; senderCompany?: any }>(
        '/signal/received/detail',
        { params },
      );
    }
    /** 回应信号（1愿意沟通 → 发起人自动生成待跟进线索 / 2暂不考虑） */
    export function response(data: { deliveryId: number | string; responseType: 1 | 2; responseContent?: string }) {
      return request.post<{ responseId?: number; leadId?: number }>('/signal/response', data);
    }
  }

  /** 链接 · 合作意向书（AppIntentController：/v1/intent/*） */
  export namespace intent {
    /** 创建意向书（需已认证企业；可只传 opportunityId，服务端解析接收企业=商机所属企业并默认挂来源动态） */
    export function create(data: {
      opportunityId?: number | string;
      receiverCpId?: number | string;
      receiverUserId?: number | string;
      note: string;
      cardId?: number | string;
      relBbs?: Array<number | string>;
      contactCardId?: number | string;
    }) {
      return request.post<{ intentId: number; leadId: number; cardId?: number }>('/intent/create', data);
    }
    /** 意向书详情（发送方/接收方双视角，role + canResponse；relBbsList 关联动态含标题/封面） */
    export function detail(params: { intentId: number | string }) {
      return request.get<LinkIntentDetail>('/intent/detail', { params });
    }
    /** 回应（1愿意沟通 / 2暂不考虑） */
    export function response(data: { intentId: number | string; responseType: 1 | 2; responseMsg?: string }) {
      return request.post<any>('/intent/response', data);
    }
    /** 撤回（仅发起人、仅待回应） */
    export function withdraw(data: { intentId: number | string }) {
      return request.post<any>('/intent/withdraw', data);
    }
    /** 我发送的意向书 */
    export function sentList(data?: { pageNum?: number; pageSize?: number }) {
      return request.post<LinkPageResult<LinkIntentListItem>>('/intent/sent/list', data);
    }
    /** 收到的意向书（需已认证企业） */
    export function receivedList(data?: { pageNum?: number; pageSize?: number }) {
      return request.post<LinkPageResult<LinkIntentListItem>>('/intent/received/list', data);
    }
  }

  /** 链接 · 我的商机（线索 CRM，AppLeadController：/v1/lead/*） */
  export namespace lead {
    /**
     * 商机列表（合作中心定稿 2 tab，后端 2026-10-30：waiting 等待对方=已发申请未回应 /
     * chatting 沟通中=对方已同意合并(待跟进+跟进中+已连接，contactStage 细分待联系/沟通中)；
     * 兼容旧 tab：response / pending / following / connected / closed / all。
     * 返回 counts{waiting, chatting, connectedToContact, connectedChatting, …} 各 tab 计数，与查询口径一致）
     */
    export function list(data?: { tab?: string; pageNum?: number; pageSize?: number }) {
      return request.post<LinkPageResult<LinkLeadItem>>('/lead/list', data);
    }
    /** 企业合作池（本企业收到的合作机会；tab: pending 待接手 / docked 已对接） */
    export function pool(data?: { tab?: 'pending' | 'docked'; pageNum?: number; pageSize?: number }) {
      return request.post<LinkLeadPoolPage>('/lead/pool', data);
    }
    /** 接手合作池线索（同企业成员、未被接手、未关闭；待回应→待跟进） */
    export function claim(data: { leadId: number | string }) {
      return request.post<{ leadId: number; ownerUserId: number }>('/lead/claim', data);
    }
    /** 商机详情（线索 + 目标企业 + 跟进记录 + 来源单据） */
    export function detail(params: { leadId: number | string }) {
      return request.get<LinkLeadDetail>('/lead/detail', { params });
    }
    /** 记录进展（0/1 → 2 跟进中；nextTime 格式 yyyy-MM-dd HH:mm:ss） */
    export function follow(data: { leadId: number | string; content: string; nextTime?: string }) {
      return request.post<{ followUpId?: number; leadStatus?: number }>('/lead/follow', data);
    }
    /** 标记已连接（1/2 → 3） */
    export function connect(data: { leadId: number | string }) {
      return request.post<any>('/lead/connect', data);
    }
    /** 关闭商机 */
    export function close(data: { leadId: number | string; closeReason: string }) {
      return request.post<any>('/lead/close', data);
    }
    /** 重新开启（已关闭 → 跟进中） */
    export function reopen(data: { leadId: number | string }) {
      return request.post<any>('/lead/reopen', data);
    }
    /** AI 商机转线索（添加到待跟进，去重） */
    export function fromOpportunity(data: { opportunityId: number | string }) {
      return request.post<{ leadId: number; created: boolean }>('/lead/from-opportunity', data);
    }
  }

  /** 链接 · 平台协助（AppPlatformAssistanceController：/v1/assist/*） */
  export namespace assist {
    /** 提交协助申请（serviceType: 1信息核验 / 2定向寻找 / 3撮合跟进） */
    export function apply(data: {
      serviceType: 1 | 2 | 3;
      context?: string | { remark?: string; opportunityId?: number | string; signalId?: number | string };
    }) {
      return request.post<{ assistanceId: number }>('/assist/apply', data);
    }
    /** 我的协助申请列表（列表项 = { assistance, serviceTypeName, statusName }） */
    export function list(data?: { pageNum?: number; pageSize?: number }) {
      return request.post<LinkPageResult<LinkAssistanceItem>>('/assist/list', data);
    }
    /** 申请详情（进度 + 处理结果；结构同列表项） */
    export function detail(params: { assistanceId: number | string }) {
      return request.get<LinkAssistanceItem>('/assist/detail', { params });
    }
  }

  /** 链接 · 业务员触达任务（AppSalesTaskController：/v1/sales/task/*） */
  export namespace salesTask {
    /** 我的任务列表（progressTab: pending / sent / viewed / all） */
    export function list(data?: { progressTab?: string; pageNum?: number; pageSize?: number }) {
      return request.post<LinkPageResult<any>>('/sales/task/list', data);
    }
    /** 任务详情（匹配分析 + 推荐能力卡 + 话术 + 来源信号） */
    export function detail(params: { taskId: number | string }) {
      return request.get<any>('/sales/task/detail', { params });
    }
    /** 标记已发送 */
    export function markSent(data: { taskId: number | string }) {
      return request.post<any>('/sales/task/sent', data);
    }
    /** 标记已查看（幂等） */
    export function markViewed(data: { taskId: number | string }) {
      return request.post<any>('/sales/task/viewed', data);
    }
    /** 意向反馈（2有意向 / 3无意向 / 4放弃） */
    export function feedback(data: { taskId: number | string; status: 2 | 3 | 4; feedback?: string }) {
      return request.post<any>('/sales/task/feedback', data);
    }
    /** 能力卡分享计数+1（微信转发） */
    export function share(data: { cardId: number | string }) {
      return request.post<any>('/sales/task/share', data);
    }
    /** T4 生成推荐话术（落库 pitch_script） */
    export function pitch(data: { taskId: number | string }) {
      return request.post<any>('/sales/task/pitch', data);
    }
    /** 待办计数（工作台角标） */
    export function count() {
      return request.post<{ pending: number; sent: number; total: number }>('/sales/task/count');
    }
  }
}

/* ============================ 链接模块数据类型 ============================ */

export interface LinkPageResult<T> {
  list: T[];
  total: number;
  pageNum: number;
  pages: number;
  /** 各 tab 计数（/signal/list: all/review/reaching/failed/ended；/lead/list: all/response/pending/following/connected/closed） */
  counts?: Record<string, number>;
}

export interface LinkOpportunity {
  id: number;
  bbsId?: number | null;
  userId?: number;
  cardId?: number | null;
  /** purchase/supply/cooperation/talent/other */
  oppType?: string;
  /** 1 系统AI推荐 / 2 信号匹配 */
  source?: number;
  signalId?: number | null;
  title?: string;
  aiAnalysis?: string;
  requiredAbilities?: string;
  region?: string;
  scale?: string;
  cooperationMode?: string;
  cpId?: number | null;
  strength?: number;
  /** 0公开 / 1隐藏 */
  visibility?: number;
  autoPublished?: number;
  /** 0 AI研判 / 1 明确表达 / 2 已驳回 */
  confirmStatus?: number;
  stageNotified?: number;
  status?: number;
  createTime?: string;
  updateTime?: string;
}

export interface LinkBasisItem {
  /** company_info / card / bbs */
  type: string;
  label: string;
  refId?: number | string | null;
}

export interface LinkOpportunityItem {
  opportunity: LinkOpportunity;
  /** AI研判 / 明确表达 */
  stage?: string;
  isViewed?: boolean;
  matchCount?: number;
  basisList?: LinkBasisItem[];
  companyName?: string;
  companyLogo?: string;
}

export interface LinkDiscoveryPage extends LinkPageResult<LinkOpportunityItem> {
  counts: { total: number; confirmed: number; pending: number };
}

export interface LinkHomeSummary {
  signalDeliveringCount: number;
  pendingResponseCount: number;
  /**
   * 链接页分级（PRD V3.0）：NONE 无企业（仅产业正在发生）/ STAFF 普通员工（+合作发现只读）/
   * OPERATOR 运营号（完整：信号+合作中心+合作池）。老版本后端无此字段时按本地身份兜底。
   */
  linkRole?: 'NONE' | 'STAFF' | 'OPERATOR';
  latestDirection: {
    opportunityId: number;
    title: string;
    stage: string;
    matchCount: number;
    sourceBbsTitle?: string;
  } | null;
  directionCounts: { confirmed: number; pending: number };
  happening: LinkOpportunityItem[];
}

export interface LinkMatchCompany {
  matchId?: number;
  matchScore?: number;
  matchReason?: string;
  matchStatus?: number;
  companyId?: number;
  companyName?: string;
  companyLogo?: string;
  companyTypes?: string;
  /** 企业种类：0正常（挂蓝V/金V） 1采集/2影子（无标） */
  companyKind?: number;
  /** 企业已实地核查=1（金V判定） */
  companyLocationVerified?: number;
}

export interface LinkExternalCompany {
  companyName?: string;
  juridicalPerson?: string;
  registeredCapital?: string;
  companyStatus?: string;
  establishTime?: string;
  province?: string;
  city?: string;
  district?: string;
  address?: string;
}

export interface LinkMatchPage extends LinkPageResult<LinkMatchCompany> {
  /** 仅第1页返回：平台外企业（Baize 召回，Redis 缓存，不落库） */
  externalCompanies?: LinkExternalCompany[];
}

export interface LinkOpportunityDetail {
  opportunity: LinkOpportunity;
  sourceBbs?: any;
  author?: { userId: number; nickname?: string; avatar?: string };
  company?: any;
  /** 企业种类：0正常（挂蓝V/金V） 1采集/2影子（无标） */
  companyKind?: number;
  /** 企业已实地核查=1（金V判定） */
  companyLocationVerified?: number;
  myLead?: LinkLead | null;
  matchCompanies?: LinkMatchCompany[];
  stage?: string;
  /** 本人且 confirmStatus∈{0,1} 时可确认/撤回；非本人从「正在发生」进入为 false */
  canConfirm?: boolean;
  relBbsList?: any[];
  basisList?: LinkBasisItem[];
  matchCount?: number;
  /** 结构化商机分析分节（有值时优先于 aiAnalysis 渲染，与方向详情 sections 口径一致） */
  sections?: LinkDirectionSection[];
}

export interface LinkDirection {
  id: number;
  bizType?: string;
  cpId?: number;
  userId?: number;
  directionType?: number;
  directionName?: string;
  directionDesc?: string;
  relatedCpIds?: string;
  sourceBbsIds?: string;
  status?: number;
  createTime?: string;
  updateTime?: string;
}

export interface LinkDirectionCompany {
  /** 与 matchReason 同值（后端兼容别名） */
  reason?: string;
  matchId?: number;
  matchScore?: number;
  matchReason?: string;
  companyId?: number;
  companyName?: string;
  companyLogo?: string;
  companyTypes?: string;
  /** 企业种类：0正常（挂蓝V/金V） 1采集/2影子（无标） */
  companyKind?: number;
  /** 企业已实地核查=1（金V判定） */
  companyLocationVerified?: number;
}

/** 方向详情（/ai/direction/list 传 opportunityId 时由商机组装） */
export interface LinkDirectionSection {
  title: string;
  content: string;
}

export interface LinkDirectionDetail {
  opportunityId: number;
  directionName?: string;
  directionDesc?: string;
  /** 结构化分节（市场背景/竞争格局/企业适配优势/商机成立逻辑/切入建议/目标客户画像）；有值时优先于 directionDesc 渲染（figma 4087:7547） */
  sections?: LinkDirectionSection[];
  /** 目标客户画像标签 */
  matchTags?: string[];
  /** AI研判 / 明确表达 */
  stage?: string;
  basisList?: LinkBasisItem[];
  /** 本人且阶段可流转（AI研判→明确 / 明确→撤回） */
  canConfirm?: boolean;
}

export interface LinkDirectionBrief {
  directionName?: string;
  directionDesc?: string;
}

export interface LinkDirectionResult {
  /** 不传 directionId/opportunityId 时返回 */
  list?: LinkDirection[];
  total?: number;
  /** directionId 非空：T5 方向；opportunityId 非空：方向详情 */
  direction?: LinkDirection | LinkDirectionDetail;
  companies?: LinkDirectionCompany[];
}

export interface LinkIndustryTag {
  id: number;
  tagName: string;
  children?: Array<{ id: number; tagName: string }>;
}

export interface LinkImageTag {
  tag_id: number;
  tag_name: string;
  score?: number;
}

export interface LinkAiSearchResult {
  quad: { region?: string; ability?: string; order?: string; goal?: string } | null;
  companies: any[];
  /** true = 已降级（T2 解析失败 / Milvus 回退 Like） */
  degraded: boolean;
}

export interface LinkSignal {
  id: number;
  userId?: number;
  senderCpId?: number;
  targetDesc?: string;
  purpose?: string;
  abilityContent?: string;
  identityCardId?: number;
  reachConfig?: string;
  aiSummary?: string;
  /** 0待审核 1通过 2驳回 */
  auditStatus?: number;
  auditMsg?: string;
  /** 1待审核 2投放中 3已暂停 4已完成 5已结束 */
  status?: number;
  endReason?: string;
  deliverCount?: number;
  viewCount?: number;
  responseCount?: number;
  startTime?: string;
  endTime?: string;
  createTime?: string;
}

export interface LinkSignalItem {
  signal: LinkSignal;
  companyName?: string;
  companyLogo?: string;
}

export interface LinkSignalDelivery {
  id: number;
  signalId?: number;
  senderCpId?: number;
  targetCpId?: number;
  /** 1 normal / 2 merged / 0 skipped */
  deliveryStatus?: number;
  viewedAt?: string;
  deliveredAt?: string;
}

export interface LinkSignalProgress {
  signal: LinkSignal;
  funnel: { deliverCount: number; viewCount: number; responseCount: number };
  /** 剩余投放天数（不足1天=0；未开始/无结束时间=null） */
  remainingDays?: number | null;
  list: Array<{ delivery: LinkSignalDelivery; targetCompanyName?: string; targetCompanyLogo?: string; targetCompanyTypes?: string }>;
  total: number;
  pageNum: number;
  pages: number;
}

export interface LinkReceivedSignalItem {
  delivery: LinkSignalDelivery;
  targetDesc?: string;
  purpose?: string;
  abilityContent?: string;
  signalStatus?: number;
  senderCompanyName?: string;
  senderCompanyLogo?: string;
}

export interface LinkIntent {
  id: number;
  senderUserId?: number;
  senderCpId?: number;
  receiverCpId?: number;
  receiverUserId?: number;
  note?: string;
  cardId?: number;
  cardSnapshot?: string;
  relBbs?: string;
  contactCardId?: number;
  /** 0未回应 / 1愿意沟通 / 2暂不考虑 */
  response?: number;
  responseMsg?: string;
  responsedAt?: string;
  /** 0有效 / -1已撤回 */
  status?: number;
  createTime?: string;
}

export interface LinkIntentListItem {
  intent: LinkIntent;
  receiverCompanyName?: string;
  receiverCompanyLogo?: string;
  senderCompanyName?: string;
  senderCompanyLogo?: string;
  senderUserName?: string;
  senderUserAvatar?: string;
}

export interface LinkIntentDetail {
  intent: LinkIntent;
  cardSnapshot?: any;
  senderCompany?: any;
  /** 发送方企业已实地核查=1（金V判定） */
  senderCompanyLocationVerified?: number;
  receiverCompany?: any;
  role: 'sender' | 'receiver';
  canResponse: boolean;
  lead?: LinkLead | null;
  /** 关联动态摘要（cover=视频封面→首张图片→海报；sub=正文摘要，待后端补充） */
  relBbsList?: Array<{ id: number; title?: string; cover?: string; sub?: string }>;
}

export interface LinkLead {
  id: number;
  ownerUserId?: number | null;
  ownerCpId?: number;
  /** 1=企业合作池线索（本企业收到的机会，接收方视角），0=普通个人线索 */
  pool?: number;
  /** 1意向书 / 2信号 / 3广场 / 4官网 / 5匹配 */
  source?: number;
  sourceId?: number;
  /** source=2(信号) 时=来源信号标题（我方信号/对方信号，合作中心/合作池卡片展示用） */
  sourceSignalTitle?: string;
  /** 我方信号触达的投放明细 ID（非空即为我方触达行，企业名脱敏；对方申请行为空） */
  deliveryId?: number | null;
  /** 我方信号触达的来源信号 ID（wq_signal.id） */
  signalId?: number | null;
  /** 我方信号触达关联的合作意向书 ID（wq_cooperation_intent.id，未生成时为空） */
  intentId?: number | null;
  targetCpId?: number;
  targetUserId?: number;
  title?: string;
  /** 0待回应 1待跟进 2跟进中 3已连接 4已关闭 */
  status?: number;
  nextFollowTime?: string;
  lastFollowTime?: string;
  closeReason?: string;
  createTime?: string;
  updateTime?: string;
}

export interface LinkLeadItem {
  lead: LinkLead;
  /** 我方触达行（pageCooperation 投递行）额外下发的顶层字段，同 lead.deliveryId/signalId/intentId */
  deliveryId?: number | null;
  signalId?: number | null;
  intentId?: number | null;
  contactStage?: string;
  targetCompanyName?: string;
  targetCompanyLogo?: string;
  targetCompanyTypes?: string;
  /** 目标企业种类：0正常（挂蓝V/金V） 1采集/2影子（无标）；脱敏投递线索不下发 */
  targetCompanyKind?: number;
  /** 目标企业已实地核查=1（金V判定；脱敏投递线索不下发） */
  targetCompanyLocationVerified?: number;
}

export interface LinkLeadDetail {
  lead: LinkLead;
  contactStage?: string;
  targetCompany?: any;
  followUps?: Array<{ id: number; content?: string; nextTime?: string; createTime?: string }>;
  sourceDoc?: any;
}

/** 企业合作池项（/lead/pool） */
export interface LinkLeadPoolItem {
  lead: LinkLead;
  /** 我方触达行（docked 中 deliveryId 非空）额外下发的顶层字段；对方申请行为空 */
  deliveryId?: number | null;
  signalId?: number | null;
  intentId?: number | null;
  /** 已对接时=接手人姓名，待接手=null */
  ownerUserName?: string | null;
  targetCompanyName?: string;
  targetCompanyLogo?: string;
  targetCompanyTypes?: string;
  /** 目标企业种类：0正常（挂蓝V/金V） 1采集/2影子（无标）；脱敏投递线索不下发 */
  targetCompanyKind?: number;
  /** 目标企业已实地核查=1（金V判定；脱敏投递线索不下发） */
  targetCompanyLocationVerified?: number;
}

export interface LinkLeadPoolPage extends LinkPageResult<LinkLeadPoolItem> {
  counts: { pending: number; docked: number };
}

export interface LinkAssistance {
  id: number;
  userId?: number;
  cpId?: number;
  /** 1信息核验 / 2定向寻找 / 3撮合跟进 */
  serviceType?: number;
  context?: string;
  handleResult?: string;
  /** 0待处理 1处理中 2已完成 3已驳回 */
  status?: number;
  createTime?: string;
  updateTime?: string;
}

/** 平台协助列表/详情项（assistance + 中文文案） */
export interface LinkAssistanceItem {
  assistance: LinkAssistance;
  /** 信息核验 / 定向寻找 / 撮合跟进 */
  serviceTypeName?: string;
  /** 待处理 / 处理中 / 已完成 / 已驳回 */
  statusName?: string;
}

export interface LinkCompanyProfileResult {
  profile: any;
  company?: { id: number; name?: string; avatar?: string };
  opportunities?: LinkOpportunity[];
}
