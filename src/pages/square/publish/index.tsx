import React, { useEffect, useRef, useState } from 'react';
import { useHeaderHeight } from '@react-navigation/elements';
import {
  ActivityIndicator,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  LayoutAnimation,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  UIManager,
  useWindowDimensions,
  View,
} from 'react-native';
import { AppTextInput as TextInput, AppBottomSheetTextInput as BottomSheetTextInput } from '@/components/AppTextInput';
import { AppAlert } from '@/components/AppAlert';
import { useNavigation, useFocusEffect, useRoute, usePreventRemove, type RouteProp } from '@react-navigation/native';
import { type BottomSheetModal } from '@gorhom/bottom-sheet';
import Animated, { FadeInUp, FadeOut, FadeOutUp, Easing } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import LongHtmlView from '@/components/LongHtmlView';
import ImagePicker from 'react-native-image-crop-picker';
import { API } from '@/api';
import { ensureInteractVerified } from '@/utils/interactGuard';
import { extractMediaSrcs, isLongFormBbs, normalizeNewlines } from '@/utils/bbsContent';
import { htmlToPlainText } from '@/utils/htmlText';
import SafeView from '@/components/SafeView';
import { KAV_BEHAVIOR } from '@/utils/keyboard';
import AppBottomSheet from '@/components/AppBottomSheet';
import ImageUploader from '@/components/ImageUploader';
import VideoUploader from '@/components/VideoUploader';
import { storageUtils } from '@/utils/storage';
import { selectIsOperator, useUserStore } from '@/store/user';
import { getEditorResult } from '@/utils/editorBridge';
import { scaleSizeH, scaleSizeW } from '@/utils/screenUtils';
import { getFeedCoverHeight } from '@/utils/feedLayout';
import { uploadToOss } from '@/utils/ossUpload';
import { deleteDraft, getDraftOwnerId, saveDraft, selectDraftOwnerId } from '@/utils/draftStore';
import Toast from 'react-native-toast-message';
import { COVER_RATIO_KEY, COVER_TRANSFORM_KEY, COVER_URI_KEY } from './CoverSelect';
import { clampTopics, tipTopicOverLimit } from './topicLimit';
import type { RootStackParamList } from '@/route/map';

const PRIMARY = '#2962D4';
const TEXT_MAIN = '#000000';
const TEXT_SUB = '#6C6C6C';
const DIVIDER = '#EDECEC';
const TILE_BG = '#F5F5F5';
const CARD_BG = '#FFFFFF';
const INFO_BG = '#E3EDFF';

const MAX_IMAGES = 18;
const TITLE_LIMIT = 20;
const BODY_LIMIT = 1000;
/** 展开编辑时工具栏与键盘/屏边的间距（键盘弹出会盖住系统导航区，无需再留安全区） */
const EDIT_BOTTOM_GAP = scaleSizeH(26);
const LONG_BODY_LIMIT = 10000;
const GUIDE_SHOWN_KEY = 'publishGuideShown';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

function animateLayout() {
  LayoutAnimation.configureNext({
    duration: 280,
    create: { type: LayoutAnimation.Types.easeOut, property: LayoutAnimation.Properties.opacity },
    update: { type: LayoutAnimation.Types.spring, springDamping: 0.85 },
    delete: { type: LayoutAnimation.Types.easeIn, property: LayoutAnimation.Properties.opacity },
  });
}

/**
 * 富文本 → 纯文本（trim 后）。
 * 与后端字数校验口径一致：段落/换行边界各计 1 字符（插图片会把正文拆成多段，
 * 只剥标签会少算导致后端判超），实体解码。统计与编辑器计数器共用同一转换。
 */
function htmlToPlain(html: string): string {
  return htmlToPlainText(html).trim();
}

/** HTML 是否有实际内容（含图片/视频等媒体，不仅看纯文本） */
function htmlHasContent(html: string): boolean {
  if (!html) return false;
  if (/<(img|video)\b/i.test(html)) return true;
  return !!htmlToPlain(html);
}


type PublishTab = 'short' | 'video' | 'long';
type VisibilityKey = 'public' | 'mutual' | 'private';
type CommentKey = 'everyone' | 'fans' | 'mutual' | 'self';
type DeclareOption = 'none' | 'original' | 'reprint' | 'ai';

const TABS: { key: PublishTab; label: string }[] = [
  { key: 'short', label: '短图文' },
  { key: 'video', label: '视频' },
  { key: 'long', label: '长文' },
];

const VISIBILITY_ROW_LABEL: Record<VisibilityKey, string> = {
  public: '公开可见',
  mutual: '仅互关好友可见',
  private: '仅自己可见',
};
const VISIBILITY_OPTIONS: { key: VisibilityKey; label: string }[] = [
  { key: 'public', label: '公开·所有人可见' },
  { key: 'mutual', label: '仅互关好友可见' },
  { key: 'private', label: '私密·仅自己可见' },
];

const COMMENT_OPTIONS: { key: CommentKey; label: string; icon: number }[] = [
  { key: 'everyone', label: '所有人', icon: require('@/assets/publish/comment-all.png') },
  { key: 'fans', label: '仅粉丝', icon: require('@/assets/publish/comment-fans.png') },
  { key: 'mutual', label: '仅互关好友', icon: require('@/assets/publish/comment-mutual.png') },
  { key: 'self', label: '仅自己', icon: require('@/assets/publish/comment-self.png') },
];

const DECLARE_OPTION_LABEL: Record<DeclareOption, string> = {
  none: '无需声明',
  original: '原创声明',
  reprint: '内容为转载',
  ai: '含 AI 合成内容',
};

/** 前端选项 → 后端字段值（见 /publish/submit 接口文档） */
const VISIBILITY_MAP: Record<VisibilityKey, number> = { public: 0, mutual: 1, private: 2 };
const COMMENT_MAP: Record<CommentKey, number> = { everyone: 0, fans: 1, mutual: 2, self: 3 };
const DECLARATION_MAP: Record<DeclareOption, number> = {
  none: 0,
  original: 1,
  reprint: 2,
  ai: 3,
};

const ICONS = {
  add: require('@/assets/publish/add.png'),
  eye: require('@/assets/publish/eye.png'),
  declare: require('@/assets/publish/declare.png'),
  comment: require('@/assets/publish/comment.png'),
  sync: require('@/assets/publish/sync.png'),
  help: require('@/assets/publish/help.png'),
  tip: require('@/assets/publish/tip.png'),
  guideInfo: require('@/assets/publish/guide-info.png'),
  check: require('@/assets/publish/check.png'),
  back: require('@/assets/publish/back.png'),
  exitDiscard: require('@/assets/publish/exit-discard.png'),
  exitDraft: require('@/assets/publish/exit-draft.png'),
};

function ChevronRight({ size = 12, color = '#999999' }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M9 5l7 7-7 7" stroke={color} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

/** 正文放大/收起（与 editCard/CapCardEdit 同一份 figma 路径：↖↘ 对角展开；collapse 时水平翻转） */
function ExpandIcon({ size = 16, collapse = false }: { size?: number; collapse?: boolean }) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      style={collapse ? { transform: [{ scaleX: -1 }] } : undefined}
    >
      <Path
        d="M2.62577 1.99805C2.26792 1.99805 1.97783 2.28814 1.97783 2.64599V7.64554C1.97783 8.00339 2.26792 8.29349 2.62577 8.29349C2.98362 8.29349 3.27371 8.00339 3.27371 7.64554V2.64599L2.62577 3.29393H7.70933C8.06718 3.29393 8.35728 3.00384 8.35728 2.64599C8.35728 2.28814 8.06718 1.99805 7.70933 1.99805H2.62577ZM13.3755 14.0013C13.7333 14.0013 14.0234 13.7112 14.0234 13.3534V8.35381C14.0234 7.99597 13.7333 7.70587 13.3755 7.70587C13.0176 7.70587 12.7276 7.99597 12.7276 8.35381V13.3534L13.3755 12.7054H8.29193C7.93408 12.7054 7.64399 12.9955 7.64399 13.3534C7.64399 13.7112 7.93408 14.0013 8.29193 14.0013H13.3755Z"
        fill="#1A1A1A"
        stroke="#1A1A1A"
        strokeWidth={0.5}
      />
    </Svg>
  );
}

