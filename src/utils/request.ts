import { AppAlert } from '@/components/AppAlert';
import axios, { AxiosInstance, AxiosRequestConfig } from 'axios';
import { storageUtils } from './storage';
import { env } from '@/config/env';
import { resetToLogin } from '@/route/navigationRef';
import { useUserStore } from '@/store/user';
import { calibrateMessageClock } from './messageClock';

export const BASE_URL = env.apiUrl;

export function isBbsUnavailable(message?: string) {
  return /动态不存在|动态已删除|动态已下架|帖子不存在|帖子已删除|帖子已下架/.test(message ?? '');
}

/** 名片被删除/不存在（详情页接管为「不可用」交互时，拦截器不再全局弹窗） */
export function isCardUnavailable(message?: string) {
  return /名片不存在|名片已删除/.test(message ?? '');
}

declare module 'axios' {
  interface AxiosRequestConfig {
    /** 业务码非 200 且命中「内容不可用」文案时，拦截器不弹全局错误框，交由页面自行处理 */
    handleContentUnavailable?: boolean;
    /** 由业务页面区分拦截、重试与失效游标，登录失效仍由全局处理。 */
    handleBusinessError?: boolean;
    /** 切号弹层可用暂存的个人号凭证刷新可选账号，不提前改变当前身份。 */
    authToken?: string;
  }
}

export interface ResponseResult<T = any> {
  ok?: boolean;
  serverTime?: number;
  code: string;
  msg: string;
  data: T;
}

/** 传输层失败（无响应）：连接失败/被重置，axios 原生 message 为英文 "Network Error" */
export function isNetworkError(e: any): boolean {
  if (!e || e.response) return false;
  const code = e.code ?? '';
  return code === 'ERR_NETWORK' || /network error/i.test(e.message ?? '');
}

/** 请求超时（无响应）："timeout of xxxms exceeded" */
export function isTimeoutError(e: any): boolean {
  if (!e || e.response) return false;
  const code = e.code ?? '';
  return code === 'ECONNABORTED' || /timeout of/i.test(e.message ?? '');
}

/**
 * 登录等弹窗文案清洗：业务失败带 msg 原样展示；网络/超时翻成中文；
 * 拦截器已全局弹过的（errorPresented）返回 null，调用方不再弹。
 */
export function friendlyErrorMsg(e: any, fallback: string): string | null {
  if (e?.errorPresented) return null;
  if (typeof e?.msg === 'string' && e.msg) return e.msg;
  if (isNetworkError(e)) return '网络异常，请检查网络后重试';
  if (isTimeoutError(e)) return '请求超时，请稍后重试';
  return fallback;
}

const AUTH_ERROR_CODES = ['401', '10001', '10002', '10003'];

let authAlertShowing = false;

function handleAuthError(requestToken?: string) {
  const state = useUserStore.getState();
  const activeToken = storageUtils.getString('token') || state.token;
  // 切号前发出的迟到响应、游客请求均不得清除当前登录态。
  if (!requestToken || requestToken !== activeToken) return;
  if (state.currentAccount === 'operator') {
    state.invalidateOperatorSession();
    return;
  }
  // 只有「带着 token 却被拒」才是真·登录过期；游客态（无 token）调需登录接口属正常拒绝，
  // 静默 reject 由页面自身 catch 兜底——否则注销/未登录时每个聚焦页都会弹一次「登录已过期」
  const hadToken = !!storageUtils.getString('token') || !!useUserStore.getState().token;
  storageUtils.remove('token');
  storageUtils.remove('userInfo');
  // 同步清空用户 store：zustand persist 的 user-storage 快照随状态一并覆写，
  // 否则只删底层 key 时，杀 App 重启后快照回填旧 token/userInfo，被封禁账号又「复活」成已登录态
  useUserStore.getState().logout();
  if (!hadToken) return;
  if (authAlertShowing) return;
  authAlertShowing = true;
  AppAlert.alert('提示', '登录已过期，请重新登录', [
    {
      text: '取消',
      style: 'cancel',
      onPress: () => {
        authAlertShowing = false;
      },
    },
    {
      text: '去登录',
      onPress: () => {
        authAlertShowing = false;
        resetToLogin();
      },
    },
  ], {
    // 返回键关闭时也要解除锁，避免后续 401 不再提示
    onDismiss: () => {
      authAlertShowing = false;
    },
  });
}

