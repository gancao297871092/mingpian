/** 我的 / 他人主页共用头部色值（Figma 分组12：64.我的 4439:8468 / 他人主页 4476:10283）。 */
export const PROFILE_GRADIENT = ['#212A3E', '#6C7691'];
export const PROFILE_COMPANY_COLOR = '#6296FF';

/** 新版头部布局常量（设计稿 402 宽坐标，均不含状态栏）：
 * - 渐变只盖工具栏区：我的 76（130-54）/ 他人主页 96（150-54），渐变底即白区顶
 * - 头像 90×90 白边 4px，上跨渐变 31px（下 59px 落白区） */
export const PROFILE_HEAD = {
  /** 「我的」渐变高（= 头部占位 spacer 高） */
  gradientMy: 76,
  /** 他人主页渐变高 */
  gradientOther: 96,
  avatarSize: 90,
  avatarBorder: 4,
  /** 头像上跨渐变的高度（avatarRow 负 margin） */
  avatarOverlap: 31,
};