export default function Publish() {
  const navigation = useNavigation();
  const { width: SCREEN_W, height: SCREEN_H } = useWindowDimensions();
  const route = useRoute<RouteProp<RootStackParamList, 'publish'>>();
  const currentOwnerId = useUserStore(selectDraftOwnerId);
  const [ownerId] = useState(getDraftOwnerId);
  const draftParam = route.params?.draft?.ownerId === ownerId ? route.params.draft : undefined;
  const identityChanged = !ownerId || ownerId !== currentOwnerId || (!!route.params?.draft && !draftParam);
  const assertPublishIdentity = (token?: string | null) => {
    if (identityChanged || getDraftOwnerId() !== ownerId || (token && useUserStore.getState().token !== token)) {
      throw new Error('账号已变化，请返回草稿箱后重新打开');
    }
  };

  const [activeTab, setActiveTab] = useState<PublishTab>('short');
  const [images, setImages] = useState<string[]>([]);
  const [imgBusy, setImgBusy] = useState(false);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [videoBusy, setVideoBusy] = useState(false);
  const [videoLocalUri, setVideoLocalUri] = useState<string | null>(null);
  const [videoCover, setVideoCover] = useState<string | null>(null);
  const [coverUploading, setCoverUploading] = useState(false);
  const [videoRatio, setVideoRatio] = useState<'3:4' | '16:9'>('3:4');
  const [coverTransform, setCoverTransform] = useState<{ tx: number; ty: number; scale: number } | null>(null);
  const [videoTitle, setVideoTitle] = useState('');
  const [videoBody, setVideoBody] = useState('');
  const [longTitle, setLongTitle] = useState('');
  const [longHtml, setLongHtml] = useState('');
  const [longCover, setLongCover] = useState<string | null>(null);
  const [longCoverUploading, setLongCoverUploading] = useState(false);
  const [exitMenuVisible, setExitMenuVisible] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [bodyEditing, setBodyEditing] = useState(false);
  const [draftId, setDraftId] = useState<string | null>(draftParam?.id ?? null);
  const [editBbsId] = useState<number | undefined>(route.params?.editBbsId ?? draftParam?.bbsId);
  
  useEffect(() => {
    if (!draftParam) return;
    if (draftParam.draftType === 1) {
      setActiveTab('video');
      setVideoTitle(draftParam.title);
      setVideoBody(draftParam.content);
      if (draftParam.videoUrl) setVideoUrl(draftParam.videoUrl);
      setVideoLocalUri(draftParam.videoUri ?? null);
      setVideoCover(draftParam.videoCover ?? null);
      if (draftParam.videoRatio) setVideoRatio(draftParam.videoRatio);
      setCoverTransform(draftParam.coverTransform ?? null);
    } else if (draftParam.draftType === 2) {
      setActiveTab('long');
      setLongTitle(draftParam.title);
      setLongHtml(draftParam.content);
      setLongCover(draftParam.cover ?? null);
    } else {
      setActiveTab('short');
      setTitle(draftParam.title);
      setBody(draftParam.content);
      setImages(draftParam.images);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    // 编辑动态：走详情回显（imageList/videoList 为已上传 url 列表）
    if (draftParam || !editBbsId) return;
    API.bbs
      .bbsDetail({ bbsId: editBbsId })
      .then(res => {
        const d: any = res.data ?? {};
        const bbs = d.bbs ?? {};
        setTitle(bbs.title || '');
        // 纯文本正文回显：存储里的 <br>（含后端包裹的 \n）还原为输入框换行
        setBody(normalizeNewlines(bbs.content || ''));
        const toUrl = (o: any) => (typeof o === 'string' ? o : (o?.mdUrl ?? o?.url ?? ''));
        const imageList: string[] = (d.imageList ?? []).map(toUrl).filter(Boolean);
        const videoList: string[] = (d.videoList ?? []).map(toUrl).filter(Boolean);
        const coverUrl = bbs.coverUrl || bbs.posterUrl || null;
        const draftType = bbs.draftType == null ? null : Number(bbs.draftType);
        if (isLongFormBbs(bbs)) {
          setActiveTab('long');
          setLongTitle(bbs.title || '');
          setLongHtml(bbs.content || '');
          setLongCover(coverUrl);
          return;
        }
        setImages(imageList);
        if (draftType === 1 || (draftType == null && videoList.length > 0)) {
          setActiveTab('video');
          // 视频动态读到的是 videoTitle/videoBody，需单独回显（顶部 setTitle/setBody 只作用于短图文 tab）
          setVideoTitle(bbs.title || '');
          setVideoBody(normalizeNewlines(bbs.content || ''));
          setVideoUrl(videoList[0] || null);
          setVideoCover(coverUrl);
        }
      })
      .catch(() => { });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useFocusEffect(
    React.useCallback(() => {
      const ratio = storageUtils.getString(COVER_RATIO_KEY);
      if (ratio === '3:4' || ratio === '16:9') {
        setVideoRatio(ratio);
        storageUtils.remove(COVER_RATIO_KEY);
      }
      const coverUri = storageUtils.getString(COVER_URI_KEY);
      if (coverUri) {
        setVideoCover(coverUri);
        storageUtils.remove(COVER_URI_KEY);
        uploadCover(coverUri);
      }
      const transform = storageUtils.getObject<{ tx: number; ty: number; scale: number }>(COVER_TRANSFORM_KEY);
      if (transform) {
        setCoverTransform(transform);
        storageUtils.remove(COVER_TRANSFORM_KEY);
      }
      const editorHtml = getEditorResult();
      if (editorHtml !== null) {
        setLongHtml(editorHtml);
      }
    }, []),
  );

  const [visibility, setVisibility] = useState<VisibilityKey>('public');
  const [declareOption, setDeclareOption] = useState<DeclareOption>('none');
  const [reprintSource, setReprintSource] = useState('');
  const [reprintDraft, setReprintDraft] = useState('');
  const [commentWho, setCommentWho] = useState<CommentKey>('everyone');
  const { userInfo, setUserInfo } = useUserStore();
  /** 当前是否运营号身份（PRD V3.0：运营号禁发私密、有同步开关；个人号隐藏同步开关） */
  const isOperator = useUserStore(selectIsOperator);
  // 运营号禁私密（后端 /publish/submit|update 也拦截 visibility=2）：兜底强制公开
  useEffect(() => {
    if (isOperator && visibility === 'private') setVisibility('public');
  }, [isOperator, visibility]);
  /** 可见范围选项：运营号隐藏「私密·仅自己可见」 */
  const visibilityOptions = isOperator
    ? VISIBILITY_OPTIONS.filter(o => o.key !== 'private')
    : VISIBILITY_OPTIONS;
  /**
   * 同步开关初值 = 服务端默认值 aiConnectDefault（与「隐私与权限 > AI产业连接」同一开关）。
   * 发布页的单条调整只影响本次发布，不持久化（设置页文案：不会改默认值）；
   * 引导弹窗的「默认开启/保持关闭」才是保存默认值（chooseSyncDefault 会同步服务端）。
   * 服务端无值（首次使用）默认关并弹引导询问。
   */
  const [syncOn, setSyncOnState] = useState(() => {
    const server = useUserStore.getState().userInfo?.wqUser?.aiConnectDefault;
    return server === undefined ? false : Number(server) === 1;
  });
  const setSyncOn = (enabled: boolean) => {
    setSyncOnState(enabled);
  };
  const [aiHelpVisible, setAiHelpVisible] = useState(false);

  const visibilityRef = useRef<BottomSheetModal>(null);
  const declareRef = useRef<BottomSheetModal>(null);
  const reprintRef = useRef<BottomSheetModal>(null);
  const commentRef = useRef<BottomSheetModal>(null);
  const [entryDialog, setEntryDialog] = useState<'ask' | 'onConfirm' | 'offConfirm' | null>(null);
  const syncRowRef = useRef<View>(null);
  const overlayRef = useRef<View>(null);
  const probeRef = useRef<View>(null);
  const headerHeight = useHeaderHeight();
  const [syncHole, setSyncHole] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  /**
   * 展开编辑输入区高度：纯 flex 自适应（bodyEditingContent flex:1 + 输入框 flex:1），
   * KAV/resize 缩出多少视口就填多少，不做人工测量换算——实测 onLayout 链在部分机型
   * （iPhone 17 真机 iOS 26）会拿到过期值，导致键盘上方留出一大块空白。
   */

  /**
   * 镂空区 = 同步行窗口坐标 + 坐标系偏移 - 遮罩窗口原点。
   * Fabric 新架构下页面元素的 measureInWindow 是相对 React 根视图（缺导航头高度），
   * 用页面顶部探针自动标定：探针真实窗口 y = headerHeight，实测 py 与之差即偏移（双端自适应）。
   */
  const measureSyncHole = React.useCallback((onDone: (hole: { x: number; y: number; width: number; height: number } | null) => void) => {
    const row = syncRowRef.current;
    const box = overlayRef.current;
    const probe = probeRef.current;
    if (!row || !box || !probe) {
      onDone(null);
      return;
    }
    probe.measureInWindow((px, py) => {
      row.measureInWindow((rx, ry, rw, rh) => {
        box.measureInWindow((bx, by) => {
          const offsetY = headerHeight - py;
          onDone({
            x: rx - bx - scaleSizeW(7),
            y: ry + offsetY - by - scaleSizeH(8),
            width: rw + scaleSizeW(14),
            height: rh + scaleSizeH(16),
          });
        });
      });
    });
  }, [headerHeight]);

  useEffect(() => {
    // 同步引导仅运营号身份需要（个人号已隐藏同步开关，PRD V3.0）
    if (!isOperator) return;
    if (storageUtils.getString(GUIDE_SHOWN_KEY)) return;
    const timer = setTimeout(() => {
      measureSyncHole(hole => {
        if (hole) setSyncHole(hole);
        setEntryDialog('ask');
      });
    }, 350);
    return () => clearTimeout(timer);
  }, [measureSyncHole, isOperator]);

  // 弹窗展示期间同步行位置若因字体/图片异步加载而变化，实时校正镂空
  useEffect(() => {
    if (!entryDialog) return;
    const raf = requestAnimationFrame(() => {
      measureSyncHole(hole => {
        if (hole) setSyncHole(hole);
      });
    });
    return () => cancelAnimationFrame(raf);
  }, [entryDialog, measureSyncHole]);

  const chooseSyncDefault = (enabled: boolean) => {
    storageUtils.set(GUIDE_SHOWN_KEY, '1');
    setSyncOn(enabled);
    setEntryDialog(enabled ? 'onConfirm' : 'offConfirm');
    // 同步服务端默认值（与「隐私与权限 > AI产业连接」同一开关）：乐观更新，失败回滚
    if (userInfo?.wqUser) {
      const prev = userInfo.wqUser.aiConnectDefault;
      const next = enabled ? 1 : 0;
      setUserInfo({ ...userInfo, wqUser: { ...userInfo.wqUser, aiConnectDefault: next } });
      API.user
        .baseUpdate({ aiConnectDefault: next })
        .then(res => {
          if (res.code !== '200') throw new Error(res.msg || 'error');
        })
        .catch(() => {
          const cur = useUserStore.getState().userInfo;
          if (cur?.wqUser) {
            setUserInfo({ ...cur, wqUser: { ...cur.wqUser, aiConnectDefault: prev } });
          }
        });
    }
  };

  const enableSyncOnce = () => {
    setSyncOnState(true);
    setEntryDialog(null);
  };

  const declareLabel = () => {
    if (declareOption === 'none') return '无需声明';
    if (declareOption === 'reprint' && reprintSource) return `转载·${reprintSource}`;
    return DECLARE_OPTION_LABEL[declareOption];
  };

  const onVideoChange = (url: string | null) => {
    if (url !== videoUrl) {
      setVideoCover(null);
      setCoverTransform(null);
    }
    setVideoUrl(url);
    if (!url) setVideoLocalUri(null);
  };

  const uploadCover = (uri: string) => {
    setCoverUploading(true);
    uploadToOss(uri, 'image/jpeg')
      .then(url => setVideoCover(prev => (prev === uri ? url : prev)))
      .catch(() => undefined)
      .finally(() => setCoverUploading(false));
  };

  const openCoverSelect = () => {
    if (!videoLocalUri) return;
    Keyboard.dismiss();
    (navigation as any).navigate('publishCover', {
      videoUri: videoLocalUri,
      ratio: videoRatio,
      title: videoTitle,
    });
  };

  const hasContent = () =>
    images.length > 0 ||
    !!videoUrl ||
    !!title.trim() ||
    !!body.trim() ||
    !!videoTitle.trim() ||
    !!videoBody.trim() ||
    !!longTitle.trim() ||
    htmlHasContent(longHtml) ||
    !!longCover;

  const clearAll = () => {
    setImages([]);
    setVideoUrl(null);
    setVideoLocalUri(null);
    setVideoCover(null);
    setCoverTransform(null);
    setTitle('');
    setBody('');
    setVideoTitle('');
    setVideoBody('');
    setLongTitle('');
    setLongHtml('');
    setLongCover(null);
  };

  const [allowLeave, setAllowLeave] = useState(false);
  const pendingActionRef = useRef<any>(null);

  const setActiveBody = activeTab === 'video' ? setVideoBody : setBody;
  const bodyInputRef = useRef<TextInput>(null);
  /** 正文最近一次光标位置（onSelectionChange 维护；null=从未聚焦过，按文末插入） */
  const bodySelectionRef = useRef<{ start: number; end: number } | null>(null);
  /** 受控 selection：插入话题后把光标落到 # 之后，原生应用一次即释放（避免锁死用户移动光标） */
  const [bodySelection, setBodySelection] = useState<{ start: number; end: number } | undefined>(undefined);
  const publishActionRef = useRef<() => void>(() => {});

  const openLongEditor = (insertOnMount?: string) => {
    Keyboard.dismiss();
    (navigation as any).navigate('publishLongText', {
      initialHtml: longHtml || undefined,
      insertOnMount,
    });
  };

  const onPickLongCover = async () => {
    Keyboard.dismiss();
    try {
      const image = await ImagePicker.openPicker({
        width: 600,
        height: 800,
        cropping: true,
        compressImageQuality: 0.8,
      });
      const uri = image.path;
      setLongCover(uri);
      setLongCoverUploading(true);
      uploadToOss(uri, image.mime || 'image/jpeg')
        .then(url => setLongCover(prev => (prev === uri ? url : prev)))
        .catch(() => {
          setLongCover(prev => (prev === uri ? null : prev));
          AppAlert.alert('提示', '封面上传失败，请重新选择');
        })
        .finally(() => setLongCoverUploading(false));
    } catch {
      // 用户取消选图
    }
  };

  const insertActiveBody = (insert: string) => {
    // 在光标处插入（点话题按钮时焦点在按钮上，正文已 blur，光标取自 onSelectionChange 缓存）；
    // 有选区时替换选区内容
    const sel = bodySelectionRef.current;
    const cur = activeTab === 'video' ? videoBody : body;
    const start = sel ? Math.min(Math.min(sel.start, sel.end), cur.length) : cur.length;
    const end = sel ? Math.min(Math.max(sel.start, sel.end), cur.length) : cur.length;
    setActiveBody(prev => {
      const s = sel ? Math.min(start, prev.length) : prev.length;
      const e = sel ? Math.min(end, prev.length) : prev.length;
      const room = BODY_LIMIT - (prev.length - (e - s));
      if (room <= 0) return prev;
      return prev.slice(0, s) + insert.slice(0, room) + prev.slice(e);
    });
    // 光标移到插入内容之后（未聚焦过则落在文末）
    setBodySelection({ start: Math.min(start + insert.length, BODY_LIMIT), end: Math.min(start + insert.length, BODY_LIMIT) });
  };

  const enterBodyEditing = (insert?: string) => {
    if (insert) insertActiveBody(insert);
    animateLayout();
    setBodyEditing(true);
    // 展开后输入框随容器切换会重挂载，等落位后再聚焦弹键盘（过早聚焦会被重挂载顶掉）
    setTimeout(() => bodyInputRef.current?.focus(), 300);
  };

  const exitBodyEditing = () => {
    animateLayout();
    Keyboard.dismiss();
    setBodyEditing(false);
  };

  usePreventRemove(!identityChanged && !allowLeave && (bodyEditing || hasContent()), ({ data }) => {
    if (bodyEditing) {
      exitBodyEditing();
      return;
    }
    pendingActionRef.current = data.action;
    setExitMenuVisible(true);
  });

  useEffect(() => {
    if (!bodyEditing || identityChanged) {
      navigation.setOptions({
        title: '统一发布',
        headerBackVisible: true,
        headerLeft: undefined,
        headerRight: undefined,
        unstable_headerLeftItems: undefined,
        unstable_headerRightItems: undefined,
      });
      return;
    }
    // 全屏编辑模式：用 header items 配置，hidesSharedBackground 去掉文字按钮的玻璃效果
    // 注意：hidesSharedBackground 仅 iOS 18+ 生效
    navigation.setOptions({
      title: '',
      headerBackVisible: false,
      // header items 仅支持 iOS；安卓使用系统导航头的左右按钮。
      headerLeft: Platform.OS === 'android' ? () => (
        <TouchableOpacity hitSlop={8} onPress={exitBodyEditing}>
          <Text style={styles.headerActionText}>取消</Text>
        </TouchableOpacity>
      ) : undefined,
      headerRight: Platform.OS === 'android' ? () => (
        <TouchableOpacity hitSlop={8} onPress={() => publishActionRef.current()}>
          <Text style={[styles.headerActionText, styles.headerDoneText]}>发布</Text>
        </TouchableOpacity>
      ) : undefined,
      unstable_headerLeftItems: () => [
        {
          type: 'custom',
          element: (
            <TouchableOpacity hitSlop={8} onPress={exitBodyEditing}>
              <Text style={styles.headerActionText}>取消</Text>
            </TouchableOpacity>
          ),
          hidesSharedBackground: true,
        },
      ],
      unstable_headerRightItems: () => [
        {
          type: 'custom',
          element: (
            <TouchableOpacity hitSlop={8} onPress={() => publishActionRef.current()}>
              <Text style={[styles.headerActionText, styles.headerDoneText]}>发布</Text>
            </TouchableOpacity>
          ),
          hidesSharedBackground: true,
        },
      ],
    });
  }, [bodyEditing, identityChanged, navigation]);

  useEffect(() => {
    if (!allowLeave) return;
    const action = pendingActionRef.current;
    pendingActionRef.current = null;
    if (action) {
      navigation.dispatch(action);
    } else {
      navigation.goBack();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowLeave]);

  const onExitDiscard = () => {
    setExitMenuVisible(false);
    clearAll();
    setAllowLeave(true);
  };


  const onExitDraft = () => {
    setExitMenuVisible(false);
    if (activeTab === 'short' && images.length === 0) {
      AppAlert.alert('提示', '短图文至少需要一张图片才能存草稿');
      return;
    }
    if (activeTab === 'video' && !videoUrl) {
      AppAlert.alert('提示', '视频动态至少需要上传一个视频才能存草稿');
      return;
    }
    if (activeTab === 'long') {
      if (!longCover) {
        AppAlert.alert('提示', '长文需要添加封面才能存草稿');
        return;
      }
      if (!longTitle.trim() && !htmlHasContent(longHtml)) {
        AppAlert.alert('提示', '长文至少需要填写标题或正文才能存草稿');
        return;
      }
    }
    if (!ownerId || ownerId !== getDraftOwnerId()) {
      AppAlert.alert('提示', '账号已变化，请返回草稿箱后重新打开');
      return;
    }
    const id = draftId ?? `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const saved = saveDraft({
      id,
      ownerId,
      draftType: activeTab === 'video' ? 1 : activeTab === 'long' ? 2 : 0,
      title: activeTab === 'video' ? videoTitle : activeTab === 'long' ? longTitle : title,
      content: activeTab === 'video' ? videoBody : activeTab === 'long' ? longHtml : body,
      images,
      videoUri: videoLocalUri ?? undefined,
      videoUrl: videoUrl ?? undefined,
      videoCover: videoCover ?? undefined,
      cover: activeTab === 'long' ? longCover ?? undefined : undefined,
      bbsId: editBbsId,
      videoRatio,
      coverTransform,
      updatedAt: Date.now(),
    });
    if (!saved) return;
    setDraftId(id);
    clearAll();
    AppAlert.alert('提示', '已存入草稿箱', [{ text: '知道了', onPress: () => setAllowLeave(true) }]);
  };

  const openSheet = (target: React.RefObject<BottomSheetModal | null>) => {
    Keyboard.dismiss();
    target.current?.present();
  };

  const openReprint = () => {
    setReprintDraft(reprintSource);
    reprintRef.current?.present();
  };

  const confirmReprint = () => {
    Keyboard.dismiss();
    // 批注 #10：选了转载必填转载来源（校验只在「完成/键盘提交」触发，返回不做校验）
    if (!reprintDraft.trim()) {
      Toast.show({ type: 'info', text1: '请输入转载来源' });
      return;
    }
    setReprintSource(reprintDraft.trim());
    setDeclareOption('reprint');
    reprintRef.current?.dismiss();
  };

  /** 转载来源「返回」= 取消：收起键盘直接关闭，不校验也不应用输入（草稿下次打开时重置为已保存来源） */
  const cancelReprint = () => {
    Keyboard.dismiss();
    reprintRef.current?.dismiss();
  };

  /** 媒体列表：对齐后端 WqUserMediaLink 结构；全量传已上传（有 url）的媒体 */
  const onPublish = async () => {
    const activeTitle = activeTab === 'video' ? videoTitle : activeTab === 'long' ? longTitle : title;
    const activeContent = activeTab === 'video' ? videoBody : activeTab === 'long' ? longHtml : body;
    if (activeTab === 'short') {
      if (images.length === 0) {
        AppAlert.alert('提示', '请添加图片');
        return;
      }
      if (!activeContent.trim()) {
        AppAlert.alert('提示', '请填写正文');
        return;
      }
    }
    if (activeTab === 'video') {
      if (!videoUrl) {
        AppAlert.alert('提示', '请先上传视频');
        return;
      }
      if (!activeContent.trim()) {
        AppAlert.alert('提示', '请填写正文');
        return;
      }
    }
    if (activeTab === 'long') {
      if (!longCover) {
        AppAlert.alert('提示', '请添加封面');
        return;
      }
      if (longCoverUploading) {
        AppAlert.alert('提示', '封面上传中，请稍候');
        return;
      }
      if (!longTitle.trim()) {
        AppAlert.alert('提示', '请填写标题');
        return;
      }
      if (!htmlHasContent(longHtml)) {
        AppAlert.alert('提示', '请填写正文');
        return;
      }
      if ([...htmlToPlain(longHtml)].length > LONG_BODY_LIMIT) {
        AppAlert.alert('提示', `正文最多${LONG_BODY_LIMIT}字`);
        return;
      }
      if (extractMediaSrcs(longHtml, 'img').length > 20) {
        AppAlert.alert('提示', '长文图片最多20张');
        return;
      }
      if (extractMediaSrcs(longHtml, 'video').length > 5) {
        AppAlert.alert('提示', '长文内嵌视频最多5个');
        return;
      }
    }
    if ([...activeTitle].length > TITLE_LIMIT) {
      AppAlert.alert('提示', '标题最多20字');
      return;
    }
    if (imgBusy) {
      AppAlert.alert('提示', '图片上传中或存在上传失败，请稍候');
      return;
    }
    if (videoBusy) {
      AppAlert.alert('提示', '视频上传中或存在上传失败，请稍候');
      return;
    }
    if (activeTab === 'video' && coverUploading) {
      AppAlert.alert('提示', '封面上传中，请稍候');
      return;
    }
    if (publishing) return;
    setPublishing(true);

    try {
      assertPublishIdentity();
      const publishToken = useUserStore.getState().token;
      // 草稿、编辑等入口也必须校验；取消绑定时保留当前内容。
      if (!(await ensureInteractVerified())) return;
      assertPublishIdentity(publishToken);
      let videoCoverUrl: string | undefined;
      if (activeTab === 'video' && videoCover) {
        videoCoverUrl = videoCover.startsWith('http')
          ? videoCover
          : await uploadToOss(videoCover, 'image/jpeg');
      }
      let longCoverUrl: string | undefined;
      if (activeTab === 'long' && longCover) {
        longCoverUrl = longCover.startsWith('http')
          ? longCover
          : await uploadToOss(longCover, 'image/jpeg');
      }
      // 长文：正文内嵌图片/视频提取后随 images/videos 上报（后端落媒体库 + 内容安全审核）
      const submitImages = activeTab === 'long' ? extractMediaSrcs(longHtml, 'img') : images;
      const submitVideos = activeTab === 'long' ? extractMediaSrcs(longHtml, 'video') : undefined;
      // 验证弹窗、封面上传期间可能切号；提交前再次确认 token 与草稿归属。
      assertPublishIdentity(publishToken);
      if (editBbsId) {
        // 编辑：/publish/update（媒体全量替换语义，传了就覆盖）
        const res = await API.bbs.update({
          bbsId: editBbsId,
          draftType: activeTab === 'video' ? 1 : activeTab === 'long' ? 2 : 0,
          title: activeTitle.trim(),
          content: activeContent.trim(),
          images: submitImages,
          videos: submitVideos,
          videoUrl: activeTab === 'video' ? videoUrl ?? undefined : undefined,
          videoCover: activeTab === 'long' ? longCoverUrl : videoCoverUrl,
          boardType: 0,
          visibility: VISIBILITY_MAP[visibility],
          commentScope: COMMENT_MAP[commentWho],
          declaration: DECLARATION_MAP[declareOption],
          source: declareOption === 'reprint' ? reprintSource.trim() || undefined : undefined,
          // PRD V3.0：同步到「正在发生」仅运营号；个人号固定不同步
          aiConnectEnabled: isOperator ? (syncOn ? 1 : 0) : 0,
        });
        if (res.code !== '200') return;
        if (draftId && ownerId) deleteDraft(draftId, ownerId);
        if (getDraftOwnerId() !== ownerId || useUserStore.getState().token !== publishToken) return;
        AppAlert.alert('提示', res.data?.statusMsg || '修改成功', [
          { text: '知道了', onPress: () => setAllowLeave(true) },
        ]);
      } else {
        // 新发布：/publish/submit（draftType: 0图文/1视频/2长文）
        const res = await API.bbs.push({
          draftType: activeTab === 'video' ? 1 : activeTab === 'long' ? 2 : 0,
          title: activeTitle.trim(),
          content: activeContent.trim(),
          images: submitImages,
          videos: submitVideos,
          videoUrl: activeTab === 'video' ? videoUrl ?? undefined : undefined,
          videoCover: activeTab === 'long' ? longCoverUrl : videoCoverUrl,
          boardType: 0,
          visibility: VISIBILITY_MAP[visibility],
          commentScope: COMMENT_MAP[commentWho],
          declaration: DECLARATION_MAP[declareOption],
          source: declareOption === 'reprint' ? reprintSource.trim() || undefined : undefined,
          // PRD V3.0：同步到「正在发生」仅运营号；个人号固定不同步
          aiConnectEnabled: isOperator ? (syncOn ? 1 : 0) : 0,
        });
        if (res.code !== '200') return;
        if (draftId && ownerId) deleteDraft(draftId, ownerId);
        if (getDraftOwnerId() !== ownerId || useUserStore.getState().token !== publishToken) return;
        AppAlert.alert('提示', res.data?.statusMsg || '发布成功', [
          {
            text: '知道了',
            onPress: () => {
              clearAll();
              setAllowLeave(true);
            },
          },
        ]);
      }
    } catch (e: any) {
      // 业务错误已由请求拦截器提示，网络/上传等未提示错误才在页面兜底。
      if (!e?.errorPresented) {
        AppAlert.alert('发布失败', e?.msg || e?.message || '请稍后重试');
      }
    } finally {
      setPublishing(false);
    }
  };

  useEffect(() => {
    publishActionRef.current = onPublish;
  });

  const renderSegment = () => (
    <View style={styles.segment}>
      {TABS.map(tab => {
        const active = tab.key === activeTab;
        return (
          <TouchableOpacity
            key={tab.key}
            style={[styles.segmentItem, active && styles.segmentItemActive]}
            activeOpacity={0.8}
            onPress={() => setActiveTab(tab.key)}
          >
            <Text style={styles.segmentText}>{tab.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );

  /** 正文工具栏（话题 + 展开/收起）：非编辑态跟在输入框下方，编辑态固定在键盘上方 */
  const renderBodyToolbar = () => (
    <View style={styles.bodyToolbar}>
      <TouchableOpacity
        style={styles.toolBtn}
        activeOpacity={0.8}
        onPress={() => {
          insertActiveBody('#');
          bodyInputRef.current?.focus();
        }}
      >
        <Text style={styles.toolBtnStrong}>#</Text>
        <Text style={styles.toolBtnText}>话题</Text>
      </TouchableOpacity>
      <TouchableOpacity
        style={styles.expandBtn}
        activeOpacity={0.8}
        onPress={() => bodyEditing ? exitBodyEditing() : enterBodyEditing()}
      >
        <ExpandIcon collapse={bodyEditing} />
      </TouchableOpacity>
    </View>
  );

  const renderTextFields = (
    value: string,
    onChange: (v: string) => void,
    bodyValue: string,
    onBodyChange: (v: string) => void,
  ) => {
    return (
      <>
        {!bodyEditing ?
          <Animated.View
            key="title-row-section"
            entering={FadeInUp.duration(250).delay(20).easing(Easing.out(Easing.cubic))}
            exiting={FadeOutUp.duration(180).easing(Easing.in(Easing.cubic))}
          >
            <View style={styles.titleRow}>
              <TextInput
                style={styles.titleInput}
                placeholder="添加标题"
                placeholderTextColor={TEXT_SUB}
                value={value}
                onChangeText={v => onChange(v.slice(0, TITLE_LIMIT))}
                multiline={false}
                numberOfLines={1}
              />
              <Text style={[styles.titleCount, [...value].length > TITLE_LIMIT && styles.titleCountOver]}>
                {[...value].length}/{TITLE_LIMIT}
              </Text>
            </View>
            <View style={styles.divider} />
          </Animated.View>
          : null}
        <TextInput
          ref={bodyInputRef}
          style={bodyEditing ? styles.bodyEditingInput : styles.bodyInput}
          placeholder="添加正文..."
          placeholderTextColor={TEXT_SUB}
          multiline
          // iOS 不需要「完成」辅助栏：多行输入本身有换行键，展开态点「收起」即可退出
          hideDoneAccessory
          scrollEnabled
          value={bodyValue}
          selection={bodySelection}
          onSelectionChange={e => {
            // 话题按钮按光标插入用：缓存最新光标位置
            bodySelectionRef.current = e.nativeEvent.selection;
            // 受控 selection 已被原生应用/被用户改变后释放，避免光标被锁死
            if (bodySelection) setBodySelection(undefined);
          }}
          onChangeText={v => {
            // 话题输入拦截：超长截断 + 提示（2 秒节流）；JS 限长替代原生 maxLength（避免拼音组合被提前截断）
            const r = clampTopics(v.slice(0, BODY_LIMIT));
            if (r.clamped) tipTopicOverLimit();
            onBodyChange(r.text);
          }}
        />
        {!bodyEditing && renderBodyToolbar()}
      </>
    );
  };

  const renderLongSection = () => {
    const hasLongBody = htmlHasContent(longHtml);
    return (
      <>
        <Animated.View
          key="long-cover-section"
          entering={FadeInUp.duration(250).delay(20).easing(Easing.out(Easing.cubic))}
          exiting={FadeOutUp.duration(180).easing(Easing.in(Easing.cubic))}
        >
          <TouchableOpacity
            style={styles.longCoverTile}
            activeOpacity={0.8}
            onPress={onPickLongCover}
          >
            {longCover ? (
              <>
                <Image source={{ uri: longCover }} style={styles.longCoverImage} resizeMode="cover" />
                {longCoverUploading && (
                  <View style={styles.coverLoading}>
                    <ActivityIndicator color="#FFFFFF" size="small" />
                  </View>
                )}
              </>
            ) : (
              <>
                <Image source={ICONS.add} style={styles.mediaAddIcon} />
                <Text style={styles.videoCoverText}>添加封面</Text>
              </>
            )}
          </TouchableOpacity>
        </Animated.View>
        <Animated.View
          key="long-title-section"
          entering={FadeInUp.duration(250).delay(20).easing(Easing.out(Easing.cubic))}
          exiting={FadeOutUp.duration(180).easing(Easing.in(Easing.cubic))}
        >
          <View style={styles.titleRow}>
            <TextInput
              style={styles.titleInput}
              placeholder="添加标题"
              placeholderTextColor={TEXT_SUB}
              value={longTitle}
              onChangeText={v => setLongTitle(v.slice(0, TITLE_LIMIT))}
              multiline={false}
              numberOfLines={1}
            />
            <Text style={[styles.titleCount, [...longTitle].length > TITLE_LIMIT && styles.titleCountOver]}>
              {[...longTitle].length}/{TITLE_LIMIT}
            </Text>
          </View>
          <View style={styles.divider} />
        </Animated.View>
        <TouchableOpacity
          activeOpacity={0.9}
          onPress={() => openLongEditor()}
          style={styles.longPreview}
        >
          {hasLongBody ? (
            <>
              <LongHtmlView
                contentWidth={SCREEN_W - scaleSizeW(32)}
                html={longHtml}
                baseStyle={styles.longPreviewBase}
              />
              {[...htmlToPlain(longHtml)].length > 200 && (
                <View style={styles.longPreviewMask}>
                  <Text style={styles.longPreviewMore}>查看全文</Text>
                </View>
              )}
            </>
          ) : (
            <Text style={styles.longPlaceholder}>添加正文...</Text>
          )}
        </TouchableOpacity>
        <View style={styles.bodyToolbar}>
          <TouchableOpacity
            style={styles.toolBtn}
            activeOpacity={0.8}
            onPress={() => openLongEditor('#')}
          >
            <Text style={styles.toolBtnStrong}>#</Text>
            <Text style={styles.toolBtnText}>话题</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.expandBtn}
            activeOpacity={0.8}
            onPress={() => openLongEditor()}
          >
            <ExpandIcon />
          </TouchableOpacity>
        </View>
      </>
    );
  };

  const renderVideoSection = () => {
    const videoSize = {
      width: scaleSizeW(110),
      height: getFeedCoverHeight(scaleSizeW(110), '3:4'),
    };
    const previewSize = {
      width: scaleSizeW(110),
      height: getFeedCoverHeight(scaleSizeW(110), videoRatio),
    };
    const hasCover = !!videoCover;
    const coverContent = videoCover ? (
      <Image source={{ uri: videoCover }} style={previewSize} resizeMode="cover" />
    ) : (
      <>
        <Image source={ICONS.add} style={styles.mediaAddIcon} />
        <Text style={styles.videoCoverText}>添加封面</Text>
      </>
    );
    return (
      <View style={styles.videoRow}>
        <VideoUploader
          value={videoUrl}
          onChange={onVideoChange}
          onPick={setVideoLocalUri}
          onBusyChange={setVideoBusy}
          width={videoSize.width}
          height={videoSize.height}
        />
        {videoUrl && (
          <TouchableOpacity
            style={[styles.videoCoverTile, previewSize, hasCover && styles.videoCoverTileFilled]}
            activeOpacity={0.8}
            onPress={openCoverSelect}
          >
            {coverContent}
            {hasCover && (
              <View style={styles.coverEditBtn}>
                <Text style={styles.coverEditText}>更改封面</Text>
              </View>
            )}
            {coverUploading && (
              <View style={styles.coverLoading}>
                <ActivityIndicator color="#FFFFFF" size="small" />
              </View>
            )}
          </TouchableOpacity>
        )}
      </View>
    );
  };

  const renderExitMenu = () => (
    <Modal
      visible={exitMenuVisible}
      transparent
      animationType="fade"
      onRequestClose={() => setExitMenuVisible(false)}
    >
      <TouchableOpacity style={styles.exitMask} activeOpacity={1} onPress={() => setExitMenuVisible(false)}>
        <View style={styles.exitMenu}>
          <TouchableOpacity style={styles.exitItem} activeOpacity={0.7} onPress={onExitDiscard}>
            <Image source={ICONS.exitDiscard} style={styles.icon20} />
            <Text style={[styles.exitItemText, styles.exitDiscardText]}>不保存返回</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.exitItem} activeOpacity={0.7} onPress={onExitDraft}>
            <Image source={ICONS.exitDraft} style={styles.icon20} />
            <Text style={styles.exitItemText}>存草稿</Text>
          </TouchableOpacity>
        </View>
      </TouchableOpacity>
    </Modal>
  );

  const renderSettingRow = (
    icon: React.ReactNode,
    label: string,
    value: string,
    onPress: () => void,
  ) => (
    <TouchableOpacity style={styles.settingRow} activeOpacity={0.7} onPress={onPress}>
      {icon}
      <Text style={styles.settingLabel}>{label}</Text>
      <View style={styles.settingRight}>
        <Text style={styles.settingValue} numberOfLines={1}>{value}</Text>
        <ChevronRight />
      </View>
    </TouchableOpacity>
  );

  const renderCheck = (show: boolean) =>
    show ? <Image source={ICONS.check} style={styles.icon18} /> : <View style={styles.icon18} />;

  const renderOptionRow = (
    label: string,
    checked: boolean,
    onPress: () => void,
    options?: { icon?: number; showDivider?: boolean },
  ) => (
    <TouchableOpacity
      style={[styles.optionRow, options?.showDivider && styles.optionRowDivider]}
      activeOpacity={0.7}
      onPress={onPress}
    >
      {options?.icon ? <Image source={options.icon} style={styles.icon20} /> : null}
      <Text style={styles.optionLabel}>{label}</Text>
      {renderCheck(checked)}
    </TouchableOpacity>
  );

  const renderVisibilitySheet = () => (
    <AppBottomSheet ref={visibilityRef}>
      <Text style={styles.sheetNote}>
        {isOperator ? '企业运营号仅支持公开/互关可见，设置只对本条动态生效' : '以下可见权限设置只对本条动态生效'}
      </Text>
      <View style={styles.sheetCard}>
        {visibilityOptions.map((opt, i) => (
          <React.Fragment key={opt.key}>
            {renderOptionRow(opt.label, visibility === opt.key, () => {
              setVisibility(opt.key);
              visibilityRef.current?.dismiss();
            }, { showDivider: i > 0 })}
          </React.Fragment>
        ))}
      </View>
    </AppBottomSheet>
  );

  const renderCommentSheet = () => (
    <AppBottomSheet ref={commentRef}>
      <View style={[styles.sheetCard, { marginTop: scaleSizeH(20) }]}>
        {COMMENT_OPTIONS.map((opt, i) => (
          <React.Fragment key={opt.key}>
            {renderOptionRow(opt.label, commentWho === opt.key, () => {
              setCommentWho(opt.key);
              commentRef.current?.dismiss();
            }, { icon: opt.icon, showDivider: i > 0 })}
          </React.Fragment>
        ))}
      </View>
    </AppBottomSheet>
  );

  const renderDeclareSheet = () => (
    <AppBottomSheet ref={declareRef}>
      <View style={[styles.sheetCard, { marginTop: scaleSizeH(20) }]}>
        {renderOptionRow('原创声明', declareOption === 'original', () => {
          setDeclareOption('original');
        })}
        <TouchableOpacity
          style={[styles.optionRow, styles.optionRowDivider]}
          activeOpacity={0.7}
          onPress={openReprint}
        >
          <Text style={styles.optionLabel}>内容为转载</Text>
          <Text style={styles.reprintValue} numberOfLines={1}>
            {declareOption === 'reprint' && reprintSource ? reprintSource : ''}
          </Text>
          {declareOption === 'reprint' ? <Image source={ICONS.check} style={styles.icon18} /> : <ChevronRight />}
        </TouchableOpacity>
        {renderOptionRow('含 AI 合成内容', declareOption === 'ai', () => {
          setDeclareOption('ai');
        }, { showDivider: true })}
        {renderOptionRow('无需声明', declareOption === 'none', () => {
          setDeclareOption('none');
        }, { showDivider: true })}
      </View>
    </AppBottomSheet>
  );

  const renderReprintSheet = () => (
    <AppBottomSheet
      ref={reprintRef}
      onClose={() => {
        // 完成/返回/下滑/点背景，任意路径关闭都收起键盘，并回到声明弹窗
        Keyboard.dismiss();
        declareRef.current?.present();
      }}
    >
      <View style={styles.reprintHeader}>
        <TouchableOpacity style={styles.reprintBack} hitSlop={8} onPress={cancelReprint}>
          <Image source={ICONS.back} style={styles.icon25} />
        </TouchableOpacity>
        <Text style={styles.reprintTitle}>转载来源</Text>
        <TouchableOpacity style={styles.reprintDone} hitSlop={8} onPress={confirmReprint}>
          <Text style={styles.reprintDoneText}>完成</Text>
        </TouchableOpacity>
      </View>
      <View style={styles.reprintInfo}>
        <Image source={ICONS.tip} style={styles.icon16} />
        <Text style={styles.reprintInfoText}>作品涉及引用他人发布的内容，需添加引用来源。</Text>
      </View>
      <View style={styles.reprintInputCard}>
        <BottomSheetTextInput
          style={styles.reprintInput}
          placeholder="请输入来源名称或链接"
          placeholderTextColor={TEXT_SUB}
          value={reprintDraft}
          onChangeText={setReprintDraft}
          autoFocus
          returnKeyType="done"
          onSubmitEditing={confirmReprint}
        />
      </View>
    </AppBottomSheet>
  );

  const renderAiHelp = () => (
    <Modal visible={aiHelpVisible} transparent animationType="fade" onRequestClose={() => setAiHelpVisible(false)}>
      <View style={styles.aiOverlay}>
        <View style={styles.aiCard}>
          <Text style={styles.aiTitle}>AI产业连接说明</Text>
          <Text style={styles.aiBody}>
            开启后，AI会分析你公开发布的内容，识别需求/能力并同步到链接，同时为你推荐潜在合作。
          </Text>
          <Text style={styles.aiList}>
            {'  - 不会根据推测替你发布采购需求\n  - 不会自动联系其他企业\n  - 本页开关仅对本条动态生效，不会改设置里的默认值\n  - 修改默认值请到：我的 > 设置 > 隐私与权限 > AI产业连接'}
          </Text>
          <TouchableOpacity
            style={styles.aiBtn}
            activeOpacity={0.85}
            onPress={() => setAiHelpVisible(false)}
          >
            <Text style={styles.aiBtnText}>我知道了</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );

  const renderEntryDialog = () => (
    <Modal visible={entryDialog !== null} transparent animationType="fade" onRequestClose={() => setEntryDialog(null)}>
      <View ref={overlayRef} style={styles.entryOverlay} collapsable={false}>
        {syncHole ? (
          <Svg style={StyleSheet.absoluteFill} pointerEvents="none">
            <Path
              fillRule="evenodd"
              fill="rgba(0,0,0,0.25)"
              d={(() => {
                const r = scaleSizeW(10);
                const { x, y, width: w, height: h } = syncHole;
                return `M0 0H${SCREEN_W}V${SCREEN_H}H0Z`
                  + `M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + h - r}`
                  + `A${r} ${r} 0 0 1 ${x + w - r} ${y + h}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}`
                  + `V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`;
              })()}
            />
          </Svg>
        ) : (
          <View style={[styles.entryDim, StyleSheet.absoluteFill]} />
        )}
        {/* 卡片锚定在镂空正上方（对齐原型：底部尖角指向镂空区），无镂空时居中兜底 */}
        <View
          style={[
            styles.entryCardAnchor,
            syncHole ? { height: Math.max(syncHole.y - scaleSizeH(10), 0) } : styles.entryCardAnchorCenter,
          ]}
          pointerEvents="box-none"
        >
        {entryDialog === 'ask' && (
          <View style={styles.entryCard}>
            <Text style={styles.entryTitle}>是否默认同步到「正在发生」?</Text>
            <View style={styles.entryInfo}>
              <Image source={ICONS.guideInfo} style={styles.icon16} />
              <Text style={styles.entryInfoText}>关闭后不公开，匹配和画像更新仍会继续</Text>
            </View>
            <Text style={styles.entryBody}>
              开启后，AI会结合标签和企业画像匹配；明确供需符合条件时同步到「正在发生」。
            </Text>
            <TouchableOpacity
              style={styles.entryBtn}
              activeOpacity={0.85}
              onPress={() => chooseSyncDefault(true)}
            >
              <Text style={[styles.entryBtnText, styles.entryBtnTextPrimary]}>默认开启</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.entryBtn, styles.entryBtnGhost]}
              activeOpacity={0.85}
              onPress={() => chooseSyncDefault(false)}
            >
              <Text style={styles.entryBtnText}>保持关闭</Text>
            </TouchableOpacity>
            <Text style={styles.entryFoot}>保存为我的发布默认值，以后可在设置中修改</Text>
            {/* 底部尖角（原型：指向下方「同步到正在发生」镂空区） */}
            <View style={styles.entryCardTail} pointerEvents="none" />
          </View>
        )}
        {entryDialog === 'onConfirm' && (
          <View style={styles.entryCard}>
            <Text style={styles.entryTitle}>已设为默认开启</Text>
            <Text style={styles.entryBody}>
              本次及以后发布时默认同步，每次发布前仍可单独关闭。
            </Text>
            <TouchableOpacity
              style={styles.entryBtn}
              activeOpacity={0.85}
              onPress={() => setEntryDialog(null)}
            >
              <Text style={[styles.entryBtnText, styles.entryBtnTextPrimary]}>知道了</Text>
            </TouchableOpacity>
          </View>
        )}
        {entryDialog === 'offConfirm' && (
          <View style={styles.entryCard}>
            <Text style={styles.entryTitle}>已设为默认关闭</Text>
            <Text style={styles.entryBody}>
              动态不会公开到「正在发生」。AI匹配和画像更新仍继续，发现合适企业时只提醒你。
            </Text>
            <TouchableOpacity
              style={styles.entryBtn}
              activeOpacity={0.85}
              onPress={() => setEntryDialog(null)}
            >
              <Text style={[styles.entryBtnText, styles.entryBtnTextPrimary]}>知道了</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.entryBtn, styles.entryBtnGhost]}
              activeOpacity={0.85}
              onPress={enableSyncOnce}
            >
              <Text style={styles.entryBtnText}>仅本次开启</Text>
            </TouchableOpacity>
          </View>
        )}
        </View>
      </View>
    </Modal>
  );

  if (identityChanged) {
    return (
      <SafeView backgroundColor="#fff">
        <Text style={styles.entryBody}>账号已变化，请返回草稿箱后重新打开。已保存的草稿会保留。</Text>
      </SafeView>
    );
  }

  return (
    <SafeView backgroundColor="#fff">
      {/* measureInWindow 坐标系标定探针（不可见，勿删，同步引导镂空用） */}
      <View ref={probeRef} style={styles.measureProbe} collapsable={false} pointerEvents="none" />
      <KeyboardAvoidingView
        style={styles.flex1}
        behavior={KAV_BEHAVIOR}
        keyboardVerticalOffset={headerHeight}
      >
        {bodyEditing ? (
          // 展开编辑态用纯 View 容器：iOS 上多行 TextInput 放进外层 ScrollView 后滚动不可靠
          //（实测展开态正文无法上下滑动），纯 flex 容器下输入框内部滚动正常
          <View
            style={[
              styles.container,
              styles.bodyEditingContent,
              { paddingBottom: EDIT_BOTTOM_GAP },
            ]}
          >
            {activeTab === 'video'
              ? renderTextFields(videoTitle, setVideoTitle, videoBody, setVideoBody)
              : renderTextFields(title, setTitle, body, setBody)}
          </View>
        ) : (
        <ScrollView
          style={styles.container}
          // 底部留白：保证「立即发布」下方有可滚动空间，不贴屏幕底边
          contentContainerStyle={{ paddingBottom: EDIT_BOTTOM_GAP }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {!bodyEditing && (
            <Animated.View
              key="top-media-section"
              entering={FadeInUp.duration(240).easing(Easing.out(Easing.cubic))}
              exiting={FadeOutUp.duration(200).easing(Easing.in(Easing.cubic))}
            >
              {renderSegment()}
            </Animated.View>
          )}

          {activeTab === 'short' && (
            <>
              <Animated.View
                key="short-image-uploader"
                entering={FadeInUp.duration(260).delay(40).easing(Easing.out(Easing.cubic))}
                style={bodyEditing ? { opacity: 0, height: 0, overflow: 'hidden' } : undefined}
                pointerEvents={bodyEditing ? 'none' : 'auto'}
              >
                <ImageUploader
                  value={images}
                  onChange={setImages}
                  onBusyChange={setImgBusy}
                  maxCount={MAX_IMAGES}
                  style={styles.uploaderWrap}
                />
              </Animated.View>
              {renderTextFields(title, setTitle, body, setBody)}
            </>
          )}

          {activeTab === 'video' && (
            <>
              {!bodyEditing && (
                <Animated.View
                  key="video-section"
                  entering={FadeInUp.duration(260).delay(40).easing(Easing.out(Easing.cubic))}
                  exiting={FadeOutUp.duration(180).easing(Easing.in(Easing.cubic))}
                >
                  {renderVideoSection()}
                </Animated.View>
              )}
              {renderTextFields(videoTitle, setVideoTitle, videoBody, setVideoBody)}
            </>
          )}

          {activeTab === 'long' && !bodyEditing && (
            <Animated.View
              key="long-section"
              entering={FadeInUp.duration(260).delay(40).easing(Easing.out(Easing.cubic))}
              exiting={FadeOutUp.duration(180).easing(Easing.in(Easing.cubic))}
            >
              {renderLongSection()}
            </Animated.View>
          )}

          {!bodyEditing && (
            <Animated.View
              key="bottom-settings-section"
              entering={FadeInUp.duration(280).delay(80).easing(Easing.out(Easing.cubic))}
              exiting={FadeOut.duration(180).easing(Easing.in(Easing.cubic))}
            >
              <View style={styles.divider} />
              {renderSettingRow(<Image source={ICONS.eye} style={styles.icon20} />, '可见范围', VISIBILITY_ROW_LABEL[visibility], () =>
                openSheet(visibilityRef),
              )}
              {renderSettingRow(<Image source={ICONS.declare} style={styles.icon20} />, '内容声明', declareLabel(), () =>
                openSheet(declareRef),
              )}
              {renderSettingRow(<Image source={ICONS.comment} style={styles.icon20} />, '谁可以评论', COMMENT_OPTIONS.find(o => o.key === commentWho)?.label || '所有人', () =>
                openSheet(commentRef),
              )}

              {/* 同步到「正在发生」：仅运营号（PRD V3.0，个人号隐藏同步开关；其说明 tipBar 一并隐藏） */}
              {isOperator && (
                <>
                  <View
                    style={styles.syncRow}
                    ref={syncRowRef}
                    collapsable={false}
                    onLayout={() => {
                      if (entryDialog) {
                        measureSyncHole(hole => {
                          if (hole) setSyncHole(hole);
                        });
                      }
                    }}
                  >
                    <Image source={ICONS.sync} style={styles.iconSync} />
                    <View style={styles.syncCopy}>
                      <View style={styles.syncTitleRow}>
                        <Text style={styles.syncTitle}>同步到「正在发生」</Text>
                        <TouchableOpacity hitSlop={8} onPress={() => setAiHelpVisible(true)}>
                          <Image source={ICONS.help} style={styles.icon15} />
                        </TouchableOpacity>
                      </View>
                      <Text style={styles.syncSub}>
                        {syncOn ? 'AI + 标签综合匹配 · 符合条件时公开展示' : '不公开·AI匹配和画像更新仍继续'}
                      </Text>
                    </View>
                    <Switch
                      value={syncOn}
                      onValueChange={setSyncOn}
                      trackColor={{ false: '#E5E5E5', true: PRIMARY }}
                      thumbColor="#FFFFFF"
                    />
                  </View>

                  <View style={styles.tipBar}>
                    <Image source={ICONS.tip} style={styles.icon16} />
                    <Text style={styles.tipText}>只有明确、有效的供需信息，才会同步到「正在发生」。</Text>
                  </View>
                </>
              )}

              <TouchableOpacity
                style={[styles.publishBtn, publishing && styles.publishBtnDisabled]}
                activeOpacity={0.85}
                disabled={publishing}
                onPress={onPublish}
              >
                {publishing ? (
                  <ActivityIndicator color="#FFFFFF" size="small" />
                ) : (
                  <Text style={styles.publishBtnText}>立即发布</Text>
                )}
              </TouchableOpacity>
            </Animated.View>
          )}
        </ScrollView>
        )}
        {bodyEditing && (
          // 展开编辑：字数 + 工具栏固定在键盘上方（原来跟在 ScrollView 内容末尾，键盘弹出后会被挤出可视区）
          <View style={styles.editFooter}>
            <Text style={[styles.editCounter, [...(activeTab === 'video' ? videoBody : body)].length > BODY_LIMIT && styles.titleCountOver]}>
              {[...(activeTab === 'video' ? videoBody : body)].length}/{BODY_LIMIT}
            </Text>
            {renderBodyToolbar()}
          </View>
        )}
      </KeyboardAvoidingView>

      {renderEntryDialog()}
      {renderVisibilitySheet()}
      {renderDeclareSheet()}
      {renderReprintSheet()}
      {renderCommentSheet()}
      {renderAiHelp()}
      {renderExitMenu()}
    </SafeView>
  );
}

/** 正文输入框的共用文字样式（普通/展开编辑两种高度策略共用） */
const BODY_TEXT_STYLE = {
  padding: 0,
  marginTop: scaleSizeH(10),
  fontSize: scaleSizeW(14),
  lineHeight: scaleSizeH(24),
  color: TEXT_MAIN,
  textAlignVertical: 'top',
} as const;

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingHorizontal: scaleSizeW(16),
  },
  segment: {
    flexDirection: 'row',
    height: scaleSizeH(32),
    backgroundColor: TILE_BG,
    borderRadius: scaleSizeW(100),
    padding: scaleSizeW(2),
    marginTop: scaleSizeH(18),
  },
  segmentItem: {
    flex: 1,
    borderRadius: scaleSizeW(20),
    justifyContent: 'center',
    alignItems: 'center',
  },
  segmentItemActive: {
    backgroundColor: '#FFFFFF',
  },
  segmentText: {
    fontSize: scaleSizeW(13),
    fontWeight: '500',
    color: TEXT_MAIN,
  },
  uploaderWrap: {
    marginTop: scaleSizeH(30),
  },
  mediaAddIcon: {
    width: scaleSizeW(33),
    height: scaleSizeW(33),
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: scaleSizeH(30),
  },
  titleInput: {
    flex: 1,
    minWidth: 0,
    height: scaleSizeH(36),
    padding: 0,
    textAlignVertical: 'center',
    fontSize: scaleSizeW(16),
    fontWeight: '500',
    color: TEXT_MAIN,
  },
  titleCount: {
    flexShrink: 0,
    fontSize: scaleSizeW(12),
    color: '#999999',
    marginLeft: scaleSizeW(8),
  },
  titleCountOver: {
    color: '#EF4444',
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: DIVIDER,
    marginTop: scaleSizeH(10),
  },
  bodyInput: {
    ...BODY_TEXT_STYLE,
    minHeight: scaleSizeH(96),
    maxHeight: scaleSizeH(192),
  },
  flex1: {
    flex: 1,
  },
  bodyEditingContent: {
    flex: 1,
    overflow: 'hidden',
  },
  bodyEditingInput: {
    // 不复用 bodyInput 的 min/max 高度；flex:1 自动填满视口剩余空间（底部字数行/工具栏之后），超出后内部滚动。
    ...BODY_TEXT_STYLE,
    flex: 1,
    minHeight: scaleSizeH(120),
  },
  bodyToolbar: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: scaleSizeH(10),
  },
  expandBtn: {
    width: scaleSizeW(32),
    height: scaleSizeW(32),
    borderRadius: scaleSizeW(8),
    backgroundColor: TILE_BG,
    justifyContent: 'center',
    alignItems: 'center',
  },
  toolBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(4),
    height: scaleSizeW(32),
    paddingHorizontal: scaleSizeW(10),
    borderRadius: scaleSizeW(8),
    backgroundColor: TILE_BG,
  },
  toolBtnStrong: {
    fontSize: scaleSizeW(14),
    fontWeight: '600',
    color: TEXT_MAIN,
  },
  toolBtnText: {
    fontSize: scaleSizeW(14),
    color: TEXT_MAIN,
  },
  editBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: scaleSizeW(16),
    paddingVertical: scaleSizeH(8),
    backgroundColor: '#FFFFFF',
  },
  /** 展开编辑态固定底栏（字数 + 话题工具栏），贴在键盘上沿 */
  editFooter: {
    flexShrink: 0,
    paddingHorizontal: scaleSizeW(16),
    paddingBottom: scaleSizeH(6),
    backgroundColor: '#FFFFFF',
  },
  editCounter: {
    flexShrink: 0,
    marginTop: scaleSizeH(6),
    fontSize: scaleSizeW(12),
    color: '#999999',
    textAlign: 'right',
  },
  topicRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: scaleSizeW(10),
    paddingHorizontal: scaleSizeW(16),
    paddingVertical: scaleSizeH(10),
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: DIVIDER,
  },
  topicName: {
    flex: 1,
    fontSize: scaleSizeW(15),
    lineHeight: scaleSizeH(24),
    color: TEXT_MAIN,
  },
  topicAction: {
    fontSize: scaleSizeW(12),
    color: TEXT_SUB,
  },
  headerActionText: {
    fontSize: scaleSizeW(17),
    fontWeight: '500',
    color: TEXT_MAIN,
  },
  headerDoneText: {
    color: PRIMARY,
  },
  tabPlaceholder: {
    height: scaleSizeH(180),
    justifyContent: 'center',
    alignItems: 'center',
  },
  tabPlaceholderText: {
    fontSize: scaleSizeW(13),
    color: '#999999',
  },
  longPreview: {
    minHeight: scaleSizeH(96),
    maxHeight: scaleSizeH(280),
    overflow: 'hidden',
    marginTop: scaleSizeH(10),
  },
  longCoverTile: {
    alignSelf: 'center',
    width: scaleSizeW(162),
    height: scaleSizeW(216),
    borderRadius: scaleSizeW(10),
    backgroundColor: TILE_BG,
    justifyContent: 'center',
    alignItems: 'center',
    gap: scaleSizeH(5),
    marginTop: scaleSizeH(30),
    overflow: 'hidden',
  },
  longCoverImage: {
    width: '100%',
    height: '100%',
  },
  longPreviewBase: {
    fontSize: scaleSizeW(14),
    lineHeight: scaleSizeH(24),
    color: TEXT_MAIN,
  },
  longPlaceholder: {
    fontSize: scaleSizeW(14),
    lineHeight: scaleSizeH(24),
    color: TEXT_SUB,
  },
  longPreviewMask: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: scaleSizeH(48),
    justifyContent: 'flex-end',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.85)',
  },
  longPreviewMore: {
    fontSize: scaleSizeW(12),
    color: PRIMARY,
    paddingBottom: scaleSizeH(2),
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: scaleSizeH(50),
    gap: scaleSizeW(5),
  },
  settingLabel: {
    flex: 1,
    fontSize: scaleSizeW(14),
    color: TEXT_MAIN,
  },
  settingRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(4),
    maxWidth: '60%',
  },
  settingValue: {
    fontSize: scaleSizeW(14),
    color: TEXT_SUB,
  },
  syncRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: scaleSizeH(50),
    gap: scaleSizeW(5),
  },
  syncCopy: {
    flex: 1,
  },
  syncTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(4),
  },
  syncTitle: {
    fontSize: scaleSizeW(14),
    fontWeight: '500',
    color: TEXT_MAIN,
  },
  syncSub: {
    marginTop: scaleSizeH(3),
    fontSize: scaleSizeW(12),
    color: TEXT_SUB,
  },
  tipBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(5),
    height: scaleSizeH(36),
    paddingLeft: scaleSizeW(14),
    borderRadius: scaleSizeW(10),
    backgroundColor: '#F2F6FF',
    marginTop: scaleSizeH(8),
  },
  tipText: {
    fontSize: scaleSizeW(12),
    color: PRIMARY,
  },
  publishBtn: {
    height: scaleSizeH(48),
    borderRadius: scaleSizeW(90),
    backgroundColor: PRIMARY,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: scaleSizeH(30),
  },
  publishBtnDisabled: {
    opacity: 0.6,
  },
  publishBtnText: {
    fontSize: scaleSizeW(15),
    fontWeight: '500',
    color: '#FFFFFF',
  },
  icon20: {
    width: scaleSizeW(20),
    height: scaleSizeW(20),
  },
  icon18: {
    width: scaleSizeW(18),
    height: scaleSizeW(18),
  },
  icon16: {
    width: scaleSizeW(16),
    height: scaleSizeW(16),
  },
  icon15: {
    width: scaleSizeW(15),
    height: scaleSizeW(15),
  },
  icon25: {
    width: scaleSizeW(25),
    height: scaleSizeW(25),
  },
  iconSync: {
    width: scaleSizeW(20),
    height: scaleSizeW(18.62),
  },
  videoRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: scaleSizeW(10),
    marginTop: scaleSizeH(30),
  },
  videoCoverTileFilled: {
    backgroundColor: 'transparent',
    overflow: 'hidden',
  },
  coverLoading: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  coverEditBtn: {
    position: 'absolute',
    bottom: scaleSizeW(6),
    alignSelf: 'center',
    height: scaleSizeW(20),
    paddingHorizontal: scaleSizeW(10),
    borderRadius: scaleSizeW(10),
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
  },
  coverEditText: {
    fontSize: scaleSizeW(10),
    fontWeight: '500',
    color: '#FFFFFF',
  },
  videoCoverTile: {
    borderRadius: scaleSizeW(10),
    backgroundColor: TILE_BG,
    justifyContent: 'center',
    alignItems: 'center',
    gap: scaleSizeH(5),
  },
  videoCoverText: {
    fontSize: scaleSizeW(12),
    fontWeight: '500',
    color: '#999999',
  },
  exitMask: {
    flex: 1,
  },
  exitMenu: {
    position: 'absolute',
    left: scaleSizeW(16),
    top: scaleSizeH(104),
    width: scaleSizeW(136),
    borderRadius: scaleSizeW(10),
    backgroundColor: '#FFFFFF',
    paddingVertical: scaleSizeH(14),
    paddingHorizontal: scaleSizeW(14),
    gap: scaleSizeH(20),
    shadowColor: '#000000',
    shadowOpacity: 0.08,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  exitItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(5),
  },
  exitItemText: {
    fontSize: scaleSizeW(14),
    fontWeight: '500',
    color: TEXT_MAIN,
  },
  exitDiscardText: {
    color: '#EF4444',
  },
  sheetNote: {
    marginTop: scaleSizeH(14),
    marginBottom: scaleSizeH(14),
    fontSize: scaleSizeW(12),
    fontWeight: '500',
    color: '#6E6F74',
  },
  sheetCard: {
    backgroundColor: CARD_BG,
    borderRadius: scaleSizeW(10),
    marginBottom: scaleSizeH(10),
    overflow: 'hidden',
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: scaleSizeH(55),
    paddingHorizontal: scaleSizeW(16),
    gap: scaleSizeW(9),
  },
  optionRowDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: DIVIDER,
  },
  optionLabel: {
    flex: 1,
    fontSize: scaleSizeW(14),
    fontWeight: '500',
    color: TEXT_MAIN,
  },
  reprintValue: {
    maxWidth: '40%',
    fontSize: scaleSizeW(12),
    color: TEXT_SUB,
  },
  reprintHeader: {
    height: scaleSizeH(40),
    justifyContent: 'center',
    alignItems: 'center',
  },
  reprintBack: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    justifyContent: 'center',
  },
  reprintTitle: {
    fontSize: scaleSizeW(17),
    fontWeight: '600',
    color: TEXT_MAIN,
  },
  reprintDone: {
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    justifyContent: 'center',
  },
  reprintDoneText: {
    fontSize: scaleSizeW(15),
    fontWeight: '600',
    color: PRIMARY,
  },
  reprintInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(4),
    paddingHorizontal: scaleSizeW(12),
    paddingVertical: scaleSizeH(10),
    borderRadius: scaleSizeW(10),
    backgroundColor: INFO_BG,
    marginTop: scaleSizeH(10),
  },
  reprintInfoText: {
    flex: 1,
    fontSize: scaleSizeW(12),
    color: PRIMARY,
  },
  reprintInputCard: {
    height: scaleSizeH(55),
    justifyContent: 'center',
    paddingHorizontal: scaleSizeW(14),
    borderRadius: scaleSizeW(10),
    backgroundColor: CARD_BG,
    marginTop: scaleSizeH(12),
  },
  reprintInput: {
    padding: 0,
    fontSize: scaleSizeW(14),
    color: TEXT_MAIN,
  },
  aiOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.25)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  aiCard: {
    width: scaleSizeW(300),
    borderRadius: scaleSizeW(34),
    backgroundColor: 'rgba(245,245,245,0.95)',
    paddingHorizontal: scaleSizeW(22),
    paddingTop: scaleSizeH(22),
    paddingBottom: scaleSizeH(14),
  },
  aiTitle: {
    fontSize: scaleSizeW(15),
    fontWeight: '600',
    color: TEXT_MAIN,
  },
  aiBody: {
    marginTop: scaleSizeH(10),
    fontSize: scaleSizeW(14),
    lineHeight: scaleSizeH(20),
    color: TEXT_MAIN,
  },
  aiList: {
    marginTop: scaleSizeH(4),
    fontSize: scaleSizeW(14),
    lineHeight: scaleSizeH(28),
    color: TEXT_MAIN,
  },
  aiBtn: {
    height: scaleSizeH(48),
    borderRadius: scaleSizeW(100),
    backgroundColor: PRIMARY,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: scaleSizeH(20),
  },
  aiBtnText: {
    fontSize: scaleSizeW(15),
    fontWeight: '500',
    color: '#FFFFFF',
  },
  entryOverlay: {
    flex: 1,
  },
  measureProbe: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 1,
    height: 1,
    opacity: 0,
  },
  entryCardAnchor: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  entryCardAnchorCenter: {
    bottom: 0,
    justifyContent: 'center',
  },
  entryCardTail: {
    position: 'absolute',
    bottom: -scaleSizeW(6),
    left: '50%',
    marginLeft: -scaleSizeW(6),
    width: scaleSizeW(12),
    height: scaleSizeW(12),
    borderRadius: scaleSizeW(2),
    backgroundColor: '#FFFFFF',
    transform: [{ rotate: '45deg' }],
  },
  entryDim: {
    position: 'absolute',
    backgroundColor: 'rgba(0,0,0,0.25)',
  },
  entryCard: {
    width: scaleSizeW(342),
    borderRadius: scaleSizeW(20),
    backgroundColor: '#FFFFFF',
    paddingHorizontal: scaleSizeW(20),
    paddingTop: scaleSizeH(20),
    paddingBottom: scaleSizeH(20),
  },
  entryTitle: {
    fontSize: scaleSizeW(16),
    fontWeight: '600',
    lineHeight: scaleSizeH(20),
    color: TEXT_MAIN,
  },
  entryInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(4),
    paddingHorizontal: scaleSizeW(12),
    paddingVertical: scaleSizeH(10),
    borderRadius: scaleSizeW(10),
    backgroundColor: INFO_BG,
    marginTop: scaleSizeH(15),
  },
  entryInfoText: {
    flex: 1,
    fontSize: scaleSizeW(12),
    color: PRIMARY,
  },
  entryBody: {
    marginTop: scaleSizeH(10),
    fontSize: scaleSizeW(14),
    lineHeight: scaleSizeH(30),
    color: TEXT_MAIN,
  },
  entryBtn: {
    height: scaleSizeH(48),
    borderRadius: scaleSizeW(90),
    backgroundColor: PRIMARY,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: scaleSizeH(20),
  },
  entryBtnGhost: {
    backgroundColor: TILE_BG,
    marginTop: scaleSizeH(10),
  },
  entryBtnText: {
    fontSize: scaleSizeW(15),
    fontWeight: '500',
    color: TEXT_MAIN,
  },
  entryBtnTextPrimary: {
    color: '#FFFFFF',
  },
  entryFoot: {
    marginTop: scaleSizeH(10),
    fontSize: scaleSizeW(12),
    color: TEXT_SUB,
    textAlign: 'center',
  },
});
