import { Linking, PermissionsAndroid, Platform, type Permission } from 'react-native';
import { Camera } from 'react-native-vision-camera';

export type PermissionType = 'camera' | 'microphone' | 'photo';

export type PermissionResult =
  | 'granted'
  | 'denied'
  | 'blocked'
  | 'restricted'
  | 'not-determined';

export interface PermissionState {
  status: PermissionResult;
  granted: boolean;
}

const grantedResult: PermissionState = { status: 'granted', granted: true };
const deniedResult: PermissionState = { status: 'denied', granted: false };

function mapCameraStatus(status: string): PermissionResult {
  switch (status) {
    case 'granted':
      return 'granted';
    case 'denied':
      return 'denied';
    case 'restricted':
      return 'restricted';
    default:
      return 'not-determined';
  }
}

function mapAndroidResult(result: string): PermissionResult {
  switch (result) {
    case PermissionsAndroid.RESULTS.GRANTED:
      return 'granted';
    case PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN:
      return 'blocked';
    default:
      return 'denied';
  }
}

function photoPermission(): Permission {
  if (Number(Platform.Version) >= 33) {
    return PermissionsAndroid.PERMISSIONS.READ_MEDIA_IMAGES;
  }
  return PermissionsAndroid.PERMISSIONS.READ_EXTERNAL_STORAGE;
}

export async function checkPermission(type: PermissionType): Promise<PermissionState> {
  switch (type) {
    case 'camera': {
      const status = Camera.getCameraPermissionStatus();
      return { status: mapCameraStatus(status), granted: status === 'granted' };
    }
    case 'microphone': {
      const status = Camera.getMicrophonePermissionStatus();
      return { status: mapCameraStatus(status), granted: status === 'granted' };
    }
    case 'photo':
      if (Platform.OS === 'ios') return grantedResult;
      try {
        const granted = await PermissionsAndroid.check(photoPermission());
        return granted ? grantedResult : deniedResult;
      } catch {
        return deniedResult;
      }
  }
}

export async function requestPermission(type: PermissionType): Promise<PermissionState> {
  switch (type) {
    case 'camera': {
      const result = await Camera.requestCameraPermission();
      return { status: mapCameraStatus(result), granted: result === 'granted' };
    }
    case 'microphone': {
      const result = await Camera.requestMicrophonePermission();
      return { status: mapCameraStatus(result), granted: result === 'granted' };
    }
    case 'photo':
      if (Platform.OS === 'ios') return grantedResult;
      try {
        const result = await PermissionsAndroid.request(photoPermission());
        return {
          status: mapAndroidResult(result),
          granted: result === PermissionsAndroid.RESULTS.GRANTED,
        };
      } catch {
        return deniedResult;
      }
  }
}

export function openAppSettings(): void {
  Linking.openSettings();
}

/**
 * 跳系统「通知设置」页（用于推送引导横幅「去开启」）：
 * - Android：直达本应用的通知设置页（部分 ROM 不支持该 intent 时降级到应用详情设置页）；
 * - iOS：打开本应用设置页（页面内含「通知」开关项）。
 */
export async function openNotificationSettings(): Promise<void> {
  if (Platform.OS === 'android') {
    try {
      const pkg = 'com.wqlccx.com'; // android/app/build.gradle applicationId（无 flavors/suffix）
      await Linking.sendIntent('android.settings.APP_NOTIFICATION_SETTINGS', [
        { key: 'android.provider.extra.APP_PACKAGE', value: pkg },
        { key: 'app_package', value: pkg },
      ]);
      return;
    } catch {
      // 降级走通用设置页
    }
  }
  Linking.openSettings();
}
