import React, { forwardRef, useCallback, useImperativeHandle, useRef } from 'react';
import { Clipboard, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import type { BottomSheetModal } from '@gorhom/bottom-sheet';
import { shareWebpage } from 'native-wechat';
import Toast from 'react-native-toast-message';
import AppBottomSheet from '@/components/AppBottomSheet';
import { initWechat, isWechatAvailable } from '@/utils/wechat';
import { markSelfCopiedLink } from '@/utils/clipboardLink';
import { scaleSizeH, scaleSizeW, setSpText } from '@/utils/screenUtils';
import { LinkIcon, MomentsIcon, WechatIcon } from '@/pages/square/bbsDetail/sheetIcons';

/** 微信分享卡片缩略图：CDN 不转发 x-oss-process，换 OSS 源站裁剪才生效（>32KB 微信会丢弃） */
const OSS_ORIGIN = 'https://sdfaaf.oss-cn-hangzhou.aliyuncs.com';
const toOssOrigin = (u: string) => u.replace(/^https:\/\/static\.cqwqjl\.com/, OSS_ORIGIN);
const toShareThumb = (u?: string) =>
  u ? `${toOssOrigin(u.split('?x-oss-process=')[0])}?x-oss-process=image/resize,w_96/format,jpg/quality,q_70` : undefined;

const WX_SCENE_SESSION = 0;
const WX_SCENE_TIMELINE = 1;

export interface ShareSheetHandle {
  present: () => void;
  dismiss: () => void;
}

export interface ShareSheetProps {
  /** 分享落地页（H5）链接 */
  url: string;
  title: string;
  description?: string;
  /** 微信卡片缩略图（头像 / 企业 Logo 等） */
  coverUrl?: string;
}

/** 通用分享弹层：分享到微信、朋友圈、复制链接（对齐动态详情分享交互） */
const ShareSheet = forwardRef<ShareSheetHandle, ShareSheetProps>(function ShareSheetInner(
  { url, title, description, coverUrl },
  ref,
) {
  const sheetRef = useRef<BottomSheetModal>(null);
  const busyRef = useRef(false);

  useImperativeHandle(
    ref,
    () => ({
      present: () => sheetRef.current?.present(),
      dismiss: () => sheetRef.current?.dismiss(),
    }),
    [],
  );

  const shareToWechat = useCallback(
    async (scene: number) => {
      if (busyRef.current) return;
      busyRef.current = true;
      try {
        initWechat();
        if (!(await isWechatAvailable())) {
          Toast.show({ type: 'info', text1: '微信不可用' });
          return;
        }
        sheetRef.current?.dismiss();
        const base = {
          title,
          description: description || title,
          scene,
          webpageUrl: url,
        };
        const cover = toShareThumb(coverUrl);
        try {
          await shareWebpage(cover ? { ...base, coverUrl: cover } : base);
        } catch {
          // 封面下载失败等场景：退化为无封面再试一次，保证分享可用
          await shareWebpage(base);
        }
        Toast.show({ type: 'success', text1: '已分享' });
      } catch (error) {
        console.warn('[wechatShare] share webpage failed:', error);
        Toast.show({ type: 'error', text1: '分享失败，请稍后重试' });
      } finally {
        busyRef.current = false;
      }
    },
    [url, title, description, coverUrl],
  );

  const copyLink = useCallback(() => {
    sheetRef.current?.dismiss();
    Clipboard.setString(url);
    // 规则6：登记自己复制的链接，回到前台剪贴板识别不弹提示
    markSelfCopiedLink(url);
    Toast.show({ type: 'success', text1: '链接已复制' });
  }, [url]);

  return (
    <AppBottomSheet ref={sheetRef}>
      <View style={styles.row}>
        <TouchableOpacity
          activeOpacity={0.7}
          style={styles.item}
          onPress={() => shareToWechat(WX_SCENE_SESSION)}
        >
          <View style={[styles.circle, styles.circleGreen]}>
            <WechatIcon />
          </View>
          <Text style={styles.label}>分享到微信</Text>
        </TouchableOpacity>
        <TouchableOpacity
          activeOpacity={0.7}
          style={styles.item}
          onPress={() => shareToWechat(WX_SCENE_TIMELINE)}
        >
          <View style={styles.circle}>
            <MomentsIcon />
          </View>
          <Text style={styles.label}>朋友圈</Text>
        </TouchableOpacity>
        <TouchableOpacity activeOpacity={0.7} style={styles.item} onPress={copyLink}>
          <View style={styles.circle}>
            <LinkIcon />
          </View>
          <Text style={styles.label}>复制链接</Text>
        </TouchableOpacity>
      </View>
    </AppBottomSheet>
  );
});

export default ShareSheet;

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginTop: scaleSizeH(4),
    marginBottom: scaleSizeH(16),
  },
  item: {
    alignItems: 'center',
  },
  circle: {
    width: scaleSizeW(50),
    height: scaleSizeW(50),
    borderRadius: scaleSizeW(25),
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  circleGreen: {
    backgroundColor: '#3FCF77',
  },
  label: {
    fontSize: setSpText(12),
    fontWeight: '400',
    color: '#6C6C6C',
    lineHeight: scaleSizeH(14),
    marginTop: scaleSizeH(10),
  },
});