export interface PageList<T = any> {
  code: string;
  msg: string;
  data: {
    list: T[];
    total: number;
    pageNum: number;
    pageSize?: number;
    pages?: number;
    isLastPage?: boolean;
  };
}

export interface FetchPageParams {
  pageNum?: number;
  pageSize?: number;
  loading?: boolean;
}

class Request {
  private instance: AxiosInstance;

  constructor() {
    this.instance = axios.create({
      // baseURL: `${BASE_URL.replace(/\/+$/, '')}/v1`,
      // baseURL: `http://192.168.110.222:9090/v1`,
      baseURL: `https://apptest.cqwqjl.com/v1`,
      timeout: env.apiTimeout,
      headers: {
        'X-Requested-With': 'XMLHttpRequest',
        Accept: 'application/json',
      },
    });

    this.instance.interceptors.request.use(config => {
      const token = config.authToken ?? storageUtils.getString('token');
      if (token) {
        if (!config.headers) {
          config.headers = {} as any;
        }
        (config.headers as any).token = token;
      }
      return config;
    });

    this.instance.interceptors.response.use(
      response => {
        const sentToken = response.config.headers?.token as string | undefined;
        const state = useUserStore.getState();
        const activeToken = storageUtils.getString('token') || state.token;
        const isPersonalLookup = !!response.config.authToken && sentToken === state.personalToken;
        if (response.config.method === 'get' && sentToken && sentToken !== activeToken && !isPersonalLookup) {
          // 防止旧身份资料的迟到响应覆盖新账号；写操作结果由调用方按提交时归属收尾。
          return Promise.reject(new axios.CanceledError('Account changed'));
        }
        const data = response.data as ResponseResult<any>;
        if (response.config.url?.startsWith('/message/')) {
          // 旧版服务端暂用 HTTP Date 兼容校时。
          calibrateMessageClock(data.serverTime, response.headers?.date);
        }
        // 全量响应日志：前缀为完整接口地址，便于抓包对照
        const url = `${response.config.baseURL ?? ''}${response.config.url ?? ''}`;
        console.log(`[响应] ${url}`, data);
        if (data.code !== '200' || (response.config.handleBusinessError && data.ok === false)) {
          if (AUTH_ERROR_CODES.includes(String(data?.code))) {
            handleAuthError(response.config.headers?.token as string | undefined);
            return Promise.reject(data);
          }
          if (response.config.handleBusinessError) return Promise.reject(data);
          if (
            data?.msg &&
            !(
              response.config.handleContentUnavailable &&
              (isBbsUnavailable(data.msg) || isCardUnavailable(data.msg))
            )
          ) {
            AppAlert.alert('提示', data.msg);
            return Promise.reject({ ...data, errorPresented: true });
          }
          return Promise.reject(data);
        }
        return data as any;
      },
      error => {
        const url = `${error.config?.baseURL ?? ''}${error.config?.url ?? ''}`;
        console.log(`[响应-错误] ${url}`, error.response?.status, JSON.stringify(error.response?.data ?? error.message));
        const code = String(error.response?.data?.code ?? error.code ?? error.response?.status ?? '');
        if (error.response?.status === 401 || AUTH_ERROR_CODES.includes(code)) {
          handleAuthError(error.config?.headers?.token as string | undefined);
        }
        return Promise.reject(error);
      },
    );
  }

  get<T>(url: string, config?: AxiosRequestConfig): Promise<ResponseResult<T>> {
    console.log(`get[请求]`, url, config?.params);
    return this.instance.get(url, config) as any;
  }

  post<T>(url: string, data?: any, config?: AxiosRequestConfig): Promise<ResponseResult<T>> {
    console.log(`post[请求]`, data);
    return this.instance.post(url, data, config) as any;
  }

  put<T>(url: string, data?: any, config?: AxiosRequestConfig): Promise<ResponseResult<T>> {
    console.log(`put[请求]`, data);
    return this.instance.put(url, data, config) as any;
  }

  delete<T>(url: string, config?: AxiosRequestConfig): Promise<ResponseResult<T>> {
    console.log(`delete[请求]`, url);
    return this.instance.delete(url, config) as any;
  }
}

export const request = new Request();
