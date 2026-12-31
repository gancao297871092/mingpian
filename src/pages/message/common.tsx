import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import AppImage from '@/components/AppImage';
import Svg, { Circle, Path } from 'react-native-svg';
import { scaleSizeH, scaleSizeW, setSpText } from '@/utils/screenUtils';

export const PRIMARY = '#2962D4';
export const RED = '#EF4444';
export const LIKE_RED = '#FE2955';
/** 关注入口图标底色（互动 tab 第三个入口，绿色圆底+白色加人图标） */
export const FOLLOW_GREEN = '#34C759';
export const TEXT_MAIN = '#000000';
export const TEXT_SUB = '#9A9A9A';
export const TEXT_DESC = '#6C6C6C';
export const BORDER = '#D9D9D9';
export const DIVIDER = '#EBEBEB';

/**
 * 系统消息来源标签（需求分组12 十类，与后端 SysMessageCategoryEnum 同口径）。
 * 后端在 category/categoryName 返回分类（旧消息按 msgCode+businessType 动态解析）；
 * 前端优先用 category 解析，无 category（后端未部署）时按 msgCode 本地同款映射兜底。
 */
export interface SysSender {
  label: string;
  bg: string;
  icon: number;
}
const ICON_CERT = require('@/assets/message/icon_sys_cert.png');
const ICON_SECURITY = require('@/assets/message/icon_sys_security.png');
const ICON_MANAGE = require('@/assets/message/icon_sys_manage.png');
const ICON_FEEDBACK = require('@/assets/message/icon_sys_feedback.png');
const ICON_NOTICE = require('@/assets/message/icon_sys_notice.png');
const ICON_OPPORTUNITY = require('@/assets/message/icon_sys_opportunity.png');
const ICON_CONTENT = require('@/assets/message/icon_sys_content.png');
const ICON_DEMAND = require('@/assets/message/icon_sys_demand.png');
const ICON_GOVERNANCE = require('@/assets/message/icon_sys_governance.png');
const ICON_SALES = require('@/assets/message/icon_sys_sales.png');
/** 图标与底色严格按 figma 分组12（蓝#2962D4 / 绿#36BE69 / 橙#F2722C / 红#FE2955 / 金#F7AC4A） */
const SYS_SENDER: Record<string, SysSender> = {
  COMPANY_AUTH: { label: '企业认证中心', bg: '#36BE69', icon: ICON_CERT },
  COMPANY_MANAGE: { label: '企业管理', bg: '#2962D4', icon: ICON_MANAGE },
  ACCOUNT_SECURITY: { label: '账号安全中心', bg: '#F2722C', icon: ICON_SECURITY },
  CONTENT_MANAGE: { label: '内容管理', bg: '#F2722C', icon: ICON_CONTENT },
  PLATFORM_GOVERNANCE: { label: '平台治理', bg: '#FE2955', icon: ICON_GOVERNANCE },
  FEEDBACK: { label: '意见反馈', bg: '#2962D4', icon: ICON_FEEDBACK },
  DEMAND: { label: '供需通', bg: '#F2722C', icon: ICON_DEMAND },
  OPPORTUNITY: { label: '商机中心', bg: '#36BE69', icon: ICON_OPPORTUNITY },
  SALES_TASK: { label: '业务员工作台', bg: '#F7AC4A', icon: ICON_SALES },
  SYSTEM: { label: '系统通知', bg: '#2962D4', icon: ICON_NOTICE },
};
/** msgCode → 分类（镜像后端枚举；个别历史常量尾部带空格，取值前先 trim） */
const SYS_CATEGORY_BY_CODE: Record<string, string> = {
  COMPANY_CHECK_PASS: 'COMPANY_AUTH',
  COMPANY_CHECK_REJECT: 'COMPANY_AUTH',
  MSG_CODE_COMPANY_MASTER: 'COMPANY_MANAGE',
  MSG_CODE_COMPANY_MASTER_SUCCESS: 'COMPANY_MANAGE',
  COMPANY_DISSOLVE_COOLING: 'COMPANY_MANAGE',
  COMPANY_DISSOLVE_REVOKE: 'COMPANY_MANAGE',
  COMPANY_DISSOLVE_DONE: 'COMPANY_MANAGE',
  COMPANY_MEMBER_EXIT: 'COMPANY_MANAGE',
  COMPANY_OPERATOR_BIND: 'COMPANY_MANAGE',
  COMPANY_OPERATOR_UNBIND: 'COMPANY_MANAGE',
  OPERATOR_VACANT: 'COMPANY_MANAGE',
  MSG_CODE_COMPANY_USER_CHECK: 'COMPANY_MANAGE',
  MSG_CODE_COMPANY_USER_CHECK_WAIT: 'COMPANY_MANAGE',
  MSG_CODE_COMPANY_USER_CHECK_PASS: 'COMPANY_MANAGE',
  MSG_CODE_COMPANY_USER_CHECK_REJECT: 'COMPANY_MANAGE',
  BBS_CHECK_PASS: 'CONTENT_MANAGE',
  BBS_CHECK_REJECT: 'CONTENT_MANAGE',
  BBS_CHECK_DELETE: 'CONTENT_MANAGE',
  BBS_CHECK_MANAGER_TIPS: 'CONTENT_MANAGE',
  MSG_CODE_BBS_CHECK_USER_TIPS: 'CONTENT_MANAGE',
  USER_REPORT_READ: 'PLATFORM_GOVERNANCE',
  USER_REPORT_SUCCESS: 'PLATFORM_GOVERNANCE',
  USER_PUNISH_BAN_ACCOUNT: 'PLATFORM_GOVERNANCE',
  USER_PUNISH_BAN_SPEAK: 'PLATFORM_GOVERNANCE',
  COMPANY_ERROR_READ: 'FEEDBACK',
  COMPANY_ERROR_PASS: 'FEEDBACK',
  COMPANY_ERROR_REJECT: 'FEEDBACK',
  DEMAND_AUDIT_REJECT: 'DEMAND',
  DEMAND_NEW_RESPONSE: 'DEMAND',
  SIGNAL_AUDIT_PASS: 'OPPORTUNITY',
  SIGNAL_AUDIT_REJECT: 'OPPORTUNITY',
  OPPORTUNITY_FIRST: 'OPPORTUNITY',
  SALES_TASK_NEW: 'SALES_TASK',
};
/** 与后端 resolve 同口径：category 优先，其次 msgCode，最后 businessType=ACCOUNT_SECURITY 兜底 */
export function sysSenderOf(msg?: {
  category?: string | null;
  categoryName?: string | null;
  msgCode?: string | null;
  businessType?: string | null;
} | null): SysSender {
  let key = (msg?.category ?? '').trim();
  if (!key || !SYS_SENDER[key]) {
    const code = (msg?.msgCode ?? '').trim();
    // 旧版员工审核与动态审核共用编码：员工审核写入的是 USER_PUNISH（同后端 resolve）
    if (code === 'BBS_CHECK_MANAGER_TIPS' && msg?.businessType === 'USER_PUNISH') {
      key = 'COMPANY_MANAGE';
    } else {
      key = SYS_CATEGORY_BY_CODE[code]
        ?? (msg?.businessType === 'ACCOUNT_SECURITY' ? 'ACCOUNT_SECURITY' : 'SYSTEM');
    }
  }
  const sender = SYS_SENDER[key] ?? SYS_SENDER.SYSTEM;
  // 后端已返回中文名时以后端为准（未来改文案免发版）
  return msg?.categoryName ? { ...sender, label: msg.categoryName } : sender;
}

