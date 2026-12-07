import React, { useRef } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import type { BottomSheetModal } from '@gorhom/bottom-sheet';
import { shareMiniProgram, shareWebpage } from 'native-wechat';
import Toast from 'react-native-toast-message';
import AppBottomSheet from '@/components/AppBottomSheet';
import { useUserStore } from '@/store/user';
import { initWechat, isWechatAvailable } from '@/utils/wechat';
import { scaleSizeW, setSpText } from '@/utils/screenUtils';
import { MomentsIcon, WechatIcon } from '@/pages/square/bbsDetail/sheetIcons';
import { ShareCircle } from './common';

/** 微信卡片缩略图：CDN（static.cqwqjl.com）不转发 x-oss-process，换 OSS 源站裁剪才生效（>32KB 微信会丢弃） */
const OSS_ORIGIN = 'https://sdfaaf.oss-cn-hangzhou.aliyuncs.com';
const toOssOrigin = (u: string) => u.replace(/^https:\/\/static\.cqwqjl\.com/, OSS_ORIGIN);
const toShareThumb = (u?: string) =>
  u ? `${toOssOrigin(u.split('?x-oss-process=')[0])}?x-oss-process=image/resize,w_96/format,jpg/quality,q_70` : undefined;

interface Props {
  cpId: number | string;
  title?: string;
  coverUrl?: string;
}

export default function WebsiteShare({ cpId, title, coverUrl }: Props) {
  const sheetRef = useRef<BottomSheetModal>(null);
  const busyRef = useRef(false);
  const userId = useUserStore(s => s.userInfo?.wqUser?.id);

  const onWechat = async () => {
    if (busyRef.current) return;
    if (!userId) {
      Toast.show({ type: 'info', text1: '请先登录后分享' });
      return;
    }
    busyRef.current = true;
    try {
      initWechat();
      if (!(await isWechatAvailable())) {
        Toast.show({ type: 'info', text1: '微信不可用' });
        return;
      }
      sheetRef.current?.dismiss();
      const request: Parameters<typeof shareMiniProgram>[0] = {
        userName: 'gh_e0ace5730087',
        path: `pages/home/companyPage/companyPage?id=${encodeURIComponent(cpId)}&userId=${encodeURIComponent(userId)}`,
        miniProgramType: 0,
        scene: 0,
        // SDK 必填：旧版微信不支持小程序时回退到品牌官网。
        webpageUrl: 'https://www.lccxin.com/',
        title: title || '企业官网',
        // 注意：native-wechat 原生端 getBoolean("withShareTicket") 缺 key 抛
        // NoSuchKeyException 直接崩溃（JS try/catch 拦不住原生异常）——必填。
        withShareTicket: false,
        description: title || '企业官网',
        coverUrl: coverUrl || '',
      };
      // 库 bug：TS 类型写 miniProgramType（大写 P），但双端原生实际读的都是小写
      // "miniprogramType"（iOS 缺 key 得 nil 默认 0=Release 恰好可用没暴露；
      // Android getInt 缺 key 直接崩）。补传小写 key 兼容。
      await shareMiniProgram({ ...request, miniprogramType: 0 } as any);
    } catch (error) {
      console.warn('[wechatShare] company mini program failed:', error);
      Toast.show({ type: 'error', text1: '分享失败，请稍后重试' });
    } finally {
      busyRef.current = false;
    }
  };

  /**
   * 分享到朋友圈：微信 OpenSDK 不支持小程序卡片分享到朋友圈（小程序侧才有单页模式），
   * 改用网页链接分享。链接命中 App universal link（/companyPage），装 App 的用户点开
   * 直接拉起企业主页；未装则落到品牌官网。
   */
  const onMoments = async () => {
    if (busyRef.current) return;
    if (!userId) {
      Toast.show({ type: 'info', text1: '请先登录后分享' });
      return;
    }
    busyRef.current = true;
    try {
      initWechat();
      if (!(await isWechatAvailable())) {
        Toast.show({ type: 'info', text1: '微信不可用' });
        return;
      }
      sheetRef.current?.dismiss();
      const webpageUrl = `https://www.lccxin.com/companyPage?id=${encodeURIComponent(cpId)}&userId=${encodeURIComponent(userId)}`;
      const base = { title: title || '企业官网', description: title || '企业官网', scene: 1, webpageUrl };
      try {
        await shareWebpage({ ...base, coverUrl: toShareThumb(coverUrl) });
        Toast.show({ type: 'success', text1: '已分享' });
      } catch {
        // 封面下载失败等场景：退化为无封面再试一次，保证分享可用
        await shareWebpage(base);
        Toast.show({ type: 'success', text1: '已分享' });
      }
    } catch (error) {
      console.warn('[wechatShare] company moments failed:', error);
      Toast.show({ type: 'error', text1: '分享失败，请稍后重试' });
    } finally {
      busyRef.current = false;
    }
  };

  return (
    <>
      <ShareCircle onPress={() => sheetRef.current?.present()} />
      <AppBottomSheet ref={sheetRef}>
        <View style={styles.row}>
          <TouchableOpacity style={styles.item} activeOpacity={0.7} onPress={onWechat}>
            <View style={[styles.circle, styles.green]}><WechatIcon /></View>
            <Text style={styles.label}>分享到微信</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.item}
            activeOpacity={0.7}
            onPress={onMoments}
          >
            <View style={styles.circle}><MomentsIcon /></View>
            <Text style={styles.label}>分享到朋友圈</Text>
          </TouchableOpacity>
        </View>
      </AppBottomSheet>
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-evenly', paddingVertical: 12 },
  item: { alignItems: 'center' },
  circle: { width: scaleSizeW(50), height: scaleSizeW(50), borderRadius: scaleSizeW(25), backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  green: { backgroundColor: '#3FCF77' },
  label: { fontSize: setSpText(12), color: '#6C6C6C', marginTop: 10 },
});
