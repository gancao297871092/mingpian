import React, { useCallback, useSyncExternalStore } from 'react';
import { Text } from 'react-native';
import { NavigationContainer, DefaultTheme, DarkTheme, type LinkingOptions } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { useTheme } from '@/theme';
import { useSettingStore } from '@/store/setting';
import { useUserStore } from '@/store/user';
import LiquidGlassTabBar from '@/components/LiquidGlassTabBar';
import { getSilentNavigation, navigationRef, subscribeSilentNavigation } from './navigationRef';
import type { RootStackParamList, MainTabParamList } from './map';

import Home from '@/pages/square/home';
import LinkPage from '@/pages/link';
import CreateCooperationSignal from '@/pages/link/CreateCooperationSignal';
import CreateCooperationIntent from '@/pages/link/CreateCooperationIntent';
import SelectBbs from '@/pages/link/SelectBbs';
import SelectBbsSearch from '@/pages/link/SelectBbsSearch';
import CooperationSignalPreview from '@/pages/link/CooperationSignalPreview';
import MySignals, { MySignalsHeaderRight } from '@/pages/link/MySignals';
import SignalProgress from '@/pages/link/SignalProgress';
import SignalResult from '@/pages/link/SignalResult';
import MyOpportunities from '@/pages/link/MyOpportunities';
import OpportunityDetail from '@/pages/link/OpportunityDetail';
import AiDiscoveries from '@/pages/link/AiDiscoveries';
import AiInsight from '@/pages/link/AiInsight';
import IndustryHappening from '@/pages/link/IndustryHappening';
import HappeningSearch from '@/pages/link/HappeningSearch';
import PlatformAssist from '@/pages/link/PlatformAssist';
import DirectionDetail from '@/pages/link/DirectionDetail';
import CooperationIntentView from '@/pages/link/CooperationIntentView';
import EditTouchSummary from '@/pages/link/EditTouchSummary';
import FillGuide from '@/pages/link/FillGuide';
import MessagePage from '@/pages/message';
import MessageChat from '@/pages/message/chat';
import CommentReplyList from '@/pages/message/CommentReplyList';
import LikeFollowList from '@/pages/message/LikeFollowList';
import FollowList from '@/pages/message/FollowList';
import SysMessageDetail from '@/pages/message/SysMessageDetail';
import My from '@/pages/my';
import EditProfile from '@/pages/my/EditProfile';
import UserHome from '@/pages/my/UserHome';
import Settings from '@/pages/my/settings';
import AccountSecurity from '@/pages/my/settings/AccountSecurity';
import AccountCancelWarning from '@/pages/my/settings/AccountCancelWarning';
import AccountCancelCheck from '@/pages/my/settings/AccountCancelCheck';
import AccountCancelVerify from '@/pages/my/settings/AccountCancelVerify';
import VerifyIdentity from '@/pages/my/settings/VerifyIdentity';
import ChangePhoneVerify from '@/pages/my/settings/ChangePhoneVerify';
import BindPhone from '@/pages/my/settings/BindPhone';
import ChangePassword from '@/pages/my/settings/ChangePassword';
import CertificationCenter from '@/pages/my/settings/CertificationCenter';
import GeneralSettings from '@/pages/my/settings/GeneralSettings';
import DefaultHomeSetting from '@/pages/my/settings/DefaultHomeSetting';
import PrivacySettings from '@/pages/my/settings/PrivacySettings';
import HelpCenter from '@/pages/my/settings/HelpCenter';
import AboutUs from '@/pages/my/settings/AboutUs';
import WechatAuth from '@/pages/my/settings/WechatAuth';
import WechatBoundOther from '@/pages/my/settings/WechatBoundOther';
import WechatBindSuccess from '@/pages/my/settings/WechatBindSuccess';
import EditName from '@/pages/my/EditName';
import EditBio from '@/pages/my/EditBio';
import Follows from '@/pages/my/follows';
import Workbench from '@/pages/my/Workbench';
import TouchTasks from '@/pages/my/TouchTasks';
import TouchTaskDetail from '@/pages/my/TouchTaskDetail';
import BrowseHistory from '@/pages/my/BrowseHistory';
import BrowseHistorySearch from '@/pages/my/BrowseHistorySearch';
import CompanyManage from '@/pages/my/CompanyManage';
import EnterpriseCancelWarning from '@/pages/my/EnterpriseCancelWarning';
import EnterpriseCancelVerify from '@/pages/my/EnterpriseCancelVerify';
import CompanyInfo from '@/pages/my/company/CompanyInfo';
import CompanyPage from '@/pages/my/company/CompanyPage';
import CompanyWebsite from '@/pages/company/website/CompanyWebsite';
import CompanyModuleEdit from '@/pages/my/company/CompanyModuleEdit';
import CompanyContactEdit from '@/pages/my/company/CompanyContactEdit';
import CompanyMembers from '@/pages/my/company/CompanyMembers';
import CompanyMemberAudit from '@/pages/my/company/CompanyMemberAudit';
import CompanyOperators from '@/pages/my/company/CompanyOperators';
import CompanyOperatorCreate from '@/pages/my/company/CompanyOperatorCreate';
import CompanyOperatorPositions from '@/pages/my/company/CompanyOperatorPositions';

