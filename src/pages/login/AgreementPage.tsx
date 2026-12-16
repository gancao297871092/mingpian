import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Toast from 'react-native-toast-message';
import { API } from '@/api';
import AppWebView from '@/components/capabilities/WebView';
import type { RootStackParamList } from '@/route/map';
import { storageUtils } from '@/utils/storage';
import { appDocument, bundledHtml, documentPage, type DocumentType } from './agreements/content';
import { PersonalInfoList, ThirdPartyList } from './agreements/DisclosureList';

type Props = NativeStackScreenProps<RootStackParamList, 'agreement'>;

function AgreementContent({ type }: { type: DocumentType }) {
  const [html, setHtml] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    if (type === 'communityGuidelines') {
      setHtml(bundledHtml(type));
      return;
    }
    let active = true;
    // 两份清单需登录访问，不跨账号持久化接口返回值。
    const key = type === 'personalInfoCollect' || type === 'thirdInfoShare' ? null : `agreement:${type}`;
    const cached = key ? appDocument(storageUtils.getObject(key)) : null;
    const fallback = cached?.html ?? bundledHtml(type);
    API.common.richText(type).then(({ data }) => {
      if (!active) return;
      const published = appDocument(data);
      if (published && published.version >= (cached?.version ?? 0)) {
        if (key) storageUtils.setObject(key, { comment: data.comment, htmls: published.html });
        setHtml(published.html);
      } else {
        setHtml(fallback);
      }
    }).catch(() => {
      if (active) setHtml(fallback);
    });
    return () => { active = false; };
  }, [type]);

  if (html === undefined) return <ActivityIndicator style={styles.flex} color="#2962D4" />;
  if (html === null) return type === 'personalInfoCollect' ? <PersonalInfoList /> : <ThirdPartyList />;
  return (
    <AppWebView
      html={documentPage(html)}
      javaScriptEnabled={false}
      // 必须传数组：传字符串在新架构 Android 上会触发 RNCWebViewProps 原生断言崩溃
      dataDetectorTypes={['none']}
      originWhitelist={['*']}
      onShouldStartLoadWithRequest={({ url }) => {
        if (url === 'about:blank' || url.startsWith('data:text/html')) return true;
        if (/^https:\/\//i.test(url)) {
          Linking.openURL(url).catch(() => Toast.show({ type: 'error', text1: '无法打开链接' }));
        }
        return false;
      }}
    />
  );
}

export default function AgreementPage({ route, navigation }: Props) {
  const { bottom } = useSafeAreaInsets();
  const { type } = route.params;
  return (
    <View style={[styles.container, { paddingBottom: bottom }]}>
      <AgreementContent key={type} type={type} />
      {type === 'cancelNotice' && (
        <TouchableOpacity accessibilityRole="button" style={styles.back} onPress={navigation.goBack}>
          <Text style={styles.backText}>已阅读，返回</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { flex: 1, backgroundColor: '#F6F7FB' },
  back: { margin: 12, padding: 13, alignItems: 'center', backgroundColor: '#FFFFFF', borderRadius: 12 },
  backText: { color: '#2962D4', fontSize: 16, fontWeight: '500' },
});
