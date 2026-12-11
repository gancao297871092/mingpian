import React, { forwardRef } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import type { BottomSheetModal } from '@gorhom/bottom-sheet';
import AppBottomSheet from '@/components/AppBottomSheet';
import { scaleSizeH, scaleSizeW, setSpText } from '@/utils/screenUtils';
import {
  ChevronRightIcon,
  CopyIcon,
  DeleteIcon,
  EditIcon,
  LockIcon,
  PinIcon,
  ReportIcon,
  WechatIcon,
} from './sheetIcons';

const RED = '#EF4444';

export type CommentAction = 'pin' | 'copy' | 'forward' | 'report' | 'delete' | 'edit' | 'permission';

export interface CommentActionSheetProps {
  /** author=动态作者（置顶/复制/转发/举报/删除）；owner=评论作者本人（复制/转发/删除）；user=其他人（复制/转发/举报） */
  variant?: 'user' | 'owner' | 'author' | 'manage';
  isTop?: boolean;
  /** 自己的评论（含动态作者自己的评论）隐藏举报 */
  hideReport?: boolean;
  /** 二级回复不展示置顶/取消置顶 */
  canPin?: boolean;
  onAction?: (action: CommentAction) => void;
  onClose?: () => void;
}

interface Row {
  key: CommentAction;
  label: string;
  icon: React.ReactNode;
  danger?: boolean;
  chevron?: boolean;
}

const CommentActionSheet = forwardRef<BottomSheetModal, CommentActionSheetProps>(function Sheet(
  { variant = 'user', isTop = false, canPin = true, hideReport = false, onAction, onClose },
  ref,
) {
  const pinLabel = isTop ? '取消置顶' : '置顶';
  const allRows: Row[] =
    variant === 'manage'
      ? [
          { key: 'edit', label: '编辑', icon: <EditIcon /> },
          { key: 'permission', label: '权限设置', icon: <LockIcon /> },
          { key: 'pin', label: pinLabel, icon: <PinIcon /> },
          { key: 'delete', label: '删除', icon: <DeleteIcon />, danger: true },
        ]
      : variant === 'author'
        ? [
            { key: 'pin', label: pinLabel, icon: <PinIcon /> },
            { key: 'copy', label: '复制', icon: <CopyIcon /> },
            { key: 'forward', label: '转发', icon: <WechatIcon size={20} color="#07C160" /> },
            { key: 'report', label: '举报', icon: <ReportIcon />, chevron: true },
            { key: 'delete', label: '删除', icon: <DeleteIcon />, danger: true },
          ]
        : variant === 'owner'
          ? [
              { key: 'copy', label: '复制', icon: <CopyIcon /> },
              { key: 'forward', label: '转发', icon: <WechatIcon size={20} color="#07C160" /> },
              { key: 'report', label: '举报', icon: <ReportIcon />, chevron: true },
              { key: 'delete', label: '删除', icon: <DeleteIcon />, danger: true },
            ]
          : [
              { key: 'copy', label: '复制', icon: <CopyIcon /> },
              { key: 'forward', label: '转发', icon: <WechatIcon size={20} color="#07C160" /> },
              { key: 'report', label: '举报', icon: <ReportIcon />, chevron: true },
            ];
  const rows = allRows.filter(row =>
    (canPin || row.key !== 'pin') &&
    (!(hideReport || variant === 'owner') || row.key !== 'report'),
  );

  return (
    <AppBottomSheet ref={ref} onClose={onClose}>
      <View style={styles.card}>
        {rows.map((row, i) => (
          <View key={row.key}>
            {i > 0 && <View style={styles.divider} />}
            <TouchableOpacity
              activeOpacity={0.7}
              style={styles.row}
              onPress={() => onAction?.(row.key)}
            >
              {row.icon}
              <Text style={[styles.rowText, row.danger && styles.rowTextDanger]}>{row.label}</Text>
              {row.chevron && (
                <View style={styles.chevron}>
                  <ChevronRightIcon />
                </View>
              )}
            </TouchableOpacity>
          </View>
        ))}
      </View>
    </AppBottomSheet>
  );
});

export default CommentActionSheet;

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: scaleSizeW(10),
  },
  row: {
    height: scaleSizeH(55),
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(5),
    paddingHorizontal: scaleSizeW(16),
  },
  rowText: {
    fontSize: setSpText(14),
    fontWeight: '400',
    color: '#000000',
    lineHeight: scaleSizeH(14),
  },
  rowTextDanger: {
    color: RED,
  },
  chevron: {
    marginLeft: 'auto',
  },
  divider: {
    height: 1,
    backgroundColor: '#EDECEC',
    marginHorizontal: scaleSizeW(16),
  },
});
