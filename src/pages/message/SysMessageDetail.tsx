import React, { useCallback, useEffect, useState } from 'react';
import dayjs from 'dayjs';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import SafeView from '@/components/SafeView';
import { openSwitchAccount } from '@/components/SwitchAccountSheet';
import { API } from '@/api';
import { useUserStore } from '@/store/user';
import { scaleSizeH, scaleSizeW, setSpText } from '@/utils/screenUtils';
import type { RootStackParamList } from '@/route/map';
import { DIVIDER, PRIMARY, TEXT_DESC, TEXT_MAIN, TEXT_SUB, parseMsgTime, sysSenderOf } from './common';

/**
 * 系统消息详情（figma 31 卡片「查看详情」；设计稿无此页，按纯文本详情实现）
 * 进入即标记已读；带 businessType/businessId 的消息显示「查看相关业务」跳转按钮。
 */
export default function SysMessageDetail() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<RootStackParamList, 'sysMessageDetail'>>();
  const msgId = route.params?.id;
  const [msg, setMsg] = useState<API.message.SysMessage | null>(route.params?.item ?? null);
  const currentAccount = useUserStore(s => s.currentAccount);

  useEffect(() => {
    if (msgId == null) return;
    // 标记已读（静默）
    API.message.sysReadOne({ id: msgId }).catch(() => {});
    // 拉取详情（列表项已带全量字段时失败也无碍）
    API.message
      .sysOne({ id: msgId })
      .then(res => {
        if (res.data) setMsg(res.data);
      })
      .catch(() => {});
  }, [msgId]);

  /** 业务跳转：businessType 映射（未知类型不显示按钮） */
  const bizTarget = useCallback((): { label: string; onPress: () => void } | null => {
    const msgCode = String(msg?.msgCode ?? '').trim();
    // 对齐后端 sendCompanyCheckMsg：按消息编码识别，不依赖通知正文或本地切号列表缓存。
    // 个人号打开弹层时会刷新 /auth/switchList，获取认证通过后新创建的超管运营号。
    if (msgCode === 'COMPANY_CHECK_PASS') {
      return currentAccount === 'personal' ? { label: '切换账号', onPress: openSwitchAccount } : null;
    }
    if (msgCode === 'COMPANY_CHECK_REJECT') {
      return { label: '重新提交认证', onPress: () => navigation.navigate('companyCert') };
    }
    // 企业解散相关消息（即将解散/已解散）：企业主页已不可用，不提供「查看相关企业」入口
    if (msgCode === 'COMPANY_DISSOLVE_COOLING' || msgCode === 'COMPANY_DISSOLVE_DONE') return null;
    if (!msg?.businessId || !msg.businessType) return null;
    // 企业员工审核（加入企业/职位变更/审批结果）：相关企业就是用户自己的企业，没必要再跳企业主页
    if (msgCode === 'MSG_CODE_COMPANY_USER_CHECK') return null;
    const type = String(msg.businessType).toUpperCase();
    const id = msg.businessId;
    if (type.includes('BBS')) {
      // 企业内审已下线（PRD V3.0）：BBS_CHECK_* 消息不再产生，统一按普通详情跳转
      return { label: '查看相关动态', onPress: () => navigation.navigate('bbsDetail', { id: String(id) }) };
    }
    if (type.includes('COMPANY')) {
      // 企业纠错消息：businessId 是采集企业 id（bs_company_info_collect）→ 未录入企业页
      // （与搜索企业列表同口径：未录入来源跳 unjoinedCompanyInfo）
      if (type === 'COMPANY_ERROR') {
        return { label: '查看相关企业', onPress: () => navigation.navigate('unjoinedCompanyInfo', { id, source: 'collect' }) };
      }
      return { label: '查看相关企业', onPress: () => navigation.navigate('companyPage', { id }) };
    }
    if (type.includes('CARD')) {
      return { label: '查看相关名片', onPress: () => navigation.navigate('cardDetail', { id }) };
    }
    return null;
  }, [msg, navigation, currentAccount]);

  const target = bizTarget();
  const messageDate = parseMsgTime(msg?.createTime || msg?.sendTime);
  const messageTime = messageDate ? dayjs(messageDate).format('YYYY/MM/DD HH:mm:ss') : '';

  return (
    <SafeView backgroundColor="#FFFFFF">
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {msg ? (
          <>
            <Text style={styles.title}>{msg.msgTitle || '系统消息'}</Text>
            <Text style={styles.meta}>
              {sysSenderOf(msg).label}
              {messageTime ? ` · ${messageTime}` : ''}
            </Text>
            <View style={styles.divider} />
            <Text style={styles.body}>{msg.msgContent || ''}</Text>
            {target ? (
              <TouchableOpacity activeOpacity={0.85} style={styles.bizBtn} onPress={target.onPress}>
                <Text style={styles.bizBtnText}>{target.label}</Text>
              </TouchableOpacity>
            ) : null}
          </>
        ) : (
          <ActivityIndicator style={styles.loading} color={PRIMARY} />
        )}
      </ScrollView>
    </SafeView>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: scaleSizeW(20),
    paddingTop: scaleSizeH(20),
    paddingBottom: scaleSizeH(40),
    flexGrow: 1,
  },
  loading: {
    marginTop: scaleSizeH(80),
  },
  title: {
    fontSize: setSpText(17),
    fontWeight: '600',
    lineHeight: setSpText(24),
    color: TEXT_MAIN,
  },
  meta: {
    marginTop: scaleSizeH(8),
    fontSize: setSpText(12),
    color: TEXT_SUB,
  },
  divider: {
    height: 1,
    backgroundColor: DIVIDER,
    marginVertical: scaleSizeH(16),
  },
  body: {
    fontSize: setSpText(14),
    lineHeight: setSpText(24),
    color: TEXT_DESC,
  },
  bizBtn: {
    marginTop: scaleSizeH(28),
    height: scaleSizeH(44),
    borderRadius: scaleSizeW(22),
    backgroundColor: PRIMARY,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bizBtnText: {
    fontSize: setSpText(15),
    fontWeight: '500',
    color: '#FFFFFF',
  },
});
