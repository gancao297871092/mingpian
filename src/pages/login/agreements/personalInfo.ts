import type { UserInfo } from '@/store/user';

export interface CollectionItem {
  name: string;
  purpose: string;
  scene: string;
  value?: string;
  detail?: 'editProfile' | 'myCard' | 'draftBox';
}

interface Group {
  title: string;
  items: CollectionItem[];
}

/** 只展示当前身份已有的信息，不读取身份证、设备标识或剪贴板来填充清单。 */
export function personalInfo(info: UserInfo | null, operator: boolean, drafts: number | null, version: string): Group[] {
  const user = info?.wqUser;
  const phone = user?.mobile?.trim().match(/^(?:\+?86)?(1\d{2})\d{4}(\d{4})$/);
  const status = user?.authStatus;
  return [
    { title: '账号信息', items: operator ? [
      { name: '运营号绑定信息', purpose: '授权员工使用企业运营号并管理访问权限', scene: '绑定、切换、解绑运营号和移交超管权限' },
    ] : [
      { name: '手机号码', purpose: '注册登录、账号绑定与安全验证', scene: '手机号登录、绑定、换绑及注销账号', value: phone ? `${phone[1]}****${phone[2]}` : undefined },
      { name: '微信账号标识', purpose: '识别授权登录的微信账号', scene: '微信登录、绑定与解绑', value: user?.xcxOpenid ? '已绑定' : undefined },
    ] },
    { title: '个人资料', items: [
      { name: '头像', purpose: '展示账号形象', scene: '个人主页、动态与互动', detail: operator ? undefined : 'editProfile' },
      { name: '昵称、个性签名', purpose: '展示身份与内容署名', scene: '编辑资料、个人主页、发布及互动', value: user?.nickname },
    ] },
    { title: '实名认证信息', items: [
      { name: '真实姓名、身份证号', purpose: '核验申请人身份', scene: '个人实名认证及企业法人身份验证',
        value: !operator && (user?.authRealCard || status === 1) ? '已实名认证' : undefined },
      { name: '人脸信息', purpose: '核验是否为本人', scene: '个人或企业法人选择人脸识别时，由腾讯云慧眼进行核验' },
    ] },
    { title: '个人名片信息', items: [
      { name: '姓名、联系方式、企业与职位', purpose: '制作并展示名片，便于商务联系', scene: '创建、编辑与分享名片',
        value: !operator && info?.cardCount != null ? `个人名片 ${info.cardCount} 张` : undefined, detail: operator ? undefined : 'myCard' },
    ] },
    { title: '内容保存', items: [
      { name: '本机草稿', purpose: '继续编辑未发布内容', scene: '保存动态草稿', value: drafts === null ? undefined : `${drafts} 条`, detail: drafts ? 'draftBox' : undefined },
      { name: '动态、评论与合作信息', purpose: '展示发布内容，支持互动及合作对接', scene: '发布、评论、提交合作信号与沟通' },
    ] },
    { title: '设备信息', items: [
      { name: '设备型号、操作系统版本', purpose: '适配不同机型、排查兼容问题', scene: '同意隐私政策后启动 App' },
      { name: '设备标识符', purpose: '识别应用激活和向设备推送消息', scene: '激活统计及消息推送，涉及 Android ID、iOS 本地随机标识或推送注册标识' },
      { name: 'IP 地址与属地', purpose: '保障服务安全、显示大致地区', scene: '网络请求及登录后解析 IP 属地', value: user?.city },
      { name: '网络类型与状态', purpose: '判断网络可用性，核验运营商网络', scene: '网络访问与本机号码认证' },
      { name: 'App 版本', purpose: '版本适配与问题排查', scene: 'App 启动及激活统计', value: version },
    ] },
    { title: '系统权限相关信息', items: [
      { name: '相册与存储', purpose: '选择或保存图片、视频和文件', scene: '编辑头像、制作名片、发布动态及上传认证资料' },
      { name: '相机与麦克风', purpose: '拍摄照片、录制有声视频或通过摄像头核验人脸', scene: '拍摄、发布动态及选择人脸识别时' },
      { name: '通讯录', purpose: '写入所选名片的联系人信息', scene: '主动将名片保存到系统通讯录时' },
      { name: '消息通知', purpose: '接收互动、合作等消息提醒', scene: '推送消息时' },
      { name: '剪贴板', purpose: '写入用户选择复制的内容', scene: '主动复制万企号、联系方式或分享链接时' },
    ] },
  ];
}
