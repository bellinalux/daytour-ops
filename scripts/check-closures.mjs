// 방문지 공식 사이트에서 휴관일을 읽어 closures.json을 만든다.
// 사용법: node scripts/check-closures.mjs
import { readFile, writeFile } from 'node:fs/promises';

const OUT = new URL('../closures.json', import.meta.url);
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const M = MONTHS.join('|');
const pad = n => String(n).padStart(2, '0');
const today = new Date().toISOString().slice(0, 10);
const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
const valid = s => { const d = new Date(s + 'T00:00:00Z'); return !isNaN(d) && d.toISOString().slice(0, 10) === s; };

function easterMonday(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25),
    g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4,
    l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), n = h + l - 7 * m + 114;
  return new Date(Date.UTC(y, Math.floor(n / 31) - 1, (n % 31) + 2)).toISOString().slice(0, 10);
}
const FEASTS = { '01-01': '신정', '01-06': '주현절', '02-11': '바티칸 시국 기념일', '03-19': '성 요셉 축일', '05-01': '노동절', '06-29': '성 베드로·바오로 축일', '08-15': '성모 승천 대축일', '11-01': '모든 성인의 날', '12-08': '원죄 없으신 잉태 대축일', '12-25': '성탄절', '12-26': '성 스테파노 축일' };
const feast = d => d === easterMonday(+d.slice(0, 4)) ? '부활절 월요일' : FEASTS[d.slice(5)] || '휴관';

const text = html => html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;|&#160;/g, ' ').replace(/&#8211;|&ndash;/g, '–').replace(/\s+/g, ' ');

// "8, 25 and 26 December 2026" 같은 날짜 묶음
function dated(s) {
  const out = [];
  for (const m of s.matchAll(new RegExp(`((?:\\d{1,2}\\*?(?:\\s*,\\s*|\\s+and\\s+)?)+)\\s+(${M})\\s+(20\\d\\d)`, 'gi')))
    for (const d of m[1].match(/\d{1,2}/g)) out.push(iso(+m[3], MONTHS.indexOf(m[2].toLowerCase()) + 1, +d));
  return out.filter(valid);
}
// "1 January, 25 December"처럼 해마다 쉬는 날을 앞으로 13개월치로 펼침
function yearly(s) {
  const y = +today.slice(0, 4), end = iso(y + 1, 12, 31), out = [];
  for (const m of s.matchAll(new RegExp(`(\\d{1,2})\\s*(?:st|nd|rd|th)?\\s+(${M})`, 'gi')))
    for (const yy of [y, y + 1]) out.push(iso(yy, MONTHS.indexOf(m[2].toLowerCase()) + 1, +m[1]));
  return out.filter(d => valid(d) && d >= today && d <= end);
}
const mins = (h, m, ap) => (+h % 12 + (/p/i.test(ap) ? 12 : 0)) * 60 + +m;
const hhmm = n => pad(Math.floor(n / 60)) + ':' + pad(n % 60);
// 기간별 부분 휴관. 오전은 13시 이전, 오후는 13시 이후로 보고 1시간 미만은 건너뜀
function periods(s, label) {
  const by = {};
  for (const m of s.matchAll(new RegExp(`Period:\\s*(\\d{1,2})\\s+(${M})\\s+(20\\d\\d)\\s+Hour of closure:\\s*(.*?)(?=Period:|$)`, 'gi'))) {
    const d = iso(+m[3], MONTHS.indexOf(m[2].toLowerCase()) + 1, +m[1]);
    if (!valid(d)) continue;
    const hours = m[4].split(/Last entrance/i)[0];
    for (const r of hours.matchAll(/(\d{1,2})[.:](\d\d)\s*([ap])\.?m\.?\s*[–-]\s*(\d{1,2})[.:](\d\d)\s*([ap])\.?m/gi)) {
      const a = mins(r[1], r[2], r[3]), b = mins(r[4], r[5], r[6]);
      if (b - a < 60) continue;
      const am = Math.min(b, 780) - a >= 60, pm = b - Math.max(a, 780) >= 60;
      const x = by[d] ||= { am: false, pm: false, t: [] };
      x.am ||= am; x.pm ||= pm; x.t.push(hhmm(a) + '~' + hhmm(b));
    }
  }
  return Object.entries(by).filter(([, x]) => x.am || x.pm)
    .map(([d, x]) => ({ from: d, to: d, part: x.am && x.pm ? '' : x.am ? 'am' : 'pm', note: `${label} ${x.t.join(', ')}` }));
}
const between = (t, a, b) => { const i = t.search(a); if (i < 0) return ''; const r = t.slice(i), j = r.slice(1).search(b); return j < 0 ? r.slice(0, 4000) : r.slice(0, j + 1); };
const full = (ds, f = feast) => [...new Set(ds)].map(d => ({ from: d, to: d, part: '', note: f(d) }));

