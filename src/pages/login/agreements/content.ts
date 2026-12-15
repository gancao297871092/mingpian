import type { RootStackParamList } from '@/route/map';
import documents from './documents.json';

export type DocumentType = RootStackParamList['agreement']['type'];

export const titles: Record<DocumentType, string> = {
  userSure: '用户协议',
  privates: '隐私政策',
  cardSure: '实名认证服务协议',
  cpSure: '企业认证服务协议',
  communityGuidelines: '社区规范',
  cancelNotice: '账号注销须知',
  personalInfoCollect: '个人信息收集清单',
  thirdInfoShare: '第三方信息共享清单',
};

export function bundledHtml(type: DocumentType) {
  if (type === 'personalInfoCollect' || type === 'thirdInfoShare') return null;
  return documents[type].join('\n');
}

// 旧版接口也返回 200。只有明确发布给 App 的非空正文才能覆盖随包版本。
export function appDocument(config?: { comment?: string; htmls?: string } | null) {
  if (typeof config?.comment !== 'string' || typeof config.htmls !== 'string') return null;
  const match = /^app:v([1-9]\d*)$/.exec(config.comment.trim());
  const html = config.htmls.trim();
  if (!match || !html || !Number.isSafeInteger(Number(match[1]))) return null;
  if (/<\s*(?:script|style|iframe|meta|object|embed|form|base)\b/i.test(html)) return null;
  const text = html.replace(/<[^>]*>|&nbsp;|&#160;|\s/gi, '');
  if (text.length < 50 || text.includes('联诚采信小程序') || text.includes('微信小程序（联诚采信）')) return null;
  return { version: Number(match[1]), html };
}

export function documentPage(html: string) {
  return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
    <style>
      body{margin:8px 14px 28px;background:#f6f7fb;color:#4b5565;font:14px/1.75 -apple-system,sans-serif;overflow-wrap:anywhere}
      article{padding:18px 16px 22px;background:white;border-radius:16px}
      h2,h3,h4,b,strong,summary{color:#243041;line-height:1.5;font-weight:650}
      h2{text-align:center;font-size:17px;margin:0 0 14px} h3{font-size:15px;margin:18px 0 8px}
      h4{margin:14px 0 6px} p,ul{margin:0 0 10px} ul{padding-left:1.35em} li{margin-bottom:6px}
      table{border-collapse:collapse;width:100%;table-layout:fixed;font-size:13px}
      th,td{border:1px solid #e5e7eb;padding:6px} th{background:#f6f7fb} a{color:#2962d4}
      details{padding:10px 0} summary{font-size:15px}
    </style></head><body><article>${html}</article></body></html>`;
}
