/** 万企号公开展示和复制使用 8 位纯数字（去 LC 前缀），兼容旧号码。 */
export function formatLcNo(value?: string | null): string {
  return value?.trim().replace(/^LC_?(\d{8})$/i, '$1') ?? '';
}

/** 用户精确搜索接口仍使用 LC_ 前缀；支持输入 LC73111987 或纯数字 73111987，普通昵称原样传入。 */
export function userSearchKeyword(keyword: string): string {
  return keyword.replace(/^LC_?(\d{8})$/i, 'LC_$1').replace(/^(\d{8})$/, 'LC_$1');
}