import CompanyCapCards from '@/pages/my/company/CompanyCapCards';
import CapCardEdit from '@/pages/my/company/CapCardEdit';
import CompanyJoin from '@/pages/my/company/CompanyJoin';
import CompanyApply from '@/pages/my/company/CompanyApply';
import CompanyRealName from '@/pages/my/company/CompanyRealName';
import CompanyCert from '@/pages/my/company/CompanyCert';
import UnjoinedCompanyInfo from '@/pages/company/UnjoinedCompanyInfo';
import CompanySearch from '@/pages/company/CompanySearch';
import CompanyErrorCorrection from '@/pages/company/CompanyErrorCorrection';
import CompanyAdvancedInfo from '@/pages/company/CompanyAdvancedInfo';
import CompanyNormalInfo from '@/pages/company/CompanyNormalInfo';
import LoginHome from '@/pages/login';
import OtherNumberLogin from '@/pages/login/OtherNumberLogin';
import AgreementPage from '@/pages/login/AgreementPage';
import { titles as agreementTitles } from '@/pages/login/agreements/content';
import EditCard from '@/pages/card/editCard';
import MyCard from '@/pages/card/myCard';
import CardList from '@/pages/card/cardList';
import ViewCard from '@/pages/card/viewCard';
import CardDetail from '@/pages/card/cardDetail';
import AddItem from '@/pages/card/editCard/AddItem';
import RichTextEdit from '@/pages/card/common/RichTextEdit';
import Publish from '@/pages/square/publish';
import PublishCover from '@/pages/square/publish/CoverSelect';
import LongTextEdit from '@/pages/square/publish/LongTextEdit';
import DraftBox from '@/pages/square/publish/DraftBox';
import PrivateBbsList from '@/pages/my/PrivateBbsList';
import BbsDetail from '@/pages/square/bbsDetail';
import BbsShareImage from '@/pages/square/bbsShareImage';
import SearchPage from '@/pages/square/search';
import ReportBbs from '@/pages/square/report';

const Stack = createNativeStackNavigator<RootStackParamList>();
const Tab = createBottomTabNavigator<MainTabParamList>();

function useNavTheme() {
  const theme = useTheme();
  return {
    ...(theme.dark ? DarkTheme : DefaultTheme),
    colors: {
      ...(theme.dark ? DarkTheme.colors : DefaultTheme.colors),
      primary: theme.primary,
      background: theme.background,
      card: theme.card,
      text: theme.text,
      border: theme.border,
      notification: theme.danger,
    },
  };
}

function MainTabs() {
  const defaultHome = useSettingStore(s => s.defaultHome);
  const token = useUserStore(s => s.token);

  /** 未登录点击消息/我的：拦截 tab 切换，直接进入登录页 */
  const requireLogin = useCallback(
    (e: { preventDefault: () => void }) => {
      if (!token) {
        e.preventDefault();
        navigationRef.navigate('login');
      }
    },
    [token],
  );
  const homeScreen = (
    <Tab.Screen
      key="home"
      name="home"
      component={Home}
      options={{ title: '广场', headerShown: false }}
    />
  );
  const linkScreen = (
    <Tab.Screen
      key="link"
      name="link"
      component={LinkPage}
      options={{ title: '链接', headerShown: false }}
      listeners={{ tabPress: requireLogin }}
    />
  );
  return (
    <Tab.Navigator
      key={defaultHome}
      initialRouteName={defaultHome === 'link' ? 'link' : 'home'}
      tabBar={props => <LiquidGlassTabBar {...props} />}
      screenOptions={{
        freezeOnBlur: true,
      }}
    >
      {defaultHome === 'link' ? linkScreen : homeScreen}
      {defaultHome === 'link' ? homeScreen : linkScreen}
      <Tab.Screen
        name="message"
        component={MessagePage}
        options={{ title: '消息', headerShown: false }}
        listeners={{ tabPress: requireLogin }}
      />
      <Tab.Screen
        name="my"
        component={My}
        options={{ title: '我的', headerShown: false }}
        listeners={{ tabPress: requireLogin }}
      />
    </Tab.Navigator>
  );
}

