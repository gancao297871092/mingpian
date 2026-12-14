/** 公开展示和复制使用 LC + 8 位数字，兼容旧号码。 */
export function formatLcNo(value?: string | null): string {
  return value?.trim().replace(/^LC_?(\d{8})$/i, 'LC$1') ?? '';
}

/** 用户精确搜索接口仍使用 LC_ 前缀，普通昵称原样传入。 */
export function userSearchKeyword(keyword: string): string {
  return keyword.replace(/^LC_?(\d{8})$/i, 'LC_$1');
}
