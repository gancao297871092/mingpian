import { storageUtils } from './storage';

declare const performance: { now(): number };

const CLOCK_KEY = 'private.clock.v1';
let anchor: { server: number; tick: number } | undefined;
let precise = false;

// 同次启动内只用单调时钟推进。重启离线时沿用上次校准，避免改系统日期把草稿推到未来。
export function messageNow() {
  if (!anchor) {
    const last = storageUtils.getObject<{ server: number; wall: number }>(CLOCK_KEY);
    const elapsed = last ? Date.now() - last.wall : 0;
    const server = last ? last.server + (elapsed > 0 && elapsed < 86400000 ? elapsed : 0) : Date.now();
    anchor = { server, tick: performance.now() };
  }
  return Math.round(anchor.server + performance.now() - anchor.tick);
}

export function calibrateMessageClock(serverTime?: number, httpDate?: string) {
  // Date 只有秒精度，不能用它覆盖已经取得的毫秒基准。
  if (!serverTime && (precise || !httpDate)) return;
  const server = serverTime ?? Date.parse(httpDate!);
  if (!Number.isFinite(server) || server <= 0) return;
  if (serverTime) precise = true;
  anchor = { server, tick: performance.now() };
  try {
    storageUtils.setObject(CLOCK_KEY, { server, wall: Date.now() });
  } catch {
    // 写入失败仍可使用内存时钟，不能将发送成功的响应变成网络失败。
  }
}

// 后端 LocalDateTime 序列化为北京时间，不随手机所在时区变化。
export function messageTime(value?: string) {
  if (!value) return 0;
  const iso = value.replace(/\//g, '-').replace(' ', 'T');
  return Date.parse(/Z$|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}+08:00`) || 0;
}
