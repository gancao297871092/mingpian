import React, { useState } from 'react';
import { Linking, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import Toast from 'react-native-toast-message';
import { SettingArrowIcon } from '@/pages/my/settings/settingsIcons';
import type { RootStackParamList } from '@/route/map';
import { selectIsOperator, useUserStore } from '@/store/user';
import { listDrafts, selectDraftOwnerId } from '@/utils/draftStore';
import { getAppVersionInfo } from '@/utils/version';
import { personalInfo } from './personalInfo';
import { thirdParties } from './thirdParties';

function Group({ title, subtitle, initial, children }: {
  title: string;
  subtitle?: string;
  initial: boolean;
  children: React.ReactNode;
}) {
  const [expanded, toggle] = useState(initial);
  return (
    <View style={styles.group}>
      <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded }} accessibilityLabel={title}
        onPress={() => toggle(v => !v)} style={styles.header} activeOpacity={0.7}>
        <View style={styles.flex}>
          <Text style={styles.title}>{title}</Text>
          {subtitle && <Text style={styles.subtitle}>{subtitle}</Text>}
        </View>
        <View style={expanded ? styles.up : styles.down}><SettingArrowIcon size={16} /></View>
      </TouchableOpacity>
      {expanded && children}
    </View>
  );
}

function Field({ label, value, onPress }: { label: string; value: string; onPress?: () => void }) {
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <Text style={[styles.value, onPress && styles.link]} accessibilityRole={onPress ? 'link' : undefined} onPress={onPress}>{value}</Text>
    </View>
  );
}

export function PersonalInfoList() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const info = useUserStore(s => s.token ? s.userInfo : null);
  const operator = useUserStore(selectIsOperator);
  const ownerId = useUserStore(selectDraftOwnerId);
  const groups = personalInfo(info, operator, ownerId ? listDrafts(ownerId).length : null, getAppVersionInfo().nativeVersion);
  return (
    <ScrollView contentContainerStyle={styles.content}>
      {groups.map(({ title, items }, index) => (
        <Group title={title} key={title} initial={index === 0}>
          {items.map(({ name, purpose, scene, value, detail }) => (
            <View key={name} style={styles.item}>
              <Text style={styles.name}>{name}</Text>
              <Field label="使用目的" value={purpose} />
              <Field label="使用场景" value={scene} />
              {!!value && <Field label="信息内容" value={value} />}
              {info && detail && <Field label="查看信息" value="查看详情" onPress={() => navigation.navigate(detail)} />}
            </View>
          ))}
        </Group>
      ))}
    </ScrollView>
  );
}

export function ThirdPartyList() {
  return (
    <ScrollView contentContainerStyle={styles.content}>
      {thirdParties.map(({ name, company, pkg, data, purpose, method, frequency, policy, url, websiteOnly }, index) => (
        <Group title={name} subtitle={company} key={name} initial={index === 0}>
          <View style={styles.item}>
            <Field label="第三方公司名称" value={company} />
            <Field label="服务名称" value={name} />
            {!!pkg && <Field label="Android SDK 包名" value={pkg} />}
            <Field label="涉及个人信息" value={data} />
            <Field label="使用目的" value={purpose} />
            <Field label="使用方式与场景" value={method} />
            <Field label="收集频率" value={frequency} />
            <Field label={websiteOnly ? '服务商官网' : '个人信息处理规则'} value={policy} onPress={() => {
              Linking.openURL(url).catch(() => Toast.show({ type: 'error', text1: '无法打开第三方政策链接' }));
            }} />
          </View>
        </Group>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 14, paddingTop: 6, gap: 12 },
  group: { backgroundColor: '#FFFFFF', borderRadius: 14, paddingHorizontal: 15 },
  header: { flexDirection: 'row', alignItems: 'center', paddingVertical: 16, gap: 10 },
  flex: { flex: 1 },
  up: { transform: [{ rotate: '-90deg' }] },
  down: { transform: [{ rotate: '90deg' }] },
  title: { fontSize: 15, fontWeight: '600', color: '#1F2937', lineHeight: 21 },
  subtitle: { marginTop: 4, color: '#737E90', fontSize: 12, lineHeight: 18 },
  item: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#E6EAF0', paddingVertical: 14, gap: 9 },
  name: { fontSize: 14, fontWeight: '600', color: '#243041' },
  row: { flexDirection: 'row', gap: 10 },
  label: { width: '30%', fontSize: 13, lineHeight: 21, color: '#737E90' },
  value: { flex: 1, fontSize: 13, lineHeight: 21, color: '#374151' },
  link: { color: '#2962D4' },
});
