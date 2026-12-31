import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PageList, FetchPageParams } from '@/utils/request';

type PagesListFn<R, P> = (params: P) => Promise<PageList<R>>;

export function usePageList<T, P extends FetchPageParams>(
  fn: PagesListFn<T, P>,
  params?: Omit<P, 'pageSize' | 'pageNum'> | any,
  pageSize: number = 20,
  autoFetch: boolean = true,
  initialList: T[] | (() => T[]) = [],
) {
  const [isLastPage, setIsLastPage] = useState(false);
  // 本地首屏只是占位，翻页从接口实际成功返回的页码继续，不依赖删除后的列表长度。
  const [pageNum, setPageNum] = useState(0);
  // 首屏缓存更新与手动下拉共用列表的原生刷新控件，翻页只显示底部加载状态。
  const [loadingPage, setLoadingPage] = useState<number | null>(null);
  const inFlight = useRef(false);
  const [total, setTotal] = useState(0);
  const [list, setList] = useState<T[]>(initialList);

  const getList = useCallback(
    (refresh?: boolean) => {
      if (!params || (!refresh && isLastPage) || inFlight.current) return;
      const requestParams = { ...params, pageNum: refresh ? 1 : pageNum + 1, pageSize };

      inFlight.current = true;
      setLoadingPage(requestParams.pageNum);
      fn(requestParams as P)
        .then(res => {
          const pageData = res.data;
          setPageNum(requestParams.pageNum);
          if (refresh || requestParams.pageNum === 1) {
            setList(pageData.list || []);
          } else {
            setList(prev => [...prev, ...(pageData.list || [])]);
          }
          setTotal(pageData.total);
          const last = pageData.isLastPage ?? (pageData.pages != null ? pageData.pageNum >= pageData.pages : false);
          setIsLastPage(last);
        })
        .catch(() => {
          setIsLastPage(false);
        })
        .finally(() => {
          inFlight.current = false;
          setLoadingPage(null);
        });
    },
    [fn, params, isLastPage, pageNum, pageSize],
  );

  const refresh = useCallback(() => {
    getList(true);
  }, [getList]);

  const loadMore = useCallback(() => {
    getList(false);
  }, [getList]);

  useEffect(() => {
    if (autoFetch) {
      getList(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  return useMemo(
    () => ({
      list,
      setList,
      fetching: loadingPage !== null,
      refreshing: loadingPage === 1,
      getList,
      refresh,
      loadMore,
      total,
      isLastPage,
      pageNum,
    }),
    [list, loadingPage, getList, refresh, loadMore, total, isLastPage, pageNum],
  );
}
