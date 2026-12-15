import { Platform } from 'react-native';
import Toast from 'react-native-toast-message';
import { API } from '@/api';
import { getAppVersionInfo } from '@/utils/version';
import { showAppUpdateDialog, skippedUpdateToday } from '@/components/AppUpdateDialog';

function currentVersionCode() {
  return Number(getAppVersionInfo().nativeBuild) || 0;
}

/**
 * 版本更新检查（后台「应用管理 → 版本管理」发布，接口 GET /v1/common/appVersion）。
 * - manual=true（关于我们 → 版本更新）：无新版 toast「已是最新版本」，失败 toast 提示；
 *   有新版直接弹窗（不受当天跳过影响）。
 * - manual=false（启动静默检查）：失败/无新版静默；普通更新当天已跳过则不弹。
 */
export async function checkAppUpdate(manual: boolean): Promise<void> {
  try {
    const res = await API.common.appVersion({
      platform: Platform.OS === 'ios' ? 'ios' : 'android',
      versionCode: currentVersionCode(),
    });
    const data = res.data;
    if (!data?.hasUpdate || !data.downloadUrl) {
      if (manual) Toast.show({ type: 'success', text1: '已是最新版本' });
      return;
    }
    if (!manual && !data.forceUpdate && skippedUpdateToday(data.versionCode)) return;
    showAppUpdateDialog({
      forceUpdate: !!data.forceUpdate,
      versionName: data.versionName ?? '',
      versionCode: data.versionCode ?? 0,
      releaseNotes: data.releaseNotes ?? '',
      downloadUrl: data.downloadUrl,
    });
  } catch {
    if (manual) Toast.show({ type: 'error', text1: '检查更新失败，请稍后再试' });
  }
}
