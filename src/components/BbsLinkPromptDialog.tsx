import React, { useCallback, useSyncExternalStore } from 'react';
import { Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import AppImage from '@/components/AppImage';
import { CompanyVBadge } from '@/components/badge/UserBadge';
import { API } from '@/api';
import { navigationRef } from '@/route/navigationRef';
import { useUserStore } from '@/store/user';
import { transformDetail } from '@/pages/square/bbsDetail/detailTransform';
import { markBbsLinkPrompted, readClipboardBbsId } from '@/utils/clipboardLink';
import { scaleSizeH, scaleSizeW, setSpText } from '@/utils/screenUtils';

/**
 * 「剪贴板动态」提示弹窗（figma 原稿 488:4012）：
 * App 启动/回到前台检测到剪贴板有本站动态链接时，首页就绪后弹出；
 * 「查看动态」跳详情，「下次再说」关闭。展示即记已提示（同一链接只弹一次）。
 * 全局挂载 BbsLinkPromptHost，由 checkClipboardBbsLink 驱动。
 */

export interface BbsLinkPromptData {
  bbsId: string;
  authorName: string;
  authorAvatar: string;
  /** 作者企业名（无企业不渲染该行） */
  cpName?: string;
  /** 企业实地核查：金V，否则蓝V */
  cpGold?: boolean;
  /** 摘要（title 优先，无标题取正文去标签），2 行截断 */
  summary: string;
  /** 封面（视频为海报图；无图不渲染） */
  cover?: string;
}

let currentData: BbsLinkPromptData | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(l => l());
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const getSnapshot = () => currentData;

function showBbsLinkPrompt(data: BbsLinkPromptData) {
  console.log('[clipLink] 弹出动态弹窗', data.bbsId, data.summary.slice(0, 20));
  currentData = data;
  // 规则1：展示即标记已提示（无论用户点「查看动态」还是「下次再说」）
  markBbsLinkPrompted(data.bbsId);
  emit();
}

function dismissBbsLinkPrompt() {
  currentData = null;
  emit();
}

/** 检测在途/弹窗在展示时的重入门闩（AppState 高频触发，避免并发请求与叠弹） */
let checking = false;

/* ===== 页面避让（小红书「懂得让路与补弹」） ===== */
/** 黑名单页：登录/认证链路页不弹（启动页、隐私弹窗由 App.tsx 的 splashHidden+consented 门控） */
const SUPPRESS_ROUTES = new Set(['login', 'bindPhone']);
/** 避让期间暂存的待弹数据（离开黑名单页后 150ms 补弹；仅当前前台会话有效） */
let pendingData: BbsLinkPromptData | null = null;
let pendingTimer: ReturnType<typeof setTimeout> | null = null;
let navListenerAttached = false;

/** 挂导航监听：离开黑名单页时若存有待弹数据，延迟 150ms 补弹 */
function ensureNavListener() {
  if (navListenerAttached || !navigationRef.isReady()) return;
  navListenerAttached = true;
  navigationRef.addListener('state', () => {
    if (!pendingData) return;
    const route = navigationRef.getCurrentRoute();
    if (route && SUPPRESS_ROUTES.has(route.name)) return;
    const data = pendingData;
    pendingData = null;
    if (pendingTimer) clearTimeout(pendingTimer);
    pendingTimer = setTimeout(() => tryShow(data), 150);
  });
}

/** 展示前检查：黑名单页暂存避让；已停留在目标详情页不再提示（并记已弹，避免离开后再弹） */
function tryShow(data: BbsLinkPromptData) {
  ensureNavListener();
  const route = navigationRef.isReady() ? navigationRef.getCurrentRoute() : null;
  if (route && SUPPRESS_ROUTES.has(route.name)) {
    console.log('[clipLink] 页面避让：暂存待弹', route.name);
    pendingData = data;
    return;
  }
  if (route?.name === 'bbsDetail' && String((route.params as { id?: string } | undefined)?.id) === data.bbsId) {
    console.log('[clipLink] 已在目标详情页，不弹', data.bbsId);
    markBbsLinkPrompted(data.bbsId);
    return;
  }
  showBbsLinkPrompt(data);
}

/**
 * App 启动/回到前台时调用（规则5：调用方保证首页已就绪）：
 * 读剪贴板 → 过滤 → 校验动态存在/有权限（删除、无权限、失效不弹，规则3）→ 弹窗。
 */
export async function checkClipboardBbsLink() {
  console.log('[clipLink] check 触发', checking ? '(在途跳过)' : currentData ? '(弹窗展示中跳过)' : '');
  if (checking || currentData) return;
  checking = true;
  try {
    const id = await readClipboardBbsId();
    if (!id) return;
    const res = await API.square.bbsDetail({ bbsId: id }).catch(err => {
      console.log('[clipLink] 详情校验失败（删除/无权限/失效不弹，规则3）', err?.msg || err);
      return null;
    });
    if (!res?.data?.bbs) return;
    const d = transformDetail(res.data.bbs);
    // 自己发的动态不弹（小红书「不弹自己」后端按作者兜底，前端同判）
    const myId = useUserStore.getState().userInfo?.wqUser?.id;
    if (d.authorId && myId && d.authorId === myId) {
      console.log('[clipLink] 跳过：自己发布的动态', id);
      markBbsLinkPrompted(id);
      return;
    }
    const summary = (d.title || d.content.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' '))
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80);
    tryShow({
      bbsId: id,
      authorName: d.authorName || '用户',
      authorAvatar: d.authorAvatar,
      cpName: d.authorCompany || undefined,
      cpGold: Number(d.authorBadge?.cpLocationVerified) === 1,
      summary,
      cover: d.images[0],
    });
  } finally {
    checking = false;
  }
}

