import React, { useCallback, useRef, useState } from 'react';
import { Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { AppAlert } from '@/components/AppAlert';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import LinearGradient from 'react-native-linear-gradient';
import Svg, { Path } from 'react-native-svg';
import Toast from 'react-native-toast-message';
import AppImage from '@/components/AppImage';
import SafeView from '@/components/SafeView';
import EmptyState from '@/components/EmptyState';
import { API } from '@/api';
import { selectIsMasterOperator, useUserStore } from '@/store/user';
import { scaleSizeH, scaleSizeW, setSpText } from '@/utils/screenUtils';
import type { RootStackParamList } from '@/route/map';
import OperatorMemberPicker, {
  type OperatorMemberPickerHandle,
  type PickMember,
} from './OperatorMemberPicker';

const PRIMARY = '#2962D4';
const ORANGE = '#F2722C';
const GRAY = '#6C6C6C';
const GREEN = '#36BE69';

/**
 * 运营号免费上限兜底值（wq_company.operator_limit 默认 3）。
 * 正常以 /company/operator/list 返回的 currentLimit 为准，常量仅接口异常时兜底。
 */
const DEFAULT_OPERATOR_LIMIT = 3;

type OperatorItem = API.company.operator.OperatorItem;

/** 操作项（figma 4152:7929：20px 图标在上 + 14px 文字在下，#6C6C6C） */
function ActionItem({
  icon,
  label,
  onPress,
  disabled,
}: {
  icon: React.ReactNode;
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <TouchableOpacity style={styles.actionItem} activeOpacity={0.7} onPress={onPress} disabled={disabled}>
      {icon}
      <Text style={styles.actionItemText}>{label}</Text>
    </TouchableOpacity>
  );
}

/** 解除绑定图标（figma 4152:8016，20×20） */
function UnbindIcon() {
  return (
    <Svg width={scaleSizeW(20)} height={scaleSizeW(20)} viewBox="0 0 20 20" fill="none">
      <Path
        d="M5.89197 17.6264C5.1222 17.626 4.36983 17.3974 3.72989 16.9696C3.08996 16.5418 2.59118 15.9339 2.29654 15.2227C2.00191 14.5116 1.92465 13.7291 2.07452 12.974C2.22439 12.219 2.59467 11.5253 3.13858 10.9806L4.87151 9.24679C4.93729 9.18106 5.01537 9.12894 5.1013 9.09339C5.18723 9.05784 5.27932 9.03957 5.37231 9.03961C5.4653 9.03965 5.55738 9.05801 5.64327 9.09363C5.72917 9.12926 5.80721 9.18145 5.87294 9.24723C5.93866 9.31302 5.99079 9.3911 6.02634 9.47703C6.06188 9.56296 6.08016 9.65505 6.08012 9.74804C6.08008 9.84103 6.06172 9.9331 6.0261 10.019C5.99047 10.1049 5.93828 10.1829 5.87249 10.2487L4.13957 11.9816C3.67481 12.4464 3.41371 13.0767 3.41371 13.734C3.41371 14.3913 3.67481 15.0216 4.13957 15.4864C4.60434 15.9511 5.23469 16.2122 5.89197 16.2122C6.54924 16.2122 7.1796 15.9511 7.64436 15.4864L9.37728 13.7535C9.51115 13.6263 9.68939 13.5564 9.87402 13.5588C10.0587 13.5611 10.2351 13.6355 10.3656 13.7661C10.4962 13.8967 10.5706 14.0731 10.5729 14.2577C10.5753 14.4423 10.5054 14.6206 10.3783 14.7544L8.64535 16.4874C8.28413 16.8493 7.85492 17.1363 7.38239 17.3318C6.90985 17.5273 6.40333 17.6274 5.89197 17.6264ZM14.5539 10.5478C14.4139 10.5477 14.277 10.5062 14.1606 10.4283C14.0442 10.3504 13.9535 10.2398 13.9 10.1104C13.8464 9.98098 13.8325 9.83861 13.8599 9.70127C13.8873 9.56393 13.9548 9.43781 14.0539 9.33884L15.7868 7.60591C16.2516 7.14115 16.5127 6.51079 16.5127 5.85352C16.5127 5.19624 16.2516 4.56589 15.7868 4.10112C15.322 3.63636 14.6917 3.37526 14.0344 3.37526C13.3771 3.37526 12.7468 3.63636 12.282 4.10112L10.5491 5.83405C10.4856 5.90766 10.4076 5.96739 10.32 6.00954C10.2323 6.05168 10.137 6.07533 10.0398 6.079C9.94266 6.08268 9.84579 6.06631 9.75524 6.03091C9.66469 5.99551 9.5824 5.94183 9.5135 5.87324C9.44459 5.80464 9.39056 5.72259 9.35476 5.6322C9.31896 5.5418 9.30215 5.445 9.3054 5.34783C9.30865 5.25066 9.33187 5.1552 9.37363 5.06739C9.41538 4.97959 9.47477 4.90133 9.5481 4.83748L11.281 3.10456C12.0145 2.39013 12.9999 1.99334 14.0238 2.00008C15.0477 2.00683 16.0277 2.41656 16.7518 3.14059C17.4758 3.86461 17.8855 4.84466 17.8923 5.86857C17.899 6.89247 17.5022 7.87783 16.7878 8.61133L15.0549 10.3451C14.9212 10.4763 14.7411 10.5491 14.5539 10.5478ZM5.54414 6.51907C5.45113 6.51915 5.35902 6.5009 5.27307 6.46536C5.18712 6.42982 5.10901 6.3777 5.0432 6.31197L3.79175 5.06317C3.65889 4.93043 3.58421 4.75035 3.58412 4.56255C3.58404 4.37474 3.65857 4.1946 3.79131 4.06174C3.92404 3.92888 4.10412 3.8542 4.29193 3.85412C4.47973 3.85403 4.65988 3.92856 4.79274 4.0613L6.04508 5.31275C6.1433 5.41191 6.21003 5.53789 6.23688 5.67486C6.26372 5.81183 6.24949 5.95368 6.19596 6.08258C6.14243 6.21148 6.052 6.32169 5.93603 6.39935C5.82005 6.47701 5.68372 6.51866 5.54414 6.51907ZM7.53727 5.4756C7.34949 5.4756 7.16939 5.40101 7.03661 5.26822C6.90383 5.13544 6.82923 4.95535 6.82923 4.76757V3.26298C6.82923 3.0752 6.90383 2.89511 7.03661 2.76233C7.16939 2.62954 7.34949 2.55495 7.53727 2.55495C7.72505 2.55495 7.90514 2.62954 8.03793 2.76233C8.17071 2.89511 8.24531 3.0752 8.24531 3.26298V4.76757C8.24531 4.95535 8.17071 5.13544 8.03793 5.26822C7.90514 5.40101 7.72505 5.4756 7.53727 5.4756ZM4.51572 8.49716H3.01114C2.82335 8.49716 2.64326 8.42256 2.51048 8.28978C2.37769 8.15699 2.3031 7.9769 2.3031 7.78912C2.3031 7.60133 2.37769 7.42124 2.51048 7.28846C2.64326 7.15568 2.82335 7.08108 3.01114 7.08108H4.51572C4.7035 7.08108 4.88359 7.15568 5.01637 7.28846C5.14916 7.42124 5.22375 7.60133 5.22375 7.78912C5.22375 7.9769 5.14916 8.15699 5.01637 8.28978C4.88359 8.42256 4.7035 8.49716 4.51572 8.49716ZM15.2974 16.2404C15.2043 16.2404 15.1121 16.222 15.0262 16.1863C14.9402 16.1506 14.8622 16.0983 14.7964 16.0325L13.545 14.781C13.4118 14.6481 13.3368 14.4678 13.3365 14.2797C13.3363 14.0915 13.4108 13.911 13.5436 13.7778C13.6765 13.6446 13.8568 13.5696 14.045 13.5694C14.2331 13.5691 14.4136 13.6436 14.5468 13.7765L15.7983 15.0279C15.8974 15.1269 15.965 15.2532 15.9923 15.3906C16.0197 15.528 16.0057 15.6704 15.952 15.7999C15.8984 15.9293 15.8076 16.04 15.691 16.1177C15.5745 16.1955 15.4375 16.237 15.2974 16.2369V16.2404ZM12.0528 17.5361C11.865 17.5361 11.6849 17.4615 11.5521 17.3288C11.4193 17.196 11.3447 17.0159 11.3447 16.8281V15.3235C11.3447 15.1357 11.4193 14.9557 11.5521 14.8229C11.6849 14.6901 11.865 14.6155 12.0528 14.6155C12.2406 14.6155 12.4207 14.6901 12.5534 14.8229C12.6862 14.9557 12.7608 15.1357 12.7608 15.3235V16.8281C12.7608 17.0159 12.6862 17.196 12.5534 17.3288C12.4207 17.4615 12.2406 17.5361 12.0528 17.5361ZM16.5763 13.0127H15.0717C14.8839 13.0127 14.7038 12.9381 14.571 12.8053C14.4382 12.6725 14.3636 12.4924 14.3636 12.3046C14.3636 12.1168 14.4382 11.9368 14.571 11.804C14.7038 11.6712 14.8839 11.5966 15.0717 11.5966H16.5763C16.6692 11.5966 16.7613 11.6149 16.8472 11.6505C16.9331 11.6861 17.0112 11.7382 17.0769 11.804C17.1427 11.8697 17.1948 11.9478 17.2304 12.0337C17.266 12.1196 17.2843 12.2116 17.2843 12.3046C17.2843 12.3976 17.266 12.4897 17.2304 12.5756C17.1948 12.6615 17.1427 12.7395 17.0769 12.8053C17.0112 12.871 16.9331 12.9232 16.8472 12.9588C16.7613 12.9944 16.6692 13.0127 16.5763 13.0127Z"
        fill="#000000"
        stroke="#000000"
        strokeWidth={0.2}
      />
    </Svg>
  );
}

/** 编辑职位图标（figma 4152:8025，20×20） */
function EditIcon() {
  return (
    <Svg width={scaleSizeW(20)} height={scaleSizeW(20)} viewBox="0 0 20 20" fill="none">
      <Path
        d="M17.0545 4.85456H13.6954V3.43637C13.6906 2.88577 13.4688 2.35929 13.0782 1.97122C12.6876 1.58315 12.1596 1.36482 11.609 1.36365H8.31357C7.76102 1.36485 7.23151 1.5852 6.84122 1.97633C6.45093 2.36747 6.23175 2.89746 6.23175 3.45001V4.86819H2.94538C2.42646 4.86934 1.92878 5.07444 1.55972 5.43924C1.19066 5.80405 0.979813 6.29931 0.972656 6.81819V16.6773C0.977441 17.1977 1.18725 17.6953 1.55656 18.0621C1.92587 18.4289 2.4249 18.6352 2.94538 18.6364H17.0363C17.5591 18.6352 18.0602 18.4269 18.4299 18.0573C18.7996 17.6876 19.0078 17.1865 19.009 16.6636V6.81819C19.0055 6.30007 18.7987 5.80403 18.4332 5.4368C18.0676 5.06958 17.5726 4.8605 17.0545 4.85456ZM7.59538 3.43637C7.59894 3.24785 7.67603 3.06818 7.8102 2.93571C7.94438 2.80323 8.12501 2.72844 8.31357 2.72728H11.609C11.8007 2.72728 11.9845 2.80343 12.1201 2.93897C12.2556 3.0745 12.3317 3.25833 12.3317 3.45001V4.86819H7.59538V3.43637ZM2.33629 6.81819C2.33629 6.65665 2.40046 6.50173 2.51469 6.3875C2.62892 6.27327 2.78384 6.2091 2.94538 6.2091H17.0363C17.1176 6.20729 17.1985 6.22168 17.2743 6.25142C17.35 6.28116 17.4191 6.32567 17.4774 6.38235C17.5358 6.43903 17.5823 6.50675 17.6143 6.58157C17.6462 6.6564 17.663 6.73683 17.6636 6.81819V9.63637C17.6624 9.79755 17.5978 9.95178 17.4839 10.0658C17.3699 10.1797 17.2156 10.2443 17.0545 10.2455H2.96357C2.80202 10.2455 2.6471 10.1813 2.53287 10.0671C2.41865 9.95284 2.35447 9.79792 2.35447 9.63637L2.33629 6.81819ZM17.0545 17.2727H2.96357C2.80202 17.2727 2.6471 17.2086 2.53287 17.0943C2.41865 16.9801 2.35447 16.8252 2.35447 16.6636V11.5091C2.5504 11.5777 2.75602 11.6145 2.96357 11.6182H17.0545C17.262 11.6145 17.4676 11.5777 17.6636 11.5091V16.6773C17.6589 16.8361 17.5928 16.9869 17.4792 17.0979C17.3656 17.209 17.2133 17.2716 17.0545 17.2727Z"
        fill="#000000"
        stroke="#000000"
        strokeWidth={0.3}
      />
    </Svg>
  );
}

/** 移交超管图标（figma 4152:8029，20×20） */
function TransferIcon() {
  return (
    <Svg width={scaleSizeW(20)} height={scaleSizeW(20)} viewBox="0 0 20 20" fill="none">
      <Path
        d="M17.9457 15.4463C18.1667 15.4463 18.3786 15.5341 18.5349 15.6903C18.6912 15.8466 18.779 16.0586 18.779 16.2796V16.3004C18.7799 16.4109 18.7588 16.5205 18.7169 16.6227C18.675 16.725 18.6131 16.8178 18.5348 16.8958L16.7673 18.6633C16.69 18.7407 16.5981 18.8021 16.497 18.844C16.3959 18.8859 16.2875 18.9075 16.1781 18.9075C15.9571 18.9076 15.7451 18.8198 15.5888 18.6635C15.4325 18.5073 15.3446 18.2953 15.3446 18.0743C15.3446 17.8533 15.4323 17.6413 15.5886 17.485L15.9607 17.1129H11.279C11.1695 17.1129 11.0612 17.0914 10.9601 17.0495C10.8589 17.0077 10.7671 16.9463 10.6897 16.8689C10.6123 16.7915 10.5509 16.6996 10.509 16.5985C10.4671 16.4974 10.4455 16.389 10.4455 16.2796C10.4455 16.1701 10.4671 16.0618 10.509 15.9607C10.5509 15.8595 10.6123 15.7677 10.6897 15.6903C10.7671 15.6129 10.8589 15.5515 10.9601 15.5097C11.0612 15.4678 11.1695 15.4462 11.279 15.4463H17.9457ZM10.1098 1.25001C10.3565 1.25001 10.6032 1.26917 10.8494 1.30792C11.9088 1.47335 12.8767 2.00497 13.5846 2.81026C14.2925 3.61556 14.6957 4.64357 14.724 5.71542L14.7252 5.83626V6.46459C14.7886 7.86459 14.4036 8.88334 13.8157 9.51459L13.7494 9.58334L13.6894 9.65292C13.5492 9.81614 13.3513 9.91881 13.1372 9.93944C12.923 9.96007 12.7091 9.89706 12.5404 9.76361C12.3716 9.63015 12.261 9.43659 12.2317 9.22344C12.2024 9.01028 12.2567 8.79405 12.3832 8.62001L12.4257 8.56626L12.4857 8.49667L12.5869 8.33834C12.8044 8.00792 13.0911 7.57334 13.064 6.59042L13.0586 6.46459V5.83626C13.0586 5.14071 12.81 4.46807 12.3577 3.93967C11.9054 3.41127 11.2791 3.0619 10.5919 2.95459C10.3861 2.92231 10.1775 2.91073 9.96941 2.92001C9.23682 2.95342 8.54369 3.26158 8.02811 3.78311C7.51253 4.30463 7.21234 5.00124 7.18733 5.73417L7.18566 5.83334V6.37251C7.18566 7.72792 7.67149 9.03792 8.55483 10.0658C8.81577 10.3694 9.00322 10.729 9.10263 11.1167C9.20204 11.5045 9.21073 11.9099 9.12802 12.3015C9.04532 12.6932 8.87344 13.0605 8.62575 13.3749C8.37806 13.6894 8.06121 13.9425 7.69983 14.1146L7.61108 14.1546L3.91274 15.7483C3.66999 15.853 3.45438 16.0117 3.28242 16.2125C3.11047 16.4133 2.98673 16.6507 2.92066 16.9067C2.91586 16.9252 2.91489 16.9445 2.91779 16.9635C2.92069 16.9824 2.92741 17.0005 2.93755 17.0168C2.94768 17.033 2.96101 17.0471 2.97673 17.058C2.99245 17.0689 3.01023 17.0766 3.02899 17.0804L3.05733 17.0833H9.289C9.5052 17.0825 9.71327 17.1657 9.86927 17.3154C10.0253 17.4651 10.117 17.6696 10.125 17.8856C10.1331 18.1017 10.0569 18.3124 9.91245 18.4733C9.76804 18.6342 9.56674 18.7327 9.35108 18.7479L9.28858 18.75H3.05774C2.78187 18.75 2.50965 18.6868 2.26195 18.5654C2.01425 18.4439 1.79763 18.2674 1.62868 18.0493C1.45973 17.8312 1.34293 17.5773 1.28723 17.3071C1.23153 17.0369 1.23841 16.7576 1.30733 16.4904C1.43176 16.008 1.6607 15.5589 1.97794 15.1747C2.29518 14.7906 2.69297 14.4809 3.14316 14.2675L3.25358 14.2175L6.95191 12.6242C7.08695 12.5659 7.2064 12.4767 7.3006 12.3638C7.39479 12.2509 7.4611 12.1174 7.49416 11.974C7.52721 11.8307 7.52609 11.6817 7.49089 11.5389C7.45568 11.3961 7.38738 11.2636 7.2915 11.1521C6.18866 9.86942 5.56332 8.24483 5.52149 6.55376L5.51941 6.37251V5.83334C5.51941 5.23085 5.6382 4.63427 5.86897 4.07774C6.09975 3.5212 6.43799 3.01562 6.86434 2.58993C7.29069 2.16423 7.79679 1.82677 8.35369 1.59686C8.91058 1.36694 9.50734 1.24907 10.1098 1.25001ZM13.6598 11.0088C13.7372 11.0861 13.7987 11.178 13.8406 11.2792C13.8825 11.3803 13.904 11.4887 13.904 11.5981C13.904 11.7076 13.8825 11.816 13.8406 11.9171C13.7987 12.0182 13.7372 12.1101 13.6598 12.1875L13.3182 12.5292L17.9457 12.5296C18.0551 12.5296 18.1635 12.5511 18.2646 12.593C18.3657 12.6349 18.4576 12.6962 18.535 12.7736C18.6124 12.851 18.6738 12.9429 18.7157 13.044C18.7576 13.1451 18.7791 13.2535 18.7791 13.3629C18.7791 13.4724 18.7576 13.5807 18.7157 13.6819C18.6738 13.783 18.6124 13.8748 18.535 13.9522C18.4576 14.0296 18.3657 14.091 18.2646 14.1329C18.1635 14.1747 18.0551 14.1963 17.9457 14.1963L11.3673 14.1967C11.3059 14.2015 11.2441 14.1995 11.1832 14.1908C11.0123 14.1712 10.8517 14.0991 10.7234 13.9845C10.5951 13.87 10.5054 13.7185 10.4666 13.551C10.4278 13.3834 10.4418 13.2079 10.5067 13.0486C10.5716 12.8893 10.6842 12.754 10.829 12.6613L12.4815 11.0088C12.6378 10.8525 12.8497 10.7648 13.0707 10.7648C13.2916 10.7648 13.5036 10.8525 13.6598 11.0088Z"
        fill="#000000"
      />
    </Svg>
  );
}

/** 绑定员工图标（figma 4152:8115，20×20） */
function BindIcon() {
  return (
    <Svg width={scaleSizeW(20)} height={scaleSizeW(20)} viewBox="0 0 20 20" fill="none">
      <Path
        d="M13 13V14.5H11.5C11.1108 14.4983 10.7361 14.6479 10.4551 14.9173C10.1742 15.1867 10.0089 15.5547 9.99434 15.9437C9.97974 16.3327 10.1169 16.7121 10.3769 17.0018C10.6368 17.2915 10.9992 17.4688 11.3875 17.4963L11.5 17.5H13V19H11.5C10.7044 19 9.94129 18.6839 9.37868 18.1213C8.81607 17.5587 8.5 16.7956 8.5 16C8.5 15.2044 8.81607 14.4413 9.37868 13.8787C9.94129 13.3161 10.7044 13 11.5 13H13ZM16 13C16.7956 13 17.5587 13.3161 18.1213 13.8787C18.6839 14.4413 19 15.2044 19 16C19 16.7956 18.6839 17.5587 18.1213 18.1213C17.5587 18.6839 16.7956 19 16 19H14.5V17.5H16C16.3892 17.5017 16.7639 17.3521 17.0449 17.0827C17.3258 16.8133 17.4911 16.4453 17.5057 16.0563C17.5203 15.6673 17.3831 15.2879 17.1231 14.9982C16.8632 14.7085 16.5008 14.5312 16.1125 14.5037L16 14.5H14.5V13H16ZM10 1C11.3772 0.999329 12.6996 1.53987 13.682 2.5051C14.6644 3.47033 15.2282 4.78295 15.2518 6.15999C15.2754 7.53703 14.757 8.8682 13.8082 9.86654C12.8595 10.8649 11.5565 11.4505 10.18 11.497L10 11.5C5.83 11.5 2.5 14.9665 2.5 19H1C1 15.07 3.52 11.7828 7.03225 10.5798C6.10792 9.94589 5.41071 9.03286 5.04261 7.97425C4.67451 6.91564 4.65486 5.76701 4.98652 4.69642C5.31818 3.62584 5.98375 2.68949 6.88585 2.02437C7.78794 1.35926 8.87922 1.0003 10 1ZM16 15.25V16.75H11.5V15.25H16ZM10 2.44375C9.50016 2.44375 9.00521 2.5422 8.54341 2.73348C8.08162 2.92477 7.66202 3.20513 7.30857 3.55858C6.95513 3.91202 6.67477 4.33162 6.48348 4.79341C6.2922 5.25521 6.19375 5.75016 6.19375 6.25C6.19375 6.74984 6.2922 7.24479 6.48348 7.70659C6.67477 8.16839 6.95513 8.58798 7.30857 8.94143C7.66202 9.29487 8.08162 9.57524 8.54341 9.76652C9.00521 9.9578 9.50016 10.0563 10 10.0563C11.0095 10.0563 11.9776 9.65524 12.6914 8.94143C13.4052 8.22762 13.8063 7.25948 13.8063 6.25C13.8063 5.24052 13.4052 4.27239 12.6914 3.55858C11.9776 2.84477 11.0095 2.44375 10 2.44375Z"
        fill="#000000"
        stroke="#000000"
        strokeWidth={0.2}
      />
    </Svg>
  );
}

/** 职位小图标（figma 4152:7987，12×12，#6C6C6C） */
function PositionIcon() {
  return (
    <Svg width={scaleSizeW(12)} height={scaleSizeW(12)} viewBox="0 0 12 12" fill="none">
      <Path
        d="M10.2311 2.91278H8.21567V2.06187C8.2128 1.73151 8.07973 1.41562 7.84535 1.18278C7.61098 0.949937 7.29422 0.818943 6.96385 0.818237H4.98658C4.65505 0.81896 4.33734 0.951166 4.10317 1.18585C3.869 1.42053 3.73749 1.73852 3.73749 2.07006V2.92096H1.76567C1.45431 2.92165 1.1557 3.04471 0.934271 3.26359C0.712836 3.48248 0.586325 3.77964 0.582031 4.09097V10.0064C0.584902 10.3187 0.710786 10.6172 0.932373 10.8373C1.15396 11.0574 1.45338 11.1812 1.76567 11.1819H10.2202C10.5339 11.1812 10.8346 11.0562 11.0564 10.8344C11.2782 10.6126 11.4031 10.3119 11.4038 9.99824V4.09097C11.4017 3.78009 11.2777 3.48247 11.0583 3.26213C10.839 3.04179 10.542 2.91635 10.2311 2.91278ZM4.55567 2.06187C4.5578 1.94876 4.60405 1.84096 4.68456 1.76147C4.76506 1.68199 4.87345 1.63711 4.98658 1.63642H6.96385C7.07886 1.63642 7.18915 1.68211 7.27048 1.76343C7.3518 1.84475 7.39749 1.95505 7.39749 2.07006V2.92096H4.55567V2.06187ZM1.40021 4.09097C1.40021 3.99404 1.43872 3.90109 1.50725 3.83255C1.57579 3.76401 1.66874 3.72551 1.76567 3.72551H10.2202C10.269 3.72442 10.3176 3.73305 10.363 3.7509C10.4084 3.76875 10.4499 3.79545 10.4849 3.82946C10.5199 3.86347 10.5478 3.9041 10.567 3.94899C10.5862 3.99389 10.5962 4.04215 10.5966 4.09097V5.78187C10.5959 5.87858 10.5571 5.97112 10.4887 6.0395C10.4204 6.10788 10.3278 6.14662 10.2311 6.14733H1.77658C1.67965 6.14733 1.5867 6.10883 1.51816 6.04029C1.44963 5.97175 1.41112 5.8788 1.41112 5.78187L1.40021 4.09097ZM10.2311 10.3637H1.77658C1.67965 10.3637 1.5867 10.3252 1.51816 10.2567C1.44963 10.1881 1.41112 10.0952 1.41112 9.99824V6.90551C1.52868 6.94664 1.65205 6.96874 1.77658 6.97096H10.2311C10.3556 6.96874 10.479 6.94664 10.5966 6.90551V10.0064C10.5938 10.1017 10.5541 10.1922 10.4859 10.2588C10.4178 10.3254 10.3264 10.363 10.2311 10.3637Z"
        fill="#6C6C6C"
        stroke="#6C6C6C"
        strokeWidth={0.3}
      />
    </Svg>
  );
}

/**
 * 运营者管理（figma 分组12「运营者管理」4152:7825/7965；PRD V3.0 超管运营者专属）。
 * 席位列表（含空置）+ 新建/绑定/解绑/移交超管；满员弹窗引导联系管家扩容。
 */
export default function CompanyOperators() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const isMasterOperator = useUserStore(selectIsMasterOperator);
  const userInfo = useUserStore(s => s.userInfo);
  const switchToPersonal = useUserStore(s => s.switchToPersonal);
  const setUserInfo = useUserStore(s => s.setUserInfo);

  const [list, setList] = useState<OperatorItem[]>([]);
  const [limit, setLimit] = useState(DEFAULT_OPERATOR_LIMIT);
  const [loaded, setLoaded] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  /** 席位已满弹窗可见态（figma 分组12「运营者席位已满」居中卡片） */
  const [seatsFullVisible, setSeatsFullVisible] = useState(false);

  const pickerRef = useRef<OperatorMemberPickerHandle>(null);
  /** 员工选择弹层的目标席位（空置席位绑定场景；null=新建场景不用本弹层） */
  const bindTargetRef = useRef<OperatorItem | null>(null);

  const load = useCallback(() => {
    API.company.operator
      .list()
      .then(res => {
        if (res.code === '200') {
          setList(res.data?.list ?? []);
          if (res.data?.currentLimit) setLimit(res.data.currentLimit);
        }
      })
      .catch(() => {
        // 非超管运营号身份调用会被后端拒绝，拦截器已弹错；页面保持空态
      })
      .finally(() => setLoaded(true));
  }, []);

  // 进入页面拉席位列表
  useFocusEffect(
    useCallback(() => {
      if (!isMasterOperator) {
        AppAlert.alert('提示', '仅超管运营者可管理运营号，请先切换到超管运营号', [
          { text: '知道了', onPress: () => navigation.goBack() },
        ]);
        return;
      }
      load();
    }, [isMasterOperator, load, navigation]),
  );

  const used = list.length;
  const isFull = used >= limit;
  /** 我的超管席位（移交超管的 from；当前登录影子号自己的席位） */
  const myOperatorUserId = userInfo?.wqUser?.id ?? 0;
  /** 已绑定员工的 userId 集合（选择弹层置灰） */
  const boundUserIds = new Set(list.map(i => i.bindUserId).filter((v): v is number => !!v));

  /** 新建运营号：满员先弹「席位已满」弹窗，未满跳表单页 */
  const onCreate = () => {
    if (isFull) {
      setSeatsFullVisible(true);
      return;
    }
    navigation.navigate('companyOperatorCreate');
  };

  /** 空置席位「绑定员工」→ 员工选择弹层 */
  const onBindPress = (item: OperatorItem) => {
    bindTargetRef.current = item;
    pickerRef.current?.present();
  };

  /** 员工选中：空置席位绑定 */
  const onMemberPicked = async (m: PickMember) => {
    const target = bindTargetRef.current;
    if (!target?.operatorUserId || submitting) return;
    setSubmitting(true);
    try {
      const res = await API.company.operator.bind({ operatorUserId: target.operatorUserId, bindUserId: m.userId });
      if (res.code !== '200') return;
      Toast.show({ type: 'success', text1: `已绑定 ${m.realName || '该员工'}` });
      load();
    } catch {
      // 失败文案由拦截器 toast（该员工不在企业中/已绑定其他运营号）
    } finally {
      setSubmitting(false);
    }
  };

  /** 解绑（仅普通席位；超管席位后端也拦截「需先移交超管」） */
  const onUnbind = (item: OperatorItem) => {
    const name = item.bindName || '该员工';
    AppAlert.alert('解绑运营号', `解绑后 ${name} 将无法再登入该运营号，名下动态、商机等内容保留归企业。`, [
      { text: '取消', style: 'cancel' },
      {
        text: '解绑',
        style: 'destructive',
        onPress: async () => {
          if (!item.operatorUserId || submitting) return;
          setSubmitting(true);
          try {
            const res = await API.company.operator.unbind({ operatorUserId: item.operatorUserId });
            if (res.code !== '200') return;
            Toast.show({ type: 'success', text1: '已解绑' });
            load();
          } catch {
            // 拦截器弹错
          } finally {
            setSubmitting(false);
          }
        },
      },
    ]);
  };

  /**
   * 超管席位不展示「解除绑定」：业务上需先移交身份才能解绑（后端同样拦截），
   * 移交动作在普通席位的「移交超管」入口完成。
   */

  /**
   * 移交超管（把当前超管席位转给该普通席位）。
   * 成功后当前 token 身份降级为普通运营号：切回个人号，由用户自行决定是否再切入新身份。
   */
  const onTransfer = (item: OperatorItem) => {
    if (!item.operatorUserId) return;
    AppAlert.alert(
      '移交超管',
      `移交后「${item.shadowNickname || item.bindName || '该运营号'}」将成为超管运营者，你将降为普通运营者并切回个人号。确认移交吗？`,
      [
        { text: '取消', style: 'cancel' },
        {
          text: '确认移交',
          style: 'destructive',
          onPress: async () => {
            if (submitting) return;
            setSubmitting(true);
            try {
              const res = await API.company.operator.transferMaster({
                fromOperatorUserId: myOperatorUserId,
                toOperatorUserId: item.operatorUserId!,
              });
              if (res.code !== '200') return;
              Toast.show({ type: 'success', text1: '超管已移交' });
              // 当前 token 已降级为普通运营号：切回个人号并刷新身份信息
              switchToPersonal();
              API.user
                .info()
                .then(r => r.data && setUserInfo(r.data))
                .catch(() => {});
              navigation.goBack();
            } catch {
              // 拦截器弹错
            } finally {
              setSubmitting(false);
            }
          },
        },
      ],
    );
  };

  /** 编辑运营号：跳「新建/编辑运营号」表单页（figma 4255:7840 共用页；返回后 useFocusEffect 刷新列表） */
  const onEditPress = (item: OperatorItem) => {
    if (!item.operatorUserId) return;
    navigation.navigate('companyOperatorCreate', {
      operatorUserId: item.operatorUserId,
      nickname: item.shadowNickname ?? '',
      positions: item.positions?.length
        ? item.positions
        : (item.shadowPosition?.split(',').map(s => s.trim()).filter(Boolean) ?? []),
      role: item.role,
      bindUserId: item.bindUserId ?? undefined,
      bindName: item.bindName,
      bindAvatar: item.bindAvatar,
    });
  };

  // 职位编辑入口暂时统一隐藏。
  const showPositionEdit = false;

  const renderSeat = (item: OperatorItem, index: number) => {
    const vacant = item.isVacant === 1 || !item.bindUserId;
    const isMaster = item.role === 2;
    /** 职位列表（positions 数组优先，shadowPosition 逗号串兜底），分隔符「/」浅灰（figma） */
    const positions = item.positions?.length
      ? item.positions
      : (item.shadowPosition?.split(',').map(s => s.trim()).filter(Boolean) ?? []);
    return (
      <View key={item.operatorUserId} style={[styles.seatCard, index === 0 && styles.seatCardFirst]}>
        <View style={styles.seatMain}>
          <View>
            <AppImage
              source={{ uri: item.shadowAvatar || item.bindAvatar }}
              style={styles.seatAvatar}
              contentFit="cover"
              transition={150}
              recyclingKey={item.shadowAvatar || item.bindAvatar}
            />
            {isMaster && (
              <View style={styles.masterTag}>
                <Text style={styles.masterTagText}>超管</Text>
              </View>
            )}
          </View>
          <View style={styles.seatText}>
            <Text style={styles.seatName} numberOfLines={1}>
              {item.shadowNickname || '未命名运营号'}
            </Text>
            {positions.length > 0 && (
              <View style={styles.positionRow}>
                <PositionIcon />
                <Text style={styles.seatPosition} numberOfLines={1}>
                  {positions.map((p, i) => (
                    <React.Fragment key={`${p}-${i}`}>
                      {i > 0 && <Text style={styles.positionSlash}> / </Text>}
                      {p}
                    </React.Fragment>
                  ))}
                </Text>
              </View>
            )}
          </View>
        </View>
        {/* 绑定状态条（figma：已绑绿点 #36BE69 / 空置灰点 #6C6C6C + 黑字） */}
        <View style={styles.bindBar}>
          <View style={[styles.bindDot, { backgroundColor: vacant ? GRAY : GREEN }]} />
          <Text style={styles.bindBarText} numberOfLines={1}>
            {vacant ? '未绑定（空置中）' : `已绑定员工：${item.bindName || ''}`}
          </Text>
        </View>
        {/* 操作区（figma：图标20+文字14 竖排，居中 gap 67）；超管卡=编辑职位（单项居左）、普通卡=解除绑定/编辑职位/移交超管、空置卡=绑定员工+编辑职位 */}
        {(vacant || !isMaster || showPositionEdit) && (
        <View style={[styles.seatActions, isMaster && styles.seatActionsSingle]}>
          {vacant ? (
            <>
              <ActionItem icon={<BindIcon />} label="绑定员工" onPress={() => onBindPress(item)} disabled={submitting} />
              {showPositionEdit && <ActionItem icon={<EditIcon />} label="编辑职位" onPress={() => onEditPress(item)} disabled={submitting} />}
            </>
          ) : isMaster ? (
            // 超管卡：仅编辑职位（解除绑定业务上需先移交超管，不展示该入口）
            showPositionEdit && <ActionItem icon={<EditIcon />} label="编辑职位" onPress={() => onEditPress(item)} disabled={submitting} />
          ) : (
            <>
              <ActionItem icon={<UnbindIcon />} label="解除绑定" onPress={() => onUnbind(item)} disabled={submitting} />
              {showPositionEdit && <ActionItem icon={<EditIcon />} label="编辑职位" onPress={() => onEditPress(item)} disabled={submitting} />}
              <ActionItem icon={<TransferIcon />} label="移交超管" onPress={() => onTransfer(item)} disabled={submitting} />
            </>
          )}
        </View>
        )}
      </View>
    );
  };

  return (
    <SafeView backgroundColor="#F6F7FB">
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        {/* 席位卡（figma 渐变蓝 370×120，180° 垂直渐变；底部被第一张白卡压住 23px） */}
        <View style={styles.quotaCard}>
          <LinearGradient
            colors={['#2962D4', '#9EBEFF']}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
          <View style={styles.quotaRow}>
            <Text style={styles.quotaTitle}>企业运营号席位</Text>
            <Text style={styles.quotaNum}>
              <Text style={styles.quotaUsed}>{used}</Text>
              <Text style={styles.quotaTotal}>/{limit}</Text>
            </Text>
          </View>
          <View style={styles.quotaBarBg}>
            <View style={[styles.quotaBarFill, { width: `${Math.min((used / limit) * 100, 100)}%` }]} />
          </View>
          <Text style={styles.quotaTip}>免费上限 {limit} 个，扩容需联系管家由平台后台调整</Text>
        </View>

        {/* 席位列表（第一张白卡向上压住蓝卡 23px，figma 层叠设计） */}
        {loaded && list.length === 0 ? (
          <EmptyState variant="content" title="暂无运营号" />
        ) : (
          list.map((item, index) => renderSeat(item, index))
        )}
        <View style={styles.bottomPad} />
      </ScrollView>

      {/* 底部固定「+ 新建运营号」（figma 毛玻璃底栏 90 + 胶囊按钮 370×48） */}
      <View style={styles.footerBar}>
        <TouchableOpacity activeOpacity={0.85} style={styles.createBtn} onPress={onCreate}>
          <Text style={styles.createBtnText}>+ 新建运营号</Text>
        </TouchableOpacity>
      </View>

      {/* 员工选择弹层（空置席位绑定） */}
      <OperatorMemberPicker ref={pickerRef} onSelect={onMemberPicked} disabledUserIds={boundUserIds} />

      {/* 席位已满弹窗（figma 分组12「运营者席位已满」4152:8687：居中卡片 宽310 圆角20，
          左上X关闭 + 插画154×115 + 标题17 + 副文案12两行 + 主按钮260×40） */}
      <Modal
        visible={seatsFullVisible}
        transparent
        statusBarTranslucent
        animationType="fade"
        onRequestClose={() => setSeatsFullVisible(false)}
      >
        <View style={styles.seatsFullMask}>
          <View style={styles.seatsFullCard}>
            <TouchableOpacity
              style={styles.seatsFullClose}
              activeOpacity={0.7}
              onPress={() => setSeatsFullVisible(false)}
            >
              <Svg width={scaleSizeW(10)} height={scaleSizeW(10)} viewBox="0 0 10 10">
                <Path d="M1 1L9 9M9 1L1 9" stroke="#848494" strokeWidth={1.5} strokeLinecap="round" />
              </Svg>
            </TouchableOpacity>
            {/* 插画 154×115：设计稿位图 imageRef 已在 Figma 源文件失效，待设计师补切图后替换为 Image */}
            <View style={styles.seatsFullIllustration}>
              <Text style={styles.seatsFullEmoji}>👤</Text>
            </View>
            <Text style={styles.seatsFullTitle}>运营者席位已满</Text>
            <View style={styles.seatsFullDesc}>
              <Text style={styles.seatsFullDescText}>{`当前企业 ${limit} 个运营者名额已全部使用`}</Text>
              <Text style={styles.seatsFullDescText}>可释放闲置席位，或联系客服购买更多席位</Text>
            </View>
            <TouchableOpacity
              style={styles.seatsFullBtn}
              activeOpacity={0.8}
              onPress={() => setSeatsFullVisible(false)}
            >
              <Text style={styles.seatsFullBtnText}>我知道了</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

    </SafeView>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: scaleSizeW(16),
    paddingBottom: scaleSizeH(40),
  },
  quotaCard: {
    borderRadius: scaleSizeW(10),
    overflow: 'hidden',
    minHeight: scaleSizeH(120),
    paddingHorizontal: scaleSizeW(14),
    paddingVertical: scaleSizeH(14),
  },
  quotaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  quotaTitle: {
    fontSize: setSpText(15),
    fontWeight: '600',
    color: '#FFFFFF',
  },
  quotaNum: {
    fontSize: setSpText(12),
    color: 'rgba(255,255,255,0.5)',
  },
  quotaUsed: {
    fontSize: setSpText(17),
    fontWeight: '600',
    color: '#FFFFFF',
  },
  quotaTotal: {
    fontSize: setSpText(12),
    color: 'rgba(255,255,255,0.5)',
  },
  quotaBarBg: {
    height: scaleSizeH(8),
    borderRadius: scaleSizeW(90),
    backgroundColor: 'rgba(255,255,255,0.5)',
    marginTop: scaleSizeH(12),
    overflow: 'hidden',
  },
  quotaBarFill: {
    height: '100%',
    borderRadius: scaleSizeW(90),
    backgroundColor: '#FFFFFF',
  },
  quotaTip: {
    marginTop: scaleSizeH(10),
    fontSize: setSpText(12),
    color: 'rgba(255,255,255,0.85)',
  },
  seatCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: scaleSizeW(10),
    padding: scaleSizeW(14),
    marginTop: scaleSizeH(10),
  },
  /** 第一张白卡向上压住蓝卡 23px（figma 层叠设计：白卡 y232 vs 蓝卡底 255） */
  seatCardFirst: {
    marginTop: scaleSizeH(-23),
  },
  seatMain: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  seatAvatar: {
    width: scaleSizeW(48),
    height: scaleSizeW(48),
    borderRadius: scaleSizeW(24),
    borderWidth: 1,
    borderColor: '#D9D9D9',
    backgroundColor: '#F5F5F5',
  },
  seatText: {
    flex: 1,
    marginLeft: scaleSizeW(10),
  },
  seatName: {
    fontSize: setSpText(15),
    fontWeight: '500',
    color: '#000000',
    flexShrink: 1,
  },
  /** 超管标签（figma：实心橙底白字，叠在头像左下角 x+4 y 底 -5） */
  masterTag: {
    position: 'absolute',
    left: scaleSizeW(4),
    bottom: scaleSizeH(-5),
    paddingHorizontal: scaleSizeW(10),
    height: scaleSizeH(16),
    borderRadius: scaleSizeW(8),
    backgroundColor: ORANGE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  masterTagText: {
    fontSize: setSpText(10),
    fontWeight: '500',
    color: '#FFFFFF',
  },
  positionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: scaleSizeH(4),
    gap: scaleSizeW(3),
  },
  seatPosition: {
    fontSize: setSpText(12),
    lineHeight: setSpText(16),
    color: GRAY,
    flexShrink: 1,
  },
  positionSlash: {
    color: '#CCCCCC',
  },
  bindBar: {
    flexDirection: 'row',
    alignItems: 'center',
    height: scaleSizeH(26),
    borderRadius: scaleSizeW(13),
    backgroundColor: '#F6F7FB',
    marginTop: scaleSizeH(10),
    paddingHorizontal: scaleSizeW(10),
    gap: scaleSizeW(5),
  },
  /** 绑定状态点（已绑绿 #36BE69 / 空置灰 #6C6C6C） */
  bindDot: {
    width: scaleSizeW(6),
    height: scaleSizeW(6),
    borderRadius: scaleSizeW(3),
  },
  bindBarText: {
    fontSize: setSpText(12),
    color: '#000000',
    flexShrink: 1,
  },
  seatActions: {
    flexDirection: 'row',
    justifyContent: 'flex-start',
    alignItems: 'flex-start',
    marginTop: scaleSizeH(14),
    gap: scaleSizeW(67),
  },
  /** 超管卡仅「编辑职位」一个操作项，居中突兀改居左 */
  seatActionsSingle: {
    justifyContent: 'flex-start',
  },
  actionItem: {
    alignItems: 'center',
    gap: scaleSizeH(10),
    minWidth: scaleSizeW(56),
  },
  actionItemText: {
    fontSize: setSpText(14),
    color: GRAY,
  },
  bottomPad: {
    height: scaleSizeH(100),
  },
  footerBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: scaleSizeW(16),
    paddingTop: scaleSizeH(14),
    paddingBottom: scaleSizeH(28),
    backgroundColor: 'rgba(255,255,255,0.9)',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#ECEBEB',
  },
  createBtn: {
    height: scaleSizeH(48),
    borderRadius: scaleSizeW(90),
    backgroundColor: PRIMARY,
    alignItems: 'center',
    justifyContent: 'center',
  },
  createBtnText: {
    fontSize: setSpText(16),
    fontWeight: '600',
    color: '#FFFFFF',
  },
  /** 席位已满弹窗（figma 4152:8687/8688：遮罩黑50%，卡片宽310 圆角20 padding 15/20/20，阴影 #919DAB 5% blur5 y5） */
  seatsFullMask: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  seatsFullCard: {
    width: scaleSizeW(310),
    backgroundColor: '#FFFFFF',
    borderRadius: scaleSizeW(20),
    paddingTop: scaleSizeH(15),
    paddingHorizontal: scaleSizeW(20),
    paddingBottom: scaleSizeH(20),
    alignItems: 'center',
    shadowColor: '#919DAB',
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.05,
    shadowRadius: 5,
    // elevation 在卡片上（同 AppAlert）：无背景容器上 Android 阴影按矩形轮廓渲染会露出直角
    elevation: 2,
  },
  /** X 关闭：容器 40×40 padding15 自左对齐，图标 10×10 #848494 */
  seatsFullClose: {
    width: scaleSizeW(40),
    height: scaleSizeW(40),
    padding: scaleSizeW(15),
    alignSelf: 'flex-start',
  },
  /** 插画位 154×115（切图待补，暂 emoji 占位） */
  seatsFullIllustration: {
    width: scaleSizeW(154),
    height: scaleSizeH(115),
    alignItems: 'center',
    justifyContent: 'center',
  },
  seatsFullEmoji: {
    fontSize: setSpText(54),
  },
  /** 标题 17 #121212 lh24，marginTop 10 */
  seatsFullTitle: {
    marginTop: scaleSizeH(10),
    fontSize: setSpText(17),
    lineHeight: setSpText(24),
    color: '#121212',
  },
  /** 副文案两行 12 #A4A4A4 lh17 居中，marginTop 15 */
  seatsFullDesc: {
    marginTop: scaleSizeH(15),
    alignItems: 'center',
  },
  seatsFullDescText: {
    fontSize: setSpText(12),
    lineHeight: setSpText(17),
    color: '#A4A4A4',
    textAlign: 'center',
  },
  /** 主按钮 260×40 圆角90 主色，文字14 lh20，marginTop 20 */
  seatsFullBtn: {
    marginTop: scaleSizeH(20),
    width: scaleSizeW(260),
    height: scaleSizeH(40),
    borderRadius: scaleSizeW(90),
    backgroundColor: PRIMARY,
    alignItems: 'center',
    justifyContent: 'center',
  },
  seatsFullBtnText: {
    fontSize: setSpText(14),
    lineHeight: setSpText(20),
    color: '#FFFFFF',
  },
});
