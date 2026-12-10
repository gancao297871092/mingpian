import { useCallback } from 'react';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { AppAlert } from '@/components/AppAlert';
import { resetToLogin } from '@/route/navigationRef';
import { useUserStore } from '@/store/user';
import type { RootStackParamList } from '@/route/map';

/**
 * 进入商机详情统一入口（链接 tab 各卡片共用）：
 * 不再要求实名认证，登录用户均可查看；游客点击时引导登录。
 */
export function useOpenOpportunityDetail() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  return useCallback(
    (opportunityId: number) => {
      if (!useUserStore.getState().token) {
        AppAlert.alert('提示', '登录后即可查看商机详情', [
          { text: '取消', style: 'cancel' },
          { text: '去登录', onPress: resetToLogin },
        ]);
        return;
      }
      navigation.navigate('opportunityDetail', { opportunityId });
    },
    [navigation],
  );
}
