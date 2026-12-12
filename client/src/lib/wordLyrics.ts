import { fetchWithTimeout } from '../api/http';
import { getLyrics, parseLrc } from '../api/music';
import type { LyricLine, LyricWord } from '../types';

type LyricsSong = Parameters<typeof getLyrics>[0];
type StructuredLyrics = {
  lyric?: string;
  translation?: string;
  romanization?: string;
  wordLyric?: string;
  wordFormat?: string;
  source?: string;
  version?: number;
};

const cache = new Map<string, { payload: StructuredLyrics; expires: number }>();
const inflight = new Map<string, Promise<StructuredLyrics>>();

async function loadLyrics(song: LyricsSong, key: string) {
  let payload: StructuredLyrics | undefined;
  const inline = song.lrc?.trim().startsWith('[');
  if (!inline) {
    const query = new URLSearchParams({ server: song.source || 'netease', type: 'lrc', id: song.id, format: 'json' });
    try {
      const response = await fetchWithTimeout(`/api/meting?${query}`, {}, 30000);
      if (response.ok) {
        const data = await response.json();
        if (data?.version === 1 && parseStructuredLyrics(data).length) payload = data;
      }
    } catch {
      payload = undefined;
    }
  }
  const result = payload ?? { lyric: await getLyrics(song) };
  const ttl = payload || (inline && result.lyric) ? 600000 : 20000;
  cache.set(key, { payload: result, expires: Date.now() + ttl });
  if (cache.size > 40) cache.delete(cache.keys().next().value!);
  return result;
}

