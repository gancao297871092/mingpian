import React, { forwardRef } from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { type BottomSheetModal } from '@gorhom/bottom-sheet';
import Svg, { Path, Rect } from 'react-native-svg';
import AppBottomSheet from '@/components/AppBottomSheet';
import AppImage from '@/components/AppImage';
import { scaleSizeH, scaleSizeW, setSpText } from '@/utils/screenUtils';

/**
 * 「认证账号」/「认证企业」底部弹窗（全站身份标识需求）。
 * 设计稿：宽 402、顶部圆角 20、标题 17 粗体、正文 15、图标 26×26、蓝色高亮 #578EFD。
 * 用法同 CommentReportSheet：forwardRef 接收 BottomSheetModal，调用方 ref.current?.present() 唤起。
 *
 * 认证账号三变体：
 * - operator 运营号：蓝V「企业官方运营账号」+ 附属企业行 + 「自 X 通过认证」
 * - staff    员工  ：绿V「企业认证员工」+ 附属企业·职务行 + 「自 X 加入企业并通过认证」
 * - realname 实名  ：绿V「实名认证个人」+ 「自 X 通过实名认证」
 * 自己视角（isSelf）底部显示浅蓝「前往认证中心」条。
 *
 * 认证企业两变体：
 * - gold 金V：「高级实地认证」+「自 X 通过企业实地认证」（since 传 locationAuthTime）
 * - blue 蓝V：「基础认证」+「自 X 通过企业认证」（since 传企业 checkTime）
 */

const BLUE = '#578EFD';
const ICON_CERT = {
  blue: require('@/assets/badge/cert_blue.png'),
  green: require('@/assets/badge/cert_green.png'),
  gold: require('@/assets/badge/cert_gold.png'),
};
const DEFAULT_LOGO = require('@/assets/badge/default_company_logo.png');

/** 附属企业行图标：企业 Logo（灰边圆角，无 Logo 用橙底白「企」缺省图） */
function AffiliateLogo({ cpAvatar }: { cpAvatar?: string | null }) {
  const s = scaleSizeW(26);
  const style = { width: s, height: s, borderRadius: scaleSizeW(6) };
  if (cpAvatar) {
    return <AppImage source={{ uri: cpAvatar }} style={[styles.affiliateLogo, style]} contentFit="cover" />;
  }
  return <Image source={DEFAULT_LOGO} style={[styles.affiliateLogo, style]} />;
}

/** 时间行日历图标（黑线框） */
function CalendarIcon() {
  const s = scaleSizeW(26);
  return (
    <Svg width={s} height={s} viewBox="0 0 26 26" fill="none">
      <Rect x={4} y={5.5} width={18} height={16} rx={2.5} stroke="#1A1A1A" strokeWidth={1.6} />
      <Path d="M4 10.5h18M9 3.5v4M17 3.5v4" stroke="#1A1A1A" strokeWidth={1.6} strokeLinecap="round" />
      <Path d="M8 14.5h6M8 17.5h4" stroke="#1A1A1A" strokeWidth={1.6} strokeLinecap="round" />
    </Svg>
  );
}

/** 「2025-08-01 10:00:00」/ISO → 2025年8月；无效返回空串（调用方隐藏该行） */
export function formatYearMonth(t?: string | null): string {
  if (!t) return '';
  const m = String(t).match(/(\d{4})\D?(\d{1,2})/);
  if (!m) return '';
  return `${m[1]}年${parseInt(m[2], 10)}月`;
}

function Row({ icon, children, last }: { icon: React.ReactNode; children: React.ReactNode; last?: boolean }) {
  return (
    <View style={[styles.row, last && styles.rowLast]}>
      <View style={styles.rowIcon}>{icon}</View>
      <Text style={styles.rowText}>{children}</Text>
    </View>
  );
}

export type AccountCertVariant = 'operator' | 'staff' | 'realname';

export interface AccountCertData {
  variant: AccountCertVariant;
  /** 附属企业名（operator/staff） */
  cpName?: string;
  /** 附属企业 Logo（operator/staff，空则用缺省图） */
  cpAvatar?: string | null;
  /** 职务（staff，拼在企业名后「· 职务」） */
  position?: string;
  /** 时间行：operator/realname 传实名通过时间，staff 传入企时间 */
  since?: string | null;
  /** 自己视角显示「前往认证中心」条 */
  isSelf?: boolean;
}

function accountBody(d: AccountCertData): React.ReactNode {
  switch (d.variant) {
    case 'operator':
      return (
        <>
          这个账号通过了认证，因为它是<Text style={styles.hl}>企业官方运营账号</Text>
          ，已获所属企业授权，代表企业发布动态与对接合作。
        </>
      );
    case 'staff':
      return (
        <>
          这个账号通过了认证，因为它是<Text style={styles.hl}>企业认证员工</Text>
          ，已完成个人实名认证并经所属企业审核确认在职。
        </>
      );
    case 'realname':
      return (
        <>
          这个账号通过了认证，因为它是<Text style={styles.hl}>实名认证个人</Text>
          ，已通过自然人身份核验。
        </>
      );
  }
}