// 调试：定死首屏到企业官网（上线前移除）；id 换成要调的企业 cpId
// initialRouteName 用 'companyWebsite'
const DEV_COMPANY_ID: string | number = 9;

/** 深链配置：mingpian://bbsDetail?id=xx（H5 落地页「App内打开」/分享图二维码），查询参数自动解析为路由参数 */
const linking: LinkingOptions<RootStackParamList> = {
  prefixes: ['mingpian://', 'https://cp.cqwqjl.com'],
  config: {
    screens: {
      bbsDetail: 'bbsDetail',
      cardDetail: 'cardDetail',
      companyPage: 'companyPage',
      companyWebsite: 'companyWebsite',
      cooperationIntentView: {
        path: 'cooperationIntent',
        parse: { intentId: Number, signalId: Number, taskId: Number, deliveryId: Number },
      },
      userHome: { path: 'userHome', parse: { userId: Number } },
    },
  },
};

export default function RootNavigator() {
  const navTheme = useNavTheme();
  // 切号重置导航期间关闭原生 Fragment 转场动画（避免频繁连切打断 450ms 动画残留灰层）
  const silentNavigation = useSyncExternalStore(subscribeSilentNavigation, getSilentNavigation, getSilentNavigation);
  return (
    <NavigationContainer ref={navigationRef} theme={navTheme} linking={linking}>
      <Stack.Navigator
        // 深链（mingpian:// / universal link）冷启动时以 MainTabs 为栈底：
        // 未设 initialRouteName 时 linking 只构建落地页单页栈，页面返回箭头 goBack 无反应
        initialRouteName="MainTabs"
        screenOptions={{
          headerTitleAlign: 'center',
          headerBackButtonDisplayMode: 'minimal',
          animation: silentNavigation ? 'none' : undefined,
        }}
      >
        <Stack.Screen
          name="MainTabs"
          component={MainTabs}
          options={{ headerShown: false}}
        />
        <Stack.Screen
          name="login"
          component={LoginHome}
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="otherLogin"
          component={OtherNumberLogin}
          options={{
            headerTitle: '',
            headerShadowVisible: false,
            headerStyle: { backgroundColor: '#FFFFFF' },
            headerTitleStyle: { color: '#000000' },
          }}
        />
        <Stack.Screen
          name="agreement"
          component={AgreementPage}
          options={({ route }) => ({
            title: agreementTitles[route.params.type],
            headerShadowVisible: false,
            headerStyle: { backgroundColor: '#F6F7FB' },
            headerTitleStyle: { color: '#000000' },
          })}
        />
        <Stack.Screen
          name="editCard"
          component={EditCard}
          options={({ route }) => ({
            // 带 id 进入为编辑已有名片
            title: route.params?.id ? '编辑名片' : '创建名片',
            headerStyle: { backgroundColor: '#F6F7FB' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          })}
        />
        <Stack.Screen
          name="myCard"
          component={MyCard}
          options={{
            title: '',
            headerStyle: { backgroundColor: '#F6F7FB' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="cardList"
          component={CardList}
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="cardDetail"
          component={CardDetail}
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="viewCard"
          component={ViewCard}
          options={{
            title: '预览主页',
            headerStyle: { backgroundColor: '#FFFFFF' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="addItem"
          component={AddItem}
          options={{ title: '新增板块', headerStyle: { backgroundColor: '#FFFFFF' }, headerTitleStyle: { color: '#000000' }, headerShadowVisible: false, }}
        />
        <Stack.Screen
          name="richTextEdit"
          component={RichTextEdit}
          options={{ title: '', headerStyle: { backgroundColor: '#FFFFFF' }, headerShadowVisible: false, }}
        />
        <Stack.Screen
          name="publish"
          component={Publish}
          options={{
            title: '统一发布',
            headerStyle: { backgroundColor: '#FFFFFF' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
            headerBackButtonMenuEnabled: false,
            // 禁止 iOS 侧滑返回：离开只允许走返回键 → usePreventRemove 的存草稿拦截
            gestureEnabled: false,
          }}
        />
        <Stack.Screen
          name="publishLongText"
          component={LongTextEdit}
          options={{
            title: '编辑正文',
            headerStyle: { backgroundColor: '#FFFFFF' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="draftBox"
          component={DraftBox}
          options={{
            title: '草稿箱',
            headerStyle: { backgroundColor: '#F6F7FB' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="privateBbs"
          component={PrivateBbsList}
          options={{
            title: '私密动态',
            headerStyle: { backgroundColor: '#FFFFFF' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="publishCover"
          component={PublishCover}
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="bbsDetail"
          component={BbsDetail}
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="bbsShareImage"
          component={BbsShareImage}
          options={{
            title: '生成分享图',
            headerStyle: { backgroundColor: '#000000' },
            headerTitleStyle: { color: '#FFFFFF' },
            headerTintColor: '#FFFFFF',
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="search"
          component={SearchPage}
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="editProfile"
          component={EditProfile}
          options={({ navigation }) => ({
            title: '编辑资料',
            headerStyle: { backgroundColor: '#F6F7FB' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
            headerRight: () => (
              <Text style={{ fontSize: 15, fontWeight: '500', color: '#000000' }} onPress={() => navigation.navigate('userHome', { preview: true })}>
                预览
              </Text>
            ),
          })}
        />
        <Stack.Screen
          name="userHome"
          component={UserHome}
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="settings"
          component={Settings}
          options={{
            title: '设置',
            headerStyle: { backgroundColor: '#F6F7FB' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="accountSecurity"
          component={AccountSecurity}
          options={{
            title: '账号与安全',
            headerStyle: { backgroundColor: '#F6F7FB' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="accountCancelWarning"
          component={AccountCancelWarning}
          options={{
            title: '注销账号',
            headerStyle: { backgroundColor: '#FFFFFF' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="accountCancelCheck"
          component={AccountCancelCheck}
          options={{
            title: '注销条件检测',
            headerStyle: { backgroundColor: '#FFFFFF' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="accountCancelVerify"
          component={AccountCancelVerify}
          options={{
            headerTitle: '',
            headerStyle: { backgroundColor: '#FFFFFF' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="verifyIdentity"
          component={VerifyIdentity}
          options={{
            headerTitle: '',
            headerStyle: { backgroundColor: '#FFFFFF' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="changePhoneVerify"
          component={ChangePhoneVerify}
          options={{
            headerTitle: '',
            headerStyle: { backgroundColor: '#FFFFFF' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="bindPhone"
          component={BindPhone}
          options={{
            headerTitle: '',
            headerStyle: { backgroundColor: '#FFFFFF' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="changePassword"
          component={ChangePassword}
          options={{
            title: '修改密码',
            headerStyle: { backgroundColor: '#F6F7FB' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="certificationCenter"
          component={CertificationCenter}
          options={{
            title: '',
            headerStyle: { backgroundColor: '#E8EFFF' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="generalSettings"
          component={GeneralSettings}
          options={{
            title: '通用设置',
            headerStyle: { backgroundColor: '#F6F7FB' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="defaultHomeSetting"
          component={DefaultHomeSetting}
          options={{
            title: '默认首页设置',
            headerStyle: { backgroundColor: '#F6F7FB' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="privacySettings"
          component={PrivacySettings}
          options={{
            title: '隐私与权限',
            headerStyle: { backgroundColor: '#F6F7FB' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="helpCenter"
          component={HelpCenter}
          options={{
            title: '帮助与客服',
            headerStyle: { backgroundColor: '#F6F7FB' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="aboutUs"
          component={AboutUs}
          options={{
            title: '关于我们',
            headerStyle: { backgroundColor: '#F6F7FB' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="wechatAuth"
          component={WechatAuth}
          options={{
            headerTitle: '',
            headerStyle: { backgroundColor: '#FFFFFF' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="wechatBoundOther"
          component={WechatBoundOther}
          options={{
            headerTitle: '',
            headerStyle: { backgroundColor: '#FFFFFF' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="wechatBindSuccess"
          component={WechatBindSuccess}
          options={{
            headerTitle: '',
            headerStyle: { backgroundColor: '#FFFFFF' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="editName"
          component={EditName}          options={{
            title: '编辑名字',
            headerStyle: { backgroundColor: '#F6F7FB' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="editBio"
          component={EditBio}
          options={{
            title: '编辑简介',
            headerStyle: { backgroundColor: '#F6F7FB' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="reportBbs"
          component={ReportBbs}
          options={{
            title: '举报动态',
            headerStyle: { backgroundColor: '#F6F7FB' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="follows"
          component={Follows}
          options={{
            title: '',
            headerStyle: { backgroundColor: '#FFFFFF' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="workbench"
          component={Workbench}
          options={{
            title: '业务员工作台',
            headerStyle: { backgroundColor: '#F6F7FB' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="touchTasks"
          component={TouchTasks}
          options={{
            title: '触达待办',
            headerStyle: { backgroundColor: '#F6F7FB' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="touchTaskDetail"
          component={TouchTaskDetail}
          options={{
            title: '任务详情',
            headerStyle: { backgroundColor: '#E8EFFF' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="browseHistory"
          component={BrowseHistory}
          options={{
            title: '浏览记录',
            headerStyle: { backgroundColor: '#F6F7FB' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="browseHistorySearch"
          component={BrowseHistorySearch}
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="companyManage"
          component={CompanyManage}
          options={{
            title: '企业管理',
            headerStyle: { backgroundColor: '#F6F7FB' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="enterpriseCancelWarning"
          component={EnterpriseCancelWarning}
          options={{
            title: '解散企业',
            headerStyle: { backgroundColor: '#FFFFFF' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="enterpriseCancelVerify"
          component={EnterpriseCancelVerify}
          options={{
            headerTitle: '',
            headerStyle: { backgroundColor: '#FFFFFF' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="companyInfo"
          component={CompanyInfo}
          options={{
            title: '企业信息',
            headerStyle: { backgroundColor: '#F6F7FB' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="companyPage"
          component={CompanyPage}
          options={{
            // 封面图延伸至状态栏（figma 企业主页），自定义悬浮返回按钮
            headerShown: false,
          }}
        />
        <Stack.Screen
          name="companyWebsite"
          component={CompanyWebsite}
          initialParams={{ id: DEV_COMPANY_ID, fromShare: 1 }}
          options={{
            // 状态栏压在页面上（figma 企业官网2/升级版），自定义悬浮返回按钮
            headerShown: false,
          }}
        />
        <Stack.Screen
          name="companyModuleEdit"
          component={CompanyModuleEdit}
          options={{
            title: '编辑模块',
            headerStyle: { backgroundColor: '#F6F7FB' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="companyContactEdit"
          component={CompanyContactEdit}
          options={{
            title: '联系方式',
            headerStyle: { backgroundColor: '#F6F7FB' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="companyMembers"
          component={CompanyMembers}
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="companyMemberAudit"
          component={CompanyMemberAudit}
          options={{
            title: '成员审核',
            headerStyle: { backgroundColor: '#F6F7FB' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="companyOperators"
          component={CompanyOperators}
          options={{
            title: '运营者管理',
            headerStyle: { backgroundColor: '#F6F7FB' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="companyOperatorCreate"
          component={CompanyOperatorCreate}
          options={{
            title: '新建运营号',
            headerStyle: { backgroundColor: '#F6F7FB' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="companyOperatorPositions"
          component={CompanyOperatorPositions}
          options={{
            title: '职位编辑',
            headerStyle: { backgroundColor: '#F6F7FB' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="capCardEdit"
          component={CapCardEdit}
          options={{
            title: '创建能力卡',
            headerStyle: { backgroundColor: '#F6F7FB' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="companyCapCards"
          component={CompanyCapCards}
          options={{
            title: '能力卡管理',
            headerStyle: { backgroundColor: '#F6F7FB' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="companyJoin"
          component={CompanyJoin}
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="companyApply"
          component={CompanyApply}
          options={{
            title: '申请职位',
            headerStyle: { backgroundColor: '#F6F7FB' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="companyRealName"
          component={CompanyRealName}
          options={{
            title: '实名认证',
            headerStyle: { backgroundColor: '#F6F7FB' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="companyCert"
          component={CompanyCert}
          options={{
            title: '企业认证',
            headerStyle: { backgroundColor: '#F6F7FB' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="companySearch"
          component={CompanySearch}
          options={{
            title: '企业查询',
            headerStyle: { backgroundColor: '#F6F7FB' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="unjoinedCompanyInfo"
          component={UnjoinedCompanyInfo}
          options={{
            title: '企业信息',
            headerStyle: { backgroundColor: '#FFFFFF' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="companyErrorCorrection"
          component={CompanyErrorCorrection}
          options={{
            title: '我要纠错',
            headerStyle: { backgroundColor: '#F6F7FB' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="companyAdvancedInfo"
          component={CompanyAdvancedInfo}
          options={{
            title: '企业信息',
            headerShown: false,
          }}
        />
        <Stack.Screen
          name="companyNormalInfo"
          component={CompanyNormalInfo}
          options={{
            title: '企业信息',
            headerStyle: { backgroundColor: '#FFFFFF' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="createCooperationSignal"
          component={CreateCooperationSignal}
          options={({ route }) => ({
            title: route.params?.id ? '编辑合作信号' : '创建合作信号',
            headerStyle: { backgroundColor: '#F6F7FB' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          })}
        />
        <Stack.Screen
          name="createCooperationIntent"
          component={CreateCooperationIntent}
          options={({ route }) => ({
            title: route.params?.intent ? '编辑合作意向书' : '创建合作意向书',
            headerStyle: { backgroundColor: '#F6F7FB' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          })}
        />
        <Stack.Screen
          name="selectBbs"
          component={SelectBbs}
          options={{
            title: '选择动态',
            headerStyle: { backgroundColor: '#F6F7FB' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="selectBbsSearch"
          component={SelectBbsSearch}
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="cooperationSignalPreview"
          component={CooperationSignalPreview}
          options={{
            title: '合作信号预览',
            headerStyle: { backgroundColor: '#F6F7FB' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="mySignals"
          component={MySignals}
          options={{
            title: '我的信号',
            headerStyle: { backgroundColor: '#F6F7FB' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
            headerRight: () => <MySignalsHeaderRight />,
          }}
        />
        <Stack.Screen
          name="signalProgress"
          component={SignalProgress}
          options={{
            title: '信号进展',
            headerStyle: { backgroundColor: '#F6F7FB' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="signalResult"
          component={SignalResult}
          options={{
            title: '结果记录',
            headerStyle: { backgroundColor: '#F6F7FB' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="myOpportunities"
          component={MyOpportunities}
          options={({ route }) => ({
            title: (route.params?.tab ?? 'pool') === 'pool' ? '企业合作池' : '合作中心',
            headerStyle: { backgroundColor: '#FFFFFF' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          })}
        />
        <Stack.Screen
          name="opportunityDetail"
          component={OpportunityDetail}
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="aiDiscoveries"
          component={AiDiscoveries}
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="aiInsight"
          component={AiInsight}
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="industryHappening"
          component={IndustryHappening}
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="happeningSearch"
          component={HappeningSearch}
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="platformAssist"
          component={PlatformAssist}
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="messageDetail"
          component={MessageChat}
          // 自定义头部（figma 32.消息详情：头像/昵称/企业名/关注/···），由页面内 NavHeader 渲染
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="interactionComment"
          component={CommentReplyList}
          options={({ route }) => ({
            title: route.params?.invisible ? '不可见的评论' : '评论与回复',
            headerStyle: { backgroundColor: '#FFFFFF' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          })}
        />
        <Stack.Screen
          name="interactionLike"
          component={LikeFollowList}
          options={{
            title: '点赞与收藏',
            headerStyle: { backgroundColor: '#FFFFFF' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="interactionFollow"
          component={FollowList}
          options={{
            title: '新增关注',
            headerStyle: { backgroundColor: '#FFFFFF' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="sysMessageDetail"
          component={SysMessageDetail}
          options={{
            title: '消息详情',
            headerStyle: { backgroundColor: '#FFFFFF' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="directionDetail"
          component={DirectionDetail}
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="cooperationIntentView"
          component={CooperationIntentView}
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="editTouchSummary"
          component={EditTouchSummary}
          options={{
            title: '修改触达摘要',
            headerStyle: { backgroundColor: '#F6F7FB' },
            headerTitleStyle: { color: '#000000' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="fillGuide"
          component={FillGuide}
          options={{ headerShown: false }}
        />
      </Stack.Navigator>
    </NavigationContainer>
  );
}
