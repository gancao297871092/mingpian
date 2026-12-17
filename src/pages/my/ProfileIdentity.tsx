import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Clipboard from '@react-native-clipboard/clipboard';
import Toast from 'react-native-toast-message';
import Svg, { Path, Rect } from 'react-native-svg';
import AppImage from '@/components/AppImage';
import { UserIdentityBadges, identityOf, type BadgeUser } from '@/components/badge/UserBadge';
import type { WqUser } from '@/store/user';
import { formatLcNo } from '@/utils/lcNo';
import { scaleSizeH, scaleSizeW, setSpText } from '@/utils/screenUtils';

interface Props {
  user?: WqUser;
  displayName?: string;
  /** 昵称后身份标识（V标+企业Logo） */
  badgeUser?: BadgeUser;
  /** 昵称行点击（打开「认证账号」弹窗）；无身份标识时不可点 */
  onNamePress?: () => void;
}

/** 「我的」和他人主页共用资料区（新版头部）：
 * 昵称+V标+Logo 触发区 / 「账号：LCxxx · IP·城市」行 / 签名。
 * 旧版「已实名」灰标签与蓝字企业名行已按标识规范移除（企业名收进认证弹窗）。 */
export default function ProfileIdentity({ user, displayName, badgeUser, onNamePress }: Props) {
  const account = formatLcNo(user?.lcNo);
  const region = user?.city || user?.province || '';
  const canTrigger = identityOf(badgeUser) !== 'none' && !!onNamePress;
  return (
    <View style={styles.container}>
      <View style={styles.row}>
        <AppImage source={user?.avatar ? { uri: user.avatar } : require('@/assets/link/mock-avatar.png')} style={styles.avatar} contentFit="cover" />
        <View style={styles.info}>
          <TouchableOpacity
            style={styles.nameRow}
            activeOpacity={canTrigger ? 0.7 : 1}
            disabled={!canTrigger}
            onPress={onNamePress}
            accessibilityRole="button"
            accessibilityLabel="查看认证信息"
          >
            <Text style={styles.nickname} numberOfLines={1}>{displayName ?? (user?.username || user?.nickname || '')}</Text>
            <UserIdentityBadges user={badgeUser} size={16} gapV={3} gapLogo={4} />
          </TouchableOpacity>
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
              <Text style={styles.account} numberOfLines={1}>
                账号：{account}{region ? ` · IP·${region}` : ''}
              </Text>
              <Svg width={scaleSizeW(12)} height={scaleSizeW(12)} viewBox="0 0 12 12" fill="none">
                <Rect x={4} y={1} width={7} height={7} rx={1} stroke="rgba(255,255,255,0.5)" />
                <Path d="M8 9v1a1 1 0 0 1-1 1H2a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h1" stroke="rgba(255,255,255,0.5)" />
              </Svg>
            </TouchableOpacity>
          )}
        </View>
      </View>
      {!!user?.des && <Text style={styles.signature}>{user.des}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { paddingHorizontal: scaleSizeW(16) },
  row: { flexDirection: 'row', alignItems: 'center', gap: scaleSizeW(10) },
  avatar: { width: scaleSizeW(80), height: scaleSizeW(80), borderRadius: scaleSizeW(40), borderWidth: 2, borderColor: '#FFFFFF', backgroundColor: '#EAEAEA' },
  info: { flex: 1, gap: scaleSizeH(9) },
  nameRow: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', maxWidth: '100%' },
  nickname: { flexShrink: 1, fontSize: setSpText(20), lineHeight: setSpText(24), fontWeight: '500', color: '#FFFFFF' },
  accountRow: { flexDirection: 'row', alignItems: 'center', gap: scaleSizeW(4), alignSelf: 'flex-start' },
  account: { flexShrink: 1, fontSize: setSpText(12), color: 'rgba(255,255,255,0.5)' },
  signature: { fontSize: setSpText(14), lineHeight: setSpText(24), color: '#FFFFFF', marginTop: scaleSizeH(12) },
});
