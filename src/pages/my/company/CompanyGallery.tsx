import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import AppImage from '@/components/AppImage';
import LinearGradient from 'react-native-linear-gradient';
import Svg, { Path } from 'react-native-svg';
import EmptyState from '@/components/EmptyState';
import { openNavigation } from '@/pages/company/website/common';
import { scaleSizeH, scaleSizeW, setSpText } from '@/utils/screenUtils';

const PRIMARY = '#2962D4';
const GRAY = '#6C6C6C';
const BROWN = '#4C3416';
const GREEN = '#36BE69';

interface CompanyGalleryProps {
  /** 企业主页详情（/company/main），用于导航定位 */
  main: any;
  /** 可信档案图片分组（/company/gallery，由主页提前请求，切 tab 不再等待） */
  groups: any[];
  groupsLoaded: boolean;
  /** 内容高度变化（旧外层统一滚动架构用；自滚动模式下不传） */
  onHeight?: (h: number) => void;
}

/** 核验条对勾图标：棕色粗对勾（figma 企业主页2 1722:5113） */
function CheckMarkIcon() {
  return (
    <Svg width={scaleSizeW(15)} height={scaleSizeW(15)} viewBox="0 0 15 15" fill="none">
      <Path
        d="M6.11847 12.8478C5.9024 12.8478 5.68512 12.7733 5.50836 12.6215L0.740536 8.52334C0.348446 8.18618 0.303769 7.59487 0.640683 7.20278C0.977841 6.81069 1.56915 6.76601 1.96124 7.10293L6.72906 11.2011C7.12115 11.5382 7.16583 12.1295 6.82891 12.5216C6.64386 12.7372 6.38189 12.8478 6.11847 12.8478Z"
        fill={BROWN}
      />
      <Path
        d="M6.47167 12.8478C6.2639 12.8478 6.05492 12.779 5.88133 12.6378C5.48021 12.3114 5.41942 11.7216 5.74584 11.3205L12.9221 2.49795C13.2485 2.09658 13.8384 2.03603 14.2395 2.36245C14.6406 2.68887 14.7014 3.27871 14.375 3.67983L7.19872 12.5023C7.01366 12.7296 6.74364 12.8478 6.47167 12.8478Z"
        fill={BROWN}
      />
    </Svg>
  );
}

/** 「已核验」徽标：绿色圆形对勾 + 文案（figma 企业主页2 1205:4959） */
function VerifiedBadge() {
  return (
    <View style={styles.verifiedBadge}>
      <View style={styles.verifiedCircle}>
        <Svg width={scaleSizeW(7)} height={scaleSizeW(5)} viewBox="0 0 7 5" fill="none">
          <Path
            d="M2.48805 4.50047L0.387115 2.6038L0.85606 2.18019L2.48805 3.65228L6.14442 0.34962L6.61339 0.774213L2.48805 4.50047Z"
            fill="#FFFFFF"
          />
        </Svg>
      </View>
      <Text style={styles.verifiedText}>已核验</Text>
    </View>
  );
}

/** 「查看地图」蓝色定位图标（figma 企业主页2 1722:5120） */
function MapPinIcon() {
  return (
    <Svg width={scaleSizeW(10)} height={scaleSizeW(12)} viewBox="0 0 10 12" fill="none">
      <Path
        d="M5 0C2.24 0 0 2.15 0 4.8 0 8.4 5 12 5 12s5-3.6 5-7.2C10 2.15 7.76 0 5 0zm0 6.6A1.8 1.8 0 1 1 5 3a1.8 1.8 0 0 1 0 3.6z"
        fill={PRIMARY}
      />
    </Svg>
  );
}

/** 主体信息工商字段（顺序即展示顺序，与后端 ext_json 一致） */
const ENTITY_ROWS = [
  { key: 'licenseType', label: '证照类型' },
  { key: 'status', label: '登记状态' },
  { key: 'name', label: '企业名称' },
  { key: 'creditCode', label: '信用代码' },
  { key: 'legalPerson', label: '法定代表人' },
  { key: 'foundedAt', label: '成立日期' },
  { key: 'address', label: '经营地址' },
] as const;

/** 实地核查日期 yyyy-MM-dd → 设计稿格式 yyyy年M月d日 */
function formatVerifyTime(date: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(date);
  if (!m) return date;
  return `${m[1]}年${Number(m[2])}月${Number(m[3])}日`;
}

/**
 * 可信档案 tab（figma 企业主页2）：核验条（field_verify）+ 主体信息工商表（entity）+ 横滑图组（公司实拍/资质证书等 custom）
 * 固定模块从 /company/gallery 的 moduleType + extJson 渲染，不再猜 /company/main 里不存在的字段
 */
