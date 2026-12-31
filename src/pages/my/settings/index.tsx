import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { AppAlert } from '@/components/AppAlert';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Image as ExpoImage } from 'expo-image';
import Toast from 'react-native-toast-message';
import SafeView from '@/components/SafeView';
import { unbindPush } from '@/utils/push';
import { clearSquareFeedCache } from '@/utils/squareFeedCache';
import { openSwitchAccount } from '@/components/SwitchAccountSheet';
import { selectIsOperator, useUserStore } from '@/store/user';
import { scaleSizeH, scaleSizeW, setSpText } from '@/utils/screenUtils';
import {
  SettingAboutIcon,
  SettingAccountIcon,
  SettingArrowIcon,
  SettingClearIcon,
  SettingGeneralIcon,
  SettingHelpIcon,
  SettingLogoutIcon,
  SettingPrivacyIcon,
  SettingSwitchIcon,
} from './settingsIcons';
import type { RootStackParamList } from '@/route/map';

interface RowItem {
  label: string;
  icon: React.ReactNode;
  onPress: () => void;
}

function Section({ title, rows }: { title?: string; rows: RowItem[] }) {
  return (
    <View style={styles.section}>
      {!!title && <Text style={styles.sectionTitle}>{title}</Text>}
      <View style={styles.card}>
        {rows.map((row, i) => (
          <React.Fragment key={row.label}>
            {i > 0 && <View style={styles.divider} />}
            <TouchableOpacity activeOpacity={0.7} style={styles.row} onPress={row.onPress}>
              {row.icon}
              <Text style={styles.rowLabel}>{row.label}</Text>
              <View style={styles.rowArrow}>
                <SettingArrowIcon />
              </View>
            </TouchableOpacity>
          </React.Fragment>
        ))}
      </View>
    </View>
  );
}

export default function Settings() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const logout = useUserStore(s => s.logout);
  const isOperator = useUserStore(selectIsOperator);
  const switchList = useUserStore(s => s.switchList);
  /** 切号入口可见：运营号身份（切回个人号）或个人号有可切换运营号（与「我的」页昵称旁入口同规则） */
  const canSwitchAccount = isOperator || switchList.length > 0;

  const onClearCache = () => {
    AppAlert.alert('清理缓存', '确定要清理本地缓存吗？', [
      { text: '取消', style: 'cancel' },
      {
        text: '确定',
        onPress: async () => {
          clearSquareFeedCache();
          await Promise.all([
            ExpoImage.clearMemoryCache().catch(() => false),
            ExpoImage.clearDiskCache().catch(() => false),
          ]);
          Toast.show({ type: 'success', text1: '缓存已清理' });
        },
      },
    ]);
  };

  // 切换账号 = 底部弹窗选号（企业运营号体系 V3.0），不再是「登出回登录页」
  const onSwitchAccount = () => {
    openSwitchAccount();
  };

  const onLogout = () => {
    AppAlert.alert('退出登录', '确定要退出当前账号吗？', [
      { text: '取消', style: 'cancel' },
      {
        text: '退出登录',
        style: 'destructive',
        onPress: () => {
          // 退出登录解绑推送（后端清掉设备行 userId，registrationId 保留；重新登录自动恢复绑定）
          unbindPush();
          logout();
          // 退出后回广场首页（游客可浏览）；嵌套 state 锁定 home tab，不受默认首页设置影响
          navigation.reset({
            index: 0,
            routes: [{ name: 'MainTabs', state: { index: 0, routes: [{ name: 'home' }] } }],
          });
        },
      },
    ]);
  };

  return (
    <SafeView backgroundColor="#F6F7FB">
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        <Section
          title="账号"
          rows={[
            // PRD V3.0：运营号无手机/微信/实名，隐藏「账号与安全」
            ...(!isOperator
              ? [{ label: '账号与安全', icon: <SettingAccountIcon />, onPress: () => navigation.navigate('accountSecurity') }]
              : []),
            { label: '隐私与权限', icon: <SettingPrivacyIcon />, onPress: () => navigation.navigate('privacySettings') },
          ]}
        />
        <Section
          title="通用"
          rows={[
            { label: '通用设置', icon: <SettingGeneralIcon />, onPress: () => navigation.navigate('generalSettings') },
            { label: '清理缓存', icon: <SettingClearIcon />, onPress: onClearCache },
          ]}
        />
        <Section
          title="关于"
          rows={[
            { label: '帮助与客服', icon: <SettingHelpIcon />, onPress: () => navigation.navigate('helpCenter') },
            { label: '关于万企佳连', icon: <SettingAboutIcon />, onPress: () => navigation.navigate('aboutUs') },
          ]}
        />
        <Section
          rows={[
            ...(canSwitchAccount
              ? [{ label: '切换账号', icon: <SettingSwitchIcon />, onPress: onSwitchAccount }]
              : []),
            { label: '退出登录', icon: <SettingLogoutIcon />, onPress: onLogout },
          ]}
        />
        <View style={styles.footerLinks}>
          <View style={styles.footerRow}>
            <Text accessibilityRole="link" style={styles.footerLink} onPress={() => navigation.navigate('agreement', { type: 'personalInfoCollect' })}>《个人信息收集清单》</Text>
            <Text accessibilityRole="link" style={styles.footerLink} onPress={() => navigation.navigate('agreement', { type: 'thirdInfoShare' })}>《第三方信息共享清单》</Text>
          </View>
          <View style={styles.footerRow}>
            <Text accessibilityRole="link" style={styles.footerLink} onPress={() => navigation.navigate('agreement', { type: 'userSure' })}>《万企佳连用户服务协议》</Text>
            <Text accessibilityRole="link" style={styles.footerLink} onPress={() => navigation.navigate('agreement', { type: 'privates' })}>《万企佳连隐私政策》</Text>
          </View>
        </View>
      </ScrollView>
    </SafeView>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingBottom: scaleSizeH(40),
  },
  section: {
    marginTop: scaleSizeH(20),
    paddingHorizontal: scaleSizeW(16),
  },
  sectionTitle: {
    fontSize: setSpText(12),
    color: '#6C6C6C',
    lineHeight: scaleSizeH(14),
    marginBottom: scaleSizeH(10),
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: scaleSizeW(10),
    overflow: 'hidden',
  },
  row: {
    height: scaleSizeH(56),
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(10),
    paddingHorizontal: scaleSizeW(16),
  },
  rowLabel: {
    fontSize: setSpText(14),
    color: '#000000',
    lineHeight: scaleSizeH(14),
  },
  rowArrow: {
    marginLeft: 'auto',
  },
  divider: {
    height: 1,
    backgroundColor: '#EDECEC',
    marginLeft: scaleSizeW(46),
  },
  footerLinks: {
    marginTop: scaleSizeH(30),
    alignItems: 'center',
  },
  footerRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
  },
  footerLink: {
    fontSize: setSpText(12),
    lineHeight: scaleSizeH(26),
    color: '#2962D4',
  },
});
