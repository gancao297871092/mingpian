import React, { forwardRef, useCallback, useImperativeHandle, useRef } from 'react';
import { Clipboard, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import type { BottomSheetModal } from '@gorhom/bottom-sheet';
import { shareMiniProgram, shareWebpage } from 'native-wechat';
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
/** 小程序卡片封面（5:4 裁剪小图，避免原图超 128KB 被 iOS/Android 拒绝） */
const toMiniProgramThumb = (u?: string) =>
  u
    ? `${toOssOrigin(u.split('?x-oss-process=')[0])}?x-oss-process=image/resize,m_fill,w_200,h_160/format,jpg/quality,q_75`
    : undefined;

/** 小程序原始 ID（gh_xxx，对应 AppID wxba0aa357f5ce5d86，与 WebsiteShare 一致） */
export const DEFAULT_MINI_PROGRAM_USER_NAME = 'gh_e0ace5730087';

const WX_SCENE_SESSION = 0;
const WX_SCENE_TIMELINE = 1;

/** 微信 OpenSDK 用户取消（-2）/拒绝（-4）时不重试、不弹失败提示 */
const isWechatCancel = (err: unknown): boolean => {
  const raw = String((err as { message?: string })?.message ?? err ?? '');
  return /\(-2\)/.test(raw) || /\(-4\)/.test(raw) || raw.includes('cancel');
};

export interface ShareSheetHandle {
  present: () => void;
  dismiss: () => void;
}

export interface ShareSheetProps {
  /** 分享落地页链接（朋友圈 / 复制链接 / 小程序卡片兜底 webpageUrl） */
  url: string;
  title: string;
  description?: string;
  /** 微信卡片缩略图（头像 / 企业 Logo 等） */
  coverUrl?: string;
  /** 小程序页面路径（不含前导 /，如 pages/home/companyHome/companyHome?id=1）；传了之后「分享到微信」优先发小程序卡片 */
  miniProgramPath?: string;
  /** 小程序原始 ID（gh_xxx），默认万企佳连小程序 */
  miniProgramUserName?: string;
}

/** 通用分享弹层：分享到微信、朋友圈、复制链接（传 miniProgramPath 时微信好友发小程序卡片，失败自动降级网页卡片） */
const ShareSheet = forwardRef<ShareSheetHandle, ShareSheetProps>(function ShareSheetInner(
  { url, title, description, coverUrl, miniProgramPath, miniProgramUserName },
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

  /** 网页链接分享（先带缩略图，封面下载失败退化为无封面；用户取消不重试） */
  const shareWebpageWithFallback = useCallback(
    async (scene: number) => {
      const base = {
        title,
        description: description || title,
        scene,
        webpageUrl: url,
      };
      const cover = toShareThumb(coverUrl);
      try {
        await shareWebpage(cover ? { ...base, coverUrl: cover } : base);
      } catch (err) {
        if (isWechatCancel(err)) throw err;
        await shareWebpage(base);
      }
    },
    [url, title, description, coverUrl],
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
        if (scene === WX_SCENE_SESSION && miniProgramPath) {
          try {
            const mpThumb = toMiniProgramThumb(coverUrl);
            const request: Parameters<typeof shareMiniProgram>[0] = {
              userName: miniProgramUserName || DEFAULT_MINI_PROGRAM_USER_NAME,
              path: miniProgramPath,
              miniProgramType: 0,
              scene: WX_SCENE_SESSION,
              webpageUrl: url,
              title: title || '分享',
              description: description || title || '分享',
              // 原生端缺 key 会直接崩（Android getBoolean / iOS 强转），必填
              withShareTicket: false,
              coverUrl: mpThumb || '',
            };
            // native-wechat 类型写 miniProgramType，但双端原生实际读小写 "miniprogramType"
            await shareMiniProgram({ ...request, miniprogramType: 0 } as any);
          } catch (miniError) {
            if (isWechatCancel(miniError)) return;
            // 小程序卡片失败（封面下载失败 / 低版本微信等）降级为网页卡片分享给好友
            console.warn('[wechatShare] mini program share failed, fallback to webpage:', miniError);
            await shareWebpageWithFallback(WX_SCENE_SESSION);
          }
        } else {
          await shareWebpageWithFallback(scene);
        }
        Toast.show({ type: 'success', text1: '已分享' });
      } catch (error) {
        if (isWechatCancel(error)) return;
        console.warn('[wechatShare] share failed:', error);
        Toast.show({ type: 'error', text1: '分享失败，请稍后重试' });
      } finally {
        busyRef.current = false;
      }
    },
    [miniProgramPath, miniProgramUserName, coverUrl, url, title, description, shareWebpageWithFallback],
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
