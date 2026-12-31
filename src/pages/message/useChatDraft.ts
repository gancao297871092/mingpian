import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import Toast from 'react-native-toast-message';
import { useFocusEffect } from '@react-navigation/native';
import { localThreads, saveDraft, type PrivatePeer, useLocalThreads } from '@/store/privateMessages';

/** 页面按身份和对方 ID 挂载。回填只初始化输入框，不触发保存。 */
export function useChatDraft(owner: string, peer: PrivatePeer) {
  const thread = useLocalThreads(owner)[peer.jsUserId];
  const stored = thread?.draft?.text ?? '';
  const [input, setInput] = useState(stored);
  const current = useRef(input);
  const peerRef = useRef(peer);
  peerRef.current = peer;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flush = useCallback(() => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
      saveDraft(owner, peerRef.current, current.current);
    }
    return localThreads(owner)[peerRef.current.jsUserId]?.draft;
  }, [owner]);

  // 发送回执可能在退出重进后到达，不能覆盖刚开始输入的新草稿。
  useEffect(() => {
    if (timer.current === null && current.current.trim()) {
      current.current = stored;
      setInput(stored);
    }
  }, [stored, thread]);

  // 快速回执时，保存和移除可能被 React 合并为一次渲染，stored 始终为空。
  // 仅在用户没有继续编辑，且存储中的草稿仍是本次提交的版本时同步清空。
  const clearSubmitted = useCallback((sent: ReturnType<typeof flush>) => {
    if (!sent || timer.current !== null || localThreads(owner)[peerRef.current.jsUserId]?.draft !== sent) return;
    current.current = '';
    setInput('');
  }, [owner]);

  useFocusEffect(useCallback(() => {
    const sub = AppState.addEventListener('change', state => {
      if (state !== 'active') flush();
    });
    return () => {
      sub.remove();
      flush();
    };
  }, [flush]));

  const updateInput = useCallback((text: string) => {
    // JS 限长，避免 iOS 拼音组合字母被原生 maxLength 提前截断。
    const chars = Array.from(text);
    if (chars.length >= 1000) Toast.show({ type: 'info', text1: '单次最大1000字' });
    const value = chars.length > 1000 ? chars.slice(0, 1000).join('') : text;
    if (value === current.current) return;
    current.current = value;
    setInput(value);
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    if (value.trim()) timer.current = setTimeout(flush, 500);
    else saveDraft(owner, peerRef.current, '');
  }, [flush, owner]);

  return { input, updateInput, flush, clearSubmitted, current, failures: thread?.failures };
}
