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
import { PROFILE_HEAD } from './profileStyles';

interface Props {
  user?: WqUser;
  displayName?: string;
  /** 昵称后身份标识（V标+企业Logo） */
  badgeUser?: BadgeUser;
  /** 昵称行点击（打开「认证账号」弹窗）；无身份标识时不可点 */
  onNamePress?: () => void;
  /** 头像行右侧插槽（「我的」传「编辑主页」黑按钮；他人主页不传） */
  rightSlot?: React.ReactNode;
}

/** 「我的」和他人主页共用资料区（Figma 分组12 新版：4439:8468 / 4476:10283）：
 * 头像 90×90 白边 4px 上跨渐变 31px（负 margin 实现）；下方白区依次
 * 昵称(20 Semibold #000)+V标+Logo 触发区 / 「账号：LCxxx ⧉ | IP: 城市」行 / 签名。
 * 旧版「已实名」灰标签与蓝字企业名行已按标识规范移除（企业名收进认证弹窗）。 */
export default function ProfileIdentity({ user, displayName, badgeUser, onNamePress, rightSlot }: Props) {
  const account = formatLcNo(user?.lcNo);
  const region = user?.city || user?.province || '';
  const canTrigger = identityOf(badgeUser) !== 'none' && !!onNamePress;
  return (
    <View style={styles.container}>
      {/* 头像行：负 margin 上跨渐变（头像底与右槽按钮底对齐） */}
      <View style={styles.avatarRow}>
        <AppImage
          source={user?.avatar ? { uri: user.avatar } : require('@/assets/link/mock-avatar.png')}
          style={styles.avatar}
          contentFit="cover"
        />
        {rightSlot}
      </View>
      <TouchableOpacity
        style={styles.nameRow}
        activeOpacity={canTrigger ? 0.7 : 1}
        disabled={!canTrigger}
        onPress={onNamePress}
        accessibilityRole="button"
        accessibilityLabel="查看认证信息"
      >
        <Text style={styles.nickname} numberOfLines={1}>{displayName ?? (user?.username || user?.nickname || '')}</Text>
        {/* 主页头部徽标规格（figma 4439:8639）：20×20、昵称→V 4、V→Logo 5 */}
        <UserIdentityBadges user={badgeUser} size={20} gapV={4} gapLogo={5} />
      </TouchableOpacity>
      {(!!account || !!region) && (
        <View style={styles.accountRow}>
          {!!account && (
            <TouchableOpacity
              style={styles.accountChip}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={`复制万企号 ${account}`}
              onPress={() => {
                Clipboard.setString(account);
                Toast.show({ type: 'success', text1: `已复制万企号 ${account}` });
              }}
            >
              <Text style={styles.account} numberOfLines={1}>账号：{account}</Text>
              <Svg width={scaleSizeW(12)} height={scaleSizeW(12)} viewBox="0 0 12 12" fill="none">
                <Rect x={4} y={1} width={7} height={7} rx={1} stroke="#6C6C6C" />
                <Path d="M8 9v1a1 1 0 0 1-1 1H2a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h1" stroke="#6C6C6C" />
              </Svg>
            </TouchableOpacity>
          )}
          {!!region && (
            <View style={styles.accountChip}>
              <Text style={styles.account} numberOfLines={1}>IP: {region}</Text>
            </View>
          )}
        </View>
      )}
      {!!user?.des && <Text style={styles.signature}>{user.des}</Text>}
    </View>
  );
}

const AVATAR = scaleSizeW(PROFILE_HEAD.avatarSize);
const styles = StyleSheet.create({
  container: { paddingHorizontal: scaleSizeW(16) },
  avatarRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    marginTop: -scaleSizeH(PROFILE_HEAD.avatarOverlap),
    // 行高由头像（90）自然撑开：行底 = 白区顶 +59（= 头像底，figma 189），
    // 右槽按钮 flex-end 底与头像底对齐；此前写死 59 高会把整体抬高 31px。
  },
  avatar: {
    width: AVATAR,
    height: AVATAR,
    borderRadius: AVATAR / 2,
    borderWidth: PROFILE_HEAD.avatarBorder,
    borderColor: '#FFFFFF',
    backgroundColor: '#EAEAEA',
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    maxWidth: '100%',
    marginTop: scaleSizeH(20),
  },
  nickname: { flexShrink: 1, fontSize: setSpText(20), lineHeight: setSpText(24), fontWeight: '600', color: '#000000' },
  accountRow: { flexDirection: 'row', alignItems: 'center', gap: scaleSizeW(5), marginTop: scaleSizeH(10) },
  /** 账号/IP 灰底胶囊（figma 4476:10279）：高 20、圆角 5、横向 padding 5，文字→复制图标 gap 3 */
  accountChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(3),
    height: scaleSizeH(20),
    paddingHorizontal: scaleSizeW(5),
    borderRadius: scaleSizeW(5),
    backgroundColor: '#F6F7FB',
    flexShrink: 1,
  },
  account: { flexShrink: 1, fontSize: setSpText(12), lineHeight: setSpText(20), color: '#6C6C6C' },
  signature: { fontSize: setSpText(14), lineHeight: setSpText(24), color: '#6C6C6C', marginTop: scaleSizeH(20) },
});