export async function fetchStructuredLyrics(song: LyricsSong, signal?: AbortSignal): Promise<StructuredLyrics> {
  signal?.throwIfAborted();
  const key = JSON.stringify([song.source || 'netease', song.id, song.lrc || '', song.name]);
  const entry = cache.get(key);
  if (entry) {
    cache.delete(key);
    if (entry.expires > Date.now()) {
      cache.set(key, entry);
      return entry.payload;
    }
  }
  let request = inflight.get(key);
  if (!request) {
    request = loadLyrics(song, key).finally(() => inflight.delete(key));
    inflight.set(key, request);
  }
  if (!signal) return request;
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    request.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

function decodeXml(value: string) {
  const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', apos: "'", quot: '"', nbsp: ' ' };
  return value.replace(/&(amp|lt|gt|apos|quot|nbsp|#x[\da-f]+|#\d+);/gi, (raw, entity: string) => {
    if (!entity.startsWith('#')) return entities[entity.toLowerCase()];
    const code = Number(entity.slice(1).replace(/^x/i, '0x'));
    return code <= 0x10ffff ? String.fromCodePoint(code) : raw;
  });
}

function timestamp(value: string) {
  if (!/^(?:\d+:){0,2}\d+(?:\.\d+)?s?$/.test(value)) return NaN;
  return value.replace(/s$/, '').split(':').reduce((seconds, part) => seconds * 60 + Number(part), 0);
}

function parseTtml(source: string): LyricLine[] {
  const lines: LyricLine[] = [];
  const attribute = (attrs: string, name: string) => attrs.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']+)["']`, 'i'))?.[1] ?? '';
  for (const [, attrs, body] of source.matchAll(/<p\b([^>]*)>([\s\S]*?)<\/p>/gi)) {
    const time = timestamp(attribute(attrs, 'begin'));
    const endTime = timestamp(attribute(attrs, 'end'));
    if (!Number.isFinite(time) || /x-(?:translation|roman)/i.test(attribute(attrs, 'role'))) continue;
    const words: LyricWord[] = [];
    let translation = '';
    const stack: { role: string; start: number; end: number }[] = [];
    for (const token of body.matchAll(/<span\b([^>]*)>|<\/span>|<[^>]*>|([^<]+)/gi)) {
      const parent = stack[stack.length - 1];
      if (token[1] !== undefined) {
        if (token[1].endsWith('/')) continue;
        stack.push({
          role: attribute(token[1], 'role') || parent?.role || '',
          start: timestamp(attribute(token[1], 'begin')),
          end: timestamp(attribute(token[1], 'end')),
        });
      } else if (token[0].toLowerCase() === '</span>') {
        stack.pop();
      } else if (token[2]) {
        const text = decodeXml(token[2]);
        if (parent?.role === 'x-translation') translation += text;
        else if (parent?.role.startsWith('x-roman')) continue;
        else if (Number.isFinite(parent?.start) && Number.isFinite(parent.end)) {
          words.push({ text, start: parent.start, end: parent.end });
        } else if (words.length && !/[\n\r]/.test(text)) words[words.length - 1].text += text;
      }
    }
    if (words.length) lines.push({
      time, endTime: Number.isFinite(endTime) ? endTime : words[words.length - 1].end,
      text: words.map(word => word.text).join('').trim(), words, translation: translation.trim() || undefined,
    });
  }
  return lines;
}

function parseTimedLines(source: string, format: string): LyricLine[] {
  if (format === 'ttml') return parseTtml(source);
  if (format === 'qrc') {
    source = decodeXml(source.match(/<Lyric_\d+\b[^>]*?\bLyricContent=(["'])([\s\S]*?)\1/i)?.[2] ?? source);
  }
  const offsetMs = Number(source.match(/\[offset\s*:\s*([+-]?\d+)\s*\]/i)?.[1] ?? 0);
  const offset = Number.isSafeInteger(offsetMs) ? offsetMs / 1000 : 0;
  const shift = (time: number) => Math.max(0, time - offset);
  const lines: LyricLine[] = [];
  for (const raw of source.split(/\r?\n/)) {
    const row = raw.trim();
    if (!row.startsWith('[')) continue;
    const words: LyricWord[] = [];
    if (format === 'enhanced-lrc') {
      const tags = [...row.matchAll(/\[(\d+:\d+(?:\.\d+)?)\]|<(\d+:\d+(?:\.\d+)?)>/g)];
      if (!tags.length) continue;
      for (const [index, tag] of tags.entries()) {
        const next = tags[index + 1];
        const text = row.slice(tag.index! + tag[0].length, next?.index);
        if (!text) continue;
        const start = timestamp(tag[1] || tag[2]);
        const end = next ? timestamp(next[1] || next[2]) : start + 0.5;
        words.push({ text, start: shift(start), end: shift(end) });
      }
      if (words.length) lines.push({
        time: shift(timestamp(tags[0][1] || tags[0][2])), endTime: words[words.length - 1].end,
        text: words.map(word => word.text).join('').trim(), words,
      });
      continue;
    }
    const header = row.match(/^\[(\d+),(\d+)\]/);
    if (!header || !['yrc', 'krc', 'qrc'].includes(format)) continue;
    const base = Number(header[1]);
    const content = row.slice(header[0].length);
    const pattern = format === 'krc' ? /<(\d+),(\d+),\d+>/g : /\((\d+),(\d+)(?:,\d+)?\)/g;
    const tags = [...content.matchAll(pattern)];
    const suffix = format === 'qrc' && tags.length && content.slice(0, tags[0].index).trim();
    for (const [index, tag] of tags.entries()) {
      const previous = tags[index - 1];
      const text = suffix
        ? content.slice(previous ? previous.index! + previous[0].length : 0, tag.index)
        : content.slice(tag.index! + tag[0].length, tags[index + 1]?.index);
      const startMs = Number(tag[1]) + (format === 'krc' ? base : 0);
      if (text) words.push({ text, start: shift(startMs / 1000), end: shift((startMs + Number(tag[2])) / 1000) });
    }
    if (words.length) lines.push({
      time: shift(base / 1000), endTime: shift((base + Number(header[2])) / 1000),
      text: words.map(word => word.text).join('').trim(), words,
    });
  }
  return lines;
}

const parsed = new WeakMap<StructuredLyrics, LyricLine[]>();

export function parseStructuredLyrics(payload: StructuredLyrics): LyricLine[] {
  if (!payload || typeof payload !== 'object') return [];
  const cached = parsed.get(payload);
  if (cached) return cached;
  let lines: LyricLine[] = [];
  if (typeof payload.wordLyric === 'string' && payload.wordFormat) {
    try {
      lines = parseTimedLines(payload.wordLyric, payload.wordFormat)
        .filter(line => line.text && Number.isFinite(line.time) && line.words?.some(word => Number.isFinite(word.start)))
        .sort((left, right) => left.time - right.time);
    } catch {
      lines = [];
    }
  }
  if (!lines.length && typeof payload.lyric === 'string') lines = parseLrc(payload.lyric);
  const translations = typeof payload.translation === 'string' ? [...parseLrc(payload.translation)] : [];
  if (translations.length) {
    lines = lines.map(line => {
      let best = -1;
      let distance = Infinity;
      for (const [index, other] of translations.entries()) {
        if (other.time > line.time + 1) break;
        const diff = Math.abs(other.time - line.time);
        if (diff <= 1 && diff < distance) {
          best = index;
          distance = diff;
        }
      }
      if (best < 0) return line;
      const [match] = translations.splice(best, 1);
      return line.translation || match.text === line.text ? line : { ...line, translation: match.text };
    });
  }
  parsed.set(payload, lines);
  return lines;
}

const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;

export function buildEstimatedLineWords(text: string, startTime: number, endTime: number): LyricWord[] {
  if (!text.trim() || !Number.isFinite(startTime)) return [];
  const units: string[] = [];
  const parts = segmenter ? Array.from(segmenter.segment(text), part => part.segment) : Array.from(text);
  const latin = /^[\p{Script=Latin}\p{N}]\p{M}*$/u;
  for (const [index, part] of parts.entries()) {
    const previous = parts[index - 1] || '';
    if (units.length && (/^\s+$/.test(part)
      || (latin.test(part) && (latin.test(previous) || /^['’]$/.test(previous)))
      || (/^['’]$/.test(part) && latin.test(previous) && latin.test(parts[index + 1] || '')))) {
      units[units.length - 1] += part;
    } else units.push(part);
  }
  const weights = units.map(unit => /^[\p{P}\s]+$/u.test(unit) ? 0.15 : 1);
  const sum = weights.reduce((total, weight) => total + weight, 0);
  const start = Math.max(0, startTime);
  const span = Math.min(endTime > start ? endTime - start : Infinity, Math.max(1.8, sum * 0.34 + 0.85));
  let cursor = start;
  return units.map((unit, index) => {
    const wordStart = cursor;
    cursor += span * weights[index] / sum;
    return { text: unit, start: wordStart, end: index === units.length - 1 ? start + span : cursor };
  });
}

export function resolveLineWords(line: LyricLine, nextLineTime?: number, trackDuration?: number): LyricWord[] {
  const start = Number.isFinite(line.time) ? Math.max(0, line.time) : 0;
  if (line.words?.length) {
    let cursor = start;
    return line.words.map(word => {
      const wordStart = Number.isFinite(word.start) ? Math.max(cursor, word.start) : cursor;
      cursor = Number.isFinite(word.end) && word.end > wordStart ? word.end : wordStart + 0.01;
      return { text: word.text, start: wordStart, end: cursor };
    });
  }
  const next = nextLineTime && nextLineTime > start ? nextLineTime : Infinity;
  const end = Math.min(
    line.endTime && line.endTime > start ? line.endTime : Infinity,
    trackDuration && trackDuration > start ? trackDuration : Infinity,
    Number.isFinite(next) && next - start >= 1 ? next - (next - start) * 0.07 : next,
  );
  return buildEstimatedLineWords(line.text, start, end);
}

export function computeWordSweepStates(words: LyricWord[], timeSec: number) {
  return words.map(word => {
    if (timeSec >= word.end) return { status: 'sung' as const, progress: 1 };
    if (timeSec >= word.start) return { status: 'active' as const, progress: (timeSec - word.start) / (word.end - word.start) };
    return { status: 'unsung' as const, progress: 0 };
  });
}
