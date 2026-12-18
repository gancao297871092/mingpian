import React from 'react';
import { Image, Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import Toast from 'react-native-toast-message';
import SafeView from '@/components/SafeView';
import { scaleSizeH, scaleSizeW, setSpText } from '@/utils/screenUtils';
import { getAppVersionInfo } from '@/utils/version';
import { checkAppUpdate } from '@/utils/appUpdate';
import { SettingCard, SettingDivider, SettingRow } from './components';
import type { RootStackParamList } from '@/route/map';

function openFilingSite() {
  return Linking.openURL('https://beian.miit.gov.cn/').catch(() => {
    Toast.show({ type: 'error', text1: '无法打开工信部备案查询网站' });
  });
}

/** 83.关于我们 */
export default function AboutUs() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { nativeVersion, nativeBuild, jsVersion } = getAppVersionInfo();

  return (
    <SafeView backgroundColor="#F6F7FB">
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        <View style={styles.brand}>
          <Image source={require('@/assets/my/settings/app-logo.png')} style={styles.logo} />
          <Text style={styles.appName}>万企佳连</Text>
          {/* 原生版本号（项目版本号）：V1.0.1（2）；JS 版本为 package.json 版本，热更排查用 */}
          <Text style={styles.version}>
            {`V${nativeVersion}${nativeBuild ? `（${nativeBuild}）` : ''}`}
          </Text>
          <Text style={styles.jsVersion}>JS 版本 {jsVersion}</Text>
          <Text style={styles.record} accessibilityRole="link" onPress={openFilingSite}>
            {'渝ICP备2020013167号-6A >'}
          </Text>
        </View>

        <SettingCard>
          <SettingRow label="版本更新" onPress={() => checkAppUpdate(true)} />
        </SettingCard>
        <View style={styles.gap} />
        <SettingCard>
          <SettingRow label="用户协议" onPress={() => navigation.navigate('agreement', { type: 'userSure' })} />
          <SettingDivider />
          <SettingRow label="隐私政策" onPress={() => navigation.navigate('agreement', { type: 'privates' })} />
          <SettingDivider />
          <SettingRow label="实名认证服务协议" onPress={() => navigation.navigate('agreement', { type: 'cardSure' })} />
          <SettingDivider />
          <SettingRow label="企业认证服务协议" onPress={() => navigation.navigate('agreement', { type: 'cpSure' })} />
          <SettingDivider />
          <SettingRow label="社区规范" onPress={() => navigation.navigate('agreement', { type: 'communityGuidelines' })} />
          <SettingDivider />
          <SettingRow label="联系我们" onPress={() => navigation.navigate('helpCenter')} />
        </SettingCard>
      </ScrollView>
    </SafeView>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingBottom: scaleSizeH(40),
  },
  brand: {
    alignItems: 'center',
    marginTop: scaleSizeH(20),
    marginBottom: scaleSizeH(30),
    gap: scaleSizeH(5),
  },
  logo: {
    width: scaleSizeW(78),
    height: scaleSizeW(78),
    borderRadius: scaleSizeW(20),
    marginBottom: scaleSizeH(15),
  },
  appName: {
    fontSize: setSpText(17),
    color: '#000000',
  },
  version: {
    fontSize: setSpText(14),
    color: '#6C6C6C',
  },
  jsVersion: {
    fontSize: setSpText(12),
    color: '#999999',
  },
  record: {
    fontSize: setSpText(14),
    color: '#6C6C6C',
  },
  gap: {
    height: scaleSizeH(20),
  },
});
