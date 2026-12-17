import React from 'react';
import { CompanyVBadge, companyBadgeOf } from '@/components/badge/UserBadge';
import type { CardData } from './types';

/**
 * 名片/海报企业名后 V 标（身份标识体系统一组件）：
 * 金=已实地核查，蓝=正常企业；采集/影子企业（cpKind=1/2）与未下发时无标。
 * 数据口径：/card/detail 下发 cpKind/cpLocationVerified；「我的名片」列表与编辑预览由页面用 user store 补充。
 */
export default function CardCompanyV({ data, size = 9 }: { data?: CardData | null; size?: number }) {
  const badge = companyBadgeOf(data?.cpKind, data?.cpLocationVerified);
  if (badge === 'none') return null;
  return <CompanyVBadge gold={badge === 'gold'} size={size} />;
}
