import React, { useCallback, useSyncExternalStore } from 'react';
import { Image, Linking, Modal, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import Toast from 'react-native-toast-message';
import { getAppChannelInfo } from '@/native/AppChannel';
import { storageUtils } from '@/utils/storage';
import { scaleSizeH, scaleSizeW, setSpText } from '@/utils/screenUtils';

export interface AppUpdateInfo {
  forceUpdate: boolean;
  versionName: string;
  versionCode: number;
  releaseNotes: string;
  /** 下载页地址（未上架期两端统一跳 H5 下载页，上架后由后台改商店链接） */
  downloadUrl: string;
}

let currentInfo: AppUpdateInfo | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(l => l());
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const getSnapshot = () => currentInfo;

/** 全局弹出版本更新弹窗（需在 App 根节点挂载 AppUpdateDialogHost） */
export function showAppUpdateDialog(info: AppUpdateInfo) {
  currentInfo = info;
  emit();
}

/** 关闭弹窗（不记录跳过） */
export function dismissAppUpdateDialog() {
  currentInfo = null;
  emit();
}

/** 「暂不更新」当天不再自动提醒：记录跳过的构建号 + 日期 */
const SKIP_KEY = 'appUpdateSkip';
const today = () => new Date().toISOString().slice(0, 10);

/** 用户点了「暂不更新」，当天不再自动弹（手动检查仍会弹） */
export function skipUpdateToday(versionCode?: number) {
  storageUtils.set(SKIP_KEY, `${versionCode}:${today()}`);
}

/** 当天是否已跳过该版本 */
export function skippedUpdateToday(versionCode?: number) {
  return storageUtils.getString(SKIP_KEY) === `${versionCode}:${today()}`;
}

/** 版本更新弹窗（figma 分组11 3367:6696：蓝色渐变头 + NEW 水印 + 双按钮） */
export function AppUpdateDialogHost() {
  const info = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  const close = useCallback(() => {
    if (!info) return;
    if (!info.forceUpdate) skipUpdateToday(info.versionCode);
    currentInfo = null;
    emit();
  }, [info]);

  const onConfirm = useCallback(async () => {
    if (!info) return;
    // Android 市场渠道包：market:// 自动打开本机商店详情页（链接零维护）；
    // official 包及打不开商店时回退 H5 下载页。iOS 直接打开下载地址（上架后后台改 App Store 链接）。
    if (Platform.OS === 'android') {
      try {
        const { channel } = await getAppChannelInfo();
        if (channel && channel !== 'official') {
          await Linking.openURL('market://details?id=com.wqlccx.com');
          return;
        }
      } catch {
        // 无商店应用可处理，回退下载页
      }
    }
    Linking.openURL(info.downloadUrl).catch(() =>
      Toast.show({ type: 'error', text1: '无法打开下载页' }));
  }, [info]);

  if (!info) return null;

  return (
    <Modal
      visible
      transparent
      statusBarTranslucent
      animationType="fade"
      onRequestClose={() => { if (!info.forceUpdate) close(); }}
    >
      <View style={styles.mask}>
        <View style={styles.card}>
          <LinearGradient
            colors={['rgba(41, 98, 212, 0.84)', 'rgba(41, 98, 212, 0)']}
            locations={[0, 0.5]}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
          <Text style={styles.watermark}>NEW</Text>
          <Image source={require('@/assets/update/rocket.png')} style={styles.rocket} />
          <View style={styles.body}>
            <Text style={styles.title}>发现新版本</Text>
            <Text style={styles.version}>V{info.versionName}</Text>
            <Text style={styles.notes}>{info.releaseNotes}</Text>
          </View>
          <View style={styles.buttons}>
            <TouchableOpacity activeOpacity={0.85} style={styles.primaryBtn} onPress={onConfirm}>
              <Text style={styles.primaryText}>立即体验</Text>
            </TouchableOpacity>
            {!info.forceUpdate && (
              <TouchableOpacity activeOpacity={0.7} style={styles.laterBtn} onPress={close}>
                <Text style={styles.laterText}>暂不更新</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  mask: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.35)',
    paddingHorizontal: scaleSizeW(37),
  },
  card: {
    width: scaleSizeW(300),
    borderRadius: scaleSizeW(34),
    backgroundColor: '#FFFFFF',
    overflow: 'hidden',
    elevation: 16,
  },
  watermark: {
    position: 'absolute',
    left: scaleSizeW(20),
    top: scaleSizeH(20),
    fontSize: setSpText(80),
    fontWeight: '700',
    color: 'rgba(255, 255, 255, 0.1)',
  },
  rocket: {
    position: 'absolute',
    right: 0,
    top: scaleSizeH(1),
    width: scaleSizeW(124),
    height: scaleSizeW(124),
  },
  body: {
    paddingHorizontal: scaleSizeW(20),
    paddingTop: scaleSizeH(48),
  },
  title: {
    fontSize: setSpText(25),
    lineHeight: setSpText(30),
    fontWeight: '600',
    color: '#000000',
  },
  version: {
    marginTop: scaleSizeH(5),
    fontSize: setSpText(15),
    lineHeight: setSpText(22),
    color: '#6C6C6C',
  },
  notes: {
    marginTop: scaleSizeH(20),
    fontSize: setSpText(14),
    lineHeight: setSpText(22),
    color: '#000000',
  },
  buttons: {
    marginTop: scaleSizeH(24),
    paddingHorizontal: scaleSizeW(14),
    paddingBottom: scaleSizeH(20),
    gap: scaleSizeH(4),
  },
  primaryBtn: {
    height: scaleSizeH(48),
    borderRadius: scaleSizeW(100),
    backgroundColor: '#2962D4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: {
    fontSize: setSpText(15),
    fontWeight: '500',
    color: '#FFFFFF',
  },
  laterBtn: {
    height: scaleSizeH(40),
    alignItems: 'center',
    justifyContent: 'center',
  },
  laterText: {
    fontSize: setSpText(15),
    color: '#6C6C6C',
  },
});
