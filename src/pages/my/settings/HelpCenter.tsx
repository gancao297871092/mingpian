import React from 'react';
import { Linking, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Clipboard from '@react-native-clipboard/clipboard';
import Toast from 'react-native-toast-message';
import SafeView from '@/components/SafeView';
import { scaleSizeH, scaleSizeW, setSpText } from '@/utils/screenUtils';
import { BLUE, SectionTitle, SettingCard, SettingDivider } from './components';
import { MailIcon, PhoneIcon } from './subIcons';

const SERVICE_PHONE = '023-68163883';
const SERVICE_EMAIL = 'wanqijialian@163.com';

const BRANCHES = [
  { tag: '总部', address: '重庆市九龙坡区智博中心18层', phone: '023-68163883' },
  { tag: '四川/陕西区域', address: '四川省成都市成华区羊子山路88号融景城写字楼3栋', phone: '18580768454' },
  { tag: '重庆/贵州区域', address: '重庆市九龙坡区智博中心18层', phone: '18983176222' },
  { tag: '总部业务部', address: '重庆市九龙坡区智博中心18层', phone: '18996271777' },
  { tag: '云南区域', address: '云南省昆明市呈贡新区置信银河广场B座', phone: '15310829777' },
  { tag: '广西区域', address: '广西南宁良庆区盛邦珑湖2期14栋', phone: '15310829777' },
  { tag: '内蒙区域', address: '内蒙古自治区包头市青山区万郡大都城9栋一单元', phone: '15310829777' },
  { tag: '宁夏区域', address: '宁夏银川市贺兰县天鹅湖小镇·东区16号楼1单元', phone: '15310829777' },
  { tag: '华北市场 · 河北', address: '河北省石家庄市桥西区中山东路158号滨江商务大厦1层', phone: '15200038555' },
  { tag: '华北市场 · 山东', address: '山东省济南市历下区汉峪金谷1号楼', phone: '15210951656' },
  { tag: '华北市场 · 河南', address: '河南省郑州市管城回族区航海路正商国际B座15层', phone: '18538297060' },
  { tag: '华北市场 · 天津', address: '天津市红桥区湘潭路大成广场A座9层', phone: '15638521265' },
  { tag: '华中市场', address: '湖北省武汉市汉阳区汉阳大道697号王家湾中央生活区一期10栋15层', phone: '15572526886' },
  { tag: '华东市场', address: '江苏省无锡市梁溪区华仁凤凰国际大厦', phone: '18580703332' },
];

/** 82.帮助与客服 */
export default function HelpCenter() {
  const call = (phone: string) => Linking.openURL(`tel:${phone}`).catch(() => {});

  const copyEmail = () => {
    Clipboard.setString(SERVICE_EMAIL);
    Toast.show({ type: 'success', text1: '邮箱已复制' });
  };

  return (
    <SafeView backgroundColor="#F6F7FB">
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        <SettingCard>
          <View style={styles.contactRow}>
            <Text style={styles.contactLabel}>客服电话</Text>
            <Text style={styles.contactValue}>{SERVICE_PHONE}</Text>
            <TouchableOpacity activeOpacity={0.7} onPress={() => call(SERVICE_PHONE)}>
              <PhoneIcon />
            </TouchableOpacity>
          </View>
          <SettingDivider />
          <View style={styles.contactRow}>
            <Text style={styles.contactLabel}>电子邮箱</Text>
            <Text style={styles.contactValue}>{SERVICE_EMAIL}</Text>
            <TouchableOpacity activeOpacity={0.7} onPress={copyEmail}>
              <MailIcon />
            </TouchableOpacity>
          </View>
        </SettingCard>

        <SectionTitle title="服务网点" />
        {BRANCHES.map(b => (
          <View key={b.tag} style={styles.branchCard}>
            <View style={styles.branchTag}>
              <Text style={styles.branchTagText}>{b.tag}</Text>
            </View>
            <Text style={styles.branchAddress}>{b.address}</Text>
            <TouchableOpacity activeOpacity={0.7} onPress={() => call(b.phone)}>
              <Text style={styles.branchPhone}>{b.phone}</Text>
            </TouchableOpacity>
          </View>
        ))}
      </ScrollView>
    </SafeView>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingTop: scaleSizeH(20),
    paddingBottom: scaleSizeH(40),
  },
  contactRow: {
    height: scaleSizeH(51),
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: scaleSizeW(14),
    gap: scaleSizeW(10),
  },
  contactLabel: {
    fontSize: setSpText(14),
    color: '#000000',
    lineHeight: scaleSizeH(14),
  },
  contactValue: {
    marginLeft: 'auto',
    fontSize: setSpText(14),
    color: '#6C6C6C',
    lineHeight: scaleSizeH(14),
  },
  branchCard: {
    marginHorizontal: scaleSizeW(16),
    marginBottom: scaleSizeH(10),
    backgroundColor: '#FFFFFF',
    borderRadius: scaleSizeW(10),
    padding: scaleSizeW(14),
    gap: scaleSizeH(12),
  },
  branchTag: {
    alignSelf: 'flex-start',
    backgroundColor: '#F6F7FB',
    borderRadius: scaleSizeW(5),
    paddingHorizontal: scaleSizeW(10),
    paddingVertical: scaleSizeH(5),
  },
  branchTagText: {
    fontSize: setSpText(12),
    color: '#6C6C6C',
  },
  branchAddress: {
    fontSize: setSpText(14),
    color: '#000000',
    lineHeight: scaleSizeH(20),
  },
  branchPhone: {
    fontSize: setSpText(14),
    color: BLUE,
    lineHeight: scaleSizeH(14),
  },
});