export interface CertAccountSheetProps extends AccountCertData {
  onPressCompany?: () => void;
  onPressCertCenter?: () => void;
  onClose?: () => void;
}

export const CertAccountSheet = forwardRef<BottomSheetModal, CertAccountSheetProps>(function Sheet(
  { variant, cpName, cpAvatar, position, since: sinceRaw, isSelf, onPressCompany, onPressCertCenter, onClose },
  ref,
) {
  const since = formatYearMonth(sinceRaw);
  const withAffiliate = variant !== 'realname' && !!cpName;
  const timeText =
    variant === 'staff' ? `自 ${since} 加入企业并通过认证。`
    : variant === 'realname' ? `自 ${since} 通过实名认证。`
    : `自 ${since} 通过认证。`;
  const data: AccountCertData = { variant, cpName, position, since: sinceRaw, isSelf };

  return (
    <AppBottomSheet ref={ref} onClose={onClose} backgroundColor="#FFFFFF">
      <View style={styles.container}>
        <Text style={styles.title}>认证账号</Text>
        <Row icon={<Image source={variant === 'operator' ? ICON_CERT.blue : ICON_CERT.green} style={styles.certIcon} />}>
          {accountBody(data)}
        </Row>
        {withAffiliate && (
          <Row icon={<AffiliateLogo cpAvatar={cpAvatar} />}>
            这个账号附属于{' '}
            <Text style={styles.link} onPress={onPressCompany}>{cpName}</Text>
            {variant === 'staff' && !!position ? ` · ${position}` : ''}
          </Row>
        )}
        {!!since && <Row icon={<CalendarIcon />} last={!isSelf}>{timeText}</Row>}
        {isSelf && (
          <TouchableOpacity style={styles.certBar} activeOpacity={0.7} onPress={onPressCertCenter}>
            <Text style={styles.certBarText}>想要管理或升级你的身份认证？</Text>
            <Text style={styles.certBarLink}>前往认证中心 ›</Text>
          </TouchableOpacity>
        )}
      </View>
    </AppBottomSheet>
  );
});

export interface CertCompanySheetProps {
  /** true=金V（高级实地认证）；false=蓝V（基础认证，甲方文案见缺陷单附图） */
  gold?: boolean;
  /** 认证通过时间：金V 传 locationAuthTime，蓝V 传企业 checkTime */
  since?: string | null;
  onClose?: () => void;
}

export const CertCompanySheet = forwardRef<BottomSheetModal, CertCompanySheetProps>(function Sheet(
  { gold = true, since: sinceRaw, onClose },
  ref,
) {
  const since = formatYearMonth(sinceRaw);
  return (
    <AppBottomSheet ref={ref} onClose={onClose} backgroundColor="#FFFFFF">
      <View style={styles.container}>
        <Text style={styles.title}>认证企业</Text>
        <Row icon={<Image source={gold ? ICON_CERT.gold : ICON_CERT.blue} style={styles.certIcon} />} last={!since}>
          {gold ? (
            <>
              这个主体通过了<Text style={styles.hl}>高级实地认证</Text>
              ，经平台实地核查确认，经营场地与核心业务真实有效。
            </>
          ) : (
            <>
              这个主体通过了<Text style={styles.hl}>基础认证</Text>
              ，经平台核验主体资质与企业授权，确认由该企业真实入驻。
            </>
          )}
        </Row>
        {!!since && (
          <Row icon={<CalendarIcon />} last>
            自 {since} {gold ? '通过企业实地认证。' : '通过企业认证。'}
          </Row>
        )}
      </View>
    </AppBottomSheet>
  );
});

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: scaleSizeW(20),
    paddingTop: scaleSizeH(4),
    paddingBottom: scaleSizeH(12),
  },
  title: {
    fontSize: setSpText(17),
    fontWeight: '600',
    color: '#1A1A1A',
    marginBottom: scaleSizeH(18),
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: scaleSizeH(16),
  },
  rowLast: { marginBottom: 0 },
  rowIcon: { width: scaleSizeW(26), marginRight: scaleSizeW(10), marginTop: scaleSizeH(1) },
  certIcon: { width: scaleSizeW(26), height: scaleSizeW(26) },
  affiliateLogo: { borderWidth: StyleSheet.hairlineWidth, borderColor: '#EEEEEE' },
  rowText: {
    flex: 1,
    fontSize: setSpText(15),
    lineHeight: setSpText(23),
    color: '#1A1A1A',
  },
  hl: { color: BLUE },
  link: { color: BLUE },
  certBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#EFF4FF',
    borderRadius: scaleSizeW(10),
    paddingHorizontal: scaleSizeW(14),
    paddingVertical: scaleSizeH(13),
    marginTop: scaleSizeH(4),
  },
  certBarText: { fontSize: setSpText(14), color: '#1A1A1A' },
  certBarLink: { fontSize: setSpText(14), color: BLUE, fontWeight: '500' },
});
