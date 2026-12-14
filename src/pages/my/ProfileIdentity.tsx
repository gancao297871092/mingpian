import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Clipboard from '@react-native-clipboard/clipboard';
import Toast from 'react-native-toast-message';
import Svg, { Path, Rect } from 'react-native-svg';
import AppImage from '@/components/AppImage';
import type { WqUser } from '@/store/user';
import { formatLcNo } from '@/utils/lcNo';
import { scaleSizeH, scaleSizeW, setSpText } from '@/utils/screenUtils';
import { CompanyIcon } from './myIcons';
import { PROFILE_COMPANY_COLOR } from './profileStyles';

interface Props {
  user?: WqUser;
  displayName?: string;
  companyName?: string;
  onCompanyPress?: () => void;
}

/** 「我的」和他人主页共用资料区，展示和复制公开账号。 */
export default function ProfileIdentity({ user, displayName, companyName, onCompanyPress }: Props) {
  const account = formatLcNo(user?.lcNo);
  return (
    <View style={styles.container}>
      <View style={styles.row}>
        <AppImage source={user?.avatar ? { uri: user.avatar } : require('@/assets/link/mock-avatar.png')} style={styles.avatar} contentFit="cover" />
        <View style={styles.info}>
          <Text style={styles.nickname} numberOfLines={2}>{displayName ?? (user?.username || user?.nickname || '')}</Text>
          {!!account && (
            <TouchableOpacity
              style={styles.accountRow}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={`复制联诚号 ${account}`}
              onPress={() => {
                Clipboard.setString(account);
                Toast.show({ type: 'success', text1: '已复制联诚号' });
              }}
            >
              <Text style={styles.account} numberOfLines={1}>联诚号：{account}</Text>
              <Svg width={scaleSizeW(12)} height={scaleSizeW(12)} viewBox="0 0 12 12" fill="none">
                <Rect x={4} y={1} width={7} height={7} rx={1} stroke="rgba(255,255,255,0.5)" />
                <Path d="M8 9v1a1 1 0 0 1-1 1H2a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h1" stroke="rgba(255,255,255,0.5)" />
              </Svg>
            </TouchableOpacity>
          )}
          <View style={styles.chips}>
            <View style={styles.chip}><Text style={styles.chipText}>IP: {user?.city || user?.province || '未知'}</Text></View>
            <View style={styles.chip}><Text style={styles.chipText}>{user?.authRealCard ? '已实名' : '未实名'}</Text></View>
          </View>
        </View>
      </View>
      {!!companyName && (
        <TouchableOpacity activeOpacity={0.7} style={styles.company} disabled={!onCompanyPress} onPress={onCompanyPress}>
          {!!user?.authCompany && <CompanyIcon color={PROFILE_COMPANY_COLOR} />}
          <Text style={styles.companyText} numberOfLines={1}>{companyName}</Text>
          <Svg width={scaleSizeW(10)} height={scaleSizeW(10)} viewBox="0 0 10 10" fill="none">
            <Path d="m3.5 2 3 3-3 3" stroke={PROFILE_COMPANY_COLOR} strokeWidth={1.2} strokeLinecap="round" strokeLinejoin="round" />
          </Svg>
        </TouchableOpacity>
      )}
      {!!user?.des && <Text style={styles.signature}>{user.des}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { paddingHorizontal: scaleSizeW(16) },
  row: { flexDirection: 'row', alignItems: 'center', gap: scaleSizeW(10) },
  avatar: { width: scaleSizeW(80), height: scaleSizeW(80), borderRadius: scaleSizeW(40), borderWidth: 2, borderColor: '#FFFFFF', backgroundColor: '#EAEAEA' },
  info: { flex: 1, gap: scaleSizeH(9) },
  nickname: { fontSize: setSpText(20), lineHeight: setSpText(24), fontWeight: '500', color: '#FFFFFF' },
  accountRow: { flexDirection: 'row', alignItems: 'center', gap: scaleSizeW(4), alignSelf: 'flex-start' },
  account: { flexShrink: 1, fontSize: setSpText(12), color: 'rgba(255,255,255,0.5)' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: scaleSizeW(5) },
  chip: { paddingHorizontal: scaleSizeW(5), borderRadius: scaleSizeW(5), backgroundColor: 'rgba(255,255,255,0.1)' },
  chipText: { fontSize: setSpText(12), lineHeight: setSpText(20), color: '#FFFFFF' },
  company: { flexDirection: 'row', alignItems: 'center', gap: scaleSizeW(3), marginTop: scaleSizeH(20), alignSelf: 'flex-start' },
  companyText: { flexShrink: 1, fontSize: setSpText(14), fontWeight: '500', color: PROFILE_COMPANY_COLOR },
  signature: { fontSize: setSpText(14), lineHeight: setSpText(24), color: '#FFFFFF', marginTop: scaleSizeH(5) },
});
