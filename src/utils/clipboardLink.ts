import { Platform } from 'react-native';
import Clipboard from '@react-native-clipboard/clipboard';
import { storageUtils } from '@/utils/storage';

/**
 * 剪贴板动态链接识别（「剪贴板识别→动态弹窗」需求）。
 * 链接形态（本站域名/深链，query 带动态 id）：
 * - H5 落地页 https://cp.cqwqjl.com/?id=xx（或 /index.html?id=xx）
 * - App 深链 mingpian://bbsDetail?id=xx / universal link https://cp.cqwqjl.com/bbsDetail?id=xx
 *
 * 规则落点：
 * 1. 同一链接只提示一次 → MMKV 持久集合 clipBbsPromptedIds（markBbsLinkPrompted）
 * 2. 剪贴板内容变化后才重新检测 → 模块内 lastCheckedText 短路（同内容零开销）
 * 4. 通过链接唤起 App 的不再弹 → markBbsLinkOpened（Linking 初始/url 事件处调用）
 * 6. App 内自己复制的链接不弹 → markSelfCopiedLink（复制动作处调用，原文比对）
 */

/** 从任意文本中提取本站动态 id（文本可能是整段分享口令，宽松匹配；排除 companyPage/cardDetail 等同样带 id 参数的链接） */
const BBS_LINK_RE = /(?:https?:\/\/cp\.cqwqjl\.com\/(?:bbsDetail|index\.html)?|mingpian:\/\/bbsDetail|bbsDetail)\?(?:[^\s#&]*&)?id=(\d+)/;
export function extractBbsId(text?: string | null): string | null {
  if (!text) return null;
  const m = text.match(BBS_LINK_RE);
  return m ? m[1] : null;
}

const KEY_PROMPTED = 'clipBbsPromptedIds';
const KEY_SELF_COPIED = 'clipSelfCopiedUrl';
/** 功能开关（预留设置项；默认开）。'0'=关 */
const KEY_ENABLED = 'clipPromptEnabled';
/** 已弹集合上限（滚动淘汰最旧记录，防无限膨胀） */
const PROMPTED_CAP = 200;
/** 文本长度上限（超过直接丢弃，小红书同款 400） */
const MAX_TEXT_LEN = 400;

/** 剪贴板识别总开关（预留「设置-隐私」入口，当前默认开启） */
export function isClipPromptEnabled(): boolean {
  return storageUtils.getString(KEY_ENABLED) !== '0';
}
export function setClipPromptEnabled(on: boolean) {
  storageUtils.set(KEY_ENABLED, on ? '1' : '0');
}

function readPrompted(): string[] {
  try {
    const raw = storageUtils.getString(KEY_PROMPTED);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.filter(x => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** 规则1：该动态是否已提示过 */
export function isBbsLinkPrompted(id: string): boolean {
  return readPrompted().includes(id);
}

/** 规则1：标记已提示（弹窗展示即记，无论用户是否点击） */
export function markBbsLinkPrompted(id: string) {
  const arr = readPrompted().filter(x => x !== id);
  arr.push(id);
  storageUtils.set(KEY_PROMPTED, JSON.stringify(arr.slice(-PROMPTED_CAP)));
}

/** 规则4：App 经该链接（深链/universal link）唤起 → 视同已提示，不再弹 */
export function markBbsLinkOpened(id: string) {
  markBbsLinkPrompted(id);
}

/** 规则6：App 内复制链接时登记原文，回前台识别到自己复制的内容不弹 */
export function markSelfCopiedLink(url: string) {
  storageUtils.set(KEY_SELF_COPIED, url);
}

/** 上次读取到的剪贴板内容（仅本会话；同内容直接短路，不重复解析/请求） */
let lastCheckedText: string | null = null;

/** 调试日志（[clipLink] 前缀，排查模拟器/真机识别链路） */
const log = (step: string, extra?: unknown) =>
  console.log(`[clipLink] ${step}`, extra === undefined ? '' : extra);

/**
 * 读剪贴板并返回「待提示的动态 id」；不满足条件返回 null：
 * 内容为空/与上次相同（规则2）/自己复制的（规则6）/非本站动态链接/已提示过（规则1）。
 * 注意：内容相同但首次读取也直接短路返回 null——调用方按需用 force 语义另议，当前无此场景。
 */
export async function readClipboardBbsId(): Promise<string | null> {
  // 系统无打扰预检（参考小红书）：iOS detectPatterns 探测是否疑似 URL，不触发读取横幅；
  // 未命中直接跳过，避免用户复制聊天记录/密码时无故弹「读取剪贴板」提示。
  // 注意用 hasWebURL（detectPatterns 文本模式探测）而非 hasURL（hasURLs 仅认 URL 类型，
  // 微信聊天/备注里复制的纯文本链接会被误判 false）——两者取或，覆盖 URL 类型+纯文本两种拷贝来源。
  // Android 侧库不支持预检（降级：直接读正文，由下方正则兜底；时间戳预检待原生模块补）。
  if (Platform.OS === 'ios') {
    try {
      const [typedUrl, webUrl] = await Promise.all([Clipboard.hasURL(), Clipboard.hasWebURL()]);
      log('iOS URL 预检', `hasURL=${String(typedUrl)} hasWebURL=${String(webUrl)}`);
      if (!typedUrl && !webUrl) return null;
    } catch {
      // 预检失败放行（老系统兜底）
    }
  }
  let text = '';
  try {
    text = (await Clipboard.getString())?.trim() ?? '';
  } catch (e) {
    log('读取剪贴板异常', e);
    return null;
  }
  log('读取剪贴板', text.length > 120 ? `${text.slice(0, 120)}…(len=${text.length})` : text || '(空)');
  if (!text) return null;
  if (text.length > MAX_TEXT_LEN) {
    lastCheckedText = text;
    log('跳过：文本超过 400 字');
    return null;
  }
  if (text === lastCheckedText) {
    log('短路：内容与上次相同（规则2）');
    return null;
  }
  lastCheckedText = text;
  if (text === storageUtils.getString(KEY_SELF_COPIED)) {
    log('跳过：App 内自己复制的链接（规则6）');
    return null;
  }
  const id = extractBbsId(text);
  if (!id) {
    log('跳过：未匹配到本站动态链接');
    return null;
  }
  if (isBbsLinkPrompted(id)) {
    log('跳过：该动态已提示过（规则1）', id);
    return null;
  }
  log('解析出待提示动态 id', id);
  return id;
}
