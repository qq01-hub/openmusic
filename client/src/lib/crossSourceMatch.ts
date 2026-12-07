import type { LyricLine, MusicSource, SearchResult, Song } from '../types';
import { normalizeDurationMs } from './duration';
import { filterDisplayLyrics } from './lyricLookup';

export type VariantFlag =
  | 'accompaniment'
  | 'instrumental'
  | 'cover'
  | 'remix'
  | 'speed'
  | 'live'
  | 'clip';

export type TrackLanguageTag =
  | 'cantonese'
  | 'mandarin'
  | 'japanese'
  | 'english'
  | 'korean'
  | 'minnan';

export type CrossSourceSongLike = Pick<Song, 'id' | 'name' | 'artist'>
  & Partial<Pick<Song, 'source' | 'album' | 'duration'>>;

export type DurationStatus =
  | 'exact'
  | 'close'
  | 'borderline'
  | 'missing'
  | 'mismatch'
  | 'preview';

export interface DurationCheckResult {
  compatible: boolean;
  status: DurationStatus;
  diffSec?: number;
  reason?: string;
}

export interface CandidateEvaluation {
  accepted: boolean;
  score: number;
  titleMatch: 'exact' | 'alt' | 'none';
  artistMatch: 'exact' | 'strong' | 'partial' | 'missing' | 'none';
  albumMatch: 'exact' | 'similar' | 'mismatch' | 'missing';
  durationStatus: DurationStatus;
  /** 缺失歌手或跨语种译名时启用，必须靠歌词或强专辑+精准时长双重核验才允许放行 */
  requiresStrictVerify: boolean;
  /** 是否需要在采纳前拉取歌词做交叉核验（五维全中时可走快速通道跳过） */
  needsLyricVerify: boolean;
  rejectReason?: string;
}

export interface LyricReference {
  isInstrumentalOnly: boolean;
  displayLineCount: number;
  /** 保留行与拉丁词边界的规范化歌词文本（供 CJK 2-gram 与拉丁词级指纹提取） */
  normalizedText: string;
  /** 末行有效演唱歌词时间戳（秒），作为真实音频最短时长下界 */
  lastLineTimeSec: number | null;
  /** 基于末行歌词 + 20s 尾奏估算的近似时长（秒） */
  estimatedDurationSec: number | null;
}

export interface LyricCompareResult {
  status: 'match' | 'mismatch' | 'instrumental_mismatch' | 'both_instrumental' | 'inconclusive';
  overlap: number;
  dice: number;
}

export interface CrossSourceQueries {
  primaryQuery: string;
  fallbackQuery: string | null;
}

export interface ReferenceDurationInfo {
  /** 来自曲目元数据的精确时长（秒） */
  exactSec: number | null;
  /** 原曲元数据缺失时，由原曲歌词末行推算的下界时长（秒） */
  lyricMinSec: number | null;
  /** 原曲元数据缺失时，由原曲歌词末行推算的估计时长（秒） */
  lyricEstimatedSec: number | null;
}

/**
 * 常见繁简对照（两两成对：繁、简，所有对均严格满足 繁 !== 简 且键唯一），
 * 用于消除 QQ / 网易 / 酷狗 港台曲库繁简差异。
 */
export const TRAD_TO_SIMP_PAIRS =
  '愛爱風风夢梦時时來来後后發发髮发聽听淚泪聲声樂乐倫伦傑杰陳陈張张鄧邓謝谢楊杨許许羅罗蘇苏蕭萧鄭郑劉刘華华國国榮荣學学偉伟東东紅红藍蓝綠绿雲云陽阳陰阴電电車车飛飞機机歡欢傷伤離离別别戀恋記记憶忆遺遗見见歸归遠远長长舊旧錯错對对過过還还這这誰谁麼么為为與与無无沒没會会讓让給给從从裡里裏里開开關关問问選选擇择動动靜静輕轻熱热溫温燈灯橋桥門门畫画詩诗書书話话語语詞词調调響响覺觉獨独單单雙双兩两萬万億亿歲岁經经歷历間间氣气節节點点線线邊边際际頭头臉脸體体蹤踪跡迹樣样種种類类條条場场變变轉转換换進进達达運运連连續续斷断絕绝終终結结滿满盡尽極极總总實实驗验證证認认識识願愿須须該该應应當当將将擬拟擁拥牽牵棄弃護护贖赎殘残滅灭爛烂湧涌飄飘蕩荡搖摇擺摆滾滚燙烫燒烧燼烬塵尘霧雾凍冻晝昼曉晓閃闪爍烁濃浓虛虚偽伪謊谎約约諾诺緣缘輪轮迴回圓圆環环繞绕纏缠綿绵糾纠絆绊瘋疯驕骄強强軟软懼惧憂忧鬱郁煩烦惱恼嘆叹啞哑穩稳寧宁詳详鹹咸鮮鲜豔艳麗丽醜丑壞坏惡恶純纯淨净潔洁髒脏亂乱雜杂簡简複复難难淺浅寬宽遙遥遼辽闊阔廣广細细聖圣靈灵龍龙鳳凤鳥鸟魚鱼蟲虫貓猫獅狮馬马葉叶櫻樱楓枫蘭兰蓮莲薔蔷荊荆嶺岭灣湾灘滩鎮镇鄉乡館馆樓楼閣阁宮宫園园臺台檯台颱台滬沪粵粤閩闽專专輯辑錄录現现劇剧視视遊游戲戏題题鈴铃損损質质號号碼码編编彈弹鋼钢薩萨箏筝貝贝隊队團团組组兒儿決决戰战爭争勝胜敗败輸输贏赢躍跃啟启親亲侶侣禮礼爺爷寶宝紀纪冊册頁页員员觀观眾众臟脏脈脉膠胶捲卷帶带盤盘裝装飾饰謎谜預预傳传說说筆笔備备郵邮鑰钥鎖锁鏈链鐵铁軌轨鐘钟錶表針针圖图標标緯纬頻频網网絡络級级刪删尋寻掙挣猶犹堅坚執执著着頑顽巔巅輝辉燦灿絢绚繽缤紛纷恆恒懷怀復复剎刹個个們们師师導导騎骑俠侠劍剑軍军盜盗醫医鄰邻顏颜閨闺夥伙敵敌騙骗殭僵屍尸獸兽鷗鸥烏乌鴉鸦鴿鸽螢萤鯨鲸鯊鲨錦锦鯉鲤蝸蜗蝟猬駿骏藝艺術术買买賣卖錢钱銀银銅铜鏡镜煙烟麵面餅饼藥药瘡疮讀读寫写丟丢撿捡掛挂習习練练試试乾干濕湿鬧闹齊齐黃黄齒齿頸颈腳脚腦脑勢势慶庆蒼苍滄沧淒凄涼凉憐怜殤伤燭烛盞盏縷缕絲丝織织繡绣緞段帳帐簾帘妝妆釵钗釧钏鬢鬓傾倾謠谣韻韵譜谱鑼锣鐃铙鐺铛憑凭欄栏腸肠彎弯鉤钩漢汉揚扬靄霭';

