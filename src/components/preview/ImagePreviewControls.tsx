import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { File, Paths } from 'expo-file-system';
import { useGestureViewerState } from 'react-native-gesture-image-viewer';
import { saveToGallery } from '@/components/capabilities/Gallery';
import { scaleSizeH, scaleSizeW, setSpText } from '@/utils/screenUtils';

const OSS_ORIGIN = 'https://sdfaaf.oss-cn-hangzhou.aliyuncs.com';

/** CDN 域名 → OSS 源站（CDN 不转发 x-oss-process 参数） */
export const toOssOrigin = (u: string) => u.replace(/^https:\/\/static\.cqwqjl\.com/, OSS_ORIGIN);

/** 保存图片水印参数（与小程序同口径）：缩到宽 1440 后右下角叠平台水印图（cards/sy.png 缩 70%，透明度 80，边距 25） */
const SAVE_WATERMARK =
  'watermark,image_Y2FyZHMvc3kucG5nP3gtb3NzLXByb2Nlc3M9aW1hZ2UvcmVzaXplLHBfNzA,t_80,g_se,x_25,y_25';

/** 图片 URL → 带水印的 OSS 处理 URL（已有处理参数时合并追加） */
export const withSaveWatermark = (u: string) => {
  const oss = toOssOrigin(u);
  if (oss.includes('x-oss-process=')) {
    return oss.replace(/x-oss-process=([^&]+)/, (_, p) => `x-oss-process=${p}/${SAVE_WATERMARK}`);
  }
  return `${oss}?x-oss-process=image/resize,w_1440/${SAVE_WATERMARK}`;
};

/** 图片预览页码角标（须渲染在 GestureViewer 内部上下文，useGestureViewerState 取当前页码） */
export function PreviewBadge() {
  const { currentIndex, totalCount } = useGestureViewerState();
  if (totalCount <= 1) return null;
  return (
    <View style={styles.previewBadge} pointerEvents="none">
      <Text style={styles.pageBadgeText}>
        {currentIndex + 1}/{totalCount}
      </Text>
    </View>
  );
}

/** 图片预览「保存」按钮：当前图经 OSS 水印参数打水印后下载存相册。
 *  须渲染在 GestureViewer 内部上下文（useGestureViewerState 取当前页码）。
 *  注意：预览层是 RN Modal，会盖住 App 根部的全局 Toast——保存结果提示必须在 Modal 内自渲染。 */
export function PreviewSaveButton({ images }: { images: string[] }) {
  const { currentIndex } = useGestureViewerState();
  const [saving, setSaving] = useState(false);
  const [tip, setTip] = useState<string | null>(null);
  const tipTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (tipTimer.current) clearTimeout(tipTimer.current);
    },
    [],
  );

  const showTip = (text: string) => {
    setTip(text);
    if (tipTimer.current) clearTimeout(tipTimer.current);
    tipTimer.current = setTimeout(() => setTip(null), 1500);
  };

  const onSave = async () => {
    const url = images[currentIndex];
    if (saving || !url) return;
    setSaving(true);
    try {
      const downloaded = await File.downloadFileAsync(
        withSaveWatermark(url),
        new File(Paths.cache, `wm_${Date.now()}.jpg`),
      );
      const ok = await saveToGallery(downloaded.uri, 'photo');
      showTip(ok ? '保存成功' : '保存失败');
    } catch {
      showTip('保存失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      {!!tip && (
        <View style={styles.previewTip} pointerEvents="none">
          <Text style={styles.previewTipText}>{tip}</Text>
        </View>
      )}
      <TouchableOpacity
        style={styles.previewSaveBtn}
        activeOpacity={0.8}
        disabled={saving}
        onPress={onSave}
      >
        <Text style={styles.previewSaveText}>{saving ? '保存中…' : '保存'}</Text>
      </TouchableOpacity>
    </>
  );
}

const styles = StyleSheet.create({
  previewBadge: {
    position: 'absolute',
    top: scaleSizeH(60),
    right: scaleSizeW(16),
    height: scaleSizeH(20),
    paddingHorizontal: scaleSizeW(10),
    borderRadius: scaleSizeH(10),
    backgroundColor: 'rgba(0, 0, 0, 0.3)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pageBadgeText: {
    fontSize: setSpText(12),
    color: '#FFFFFF',
    lineHeight: scaleSizeH(12),
  },
  previewSaveBtn: {
    position: 'absolute',
    bottom: scaleSizeH(56),
    alignSelf: 'center',
    paddingHorizontal: scaleSizeW(26),
    paddingVertical: scaleSizeH(9),
    borderRadius: scaleSizeW(20),
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.35)',
  },
  previewSaveText: {
    fontSize: setSpText(14),
    fontWeight: '400',
    color: '#FFFFFF',
  },
  previewTip: {
    position: 'absolute',
    top: '45%',
    alignSelf: 'center',
    paddingHorizontal: scaleSizeW(20),
    paddingVertical: scaleSizeH(10),
    borderRadius: scaleSizeW(8),
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
  },
  previewTipText: {
    fontSize: setSpText(14),
    fontWeight: '400',
    color: '#FFFFFF',
  },
});