export default function CompanyGallery({ main, groups, groupsLoaded, onHeight }: CompanyGalleryProps) {
  const fieldVerify = groups.find(g => g?.moduleType === 'field_verify');
  const entity = groups.find(g => g?.moduleType === 'entity');
  const imageGroups = groups.filter(g => g?.moduleType !== 'field_verify' && g?.moduleType !== 'entity');

  // 实地核查的判定口径与小程序/官网页统一：authTypeList 含 LOCATION 才算已实地核查。
  // 不能只看 fieldVerify.extJson.date——有的企业档案里有日期记录但未通过实地核查。
  const auths: string[] = (main?.authTypeList || []).map((o: any) => o?.authTypeCode);
  const hasLocationAuth = auths.includes('LOCATION');

  // 已实地核查（含 LOCATION）且有核验日期才显示核验条；未实地核查不显示该标识
  const verifyDate = String(fieldVerify?.extJson?.date ?? '').trim();
  const showVerifyBar = hasLocationAuth && !!verifyDate;

  const entityExt = entity?.extJson || {};
  const bizRows = ENTITY_ROWS
    .map(r => ({ label: r.label, value: String(entityExt[r.key] ?? '').trim() }))
    .filter(r => !!r.value);

  return (
    <View
      style={styles.container}
      onLayout={onHeight ? (e) => onHeight(e.nativeEvent.layout.height) : undefined}
    >
      {showVerifyBar && (
        <LinearGradient
          colors={['#FEF4E9', '#FFE4C1']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={styles.verifyBar}
        >
          <View style={styles.verifyLeft}>
            <CheckMarkIcon />
            <Text style={styles.verifyTitle}>企核·实地核查</Text>
          </View>
          <Text style={styles.verifyTime}>核验时间：{formatVerifyTime(verifyDate)}</Text>
        </LinearGradient>
      )}

      {bizRows.length > 0 && (
        <View style={styles.bizSection}>
          <View style={styles.sectionHead}>
            <Text style={styles.sectionTitle}>主体信息</Text>
            {entity?.verifyStatus === 1 && <VerifiedBadge />}
          </View>
          {bizRows.map((r) => (
            <View key={r.label} style={styles.bizRow}>
              <Text style={styles.bizLabel}>{r.label}</Text>
              {r.label === '经营地址' ? (
                <Text
                  style={[styles.bizValue, styles.bizValueLink]}
                  suppressHighlighting
                  onPress={() => openNavigation(main)}
                >
                  {r.value}
                </Text>
              ) : (
                <Text style={styles.bizValue}>{r.value}</Text>
              )}
            </View>
          ))}
          <TouchableOpacity
            activeOpacity={0.7}
            style={styles.mapLink}
            onPress={() => openNavigation(main)}
          >
            <MapPinIcon />
            <Text style={styles.mapLinkText}>查看地图</Text>
          </TouchableOpacity>
        </View>
      )}

      {imageGroups.map((g, gi) => (
        <View key={g.groupId ?? gi} style={styles.group}>
          <View style={styles.sectionHead}>
            <Text style={styles.sectionTitle}>{g.title || ''}</Text>
            {g.verifyStatus === 1 && <VerifiedBadge />}
          </View>
          {!!g.description && <Text style={styles.groupDesc}>{g.description}</Text>}
          {(g.images || []).length > 0 && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.groupImages}
              nestedScrollEnabled
            >
              {(g.images || []).map((img: any, ii: number) => (
                <View key={img.imageId ?? ii}>
                  <AppImage
                    source={{ uri: img.imageUrl }}
                    recyclingKey={img.imageUrl}
                    style={styles.groupImg}
                    contentFit="cover"
                    transition={150}
                    cachePolicy="memory-disk"
                  />
                  {!!img.title && <Text style={styles.groupImgCaption}>{img.title}</Text>}
                </View>
              ))}
            </ScrollView>
          )}
        </View>
      ))}
      {/* 缺省图：核验条/主体信息/图片组全无可展示内容时才显示（数组里有固定模块不代表没内容） */}
      {groupsLoaded && !showVerifyBar && bizRows.length === 0 && imageGroups.length === 0 && (
        <EmptyState variant="content" title="暂无档案" />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: scaleSizeW(16),
    paddingTop: scaleSizeH(10),
  },
  verifyBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: scaleSizeH(40),
    borderRadius: scaleSizeW(10),
    paddingHorizontal: scaleSizeW(14),
  },
  verifyLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(6),
  },
  verifyTitle: {
    fontSize: setSpText(14),
    color: BROWN,
  },
  verifyTime: {
    fontSize: setSpText(12),
    color: BROWN,
  },
  bizSection: {
    marginTop: scaleSizeH(20),
  },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(8),
  },
  sectionTitle: {
    fontSize: setSpText(14),
    fontWeight: '500',
    color: '#000000',
  },
  verifiedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: scaleSizeW(4),
  },
  verifiedCircle: {
    width: scaleSizeW(12),
    height: scaleSizeW(12),
    borderRadius: scaleSizeW(6),
    backgroundColor: GREEN,
    alignItems: 'center',
    justifyContent: 'center',
  },
  verifiedText: {
    fontSize: setSpText(14),
    color: GREEN,
  },
  bizRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: scaleSizeH(8),
  },
  bizLabel: {
    width: scaleSizeW(90),
    fontSize: setSpText(14),
    lineHeight: setSpText(24),
    color: GRAY,
  },
  bizValue: {
    flex: 1,
    fontSize: setSpText(14),
    lineHeight: setSpText(24),
    color: '#000000',
  },
  bizValueLink: {
    color: PRIMARY,
  },
  mapLink: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-end',
    gap: scaleSizeW(4),
    marginTop: scaleSizeH(6),
  },
  mapLinkText: {
    fontSize: setSpText(12),
    color: PRIMARY,
  },
  group: {
    marginTop: scaleSizeH(24),
  },
  groupDesc: {
    fontSize: setSpText(12),
    lineHeight: setSpText(20),
    color: GRAY,
    marginTop: scaleSizeH(6),
  },
  groupImages: {
    gap: scaleSizeW(10),
    marginTop: scaleSizeH(10),
  },
  groupImg: {
    width: scaleSizeW(210),
    height: scaleSizeW(118),
    borderRadius: scaleSizeW(10),
    backgroundColor: '#F5F5F5',
  },
  groupImgCaption: {
    fontSize: setSpText(12),
    lineHeight: setSpText(20),
    color: GRAY,
    marginTop: scaleSizeH(6),
  },
});
