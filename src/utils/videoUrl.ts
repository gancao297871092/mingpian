export const OSS_ORIGIN = 'https://sdfaaf.oss-cn-hangzhou.aliyuncs.com';
const CDN_ORIGIN_RE = /^https?:\/\/static\.cqwqjl\.com/i;

/**
 * CDN（static.cqwqjl.com）按忽略 query 参数做缓存：对 .mp4 请求 x-oss-process 截帧会把返回的 JPG
 * 写进裸 .mp4 地址的 CDN 缓存（导致视频地址直接返回图片、播放器无法解码）。
 * 因此视频截帧与视频播放都统一走 OSS 源站域名。
 */
export function toOssOrigin(url?: string | null): string {
  return (url || '').trim().replace(CDN_ORIGIN_RE, OSS_ORIGIN);
}

function cleanVideoBaseUrl(url?: string | null): string {
  return toOssOrigin(url).split('#')[0].split('?')[0].trim();
}

interface VideoMediaLike {
  mdUrl?: string | null;
  mdUrlOss?: string | null;
  media?: VideoMediaLike | null;
}

/** 视频播放地址：优先 mdUrlOss 第一段，回退 mdUrl；统一转 OSS 源站裸地址，避开 CDN 已被截帧图污染的缓存 */
export function videoPlayUrl(source?: VideoMediaLike | string | null): string {
  if (!source) return '';
  if (typeof source === 'string') return cleanVideoBaseUrl(source);
  const media = source.media || source;
  const ossFirst = String(media.mdUrlOss || '').split(';')[0].trim();
  return cleanVideoBaseUrl(ossFirst || media.mdUrl || '');
}

/** 视频截帧封面（走 OSS 源站处理，避免污染 CDN 裸视频缓存） */
export function ossVideoSnapshot(videoUrl?: string | null, t = 0, width = 750, height = 1000): string {
  const base = cleanVideoBaseUrl(videoUrl);
  if (!base) return '';
  return `${base}?x-oss-process=video/snapshot,t_${t},f_jpg,w_${width},h_${height},m_fast`;
}