const TRAD_TO_SIMP_MAP = (() => {
  const map = new Map<string, string>();
  const chars = [...TRAD_TO_SIMP_PAIRS];
  for (let i = 0; i + 1 < chars.length; i += 2) {
    const trad = chars[i];
    const simp = chars[i + 1];
    if (trad !== simp && !map.has(trad)) {
      map.set(trad, simp);
    }
  }
  return map;
})();

export function toSimplifiedChinese(value: string): string {
  if (!value) return '';
  let changed = false;
  let result = '';
  for (const ch of value) {
    const mapped = TRAD_TO_SIMP_MAP.get(ch);
    if (mapped) {
      result += mapped;
      changed = true;
    } else {
      result += ch;
    }
  }
  return changed ? result : value;
}

export function normalizeBaseText(value: string | undefined): string {
  return toSimplifiedChinese(String(value || '').normalize('NFKC').trim().toLowerCase());
}

export function compactAlnum(value: string | undefined): string {
  return normalizeBaseText(value).replace(/[^\p{L}\p{N}]+/gu, '');
}

const BRACKET_SEGMENT_RE = /\(([^()]*)\)|（([^（）]*)）|\[([^\[\]]*)\]|【([^【】]*)】|「([^「」]*)」|『([^『』]*)』/gu;
const BOOK_TITLE_RE = /《[^》]*》/gu;

const ACCOMPANIMENT_TAG_RE = /^(?:(?:(?:纯|原版|官方|消音|高清|无损|立体声|和声|女声|男声|高潮)\s*)?伴奏(?:版|版本|带|音轨)?|(?:ktv|卡拉\s*ok)(?:\s*(?:版|版本|伴奏|伴奏版))?|(?:消音|去人声|无人声)(?:版|版本|伴奏)?|(?:instrumental|inst\.?|off[\s-]*vocal|no[\s-]*vocal|without\s+vocals?|vocal[\s-]*less|karaoke|backing\s+track|minus\s+one)(?:\s+(?:ver\.?|version|mix|edit|track))?|オフボーカル|(?:オリジナル[・\s]*)?カラオケ)$/iu;
const ACCOMPANIMENT_PHRASE_RE = /(?<![的之为给无没不非含附爱来做当])伴奏(?:版|版本|带|音轨|纯音乐)?(?=$|\s|[/|、,;·+&–—~])|\b(?:off[\s-]*vocal|no[\s-]*vocal|karaoke|backing\s+track|minus\s+one|vocal[\s-]*less)\b|(?:\binst\.?(?:\s+ver(?:sion)?)?$|\binstrumental(?:\s+(?:ver\.?|version|mix|edit|track))?$)/iu;
const INSTRUMENTAL_TAG_RE = /(?:纯音乐|轻音乐|钢琴版|钢琴曲|钢琴独奏|吉他版|吉他弹唱|电吉他版|木吉他版|弹唱版|指弹|古筝版|二胡版|笛子版|唢呐版|八音盒|萨克斯版|小提琴版|大提琴版|管弦乐版|交响乐版|音乐盒|\bpiano\s*(?:ver\.?|version|cover|solo)?\b|\bguitar\s*(?:ver\.?|version|cover|solo)?\b|\bmusic\s*box\b|\borchestral\b|\bacoustic\s+instrumental\b)/iu;
const COVER_TAG_RE = /(?:翻唱|翻弹|原唱\s*[:：]|翻唱自|致敬|模仿|女声版|男声版|女生版|男生版|烟嗓版|治愈版|温柔版|深情版|童声版|戏腔版|民谣版|古风版|国风版|说唱版|抒情版|伤感版|阿卡贝拉|人声翻唱|网络翻唱|抖音热歌|抖音最火|抖音版|抖音完整版|抖音热播|热播版|热搜版|快手版|网红版|\bcover\b|\ba\s*cappella\b)/iu;
const REMIX_TAG_RE = /(?:remix|\bdj(?:\s*版|\s*热播|\s*慢摇|\s*加快|\s*mix|\s*remix)?\b|慢摇|蹦迪|串烧|电音版|夜店版|舞曲版|\bmedley\b|\bmashup\b|\bbootleg\b|\bclub\s*mix\b|\bdance\s*mix\b|\btrap\s*mix\b|\bhouse\s*mix\b|\bedm\b|\bvip\s*mix\b)/iu;
const SPEED_TAG_RE = /(?:加速版|加快版|变速版|降调版|升调版|慢放版|降速版|倍速版|\b0\.[789]\d?\s*x\b|\b1\.[12345]\d?\s*x\b|\bsped\s*up\b|\bspeed\s*up\b|\bslowed\b|\bnightcore\b|\breverb\b|\b8d\b)/iu;
const LIVE_TAG_RE = /(?:\blive\b|现场版?|演唱会|巡演|音乐节|\bunplugged\b|不插电|声生不息|中国好声音|天赐的声音|我是歌手|蒙面唱将|跨年晚会|春晚|音乐会)/iu;
const CLIP_TAG_RE = /(?:片段|铃声|彩铃|高潮版|剪辑版|精华版|试听版?|预告版?|剧情版|念白版|对话版|1分钟|30秒|60秒|\bpreview\b|\bringtone\b|\bshort\s*(?:ver\.?|version|edit)?\b|\btv\s*(?:size|ver\.?|version|edit)\b|\bdemo\b|\bsnippet\b|\bcut\b)/iu;

