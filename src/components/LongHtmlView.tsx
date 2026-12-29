import React, { useEffect, useMemo, useState } from 'react';
import { Image, InteractionManager, PixelRatio, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import RenderHtml, { type MixedStyleDeclaration } from 'react-native-render-html';
import Svg, { Path } from 'react-native-svg';
import Video from 'react-native-video';
import AppImage from '@/components/AppImage';
import { scaleSizeH, scaleSizeW } from '@/utils/screenUtils';
import { parseTopics } from '@/utils/bbsContent';
import { ossVideoSnapshot, videoPlayUrl } from '@/utils/videoUrl';

/** video 标签替换为 OSS 截帧 img（render-html 不支持 video 标签）；img 统一加 OSS 缩放参数避免加载原图 */
export function normalizeLongHtmlForPreview(html: string): string {
  return html
    .replace(/<video\b[^>]*>/gi, tag => {
      const m = tag.match(/src=["']([^"']+)["']/i);
      if (!m) return '';
      const poster = ossVideoSnapshot(m[1]);
      return `<img class="ql-video-preview" src="${poster}" />`;
    })
    .replace(/<\/video>/gi, '')
    .replace(/(<img\b[^>]*src=["'])([^"']+)(["'][^>]*>)/gi, (match, prefix, src, suffix) => {
      // 视频截帧图已带处理参数；其余图片按屏宽缩放+压缩，不加载原图
      if (/x-oss-process=/.test(src)) return match;
      if (!/^https?:\/\//.test(src)) return match;
      const sep = src.includes('?') ? '&' : '?';
      return `${prefix}${src}${sep}x-oss-process=image/resize,w_1080/quality,q_80${suffix}`;
    });
}

/** 话题主题色（与全局主色一致） */
const TOPIC_COLOR = '#2962D4';

/**
 * 文本节点内的 #话题# 染主题蓝（编辑器插入话题只是裸 # 字符，HTML 里没有话题标记，
 * 由显示端按约定补 span）。只处理文本节点（[^<]+ 段），标签/属性（如 style 的 # 色值）不触碰。
 * 话题口径见 parseTopics（# 起到空白/下一个 # 止，相邻话题共享中间 #）；文本节点传 '<>' 避免跨标签匹配。
 * asLink=true 时包成 <a href="topic://话题名">，配合渲染器的 a 自定义 renderer 实现可点击话题。
 */
export const TOPIC_LINK_SCHEME = 'topic://';

export function highlightTopicHtml(html: string, asLink = false): string {
  return html.replace(/<[^>]+>|[^<]+/g, seg => {
    if (seg.startsWith('<')) return seg;
    return parseTopics(seg, '<>')
      .map(p => {
        if (p.type !== 'tag') return p.value;
        if (asLink) {
          return `<a href="${TOPIC_LINK_SCHEME}${encodeURIComponent(p.value)}" style="color:${TOPIC_COLOR};text-decoration:none">${p.raw}</a>`;
        }
        return `<span style="color:${TOPIC_COLOR}">${p.raw}</span>`;
      })
      .join('');
  });
}

/** 纯文本预览分支的话题染色（与 highlightTopicHtml 同口径，避免转场后颜色闪烁） */
function renderTopicPlainText(text: string, onTopicPress?: (topic: string) => void): React.ReactNode[] {
  const parts = parseTopics(text);
  if (!parts.some(p => p.type === 'tag')) return [text];
  return parts.map((p, i) =>
    p.type === 'tag' ? (
      <Text
        key={`topic-${i}`}
        style={{ color: TOPIC_COLOR }}
        onPress={onTopicPress ? () => onTopicPress(p.value) : undefined}
        suppressHighlighting
      >
        {p.raw}
      </Text>
    ) : (
      p.value
    ),
  );
}

/** 视频截帧图 → 点击内联播放 */
function RichVideoBox({ poster }: { poster: string }) {
  const [playing, setPlaying] = useState(false);
  const videoSrc = videoPlayUrl(poster);
  if (playing) {
    return (
      <Video
        source={{ uri: videoSrc }}
        style={styles.videoBox}
        controls
        paused={false}
        resizeMode="contain"
      />
    );
  }
  return (
    <TouchableOpacity activeOpacity={0.9} onPress={() => setPlaying(true)}>
      <View style={styles.videoBox}>
        <Image source={{ uri: poster }} style={styles.videoImg} resizeMode="cover" />
        <View style={styles.playBtn}>
          <Svg width={scaleSizeW(22)} height={scaleSizeW(22)} viewBox="0 0 24 24">
            <Path
              d="M9.5 6.8v10.4c0 .8.9 1.3 1.6.9l8.2-5.2c.6-.4.6-1.4 0-1.8l-8.2-5.2c-.7-.4-1.6.1-1.6.9z"
              fill="#1A1A1A"
            />
          </Svg>
        </View>
      </View>
    </TouchableOpacity>
  );
}

const OSS_ORIGIN = 'https://sdfaaf.oss-cn-hangzhou.aliyuncs.com';
const CDN_ORIGIN = 'https://static.cqwqjl.com';
/** 单张富文本图片渲染高度（物理像素）超过该阈值时切为 OSS 竖向分片，避免超高 bitmap 超 GPU 纹理上限及缩放发虚 */
const LONG_IMAGE_PIXEL_H_THRESHOLD = 4096;
/** 每片切片解码后的目标像素高度（远低于安卓常见 8192 的 GL_MAX_TEXTURE_SIZE） */
const SLICE_TARGET_PIXEL_H = 2000;

/** 去掉 URL 上的 x-oss-process 参数（CDN 不转发该参数，尺寸探测与 OSS 源站裁剪都需基于原图 URL） */
export function stripOssProcessQuery(u: string): string {
  return u.replace(/([?&])x-oss-process=[^&]*&?/, '$1').replace(/[?&]$/, '');
}

function toOssBaseUrl(u: string): string | null {
  const clean = stripOssProcessQuery(u);
  if (clean.startsWith(`${CDN_ORIGIN}/`)) {
    return `${OSS_ORIGIN}/${clean.slice(CDN_ORIGIN.length + 1)}`;
  }
  if (/^https?:\/\/[a-z0-9-]+\.oss-[a-z0-9-]+\.aliyuncs\.com\//i.test(clean)) {
    return clean;
  }
  return null;
}

/**
 * 超长富文本图（如官网 1290x11817 整页 PNG）OSS 分片：
 * 按原图精确像素坐标先 crop 再 resize（先裁剪后缩放避免多次舍入误差累积），目标像素宽对齐屏幕物理像素宽不放大。
 * 每片 view 高度用累计边界取整差值，保证片间零缝隙零重叠、各片高度之和严格等于总 height（不改变页面测量高度）。
 */
export function buildLongImageSlices(
  src: string,
  origW: number,
  origH: number,
  viewWidth: number,
  viewHeight: number,
  pixelRatio: number,
): { uri: string; height: number }[] | null {
  if (!src || origW <= 0 || origH <= 0 || viewWidth <= 0 || viewHeight <= 0) return null;
  if (viewHeight * pixelRatio <= LONG_IMAGE_PIXEL_H_THRESHOLD) return null;
  const ossBase = toOssBaseUrl(src);
  if (!ossBase) return null;

  const targetW = Math.max(1, Math.min(origW, Math.round(viewWidth * pixelRatio)));
  const scale = targetW / origW;
  const srcSliceH = Math.max(1, Math.floor(SLICE_TARGET_PIXEL_H / scale));

  const slices: { uri: string; height: number }[] = [];
  let y = 0;
  while (y < origH) {
    const segH = Math.min(srcSliceH, origH - y);
    const top = Math.round((viewHeight * y) / origH);
    const bottom = Math.round((viewHeight * (y + segH)) / origH);
    slices.push({
      uri: `${ossBase}?x-oss-process=image/crop,x_0,y_${y},w_${origW},h_${segH}/resize,w_${targetW}`,
      height: bottom - top,
    });
    y += segH;
  }
  return slices.length > 1 ? slices : null;
}

/**
 * 富文本图片：安卓 RN Image（Fresco）对网络图全尺寸解码后直接做 GPU 线性缩采样
 * （无 mipmap），含文字的超长图（如官网模块 1290x11817 整页长图）会明显重影发虚。
 * 改用 expo-image（安卓 Glide，解码端高质量降采样到视图尺寸）保证清晰度。
 * 注意：必须等 Image.getSize 返回真实尺寸后再挂载 AppImage——expo-image 不传 source.width/height 时
 * Glide 按 View layoutParams 测量目标尺寸，且未调 override() 时 RequestBuilder.into() 的 isEquivalentTo()
 * 只比较 overrideWidth/Height（均为 0），尺寸从占位 0.75*w 变为真实高度后会复用 COMPLETE 的旧请求，
 * 导致按矮占位框 contain 解码出的超小缩略图（如 84x771）被放大十几倍显示，整图和文字全部模糊。
 * 超 4096 物理像素的长图额外走 OSS 切片，避免单片超过 GPU 最大纹理尺寸（常见 8192）再次触发降质。
 * 尺寸用 Image.getSize 按原图比例计算（小图保持原始尺寸，大图铺 contentWidth）。
 * 注意：Image.getSize 返回图片像素尺寸（对应 H5 的 CSS 像素，与设备像素密度无关），不能除以屏幕 PixelRatio，
 * 否则高分屏（如 3.5x）上 1000px 海报会被缩到 ~286dp，比内容区窄一截、右侧留出大量空白。
 */
function RichHtmlImage({
  src,
  contentWidth,
  onPress,
}: {
  src?: string;
  contentWidth: number;
  onPress?: () => void;
}) {
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [sizeFailed, setSizeFailed] = useState(false);

  useEffect(() => {
    setSize(null);
    setSizeFailed(false);
    if (!src) return undefined;
    let alive = true;
    Image.getSize(
      stripOssProcessQuery(src),
      (w, h) => {
        if (alive) setSize({ w, h });
      },
      () => {
        // 预取尺寸失败仍渲染图片，由 AppImage onLoad 回填真实宽高
        if (alive) setSizeFailed(true);
      },
    );
    return () => {
      alive = false;
    };
  }, [src]);

  const hasSize = size != null && size.w > 0 && size.h > 0;
  let width = contentWidth;
  let height = Math.round(contentWidth * 0.75);
  if (hasSize) {
    width = Math.min(contentWidth, size.w);
    height = Math.round((width * size.h) / size.w);
  }
  const slices = hasSize ? buildLongImageSlices(src || '', size.w, size.h, width, height, PixelRatio.get()) : null;

  return (
    <TouchableOpacity activeOpacity={0.9} disabled={!onPress} onPress={onPress} style={styles.richImgTouch}>
      {!src ? (
        <View style={{ width, height }} />
      ) : slices ? (
        <View style={{ width, height }}>
          {slices.map(s => (
            <AppImage
              key={s.uri}
              source={{ uri: s.uri }}
              recyclingKey={s.uri}
              style={{ width, height: s.height }}
              contentFit="fill"
              transition={0}
            />
          ))}
        </View>
      ) : hasSize || sizeFailed ? (
        <AppImage
          key={`${src}@${hasSize ? 'sized' : 'auto'}`}
          source={{ uri: src }}
          recyclingKey={src}
          style={{ width, height }}
          contentFit="contain"
          transition={100}
          onLoad={(e) => {
            if (hasSize) return;
            const w = e?.source?.width;
            const h = e?.source?.height;
            if (w > 0 && h > 0) setSize({ w, h });
          }}
        />
      ) : (
        <View style={{ width, height }} />
      )}
    </TouchableOpacity>
  );
}

interface LongHtmlViewProps {
  html: string;
  contentWidth: number;
  baseStyle?: MixedStyleDeclaration;
  /** 标签样式（会合并到内置默认值之上，可覆盖） */
  tagsStyles?: Record<string, MixedStyleDeclaration>;
  /** 点击富文本图片（查看大图） */
  onImagePress?: (urls: string[], index: number) => void;
  /** 按 #话题# 口径（topicLimit.ts）把文本节点内话题染主题蓝（动态详情等场景） */
  highlightTopics?: boolean;
  /** 话题可点击：回调收到话题名（不含 #）。传入后富文本话题包成 a 标签，纯文本预览同样可点 */
  onTopicPress?: (topic: string) => void;
}

/**
 * iOS 原生 Text 不支持中文合成斜体（PingFang 无 italic 字形、CoreText 不自动合成，
 * 而 WebView 编辑器里 WebKit 会合成），导致编辑器里的中文斜体在回显里丢失。
 * 用内联 View + skewX 斜切模拟斜体（内联 View 是真实挂载的视图，transform 生效；
 * 嵌套 Text 只是 AttributedString 的 span，transform 会被忽略）。
 * Android 系统会自动合成斜体，保持原生 italic 不包 View（也避免重复斜切）。
 */
function FakeItalicRenderer({ tnode, InternalRenderer, ...props }: any) {
  if (Platform.OS !== 'ios') {
    return <InternalRenderer tnode={tnode} {...props} />;
  }
  return (
    <View style={styles.italicSkew}>
      <InternalRenderer tnode={tnode} {...props} />
    </View>
  );
}

/**
 * 与 Quill 编辑器（LongTextEdit）对齐：块级元素不带上下外边距。
 * render-html 默认按浏览器 UA 样式给 p 等加 1em 上下 margin，而 Quill 每行一个 <p>，
 * 会导致预览间距远大于编辑器内所见；统一归零后间距完全由 baseStyle 的 lineHeight 决定。
 */
const DEFAULT_TAGS_STYLES: Record<string, MixedStyleDeclaration> = {
  p: { marginTop: 0, marginBottom: 0 },
  div: { marginTop: 0, marginBottom: 0 },
  blockquote: { marginTop: 0, marginBottom: 0 },
  h1: { marginTop: 0, marginBottom: 0 },
  h2: { marginTop: 0, marginBottom: 0 },
  h3: { marginTop: 0, marginBottom: 0 },
  h4: { marginTop: 0, marginBottom: 0 },
  h5: { marginTop: 0, marginBottom: 0 },
  h6: { marginTop: 0, marginBottom: 0 },
  ul: { marginTop: 0, marginBottom: 0 },
  ol: { marginTop: 0, marginBottom: 0 },
  li: { marginTop: 0, marginBottom: 0 },
  pre: { marginTop: 0, marginBottom: 0 },
};

/**
 * Quill 编辑器 class 样式 → RN 样式（编辑器所见 = 回显所得）。
 * ql-align-*：textAlign；ql-indent-N：Quill 语义 padding-left 3em×N（em 按当前字号换算，与编辑器一致）。
 */
const QUILL_CLASS_STYLES: Record<string, MixedStyleDeclaration> = {
  'ql-align-center': { textAlign: 'center' },
  'ql-align-right': { textAlign: 'right' },
  'ql-align-justify': { textAlign: 'justify' },
  'ql-indent-1': { paddingLeft: '3em' as any },
  'ql-indent-2': { paddingLeft: '6em' as any },
  'ql-indent-3': { paddingLeft: '9em' as any },
  'ql-indent-4': { paddingLeft: '12em' as any },
  'ql-indent-5': { paddingLeft: '15em' as any },
  'ql-indent-6': { paddingLeft: '18em' as any },
  'ql-indent-7': { paddingLeft: '21em' as any },
  'ql-indent-8': { paddingLeft: '24em' as any },
};

function LongHtmlView({ html, contentWidth, baseStyle, tagsStyles, onImagePress, highlightTopics, onTopicPress }: LongHtmlViewProps) {
  // 富文本构建整棵文档树会阻塞 JS 线程：先出纯文本轮廓，转场结束后再挂载完整渲染
  const [ready, setReady] = useState(false);
  const normalized = useMemo(() => {
    const n = normalizeLongHtmlForPreview(html);
    return highlightTopics ? highlightTopicHtml(n, !!onTopicPress) : n;
  }, [html, highlightTopics, onTopicPress]);
  const plainPreview = useMemo(
    () => html.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim(),
    [html],
  );
  const imageUrls = useMemo(() => {
    const urls: string[] = [];
    const regex = /<img\b[^>]*src=["']([^"']+)["'][^>]*>/gi;
    let m: RegExpExecArray | null;
    while ((m = regex.exec(normalized)) !== null) {
      if (!/ql-video-preview/.test(m[0])) urls.push(m[1]);
    }
    return urls;
  }, [normalized]);
  const mergedTagsStyles = useMemo(
    () => (tagsStyles ? { ...DEFAULT_TAGS_STYLES, ...tagsStyles } : DEFAULT_TAGS_STYLES),
    [tagsStyles],
  );

  const renderers = useMemo(
    () => ({
      img: ({ tnode }: any) => {
        const cls = tnode?.attributes?.class || '';
        if (cls.includes('ql-video-preview')) {
          const src = tnode?.attributes?.src;
          if (!src) return null;
          return <RichVideoBox poster={src} />;
        }
        const src = tnode?.attributes?.src;
        return (
          <RichHtmlImage
            src={src}
            contentWidth={contentWidth}
            onPress={
              onImagePress
                ? () => {
                    if (!src) return;
                    const index = imageUrls.indexOf(src);
                    onImagePress(imageUrls, index >= 0 ? index : 0);
                  }
                : undefined
            }
          />
        );
      },
      // 话题链接（topic://话题名）：拦截默认外链行为，回调给页面处理（如带话题进搜索）
      a: ({ tnode, InternalRenderer, ...props }: any) => {
        const href: string = tnode?.attributes?.href || '';
        if (onTopicPress && href.startsWith(TOPIC_LINK_SCHEME)) {
          const topic = decodeURIComponent(href.slice(TOPIC_LINK_SCHEME.length));
          return (
            <Text style={{ color: TOPIC_COLOR }} onPress={() => onTopicPress(topic)} suppressHighlighting>
              <InternalRenderer tnode={tnode} {...props} />
            </Text>
          );
        }
        return <InternalRenderer tnode={tnode} {...props} />;
      },
      // iOS 中文合成斜体（见 FakeItalicRenderer 注释）
      em: FakeItalicRenderer,
      i: FakeItalicRenderer,
    }),
    [imageUrls, onImagePress, onTopicPress, contentWidth],
  );

  useEffect(() => {
    const task = InteractionManager.runAfterInteractions(() => setReady(true));
    return () => task.cancel();
  }, []);

  if (!ready) {
    return (
      <Text style={[baseStyle as any, styles.previewText]} numberOfLines={8}>
        {highlightTopics ? renderTopicPlainText(plainPreview, onTopicPress) : plainPreview}
      </Text>
    );
  }

  return (
    <RenderHtml
      contentWidth={contentWidth}
      source={{ html: normalized }}
      baseStyle={baseStyle}
      tagsStyles={mergedTagsStyles}
      classesStyles={QUILL_CLASS_STYLES}
      renderers={renderers as any}
      // 空行 <p><br></p> 渲染成一行高（默认渲染 <Text>\n</Text> 会占两行）；
      // 段落中间/开头的 <br> 不受影响仍正常换行
      enableExperimentalBRCollapsing
    />
  );
}

export default React.memo(LongHtmlView);

const styles = StyleSheet.create({
  richImgTouch: {
    alignSelf: 'flex-start',
  },
  previewText: {
    lineHeight: scaleSizeH(24),
  },
  italicSkew: {
    transform: [{ skewX: '-15deg' }],
  },
  videoBox: {
    width: '100%',
    height: scaleSizeW(200),
    backgroundColor: '#000000',
    justifyContent: 'center',
    alignItems: 'center',
  },
  videoImg: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  playBtn: {
    width: scaleSizeW(46),
    height: scaleSizeW(46),
    borderRadius: scaleSizeW(23),
    backgroundColor: 'rgba(255,255,255,0.92)',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000000',
    shadowOpacity: 0.18,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    // Android 半透明圆按钮上 elevation 阴影会透出并渲染成八角形（shadow* 仅 iOS 生效）
    elevation: 0,
  },
});