/**
 * 解析后端时间：支持 "yyyy/MM/dd HH:mm:ss"（JsonFormat）与 ISO。
 * Hermes 无法解析非标准格式，统一归一化为 "yyyy-MM-ddTHH:mm:ss"。
 */
export function parseMsgTime(time?: string | null): Date | null {
  if (!time) return null;
  const normalized = time.includes('T') ? time : time.replace(/\//g, '-').replace(' ', 'T');
  const d = new Date(normalized);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** 消息列表时间（figma 29/30/31）：刚刚 / n分钟前 / HH:mm（今天）/ MM-dd（今年）/ yyyy-MM-dd */
export function formatListTime(time?: string | number | null, now = new Date()): string {
  const date = typeof time === 'number' ? (time ? new Date(time) : null) : parseMsgTime(time);
  if (!date) return '';
  const diffMs = now.getTime() - date.getTime();
  const pad = (n: number) => String(n).padStart(2, '0');
  if (diffMs < 60 * 1000) return '刚刚';
  if (diffMs < 60 * 60 * 1000) return `${Math.floor(diffMs / 60000)} 分钟前`;
  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  if (startOf(now) === startOf(date)) return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  if (now.getFullYear() === date.getFullYear()) return `${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function SendFailureIcon({ size = 14 }: { size?: number }) {
  return (
    <Svg width={scaleSizeW(size)} height={scaleSizeW(size)} viewBox="0 0 16 16">
      <Circle cx="8" cy="8" r="8" fill={RED} />
      <Path d="M8 4v5M8 11.7v.1" stroke="#FFF" strokeLinecap="round" strokeWidth="1.8" />
    </Svg>
  );
}

/** 未读数红色胶囊角标（figma：高 14、左右 padding 5、圆角 90、10px Demibold 白字） */
export function UnreadBadge({ count, style }: { count?: number | null; style?: object }) {
  if (!count || count <= 0) return null;
  return (
    <View style={[styles.badge, style]}>
      <Text style={styles.badgeText}>{count > 99 ? '99+' : count}</Text>
    </View>
  );
}

/** 48 圆形头像（白底 1px 描边；无图显示首字；showDot 时右上角未读红点，figma 38/39） */
export function MsgAvatar({
  uri,
  name,
  size = 48,
  showDot,
}: {
  uri?: string | null;
  name?: string | null;
  size?: number;
  showDot?: boolean;
}) {
  const s = scaleSizeW(size);
  return (
    <View style={[styles.avatarBox, { width: s, height: s, borderRadius: s / 2 }]}>
      {uri ? (
        <AppImage
          source={{ uri }}
          recyclingKey={uri}
          style={[StyleSheet.absoluteFill, { borderRadius: s / 2 }]}
          contentFit="cover"
          transition={150}
        />
      ) : (
        <View style={[StyleSheet.absoluteFill, styles.avatarFallback]}>
          <Text style={styles.avatarFallbackText}>{(name || '友').slice(0, 1)}</Text>
        </View>
      )}
      {showDot ? <View style={styles.redDot} /> : null}
    </View>
  );
}

/** 列表右侧箭头（figma 31/39 的 chevron） */
export function ChevronRight({ color = '#999999', size = 12 }: { color?: string; size?: number }) {
  const s = scaleSizeW(size);
  return (
    <Svg width={s} height={s} viewBox="0 0 12 12" fill="none">
      <Path d="M4 2.5L7.5 6L4 9.5" stroke={color} strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

const styles = StyleSheet.create({
  badge: {
    minWidth: scaleSizeW(14),
    height: scaleSizeH(14),
    paddingHorizontal: scaleSizeW(5),
    borderRadius: scaleSizeW(7),
    backgroundColor: RED,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    fontSize: setSpText(10),
    fontWeight: '600',
    lineHeight: setSpText(12),
    color: '#FFFFFF',
  },
  avatarBox: {
    backgroundColor: '#FFFFFF',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: BORDER,
    overflow: 'visible',
  },
  avatarFallback: {
    borderRadius: 999,
    backgroundColor: '#F2F6FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarFallbackText: {
    fontSize: setSpText(14),
    fontWeight: '600',
    color: PRIMARY,
  },
  redDot: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: scaleSizeW(10),
    height: scaleSizeW(10),
    borderRadius: scaleSizeW(5),
    backgroundColor: RED,
    borderWidth: 1,
    borderColor: '#FFFFFF',
  },
});