const FEAT_EXTRACT_RE = /^(?:feat\.?|ft\.?|featuring|with)\s+(.+)$/iu;
const DECORATIVE_TAG_RE = /(?:主题曲|片头曲|片尾曲|插曲|推广曲|宣传曲|印象曲|概念曲|角色曲|定档曲|人物曲|原声带|\bost\b|\bbgm\b|电影|电视剧|网剧|动画|动漫|番剧|综艺|游戏|广告|纪录片|舞台剧|广播剧|官方版|正式版|完整版|原版|原唱版?|单曲版|专辑版|珍藏版|典藏版|数字版|重制版|重置版|修复版|母带|无损|杜比|\bremaster(?:ed)?\b|\bexplicit\b|\bclean\b|\boriginal(?:\s+(?:mix|ver\.?|version))?\b|\balbum\s*(?:ver\.?|version)\b|\bsingle\s*(?:ver\.?|version)\b|\bradio\s*edit\b|\bhi-?res\b|\bprod\.?\b)/iu;
const SEQUEL_OR_PART_RE = /^(?:pt\.?|part|vol\.?|no\.?|chapter|ep\.?|episode|act|#|第)?\s*(?:[2-9]|[1-9]\d+|ii|iii|iv|v|vi|下|续|终章)$/iu;

const SUFFIX_ACCOMPANIMENT_RE = /(?:纯伴奏|原版伴奏|官方伴奏|消音伴奏|高清伴奏|无损伴奏|立体声伴奏|和声伴奏|伴奏版|伴奏带|ktv版|ktv伴奏|ktv伴奏版|卡拉ok版|消音版)$/iu;
const SUFFIX_SPACED_VARIANT_RE = /\s+(?:伴奏(?:版|版本)?|纯伴奏|消音伴奏|消音版|ktv版|ktv伴奏|live(?:版)?|现场版?|remix|dj版?|慢摇|翻唱|加速版|降调版|慢放|纯音乐|钢琴版|吉他版|片段|铃声|高潮版|off[\s-]*vocal|no[\s-]*vocal|inst\.|backing\s+track|minus\s+one|(?:instrumental|karaoke)\s+(?:ver\.?|version)|sped\s*up|slowed)$/iu;

const ALBUM_JUNK_COVER_RE = /(?:伴奏大全|伴奏合集|伴奏带|ktv金曲|网红翻唱|热歌翻唱|翻唱合集|翻唱作品|网络翻唱|抖音热歌|抖音最火|抖音神曲|热门dj|车载dj|慢摇串烧|dj舞曲|劲爆dj|铃声合集|手机铃声|纯音乐合集|轻音乐合集|八音盒合集)/iu;
const ALBUM_LIVE_RE = /(?:演唱会|巡回演唱会|巡演|live\s*(?:album|concert|in\b|at\b)|现场专辑|音乐节现场|声生不息|天赐的声音|中国好声音|我是歌手|歌手\s*20\d{2}|蒙面唱将)/iu;

const IGNORED_ALBUM_RE = /^(?:未知专辑|未知|无|single|ep|unknown|untitled|专辑)$/iu;
const IGNORED_ARTIST_SET = new Set([
  '未知歌手',
  '未知',
  'unknown',
  'unknownartist',
  'variousartists',
  'various',
  'va',
  '群星',
  '华语群星',
  '网络歌手',
  '佚名',
]);

function detectLanguageTag(segment: string): TrackLanguageTag | null {
  const clean = segment.replace(BOOK_TITLE_RE, '').trim();
  if (!clean) return null;
  if (/(?:粤语|广东话|\bcantonese\b)/iu.test(clean)) return 'cantonese';
  if (/(?:国语|普通话|\bmandarin\b)/iu.test(clean)) return 'mandarin';
  if (/(?:日语|日文|日版|\bjapanese\b|\bjp\s*ver)/iu.test(clean)) return 'japanese';
  if (/(?:英语|英文|英版|\benglish\b|\ben\s*ver)/iu.test(clean)) return 'english';
  if (/(?:韩语|韩文|韩版|\bkorean\b|\bkr\s*ver)/iu.test(clean)) return 'korean';
  if (/(?:闽南语|台语|台语版)/iu.test(clean)) return 'minnan';
  return null;
}

function classifyTagSegment(rawSegment: string, flags: Set<VariantFlag>): {
  hasVariant: boolean;
  isDecorative: boolean;
  language: TrackLanguageTag | null;
  featText: string | null;
} {
  const clean = normalizeBaseText(rawSegment).replace(BOOK_TITLE_RE, '').trim();
  if (!clean) {
    return { hasVariant: false, isDecorative: Boolean(rawSegment.includes('《')), language: null, featText: null };
  }

  const featMatch = clean.match(FEAT_EXTRACT_RE);
  if (featMatch) {
    return { hasVariant: false, isDecorative: true, language: null, featText: featMatch[1].trim() };
  }

  let hasVariant = false;
  let language: TrackLanguageTag | null = null;
  const parts = clean.split(/[/|、,;·+&–—~]|\s+-\s+/u).map((p) => p.trim()).filter(Boolean);
  for (const part of parts) {
    if (!language) language = detectLanguageTag(part);
    const hasNegatedAccompaniment = /(?:非|不含|含|附|带)伴奏|with\s+vocals?/iu.test(part);
    if (!hasNegatedAccompaniment && (ACCOMPANIMENT_TAG_RE.test(part) || ACCOMPANIMENT_PHRASE_RE.test(part))) {
      flags.add('accompaniment');
      hasVariant = true;
    }
    if (INSTRUMENTAL_TAG_RE.test(part)) {
      flags.add('instrumental');
      hasVariant = true;
    }
    if (COVER_TAG_RE.test(part)) {
      flags.add('cover');
      hasVariant = true;
    }
    if (REMIX_TAG_RE.test(part)) {
      flags.add('remix');
      hasVariant = true;
    }
    if (SPEED_TAG_RE.test(part)) {
      flags.add('speed');
      hasVariant = true;
    }
    if (LIVE_TAG_RE.test(part)) {
      flags.add('live');
      hasVariant = true;
    }
    if (CLIP_TAG_RE.test(part)) {
      flags.add('clip');
      hasVariant = true;
    }
  }

  const isYearOnly = /^(?:19\d{2}|20\d{2})(?:\s*(?:年|版|ver\.?|version|remaster(?:ed)?))?$/iu.test(clean);
  const isDecorative =
    hasVariant
    || Boolean(language)
    || isYearOnly
    || rawSegment.includes('《')
    || DECORATIVE_TAG_RE.test(clean);

  return { hasVariant, isDecorative, language, featText: null };
}

function isCrossScriptAltPair(mainText: string, bracketText: string): boolean {
  const mainCompact = compactAlnum(mainText);
  const bracketCompact = compactAlnum(bracketText);
  if (mainCompact.length < 2 || bracketCompact.length < 2) return false;
  if (SEQUEL_OR_PART_RE.test(normalizeBaseText(bracketText))) return false;
  const mainHasHan = /\p{Script=Han}/u.test(mainCompact);
  const bracketHasHan = /\p{Script=Han}/u.test(bracketCompact);
  const mainHasLatin = /[a-z]/i.test(mainCompact);
  const bracketHasLatin = /[a-z]/i.test(bracketCompact);
  return (mainHasHan && !bracketHasHan && bracketHasLatin)
    || (!mainHasHan && mainHasLatin && bracketHasHan);
}

export interface ParsedTitle {
  raw: string;
  /** 供跨源搜索使用、已去掉出处附注但保留可读性的歌名 */
  searchTitle: string;
  /** 规范化紧凑核心主标题 */
  core: string;
  /** 完整规范化标题（含非装饰括号） */
  full: string;
  /** 合法译名或清洗后备选标题 */
  altTitles: string[];
  variantFlags: Set<VariantFlag>;
  language: TrackLanguageTag | null;
  featArtists: string[];
}

export function parseTrackTitle(rawName: string | undefined, rawAlbum?: string): ParsedTitle {
  const original = String(rawName || '').normalize('NFKC').trim();
  const normalized = toSimplifiedChinese(original);
  const variantFlags = new Set<VariantFlag>();
  let language: TrackLanguageTag | null = null;
  const featArtists: string[] = [];
  const altTitles: string[] = [];

  // 先处理括号内容，决定哪些需要剥离、哪些保留、哪些记作版本/译名
  const keptParts: string[] = [];
  let cursor = 0;
  const bracketItems: Array<{ start: number; end: number; inner: string }> = [];
  for (const match of normalized.matchAll(BRACKET_SEGMENT_RE)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    const inner = match.slice(1).find((v) => v !== undefined) ?? '';
    bracketItems.push({ start, end, inner });
  }

  const outsideText = normalized.replace(BRACKET_SEGMENT_RE, ' ').trim();
  for (const item of bracketItems) {
    keptParts.push(normalized.slice(cursor, item.start));
    const classified = classifyTagSegment(item.inner, variantFlags);
    if (classified.language && !language) language = classified.language;
    if (classified.featText) featArtists.push(classified.featText);

    if (classified.isDecorative) {
      // 装饰/版本/出处括号从主标题剥离，版本信息已记入 variantFlags
    } else if (isCrossScriptAltPair(outsideText, item.inner)) {
      const altCompact = compactAlnum(item.inner);
      if (altCompact.length >= 2) altTitles.push(altCompact);
    } else {
      keptParts.push(` (${item.inner}) `);
    }
    cursor = item.end;
  }
  keptParts.push(normalized.slice(cursor));

  let working = keptParts.join('').replace(/\s+/g, ' ').trim();

  // 剥离尾部独立的 "feat. xxx" / "ft. xxx"
  const trailingFeat = working.match(/^(.*?)\s+(?:feat\.?|ft\.?|featuring)\s+(.+)$/iu);
  if (trailingFeat && trailingFeat[1].trim()) {
    working = trailingFeat[1].trim();
    featArtists.push(trailingFeat[2].trim());
  }

  // 检查显式分隔后缀："歌名 - 伴奏" / "歌名 - Live" / "歌名 - DJ版"
  const dashParts = working.match(/^(.+?)\s+[-–—|/:]\s+(.+)$/u);
  if (dashParts) {
    const head = dashParts[1].trim();
    const tail = dashParts[2].trim();
    const classified = classifyTagSegment(tail, variantFlags);
    if (classified.language && !language) language = classified.language;
    if (classified.featText) featArtists.push(classified.featText);
    if (head && classified.isDecorative) {
      working = head;
    }
  }

  // 检查尾部无括号的明确变体词（如 "晴天伴奏版" / "晴天 Live" / "晴天 DJ版"）
  const spacedSuffix = working.match(SUFFIX_SPACED_VARIANT_RE);
  if (spacedSuffix && spacedSuffix.index && working.slice(0, spacedSuffix.index).trim()) {
    const suffixText = spacedSuffix[0].trim();
    const prefixText = working.slice(0, spacedSuffix.index).trim();
    if (!/[不非含附带无没]$/u.test(prefixText)) {
      const classified = classifyTagSegment(suffixText, variantFlags);
      if (classified.hasVariant) {
        working = prefixText;
      }
    }
  } else {
    const strongSuffix = working.match(SUFFIX_ACCOMPANIMENT_RE);
    if (strongSuffix && strongSuffix.index && working.slice(0, strongSuffix.index).trim()) {
      const prefixText = working.slice(0, strongSuffix.index).trim();
      if (!/[不非含附带无没的之为给爱来做当]$/u.test(prefixText)) {
        variantFlags.add('accompaniment');
        working = prefixText;
      }
    }
  }

  // 仅当标题本身以独立数字编号开头（如 "01. 晴天"）时，把去编号版写入备选标题
  const numbered = working.match(/^\d{1,2}\s*[.、]\s*(.+)$/u);
  if (numbered && compactAlnum(numbered[1]).length >= 2) {
    altTitles.push(compactAlnum(numbered[1]));
  }

  // 专辑名中的强变体线索（如《抖音最火DJ》《热门伴奏合集》《2023巡回演唱会Live》）
  if (rawAlbum) {
    const normAlbum = normalizeBaseText(rawAlbum);
    if (ALBUM_JUNK_COVER_RE.test(normAlbum)) {
      if (/(?:伴奏|ktv)/iu.test(normAlbum)) variantFlags.add('accompaniment');
      if (/(?:纯音乐|轻音乐|八音盒)/iu.test(normAlbum)) variantFlags.add('instrumental');
      if (/(?:翻唱|抖音|网红)/iu.test(normAlbum)) variantFlags.add('cover');
      if (/(?:dj|慢摇|串烧|舞曲)/iu.test(normAlbum)) variantFlags.add('remix');
      if (/(?:铃声)/iu.test(normAlbum)) variantFlags.add('clip');
    }
    if (ALBUM_LIVE_RE.test(normAlbum)) {
      variantFlags.add('live');
    }
  }

  let core = compactAlnum(working);
  const full = compactAlnum(normalized);
  if (!core) {
    core = full;
    working = normalized;
  }

  const searchTitle = working
    .replace(BRACKET_SEGMENT_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim() || original;

  return {
    raw: original,
    searchTitle,
    core,
    full,
    altTitles: [...new Set(altTitles.filter((t) => t && t !== core))],
    variantFlags,
    language,
    featArtists,
  };
}

export interface ParsedArtistEntity {
  display: string;
  aliases: Set<string>;
}

const ARTIST_SPLIT_RE = /\s*(?:[/\\、,，;；&＆×]|\bfeat\.?\s+|\bft\.?\s+|\bfeaturing\s+|\bwith\s+|\bvs\.?\s+)\s*/iu;
const NON_ALIAS_LATIN_PREFIXES = new Set(['dj', 'mc', 'remix', 'cover', 'live', 'ktv', 'bgm', 'ost', 'feat', 'ft', 'ver']);
const SUSPICIOUS_ARTIST_MODIFIER_RE = /(?:^(?:dj|mc)[\s._-]*[\p{Script=Han}]|(?:^|\s)(?:dj|mc)(?:\s|$)|翻唱|伴奏|纯音乐|模仿秀|致敬|铃声)/iu;

function buildArtistAliases(segment: string): ParsedArtistEntity | null {
  const normalized = normalizeBaseText(segment);
  if (!normalized) return null;

  const aliases = new Set<string>();
  const fullCompact = compactAlnum(normalized);
  if (!fullCompact || IGNORED_ARTIST_SET.has(fullCompact)) return null;
  aliases.add(fullCompact);

  // 拆分括号内的中/英文别名：例如 "周杰伦 (Jay Chou)" -> "周杰伦", "jaychou"
  const outside = normalized.replace(BRACKET_SEGMENT_RE, ' ').trim();
  const outsideCompact = compactAlnum(outside);
  if (outsideCompact && outsideCompact.length >= 2 && !IGNORED_ARTIST_SET.has(outsideCompact)) {
    aliases.add(outsideCompact);
  }
  for (const match of normalized.matchAll(BRACKET_SEGMENT_RE)) {
    const inner = match.slice(1).find((v) => v !== undefined) ?? '';
    const innerCompact = compactAlnum(inner);
    if (innerCompact && innerCompact.length >= 2 && !IGNORED_ARTIST_SET.has(innerCompact)) {
      aliases.add(innerCompact);
    }
  }

  // 拆分中英艺名：例如 "G.E.M. 邓紫棋" / "G.E.M.邓紫棋" / "JJ Lin 林俊杰" / "A-Lin 黄丽玲"
  // 必须要求中英文间有空格/点/连字符分隔，且拉丁词不是 DJ/MC/Remix/Cover 等修饰词，防止 "DJ周杰伦" 误拆出 "周杰伦"。
  const baseForScriptSplit = outside || normalized;
  const separatedScriptMatch = baseForScriptSplit.match(/^([a-z][a-z0-9.\-\s]{1,24}?)(?:[\s.]+)(\p{Script=Han}{2,12})$/u)
    || baseForScriptSplit.match(/^(\p{Script=Han}{2,12})(?:[\s.]+)([a-z][a-z0-9.\-\s]{1,24})$/u);
  if (separatedScriptMatch) {
    const partA = separatedScriptMatch[1];
    const partB = separatedScriptMatch[2];
    const hanPart = /\p{Script=Han}/u.test(partA) ? partA : partB;
    const latinPart = compactAlnum(/\p{Script=Han}/u.test(partA) ? partB : partA);
    if (
      hanPart.length >= 2
      && latinPart.length >= 2
      && !NON_ALIAS_LATIN_PREFIXES.has(latinPart)
    ) {
      if (!IGNORED_ARTIST_SET.has(hanPart)) aliases.add(hanPart);
      if (!IGNORED_ARTIST_SET.has(latinPart)) aliases.add(latinPart);
    }
  }

  return {
    display: (outside || segment).trim(),
    aliases,
  };
}

export function parseArtists(rawArtist: string | undefined, extraFeatArtists: string[] = []): ParsedArtistEntity[] {
  const inputs = [String(rawArtist || ''), ...extraFeatArtists];
  const entities: ParsedArtistEntity[] = [];
  const seen = new Set<string>();

  for (const raw of inputs) {
    const trimmed = String(raw || '').normalize('NFKC').trim();
    if (!trimmed) continue;
    for (const part of trimmed.split(ARTIST_SPLIT_RE)) {
      const entity = buildArtistAliases(part);
      if (!entity) continue;
      const key = [...entity.aliases].sort().join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      entities.push(entity);
    }
  }
  return entities;
}

function artistEntitiesMatch(a: ParsedArtistEntity, b: ParsedArtistEntity): boolean {
  for (const alias of a.aliases) {
    if (b.aliases.has(alias)) return true;
  }
  return false;
}

function hasHanScript(entities: ParsedArtistEntity[]): boolean {
  return entities.some((e) => [...e.aliases].some((a) => /\p{Script=Han}/u.test(a)));
}

function hasLatinScript(entities: ParsedArtistEntity[]): boolean {
  return entities.some((e) => [...e.aliases].some((a) => /[a-z]/i.test(a)));
}

function areDifferentWritingSystems(a: ParsedArtistEntity[], b: ParsedArtistEntity[]): boolean {
  if (a.length === 0 || b.length === 0) return false;
  const aHanOnly = hasHanScript(a) && !hasLatinScript(a);
  const bLatinOnly = !hasHanScript(b) && hasLatinScript(b);
  const aLatinOnly = !hasHanScript(a) && hasLatinScript(a);
  const bHanOnly = hasHanScript(b) && !hasLatinScript(b);
  return (aHanOnly && bLatinOnly) || (aLatinOnly && bHanOnly);
}

function normalizeAlbumKey(rawAlbum: string | undefined): string {
  const norm = normalizeBaseText(rawAlbum);
  if (!norm || IGNORED_ALBUM_RE.test(norm)) return '';
  const stripped = norm.replace(BRACKET_SEGMENT_RE, ' ').trim();
  const compact = compactAlnum(stripped || norm);
  if (!compact || IGNORED_ALBUM_RE.test(compact)) return '';
  return compact;
}

export function durationToSeconds(value: unknown): number | null {
  const ms = normalizeDurationMs(value);
  return ms ? ms / 1000 : null;
}

/**
 * 校验时长是否兼容，兼顾跨平台封装误差与 VIP 30s/60s 试听截断拦截。
 */
export function evaluateDurationMatch(
  reference: ReferenceDurationInfo,
  candidateDurationSec: number | null | undefined,
  options: { isLive?: boolean } = {},
): DurationCheckResult {
  const candSec = Number(candidateDurationSec);
  if (!Number.isFinite(candSec) || candSec <= 0) {
    return { compatible: true, status: 'missing' };
  }

  const wantedSec = reference.exactSec;
  if (wantedSec && Number.isFinite(wantedSec) && wantedSec > 0) {
    // 典型 30s / 60s 试听片段硬拦截
    if (wantedSec >= 90 && candSec <= 65) {
      return {
        compatible: false,
        status: 'preview',
        diffSec: Math.abs(wantedSec - candSec),
        reason: 'preview_clip',
      };
    }

    const diffSec = Math.abs(wantedSec - candSec);
    const hardMaxDiff = options.isLive ? 15 : 12;
    const shortTrackLimit = Math.max(6, wantedSec * 0.1);
    const effectiveMaxDiff = Math.min(hardMaxDiff, shortTrackLimit);

    if (diffSec > effectiveMaxDiff) {
      return { compatible: false, status: 'mismatch', diffSec, reason: 'duration_mismatch' };
    }
    if (diffSec <= 2.5) {
      return { compatible: true, status: 'exact', diffSec };
    }
    if (diffSec <= 5.5) {
      return { compatible: true, status: 'close', diffSec };
    }
    return { compatible: true, status: 'borderline', diffSec };
  }

  // 原曲元数据缺失，退化使用原曲歌词末行时间作为音频最短时长下界
  if (reference.lyricMinSec && reference.lyricMinSec >= 25) {
    if (reference.lyricMinSec >= 75 && candSec <= 65) {
      return { compatible: false, status: 'preview', reason: 'preview_clip_vs_lyrics' };
    }
    if (candSec < reference.lyricMinSec - 6) {
      return { compatible: false, status: 'mismatch', reason: 'shorter_than_lyrics' };
    }
    if (reference.lyricEstimatedSec && candSec > reference.lyricEstimatedSec + 90) {
      return { compatible: false, status: 'mismatch', reason: 'much_longer_than_lyrics' };
    }
    if (reference.lyricEstimatedSec && Math.abs(candSec - reference.lyricEstimatedSec) <= 10) {
      return { compatible: true, status: 'close', diffSec: Math.abs(candSec - reference.lyricEstimatedSec) };
    }
    return { compatible: true, status: 'borderline' };
  }

  return { compatible: true, status: 'missing' };
}

function areVariantsCompatible(
  wanted: ParsedTitle,
  candidate: ParsedTitle,
): { compatible: boolean; reason?: string; bonus: number } {
  // 语种冲突（如粤语版 vs 国语版）
  if (wanted.language && candidate.language && wanted.language !== candidate.language) {
    return { compatible: false, reason: 'language_mismatch', bonus: 0 };
  }

  // 非对称拦截：原曲不是某类实质变体，候选绝不能用该变体冒充
  const strictBlockFlags: VariantFlag[] = [
    'accompaniment',
    'instrumental',
    'cover',
    'remix',
    'speed',
    'live',
    'clip',
  ];
  for (const flag of strictBlockFlags) {
    if (!wanted.variantFlags.has(flag) && candidate.variantFlags.has(flag)) {
      return { compatible: false, reason: `unexpected_${flag}`, bonus: 0 };
    }
  }

  // 原曲本身明确要求特定变体时，候选不能丢失对应核心变体
  const requiredWhenWanted: VariantFlag[] = ['accompaniment', 'instrumental', 'remix', 'speed', 'clip'];
  for (const flag of requiredWhenWanted) {
    if (wanted.variantFlags.has(flag) && !candidate.variantFlags.has(flag)) {
      return { compatible: false, reason: `missing_${flag}`, bonus: 0 };
    }
  }

  let bonus = 0;
  for (const flag of wanted.variantFlags) {
    if (candidate.variantFlags.has(flag)) bonus += 10;
  }
  return { compatible: true, bonus };
}

function stripArtistSuffixFromTitle(title: ParsedTitle, artists: ParsedArtistEntity[]): string | null {
  const dash = title.raw.normalize('NFKC').match(/^(.+?)\s+[-–—]\s+(.+)$/u);
  if (!dash) return null;
  const tailCompact = compactAlnum(dash[2]);
  if (!tailCompact) return null;
  const matchesArtist = artists.some((artist) => artist.aliases.has(tailCompact));
  if (!matchesArtist) return null;
  const headCompact = compactAlnum(dash[1]);
  return headCompact.length >= 2 ? headCompact : null;
}

export function evaluateCrossSourceCandidate(
  song: CrossSourceSongLike,
  candidate: SearchResult,
  referenceOverride?: Partial<ReferenceDurationInfo>,
): CandidateEvaluation {
  const reject = (
    reason: string,
    partial: Partial<CandidateEvaluation> = {},
  ): CandidateEvaluation => ({
    accepted: false,
    score: -1,
    titleMatch: 'none',
    artistMatch: 'none',
    albumMatch: 'missing',
    durationStatus: 'missing',
    requiresStrictVerify: false,
    needsLyricVerify: true,
    rejectReason: reason,
    ...partial,
  });

  if (!candidate.id || (song.source && candidate.source === song.source)) {
    return reject('same_source_or_missing_id');
  }

  const wantedTitle = parseTrackTitle(song.name, song.album);
  const candidateTitle = parseTrackTitle(candidate.name, candidate.album);
  if (!wantedTitle.core || !candidateTitle.core) {
    return reject('empty_title');
  }

  // 1. 版本/变体兼容性硬拦截（先于标题与打分，杜绝伴奏/翻唱/Live/DJ/变速/片段冒充原曲）
  const variantCheck = areVariantsCompatible(wantedTitle, candidateTitle);
  if (!variantCheck.compatible) {
    return reject(variantCheck.reason || 'variant_mismatch');
  }

  // 原曲歌手不含 DJ/MC/翻唱/伴奏等署名修饰时，直接拦截明显为翻唱/DJ 署名的候选
  if (
    !SUSPICIOUS_ARTIST_MODIFIER_RE.test(normalizeBaseText(song.artist))
    && SUSPICIOUS_ARTIST_MODIFIER_RE.test(normalizeBaseText(candidate.artist))
  ) {
    return reject('suspicious_candidate_artist');
  }

  // 2. 歌手集合解析（包含标题中 feat. 拆出的客串歌手）
  const wantedArtists = parseArtists(song.artist, wantedTitle.featArtists);
  const candidateArtists = parseArtists(candidate.artist, candidateTitle.featArtists);

  // 3. 标题精确匹配（废弃宽泛子串包含，避免同名延伸曲/串烧/续作误中）
  let titleMatch: CandidateEvaluation['titleMatch'] = 'none';
  let score = 0;

  const wantedStrippedArtist = stripArtistSuffixFromTitle(wantedTitle, wantedArtists);
  const candStrippedArtist = stripArtistSuffixFromTitle(candidateTitle, candidateArtists);
  const wantedAltSet = new Set([
    ...wantedTitle.altTitles,
    ...(wantedStrippedArtist ? [wantedStrippedArtist] : []),
  ]);
  const candAltSet = new Set([
    ...candidateTitle.altTitles,
    ...(candStrippedArtist ? [candStrippedArtist] : []),
  ]);

  if (wantedTitle.core === candidateTitle.core || wantedTitle.full === candidateTitle.full) {
    titleMatch = 'exact';
    score += 70;
  } else if (
    candAltSet.has(wantedTitle.core)
    || wantedAltSet.has(candidateTitle.core)
    || [...wantedAltSet].some((alt) => candAltSet.has(alt))
  ) {
    titleMatch = 'alt';
    score += 58;
  } else {
    return reject('title_mismatch');
  }

  // 4. 歌手集合精确比对（实体别名交集，彻底杜绝 "林" 匹配 "林俊杰" 或 "DJ周杰伦" 匹配 "周杰伦"）
  let artistMatch: CandidateEvaluation['artistMatch'] = 'missing';
  let requiresStrictVerify = false;

  if (wantedArtists.length === 0 || candidateArtists.length === 0) {
    artistMatch = 'missing';
    requiresStrictVerify = true;
  } else {
    let matchedWanted = 0;
    for (const wa of wantedArtists) {
      if (candidateArtists.some((ca) => artistEntitiesMatch(wa, ca))) {
        matchedWanted += 1;
      }
    }
    let matchedCandidate = 0;
    for (const ca of candidateArtists) {
      if (wantedArtists.some((wa) => artistEntitiesMatch(wa, ca))) {
        matchedCandidate += 1;
      }
    }

    const primaryWantedMatched = candidateArtists.some((ca) => artistEntitiesMatch(wantedArtists[0], ca));
    const primaryCandidateMatched = wantedArtists.some((wa) => artistEntitiesMatch(wa, candidateArtists[0]));

    if (matchedWanted === 0) {
      // 同书写系统歌手完全不交集（如周杰伦 vs 林俊杰）直接淘汰；
      // 仅当跨书写系统（如 泰勒斯威夫特 vs Taylor Swift）且标题精确匹配时，允许进入严格复核候补。
      if (titleMatch === 'exact' && areDifferentWritingSystems(wantedArtists, candidateArtists)) {
        artistMatch = 'none';
        requiresStrictVerify = true;
      } else {
        return reject('artist_mismatch', { titleMatch, artistMatch: 'none' });
      }
    } else if (matchedWanted === wantedArtists.length && matchedCandidate === candidateArtists.length) {
      artistMatch = 'exact';
      score += 35;
    } else if (primaryWantedMatched && primaryCandidateMatched) {
      const extraCandidates = candidateArtists.length - matchedCandidate;
      if (extraCandidates >= 2 && wantedArtists.length === 1) {
        // 原曲是独唱，候选却夹带多个陌生人（典型群星翻唱/串烧）
        return reject('too_many_extra_artists', { titleMatch, artistMatch: 'partial' });
      }
      artistMatch = 'strong';
      score += extraCandidates === 0 ? 28 : 22;
    } else if (primaryWantedMatched) {
      // 候选主歌手不是原曲歌手（如 "某翻唱者 / 周杰伦"）：高度疑似翻唱/借名
      if (wantedArtists.length === 1 && candidateArtists.length > 1) {
        return reject('unmatched_lead_artist', { titleMatch, artistMatch: 'partial' });
      }
      artistMatch = 'partial';
      score += 16;
    } else {
      return reject('primary_artist_mismatch', { titleMatch, artistMatch: 'none' });
    }
  }

  // 5. 时长匹配校验（结合精确元数据时长或歌词参考下界）
  const refDuration: ReferenceDurationInfo = {
    exactSec: referenceOverride?.exactSec ?? durationToSeconds(song.duration),
    lyricMinSec: referenceOverride?.lyricMinSec ?? null,
    lyricEstimatedSec: referenceOverride?.lyricEstimatedSec ?? null,
  };
  const candDurationSec = durationToSeconds(candidate.duration);
  const durationCheck = evaluateDurationMatch(refDuration, candDurationSec, {
    isLive: wantedTitle.variantFlags.has('live'),
  });

  if (!durationCheck.compatible) {
    return reject(durationCheck.reason || 'duration_mismatch', {
      titleMatch,
      artistMatch,
      durationStatus: durationCheck.status,
    });
  }

  if (durationCheck.status === 'exact') score += 25;
  else if (durationCheck.status === 'close') score += 18;
  else if (durationCheck.status === 'borderline') score += 4;

  // 6. 专辑一致性评分
  const wantedAlbum = normalizeAlbumKey(song.album);
  const candidateAlbum = normalizeAlbumKey(candidate.album);
  let albumMatch: CandidateEvaluation['albumMatch'] = 'missing';
  if (wantedAlbum && candidateAlbum) {
    if (wantedAlbum === candidateAlbum) {
      albumMatch = 'exact';
      score += 18;
    } else if (
      Math.min(wantedAlbum.length, candidateAlbum.length) >= 3
      && (wantedAlbum.includes(candidateAlbum) || candidateAlbum.includes(wantedAlbum))
    ) {
      albumMatch = 'similar';
      score += 10;
    } else {
      albumMatch = 'mismatch';
    }
  }

  score += variantCheck.bonus;

  // 仅当五维全中（精确标题 + 完整歌手 + 精确时长 + 专辑吻合 + 无需严格复核）时走快速通道跳过歌词请求
  const fastTrackConfirmed = !requiresStrictVerify
    && titleMatch === 'exact'
    && artistMatch === 'exact'
    && Boolean(refDuration.exactSec)
    && durationCheck.status === 'exact'
    && (albumMatch === 'exact' || albumMatch === 'similar');

  return {
    accepted: true,
    score,
    titleMatch,
    artistMatch,
    albumMatch,
    durationStatus: durationCheck.status,
    requiresStrictVerify,
    needsLyricVerify: !fastTrackConfirmed,
  };
}

export function buildCrossSourceQueries(song: CrossSourceSongLike): CrossSourceQueries {
  const parsedTitle = parseTrackTitle(song.name, song.album);
  const artists = parseArtists(song.artist, parsedTitle.featArtists);
  const titleBase = parsedTitle.searchTitle.trim() || String(song.name || '').trim();

  // 原曲本身若是 Live / 伴奏 / Remix 等版本，搜索词里保留简短版本词提高召回命中率
  let versionHint = '';
  if (parsedTitle.variantFlags.has('accompaniment')) versionHint = '伴奏';
  else if (parsedTitle.variantFlags.has('live')) versionHint = 'Live';
  else if (parsedTitle.variantFlags.has('remix')) versionHint = 'Remix';
  else if (parsedTitle.variantFlags.has('instrumental')) versionHint = '纯音乐';

  const titleWithHint = versionHint && !normalizeBaseText(titleBase).includes(normalizeBaseText(versionHint))
    ? `${titleBase} ${versionHint}`
    : titleBase;

  const primaryArtist = artists[0]?.display || '';
  const artistAlreadyInTitle = primaryArtist
    ? compactAlnum(titleWithHint).includes(compactAlnum(primaryArtist))
    : true;

  const primaryQuery = primaryArtist && !artistAlreadyInTitle
    ? `${titleWithHint} ${primaryArtist}`.trim()
    : titleWithHint;

  const fallbackQuery = primaryQuery !== titleWithHint ? titleWithHint : null;
  return { primaryQuery, fallbackQuery };
}

export function buildCrossSourceCacheKey(
  song: CrossSourceSongLike,
  enabledSources: Iterable<MusicSource>,
): string {
  const parsed = parseTrackTitle(song.name, song.album);
  const artists = parseArtists(song.artist, parsed.featArtists)
    .map((e) => [...e.aliases].sort()[0])
    .sort()
    .join(',');
  const variants = [...parsed.variantFlags].sort().join(',');
  const album = normalizeAlbumKey(song.album);
  const durationSec = durationToSeconds(song.duration);
  const durationBucket = durationSec ? String(Math.round(durationSec)) : '';
  const sources = [...enabledSources].sort().join(',');
  return [
    song.source || 'netease',
    sources,
    parsed.core,
    artists,
    variants,
    parsed.language || '',
    album,
    durationBucket,
  ].join('|');
}

const LRC_TIMESTAMP_RE = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const LRC_OFFSET_RE = /^\s*\[offset\s*:\s*([+-]?\d+)\s*\]\s*$/im;
const INSTRUMENTAL_LYRIC_RE = /纯音乐|伴奏|instrumental|off\s*vocal|no\s*vocal|请欣赏|此歌曲为.*纯音乐/i;
const PHANTOM_LRC_MINUTES = 90;
const LRC_TAIL_PADDING_SEC = 20;

function parseRawLrcLines(lrc: string): LyricLine[] {
  if (!lrc) return [];
  const offsetMs = Number(lrc.match(LRC_OFFSET_RE)?.[1] ?? 0);
  const offsetSec = Number.isSafeInteger(offsetMs) ? offsetMs / 1000 : 0;
  const rawLines: LyricLine[] = [];

  for (const rawLine of lrc.split(/\r?\n/)) {
    const matches = [...rawLine.matchAll(LRC_TIMESTAMP_RE)];
    if (matches.length === 0) continue;
    const text = rawLine.slice((matches[matches.length - 1].index ?? 0) + matches[matches.length - 1][0].length).trim();
    if (!text) continue;
    for (const match of matches) {
      const minutes = parseInt(match[1], 10);
      if (minutes >= PHANTOM_LRC_MINUTES) continue;
      const seconds = parseInt(match[2], 10);
      const fraction = match[3] ? Number(`0.${match[3].padEnd(3, '0').slice(0, 3)}`) : 0;
      const time = Math.max(0, minutes * 60 + seconds + fraction - offsetSec);
      if (Number.isFinite(time)) rawLines.push({ time, text });
    }
  }

  rawLines.sort((a, b) => a.time - b.time);

  // 同时间戳双语行只保留第一行（主语言歌词），避免一方有中文翻译、一方无翻译稀释重合度
  const dedupedByTime: LyricLine[] = [];
  for (const line of rawLines) {
    const prev = dedupedByTime[dedupedByTime.length - 1];
    if (prev && Math.abs(prev.time - line.time) < 0.05) {
      continue;
    }
    dedupedByTime.push(line);
  }
  return dedupedByTime;
}

export function extractLyricReference(lrc: string | null | undefined): LyricReference | null {
  const trimmed = String(lrc || '').trim();
  if (!trimmed || /暂无歌词|无歌词|not found|404/i.test(trimmed)) return null;

  const parsed = parseRawLrcLines(trimmed);
  const display = filterDisplayLyrics(parsed);
  if (display.length === 0) return null;

  const isInstrumentalOnly = display.every((line) => INSTRUMENTAL_LYRIC_RE.test(line.text.trim()));
  if (isInstrumentalOnly) {
    return {
      isInstrumentalOnly: true,
      displayLineCount: display.length,
      normalizedText: '',
      lastLineTimeSec: null,
      estimatedDurationSec: null,
    };
  }

  const normalizedText = display
    .map((line) => {
      // 去掉行首演唱者标注如 "周杰伦：" 及括号内和声/译文注释，保留空白以维持英文词边界
      const withoutSpeaker = line.text.replace(/^[^\s:：]{1,12}\s*[:：]\s*/u, '');
      const withoutInlineParens = withoutSpeaker.replace(BRACKET_SEGMENT_RE, ' ');
      return normalizeBaseText(withoutInlineParens || withoutSpeaker)
        .replace(/[^\p{L}\p{N}\s']+/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    })
    .filter(Boolean)
    .join('\n');

  const lastLineTimeSec = display[display.length - 1]?.time ?? null;
  return {
    isInstrumentalOnly: false,
    displayLineCount: display.length,
    normalizedText,
    lastLineTimeSec: lastLineTimeSec && lastLineTimeSec > 0 ? lastLineTimeSec : null,
    estimatedDurationSec: lastLineTimeSec && lastLineTimeSec > 0 ? lastLineTimeSec + LRC_TAIL_PADDING_SEC : null,
  };
}

const LATIN_STOPWORDS = new Set([
  'that', 'this', 'with', 'have', 'from', 'your', 'they', 'what', 'when', 'will',
  'just', 'like', 'know', 'dont', 'cant', 'wont', 'into', 'been', 'were', 'them',
  'then', 'than', 'some', 'more', 'only', 'very', 'much', 'here', 'there', 'yeah',
  'ohhh', 'baby', 'love', 'want', 'need', 'feel', 'make', 'take', 'come', 'back',
  'down', 'away', 'time', 'life', 'good', 'tell', 'said', 'been', 'could', 'would',
]);

/**
 * 构建全语种歌词指纹 Token：
 * - CJK（中/日/韩）：字符 2-gram（字表空间大，区分度极高）
 * - 拉丁字母（英/法/西等）：相邻词 2-gram + 去高频虚词后的长实词（避免 26 字母 2-gram 碰撞）
 */
function buildLyricTokens(normalizedLinesText: string): Set<string> {
  const tokens = new Set<string>();
  const lines = normalizedLinesText.split('\n');

  for (const line of lines) {
    // 1. 提取连续 CJK 字符段做字符 2-gram
    const cjkRuns = line.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]+/gu) || [];
    for (const run of cjkRuns) {
      const chars = [...run];
      for (let i = 0; i + 1 < chars.length; i += 1) {
        tokens.add(`c:${chars[i]}${chars[i + 1]}`);
      }
    }

    // 2. 提取拉丁词做词级 2-gram 与实词
    const latinWords = (line.match(/[a-z][a-z'0-9]{1,}/gu) || [])
      .map((w) => w.replace(/'/g, ''))
      .filter((w) => w.length >= 2);
    for (let i = 0; i < latinWords.length; i += 1) {
      const word = latinWords[i];
      if (word.length >= 4 && !LATIN_STOPWORDS.has(word)) {
        tokens.add(`w:${word}`);
      }
      if (i + 1 < latinWords.length) {
        tokens.add(`b:${word}_${latinWords[i + 1]}`);
      }
    }
  }

  return tokens;
}

/**
 * 对比原曲与候选曲的歌词文本指纹：
 * - 能抓住同歌名不同歌、国/粤语错配、标题未写「伴奏」的隐藏伴奏/纯音乐。
 * - 使用 Overlap Coefficient（交集 / 较小集合）+ Dice，避免重复副歌或平台排版差异误杀真原唱。
 */
export function compareLyricsFingerprint(
  original: LyricReference | null,
  candidate: LyricReference | null,
): LyricCompareResult {
  if (!original || !candidate) {
    return { status: 'inconclusive', overlap: 0, dice: 0 };
  }

  if (original.isInstrumentalOnly && candidate.isInstrumentalOnly) {
    return { status: 'both_instrumental', overlap: 1, dice: 1 };
  }

  if (!original.isInstrumentalOnly && original.displayLineCount >= 4 && candidate.isInstrumentalOnly) {
    return { status: 'instrumental_mismatch', overlap: 0, dice: 0 };
  }

  if (original.isInstrumentalOnly && !candidate.isInstrumentalOnly && candidate.displayLineCount >= 4) {
    return { status: 'instrumental_mismatch', overlap: 0, dice: 0 };
  }

  const a = buildLyricTokens(original.normalizedText);
  const b = buildLyricTokens(candidate.normalizedText);
  if (a.size < 10 || b.size < 10) {
    return { status: 'inconclusive', overlap: 0, dice: 0 };
  }

  let intersection = 0;
  const [smaller, larger] = a.size <= b.size ? [a, b] : [b, a];
  for (const token of smaller) {
    if (larger.has(token)) intersection += 1;
  }

  const overlap = intersection / smaller.size;
  const dice = (2 * intersection) / (a.size + b.size);

  if (overlap >= 0.42 || dice >= 0.36) {
    return { status: 'match', overlap, dice };
  }
  if (overlap < 0.24 && dice < 0.18) {
    return { status: 'mismatch', overlap, dice };
  }
  return { status: 'inconclusive', overlap, dice };
}

/**
 * 综合判定：候选在经过搜索评估、歌词比对与最终时长校验后，是否允许采纳。
 */
export function canAcceptVerifiedCandidate(
  evaluation: CandidateEvaluation,
  lyricCompare: LyricCompareResult,
  finalDurationCheck: DurationCheckResult,
): { accepted: boolean; reason?: string } {
  if (!evaluation.accepted) {
    return { accepted: false, reason: evaluation.rejectReason || 'evaluation_rejected' };
  }

  if (!finalDurationCheck.compatible) {
    return { accepted: false, reason: finalDurationCheck.reason || 'final_duration_mismatch' };
  }

  if (lyricCompare.status === 'mismatch' || lyricCompare.status === 'instrumental_mismatch') {
    return { accepted: false, reason: lyricCompare.status };
  }

  if (evaluation.requiresStrictVerify) {
    const strongLyrics = lyricCompare.status === 'match';
    const strongAlbumAndDuration = evaluation.albumMatch === 'exact'
      && (finalDurationCheck.status === 'exact' || finalDurationCheck.status === 'close');
    if (!strongLyrics && !strongAlbumAndDuration) {
      return { accepted: false, reason: 'strict_verify_unconfirmed' };
    }
  }

  return { accepted: true };
}