export function BbsLinkPromptHost() {
  const data = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  const openDetail = useCallback(() => {
    if (!data) return;
    const { bbsId } = data;
    dismissBbsLinkPrompt();
    if (navigationRef.isReady()) navigationRef.navigate('bbsDetail', { id: bbsId });
  }, [data]);

  if (!data) return null;

  return (
    <Modal visible transparent statusBarTranslucent animationType="fade" onRequestClose={dismissBbsLinkPrompt}>
      <View style={styles.mask}>
        <View style={styles.card}>
          <View style={styles.head}>
            <View style={styles.authorRow}>
              <AppImage
                source={data.authorAvatar ? { uri: data.authorAvatar } : require('@/assets/link/mock-avatar.png')}
                style={styles.avatar}
                contentFit="cover"
              />
              <View style={styles.authorCol}>
                <Text style={styles.nameLine} numberOfLines={1}>
                  <Text style={styles.name}>{data.authorName}</Text>
                  的动态
                </Text>
                {!!data.cpName && (
                  <View style={styles.cpRow}>
                    <Text style={styles.cpName} numberOfLines={1}>{data.cpName}</Text>
                    <CompanyVBadge gold={data.cpGold} size={12} />
                  </View>
                )}
              </View>
            </View>
            {!!data.summary && <Text style={styles.summary} numberOfLines={2}>{data.summary}</Text>}
            {!!data.cover && (
              <AppImage source={{ uri: data.cover }} style={styles.cover} contentFit="cover" transition={150} />
            )}
          </View>
          <View style={styles.btns}>
            <TouchableOpacity activeOpacity={0.85} style={styles.primaryBtn} onPress={openDetail}>
              <Text style={styles.primaryText}>查看动态</Text>
            </TouchableOpacity>
            <TouchableOpacity activeOpacity={0.7} style={styles.laterBtn} onPress={dismissBbsLinkPrompt}>
              <Text style={styles.laterText}>下次再说</Text>
            </TouchableOpacity>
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
  },
  card: {
    width: scaleSizeW(300),
    padding: scaleSizeW(14),
    gap: scaleSizeH(10),
    borderRadius: scaleSizeW(34),
    backgroundColor: '#FFFFFF',
    shadowColor: '#000000',
    shadowOpacity: 0.12,
    shadowRadius: 40,
    shadowOffset: { width: 0, height: 8 },
    elevation: 16,
  },
  head: {
    padding: scaleSizeW(8),
    gap: scaleSizeH(10),
  },
  authorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(10),
  },
  avatar: {
    width: scaleSizeW(37),
    height: scaleSizeW(37),
    borderRadius: scaleSizeW(18.5),
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#D9D9D9',
    backgroundColor: '#EAEAEA',
  },
  authorCol: { flex: 1, minWidth: 0 },
  nameLine: { fontSize: setSpText(14), lineHeight: setSpText(20), color: '#333333' },
  name: { fontWeight: '600' },
  cpRow: { flexDirection: 'row', alignItems: 'center', gap: scaleSizeW(3), marginTop: scaleSizeH(1) },
  cpName: { flexShrink: 1, fontSize: setSpText(12), lineHeight: setSpText(17), color: '#6C6C6C' },
  summary: {
    fontSize: setSpText(17),
    lineHeight: setSpText(25),
    letterSpacing: -0.4,
    color: '#000000',
  },
  cover: {
    width: scaleSizeW(256),
    height: scaleSizeW(256),
    borderRadius: scaleSizeW(10),
    backgroundColor: '#F6F7FB',
  },
  btns: { gap: scaleSizeH(10) },
  primaryBtn: {
    height: scaleSizeH(48),
    borderRadius: scaleSizeW(100),
    backgroundColor: '#2962D4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: { fontSize: setSpText(15), fontWeight: '500', color: '#FFFFFF' },
  laterBtn: {
    height: scaleSizeH(30),
    alignItems: 'center',
    justifyContent: 'center',
  },
  laterText: { fontSize: setSpText(15), color: '#6C6C6C' },
});