export const SOURCES = [
  { id: 'vatican', name: '바티칸 박물관', match: ['바티칸'], url: 'https://www.museivaticani.va/content/museivaticani-mobile/en/info/orari-musei-vaticani.html',
    parse(t) {
      const reg = between(t, /Closures Sunday/, /Museum openings\/closures/).replace(/\([^)]*\)/g, ' ');
      const ex = between(t, /Temporary and extraordinary closures/, /$^/);
      const days = full(dated(reg));
      return days.length ? [...days, ...periods(between(ex, /VATICAN MUSEUMS \(all sectors\)/, /CASTEL GANDOLFO/), '전관'),
        ...periods(between(ex, /Sistine Chapel\s+Period/i, /(CASTEL GANDOLFO|NECROPOLIS|VATICAN GARDENS|VATICAN MUSEUMS)/i), '시스티나 예배당만 폐쇄')] : [];
    } },
  { id: 'uffizi', name: '우피치 미술관', match: ['우피치'], url: 'https://www.uffizi.it/en/the-uffizi',
    parse: t => full(yearly((t.match(/Closed on Mondays(.{0,80}?)Notes/i) || [])[1] || '')) },
  { id: 'pompeii', name: '폼페이 유적', match: ['폼페이'], url: 'https://pompeiisites.org/en/visiting-info/timetables-and-tickets/',
    parse: t => full(yearly((t.match(/Closed on:(.{0,80}?)\(Unless/i) || [])[1] || '')) },
  { id: 'colosseo', name: '콜로세움·포로 로마노', match: ['콜로세움', '포로 로마노'], url: 'https://colosseo.it/en/opening-times-and-tickets/',
    parse: t => full(yearly((t.match(/Clos(?:ed|ing days?)(?: on)?:?(.{0,120})/i) || [])[1] || '')) },
];

async function check(s, prev) {
  const base = { id: s.id, name: s.name, match: s.match, url: s.url };
  try {
    const r = await fetch(s.url, { signal: AbortSignal.timeout(20000), headers: { 'user-agent': 'Mozilla/5.0 (compatible; closure-checker)' } });
    if (!r.ok) throw Error('HTTP ' + r.status);
    const dates = s.parse(text(await r.text())).filter(d => d.to >= today).sort((a, b) => a.from.localeCompare(b.from));
    if (!dates.length) throw Error('휴관일을 찾지 못함');
    return { ...base, ok: true, checkedAt: today, dates };
  } catch (e) {
    console.error(s.id, e.message);
    return { ...base, ok: false, checkedAt: prev?.checkedAt || '', dates: prev?.dates || [] };
  }
}
let prev = {};
try { prev = Object.fromEntries(JSON.parse(await readFile(OUT, 'utf8')).sources.map(s => [s.id, s])); } catch {}
const sources = await Promise.all(SOURCES.map(s => check(s, prev[s.id])));
await writeFile(OUT, JSON.stringify({ checkedAt: today, sources }, null, 1) + '\n');
console.log(sources.map(s => `${s.id} ${s.ok ? 'ok' : 'FAIL'} ${s.dates.length}`).join('\n'));
