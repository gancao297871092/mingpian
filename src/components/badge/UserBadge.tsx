import React from 'react';
import { Image, StyleSheet, View } from 'react-native';
import AppImage from '@/components/AppImage';
import { scaleSizeW } from '@/utils/screenUtils';

/**
 * 全站身份标识（三色V标 + 企业Logo），设计稿规范：
 * - 列表场景 V 标 / Logo 均 14×14；昵称→V 间距 2px，V→Logo 间距 3px
 * - Logo 1px 灰边（#EEEEEE）圆角 4；无 Logo 时用橙底白「企」缺省图
 * - 个人：未实名无标 / 实名绿V / 员工绿V+Logo / 运营号蓝V+Logo
 * - 企业名后：蓝V（基础认证）/ 金V（实地核查，cpLocationVerified=1 或 authTypeList 含 LOCATION）
 */

/** 列表行内用户对象的最小字段集（后端 userInfoVo 同口径） */
export interface BadgeUser {
  userType?: number | null; // 1=运营号
  authRealCard?: number | null; // 1=已实名
  cpId?: number | null;
  cpAvatar?: string | null;
  cpLocationVerified?: number | null;
}

export type IdentityKind = 'operator' | 'staff' | 'realname' | 'none';

/** 后端 userInfoVo（selectUserBaseInfo 口径）→ 徽标输入；字段缺失时安全降级（无标） */
export function badgeUserFromVo(vo?: any): BadgeUser | undefined {
  if (!vo) return undefined;
  return {
    userType: vo.userType ?? null,
    authRealCard: vo.authRealCard ?? null,
    cpId: vo.cpId ?? null,
    cpAvatar: vo.cpAvatar ?? null,
    cpLocationVerified: vo.cpLocationVerified ?? null,
  };
}

/** 身份判定：运营号 > 员工（关联有效企业）> 实名个人 > 无 */
export function identityOf(u?: BadgeUser | null): IdentityKind {
  if (!u) return 'none';
  if (Number(u.userType) === 1) return 'operator';
  if (u.cpId) return 'staff';
  if (Number(u.authRealCard) === 1) return 'realname';
  return 'none';
}

const V_IMG = {
  blue: require('@/assets/badge/v_blue.png'),
  gold: require('@/assets/badge/v_gold.png'),
  green: require('@/assets/badge/v_green.png'),
};
const DEFAULT_LOGO = require('@/assets/badge/default_company_logo.png');

/** 企业 V 标（企业名后）：gold=true 金V，否则蓝V */
export function CompanyVBadge({ gold, size = 14 }: { gold?: boolean; size?: number }) {
  const s = scaleSizeW(size);
  return <Image source={gold ? V_IMG.gold : V_IMG.blue} style={{ width: s, height: s }} />;
}

/**
 * 企业 V 标口径（商机/线索/业务员链路）：
 * kind 未下发（脱敏投递等）→ 'none'；companyKind=0 正常企业 → 蓝/金（locationVerified=1）；1采集/2影子 → 'none'。
 */
export function companyBadgeOf(kind?: number | null, locationVerified?: number | null): 'gold' | 'blue' | 'none' {
  if (kind == null) return 'none';
  if (Number(kind) !== 0) return 'none';
  return Number(locationVerified) === 1 ? 'gold' : 'blue';
}

/** 个人身份 V 标（不含 Logo）：运营号蓝 / 员工·实名绿 / 未实名 null */
export function UserVBadge({ user, size = 14 }: { user?: BadgeUser | null; size?: number }) {
  const kind = identityOf(user);
  if (kind === 'none') return null;
  const s = scaleSizeW(size);
  return <Image source={kind === 'operator' ? V_IMG.blue : V_IMG.green} style={{ width: s, height: s }} />;
}

/** 企业 Logo（灰边圆角，无 Logo 用缺省图）；仅员工/运营号身份展示 */
export function CompanyLogoBadge({ user, size = 14 }: { user?: BadgeUser | null; size?: number }) {
  const kind = identityOf(user);
  if (kind !== 'operator' && kind !== 'staff') return null;
  const s = scaleSizeW(size);
  const style = { width: s, height: s, borderRadius: scaleSizeW(4) };
  if (user?.cpAvatar) {
    return <AppImage source={{ uri: user.cpAvatar }} style={[styles.logo, style]} contentFit="cover" />;
  }
  return <Image source={DEFAULT_LOGO} style={[styles.logo, style]} />;
}

/**
 * 「V标 + 企业Logo」组合，直接跟在昵称 Text 之后使用（外部 Row 需 alignItems:center）。
 * gapV：昵称与 V 的间距（设计 2px）；gapLogo：V 与 Logo 间距（设计 3px）。
 */
export function UserIdentityBadges({
  user,
  size = 14,
  gapV = 2,
  gapLogo = 3,
}: {
  user?: BadgeUser | null;
  size?: number;
  gapV?: number;
  gapLogo?: number;
}) {
  const kind = identityOf(user);
  if (kind === 'none') return null;
  const withLogo = kind === 'operator' || kind === 'staff';
  return (
    <View style={styles.row}>
      <View style={{ marginLeft: scaleSizeW(gapV) }}>
        <UserVBadge user={user} size={size} />
      </View>
      {withLogo && (
        <View style={{ marginLeft: scaleSizeW(gapLogo) }}>
          <CompanyLogoBadge user={user} size={size} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  logo: { borderWidth: StyleSheet.hairlineWidth, borderColor: '#EEEEEE' },
});
