// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: blue; icon-glyph: calendar-alt;

// QuickCal widget for Scriptable (iPhone home screen and lock screen).
//   Small: what's next.  Medium and Large: today and the next 2 days side by side, as blocks (like QuickCal's
//   3-day view). Widget Parameter "2 days": two days, roomier. "list": the older list (what's left today, then the
//   next days; Large adds the week strip).
//   Lock screen (rectangular / inline): what's next.
// Widgets can only show things; a tap opens QuickCal (a row opens that item). The ↻ in the corner reloads it:
// it opens Scriptable for a second, gets fresh data, and the widget redraws from it.
// Widget Parameter "refresh": tapping anywhere on the widget reloads it instead of opening QuickCal (handy for Small).
// From Shortcuts: a Scriptable "Run Script" action on this script with "Run In App" off reloads it with no screens
// (put it on Back Tap, the Action button or Control Center).
// Run it once in the Scriptable app: it asks for your QuickCal key (QuickCal → Settings → Copy key) and keeps it in the Keychain.

const API = 'https://script.google.com/macros/s/AKfycbwU8qelrseDFTHXNETvmTqIobQbjvwMC-EVyqC_p3Rvkg1Q3a6S8_VKNYnVRkECr5HlUg/exec';
const APP = 'https://tpdang.github.io/quick-add/';
const VERSION = 'v1.7.0'; // matches the number next to the title in QuickCal
// Every tap opens QuickCal in Safari: rows open that exact item, a day in the strip opens that day, empty space opens today.
function params() { return String(args.widgetParameter || '').toLowerCase().split(/[\s,]+/).filter(Boolean); }
function appUrl(key) { return APP + '#k=' + key; }
const KC = 'quickcal-key';
const C = { bg: new Color('#1f1f1f'), card: new Color('#2b2b2b'), text: new Color('#e3e3e3'), muted: new Color('#9aa0a6'),
  blue: new Color('#a8c7fa'), red: new Color('#f28b82'), green: new Color('#81c995'), track: new Color('#ffffff', 0.1), now: new Color('#ea4335') };

// ---------- data ----------
async function getKey() {
  if (Keychain.contains(KC)) return Keychain.get(KC);
  if (config.runsInWidget) return null;
  const a = new Alert();
  a.title = 'QuickCal key';
  a.message = 'Paste your key: in QuickCal open Settings → Copy key. (A whole “Open QuickCal” link works too.)';
  a.addTextField('Key');
  a.addAction('Save'); a.addCancelAction('Cancel');
  if (await a.presentAlert() === -1) return null;
  let k = a.textFieldValue(0).trim();
  const m = k.match(/#k=([\w-]+)/); if (m) k = m[1];
  if (!k) return null;
  Keychain.set(KC, k);
  return k;
}

/**
 * One call to the QuickCal script. Google answers a POST with a redirect to the result, which must be fetched
 * with a plain GET: following it as a POST gets an error page (that was the "Couldn't reach QuickCal"). So the
 * redirect is followed here, by hand.
 */
async function callApi(body) {
  let next = null;
  const r = new Request(API);
  r.method = 'POST'; r.timeoutInterval = 30;
  r.headers = { 'Content-Type': 'text/plain;charset=utf-8' };
  r.body = JSON.stringify(body);
  r.onRedirect = req => { next = req.url; return null; };
  let txt = await r.loadString();
  if (!next) { const h = (r.response && r.response.headers) || {}; next = h.Location || h.location || null; if (next && /^\s*\{/.test(txt)) next = null; }
  if (next) { const g = new Request(next); g.method = 'GET'; g.timeoutInterval = 30; txt = await g.loadString(); }
  try { return JSON.parse(txt); }
  catch (e) { throw new Error('QuickCal sent something unexpected (' + ((r.response && r.response.statusCode) || '?') + '): ' + String(txt || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)); }
}

/**
 * Fresh data from QuickCal. The widget reuses a copy saved in the last 2 minutes (a ↻ reload just made one), so it
 * redraws at once with what you just added; `fresh` always asks the server.
 */
async function getData(key, fresh) {
  const fm = FileManager.local(), file = fm.joinPath(fm.cacheDirectory(), 'quickcal-widget.json');
  if (!fresh && fm.fileExists(file) && Date.now() - fm.modificationDate(file).getTime() < 2 * 60000) {
    try { return JSON.parse(fm.readString(file)); } catch (e) { /* ask the server */ }
  }
  try {
    // the quick answer (QuickCal's saved copy of this week): a second or two, where the full two weeks take 10-30
    const d = await callApi({ fn: 'data', k: key, args: { quick: true } });
    if (d.error) throw new Error(d.error);
    fm.writeString(file, JSON.stringify(d));
    return d;
  } catch (e) {
    if (fm.fileExists(file)) { const d = JSON.parse(fm.readString(file)); d.stale = true; d.err = String(e && e.message || e); return d; }
    throw e;
  }
}

// ---------- dates ----------
const pad2 = n => String(n).padStart(2, '0');
const ymdOf = d => d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
const dateOf = (ymd, min) => { const p = ymd.split('-'); return new Date(+p[0], +p[1] - 1, +p[2], 0, min || 0); };
const addDays = (ymd, n) => { const d = dateOf(ymd); d.setDate(d.getDate() + n); return ymdOf(d); };
function fmtMin(m) { m = ((m % 1440) + 1440) % 1440; const h = Math.floor(m / 60), mm = m % 60; return (h % 12 || 12) + (mm ? ':' + pad2(mm) : '') + (h < 12 ? 'am' : 'pm'); }
const fmtTime = ms => { const d = new Date(ms); return fmtMin(d.getHours() * 60 + d.getMinutes()); };
function fmtIn(ms) { const m = Math.max(1, Math.round(ms / 60000)); return m < 60 ? m + 'm' : Math.floor(m / 60) + 'h' + (m % 60 ? ' ' + (m % 60) + 'm' : ''); }
function hrs(min) { if (!min) return '–'; const h = Math.round(min / 30) / 2; return (h % 1 ? Math.floor(h) + '½' : h) + 'h'; }

function dayItems(d, ymd) { const x = (d.days || []).find(y => y.ymd === ymd); return x ? x.items : []; }
/** When an item starts (ms), or null for all-day and untimed. */
function startOf(it, ymd) { return it.k === 'task' ? (it.minutes == null ? null : dateOf(ymd, it.minutes).getTime()) : (it.allDay ? null : it.st); }
/** A row's link. It carries the item's name, time and place too, so QuickCal shows it the moment it opens. */
function itemUrl(it, key) {
  if (!it.s) return appUrl(key);
  const p = '/' + encodeURIComponent(JSON.stringify({ n: it.name, w: it.when || '', c: String(it.cal || '').replace(/@.*$/, ''), loc: it.location || '', u: it.urgent ? 1 : 0 }));
  return it.k === 'task' ? APP + '#t=' + encodeURIComponent(it.l) + '/' + encodeURIComponent(it.id) + '/' + it.s + p
    : APP + '#e=' + encodeURIComponent(it.c) + '/' + encodeURIComponent(it.id) + '/' + it.st + '/' + it.s + p;
}
/** Opens Scriptable to reload this script's data (a widget can't refresh itself on a tap). */
function refreshUrl() { return 'scriptable:///run/' + encodeURIComponent(Script.name()) + '?refresh=1'; }
function stats(d, ymd) { // busy minutes by color, total, Work
  const by = {}; let total = 0, work = 0;
  const d0 = dateOf(ymd).getTime(), d1 = dateOf(addDays(ymd, 1)).getTime();
  dayItems(d, ymd).forEach(it => {
    if (it.k !== 'event' || it.allDay) return;
    const m = Math.max(0, (Math.min(it.end, d1) - Math.max(it.st, d0)) / 60000);
    by[it.color || '#a8c7fa'] = (by[it.color || '#a8c7fa'] || 0) + m; total += m;
    if (it.c === d.work) work += m;
  });
  return { segs: Object.keys(by).map(c => ({ c, m: by[c] })).sort((a, b) => b.m - a.m), total, work };
}
/** What's on now and what's next today; if nothing is left, tomorrow's first. */
function nowNext(d) {
  const now = Date.now(), today = ymdOf(new Date());
  const timed = dayItems(d, today).filter(i => !i.done && startOf(i, today) != null);
  const under = timed.filter(i => i.k === 'event' && i.st <= now && i.end > now).sort((a, b) => a.end - b.end)[0];
  const coming = timed.filter(i => startOf(i, today) > now).sort((a, b) => startOf(a, today) - startOf(b, today));
  const tm = addDays(today, 1);
  const tomorrow = dayItems(d, tm).filter(i => !i.done && startOf(i, tm) != null).sort((a, b) => startOf(a, tm) - startOf(b, tm));
  return { under, coming, tomorrow, today, tm };
}

// ---------- drawing ----------
/** Your own calendars (from the data): an event on any other is from a calendar someone shares with you. */
let OWN = null;
function shared(it) { return !!(it && it.k === 'event' && it.c && OWN && OWN.length && !OWN.some(c => c.id === it.c)); }
/** The two-people mark, before the name of an event from a shared calendar (iOS's own symbol, in the text's color). */
function sharedMark(stack, size, color) {
  const sym = SFSymbol.named('person.2.fill'); if (!sym) return;
  sym.applyFont(Font.semiboldSystemFont(size));
  const im = stack.addImage(sym.image); im.imageSize = new Size(Math.round(size * 1.3), Math.round(size * 0.9)); im.applyFittingContentMode();
  im.tintColor = color || C.text; im.imageOpacity = 0.85;
  stack.addSpacer(3);
}
function text(stack, s, size, color, weight) {
  const t = stack.addText(String(s));
  t.font = weight === 'bold' ? Font.boldSystemFont(size) : weight === 'semi' ? Font.semiboldSystemFont(size) : Font.systemFont(size);
  t.textColor = color || C.text; t.lineLimit = 1; t.minimumScaleFactor = 0.75;
  return t;
}
/** An event's time on this day: [start, end], "…" when it goes on past midnight (as in QuickCal). */
function span(it, ymd) {
  const d0 = dateOf(ymd).getTime(), d1 = dateOf(addDays(ymd, 1)).getTime();
  return [fmtTime(Math.max(it.st, d0)), it.end >= d1 ? '…' : fmtTime(it.end)];
}
/**
 * One item. Events show their start with the end under it, smaller (like QuickCal's time column); tasks, their time.
 * `prog` (an event going on now): a faint red bar under the name shows how far through it you are; the innermost
 * one (`here`) starts its bar with the time now in red, like the now line in QuickCal.
 * `f`: the time column's two font sizes.
 */
function row(parent, it, ymd, key, size, prog, f) {
  const r = parent.addStack(); r.centerAlignContent(); r.url = itemUrl(it, key);
  const s = startOf(it, ymd), two = it.k === 'event' && !it.allDay;
  const t1 = f ? f.t1 : size - 2, t2 = f ? f.t2 : size - 4;
  const tm = r.addStack(); tm.size = new Size(size > 13 ? 50 : 44, 0);
  if (two) {
    const [a, b] = span(it, ymd);
    tm.layoutVertically();
    text(tm, a, t1, C.muted);
    text(tm, b, t2, C.muted).textOpacity = 0.7;
  } else text(tm, s == null ? (it.allDay ? 'All day' : '') : fmtTime(s), t1, C.muted);
  r.addSpacer(6);
  const bar = r.addStack(); bar.size = new Size(it.k === 'task' ? 8 : 4, it.k === 'task' ? 8 : size + 4);
  bar.cornerRadius = it.k === 'task' ? 4 : 2;
  if (it.k === 'task') { bar.borderWidth = 1.5; bar.borderColor = it.urgent ? C.red : C.muted; } else bar.backgroundColor = new Color(it.color || '#a8c7fa');
  r.addSpacer(7);
  const col = prog ? r.addStack() : r;
  if (prog) col.layoutVertically();
  // every event going on now: an outlined NOW in front of its name, readable when the home screen tints everything one color
  let line = col;
  if (prog) {
    line = col.addStack(); line.centerAlignContent();
    const b = line.addStack(); b.borderWidth = 1; b.borderColor = C.red; b.cornerRadius = 4; b.setPadding(1, 4, 1, 4);
    text(b, 'NOW', size - 5, C.red, 'bold');
    line.addSpacer(5);
  }
  // it.ghost: the next time of a repeating task, before Google Tasks shows it (faint, with ↻)
  if (shared(it)) { if (line === r) line.centerAlignContent(); sharedMark(line, size - 2, it.done || it.ghost ? C.muted : C.text); }
  const nm = text(line, (it.ghost ? '↻ ' : '') + (it.snooze > Date.now() ? '💤 ' : '') + (it.urgent ? '‼️ ' : '') + it.name, size, it.done || it.ghost ? C.muted : C.text, prog ? 'bold' : 'semi');
  if (it.k === 'event' && it.end < Date.now()) nm.textOpacity = 0.5;
  if (prog) {
    col.addSpacer(3);
    const pr = col.addStack(); pr.centerAlignContent();
    let W = prog.W;
    if (prog.here) { text(pr, fmtTime(Date.now()), t2, C.red, 'bold'); pr.addSpacer(4); W -= 46; }
    const track = pr.addStack(); track.size = new Size(W, 3); track.cornerRadius = 1.5; track.backgroundColor = new Color('#ea4335', 0.14);
    const done = track.addStack(); done.size = new Size(Math.max(3, Math.round(Math.min(1, Math.max(0, prog.p)) * W)), 3); done.cornerRadius = 1.5; done.backgroundColor = new Color('#ea4335', 0.6);
    track.addSpacer();
  }
  r.addSpacer();
  return r;
}
function header(w, d, sizeBig, key) {
  const h = w.addStack(); h.centerAlignContent();
  const now = new Date();
  h.url = appUrl(key) + '&d=' + ymdOf(now); // today in QuickCal
  text(h, now.toLocaleDateString('en-US', { weekday: 'long' }), sizeBig, C.blue, 'bold');
  h.addSpacer(6);
  text(h, now.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }), sizeBig, C.text, 'bold');
  h.addSpacer();
  const st = stats(d, ymdOf(now));
  if (st.work) { const c = h.addStack(); c.backgroundColor = new Color('#81c995', 0.18); c.cornerRadius = 8; c.setPadding(2, 7, 2, 7); text(c, 'Work ' + hrs(st.work), 11, new Color('#b7f0c6'), 'semi'); }
}
function strip(w, d, key) {
  const s = w.addStack(), today = ymdOf(new Date()), mon = addDays(today, -new Date().getDay()); // (its Sunday)
  for (let i = 0; i < 7; i++) {
    const y = addDays(mon, i), st = stats(d, y), col = s.addStack();
    col.layoutVertically(); col.centerAlignContent(); col.size = new Size(44, 66); col.cornerRadius = 10; col.setPadding(3, 0, 3, 0);
    col.url = appUrl(key) + '&d=' + y; // that day in QuickCal
    // today: an outline and a see-through fill (a solid fill turns into a blob in tinted mode, hiding the day)
    if (y === today) { col.backgroundColor = new Color('#a8c7fa', 0.12); col.borderWidth = 1; col.borderColor = new Color('#a8c7fa', 0.45); }
    const top = col.addStack(); top.addSpacer(); const dayLab = text(top, 'SMTWTFS'[i] + '\u2009|\u2009' + +y.slice(8), 11, y === today ? C.blue : (y < today ? C.muted : C.text), 'semi'); dayLab.minimumScaleFactor = 0.6; top.addSpacer();
    col.addSpacer(3);
    const barRow = col.addStack(); barRow.addSpacer();
    const bar = barRow.addStack(); bar.layoutVertically(); bar.size = new Size(16, 28); bar.cornerRadius = 3; bar.backgroundColor = C.track;
    bar.addSpacer();
    st.segs.slice().reverse().forEach(g => { const seg = bar.addStack(); seg.size = new Size(16, Math.max(2, Math.min(28, g.m / 720 * 28))); seg.backgroundColor = new Color(g.c); });
    barRow.addSpacer();
    col.addSpacer(2);
    const lab = col.addStack(); lab.addSpacer(); text(lab, hrs(st.total), 10, C.muted); lab.addSpacer();
    if (i < 6) s.addSpacer();
  }
}
function overdueLine(parent, d) {
  const n = (d.overdueItems || []).length;
  const f = parent.addStack(); f.centerAlignContent();
  if (n) text(f, n + ' overdue', 11, new Color('#fdd663'), 'semi');
  f.addSpacer();
  text(f, VERSION + ' · ' + (d.stale ? 'offline · ' + (d.at || '') : 'updated ' + String(d.at || '').toLowerCase().replace(/\s+/g, '')), 10, C.muted);
}

function small(w, d, key) {
  const nn = nowNext(d);
  header(w, d, 13, key);
  w.addSpacer(8);
  if (nn.under) { text(w, 'Now · ends ' + fmtTime(nn.under.end), 11, C.muted); text(w, nn.under.name, 15, C.text, 'bold').lineLimit = 2; w.addSpacer(6); }
  const next = nn.coming[0];
  if (next) { text(w, 'Next · ' + fmtTime(startOf(next, nn.today)) + ' · in ' + fmtIn(startOf(next, nn.today) - Date.now()), 11, C.blue, 'semi'); text(w, next.name, 15, C.text, 'bold').lineLimit = 2; w.url = itemUrl(next, key); }
  else if (!nn.under) { text(w, 'Done for today', 14, C.text, 'bold'); const t = nn.tomorrow[0]; if (t) text(w, 'Tomorrow ' + fmtTime(startOf(t, nn.tm)) + ' ' + t.name, 12, C.muted).lineLimit = 2; }
  w.addSpacer();
  overdueLine(w, d);
}

/**
 * What's left today, then the next days under their names, until the widget is full. `o.budget` is how many rows
 * fit; a day's name, the now line and the "any time" line cost a bit less, a row with a progress bar a bit more.
 */
function agenda(w, d, key, o) {
  const now = Date.now(), today = ymdOf(new Date());
  let left = o.budget;
  const fits = cost => left >= cost - 0.01;
  // what a row takes, in plain one-line rows: an event's two-line time, a progress bar, the red time on it
  const lh = pt => pt * 1.2, unit = lh(o.size) + o.gap;
  const costOf = (i, g, here) => {
    const tH = i.k === 'event' && !i.allDay ? lh(o.t1) + lh(o.t2) : lh(o.t1);
    const nH = lh(o.size) + (g ? 3 + (here ? lh(o.t2) : 3) : 0);
    return (Math.max(tH, nH) + o.gap) / unit;
  };
  const items = ymd => dayItems(d, ymd).filter(i => !i.done && !i.late);
  const timedOf = (list, ymd) => list.filter(i => startOf(i, ymd) != null).sort((a, b) => startOf(a, ymd) - startOf(b, ymd));
  const anyLine = list => { if (!list.length || !fits(0.8)) return; left -= 0.8; text(w, 'Any time: ' + list.map(i => i.name).join(', '), o.size - 2, C.muted); w.addSpacer(o.gap); };

  // today: what's on now and what's coming (large: and what just ended)
  const its = items(today), keep = o.recent ? 30 * 60000 : 0;
  const allDay = its.filter(i => i.k === 'event' && i.allDay).slice(0, o.allDayMax);
  const timed = timedOf(its, today).filter(i => (i.k === 'event' ? i.end : startOf(i, today) + 1) > now - keep);
  const going = timed.filter(i => i.k === 'event' && i.st <= now && i.end > now);
  const inner = going.slice().sort((a, b) => b.st - a.st || a.end - b.end)[0];
  // the now line on its own only when nothing is going on; otherwise the bars under what's going on show it
  let lineDue = o.nowLine && !going.length && timed.length > 0, full = false, rowsN = 0;
  const add = (i, ymd) => {
    const g = ymd === today && going.includes(i), cost = costOf(i, g, i === inner);
    if (!fits(cost) || (o.maxRows && rowsN >= o.maxRows)) return false;
    rowsN++;
    left -= cost;
    row(w, i, ymd, key, o.size, g ? { p: (now - i.st) / (i.end - i.st), here: i === inner, W: o.barW } : null, o);
    w.addSpacer(o.gap);
    return true;
  };
  for (const i of allDay) if (!add(i, today)) { full = true; break; }
  for (const i of timed) {
    if (full) break;
    if (lineDue && startOf(i, today) > now && fits(0.8 + 1)) { nowLine(w); left -= 0.8; lineDue = false; }
    if (!add(i, today)) full = true;
  }
  if (lineDue && !full && fits(0.8)) { nowLine(w); left -= 0.8; }
  const anyToday = its.filter(i => i.k === 'task' && i.minutes == null);
  if (!full) anyLine(anyToday);
  const doneToday = !allDay.length && !timed.some(i => (i.k === 'event' ? i.end : startOf(i, today)) > now) && !anyToday.length;

  // then the next days, each under its name, while there's room for its name and one row
  let first = true;
  for (let k = 1; k <= 9 && !full && fits(0.85 + 1); k++) {
    const ymd = addDays(today, k), list = items(ymd);
    const rows = list.filter(i => i.k === 'event' && i.allDay).concat(timedOf(list, ymd));
    const anyT = list.filter(i => i.k === 'task' && i.minutes == null);
    if (!rows.length && !anyT.length) continue;
    left -= 0.85;
    const name = dateOf(ymd).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
    const h = w.addStack(); h.url = appUrl(key);
    text(h, (first && doneToday ? 'Done for today · ' : '') + (k === 1 ? 'Tomorrow · ' : '') + name, o.size - 2, C.blue, 'semi');
    h.addSpacer();
    w.addSpacer(o.gap);
    first = false;
    for (const i of rows) if (!add(i, ymd)) { full = true; break; }
    if (!full) anyLine(anyT);
  }
  if (first && doneToday) text(w, 'Nothing coming up', o.size - 1, C.muted, 'semi');
}

/** How many days side by side (Widget Parameter "2 days"; default 3), or null for the list ("list"). */
function columnsWanted() {
  const p = params();
  if (p.includes('list')) return null;
  return p.includes('2') || p.includes('days2') || p.includes('two') ? 2 : 3;
}
function medium(w, d, key) {
  const n = columnsWanted();
  if (n) {
    const sz = widgetSize('medium');
    dayColumns(w, d, key, { n, w: sz.w - 28, h: sz.h - 40, head: 12, name: 11, time: 9 });
    w.addSpacer();
    overdueLine(w, d);
    return;
  }
  header(w, d, 15, key);
  w.addSpacer(8);
  agenda(w, d, key, { size: 13, gap: 3, budget: 4.6, t1: 10.5, t2: 9, allDayMax: 1, barW: 200, nowLine: false, recent: false });
  w.addSpacer();
  overdueLine(w, d);
}

function large(w, d, key) {
  header(w, d, 16, key);
  w.addSpacer(8);
  const n = columnsWanted();
  if (n) {
    const sz = widgetSize('large');
    dayColumns(w, d, key, { n, w: sz.w - 28, h: sz.h - 68, head: 13, name: 12, time: 10, grow: 15 });
    w.addSpacer();
    overdueLine(w, d);
    return;
  }
  strip(w, d, key);
  w.addSpacer(10);
  agenda(w, d, key, { size: 14, gap: 5, budget: 11.6, maxRows: 8, t1: 12, t2: 10, allDayMax: 2, barW: 240, nowLine: true, recent: true });
  w.addSpacer();
  overdueLine(w, d);
}
// ---------- days side by side, as blocks (like QuickCal's 3-day view) ----------
/** The widget's size in points for this phone (iOS sizes widgets by screen width). */
function widgetSize(family) {
  const sw = Device.screenSize().width, i = sw >= 428 ? 0 : sw >= 400 ? 1 : sw >= 390 ? 2 : sw >= 375 ? 3 : 4;
  return { w: [364, 345, 338, 329, 292][i], h: family === 'medium' ? [170, 162, 158, 155, 141][i] : [382, 366, 354, 345, 311][i] };
}
/** A short time for narrow columns: 9a, 9:30a, 12p. */
function tShort(m) { m = ((m % 1440) + 1440) % 1440; const h = Math.floor(m / 60), mm = m % 60; return (h % 12 || 12) + (mm ? ':' + pad2(mm) : '') + (h < 12 ? 'a' : 'p'); }
function minOf(ms) { const d = new Date(ms); return d.getHours() * 60 + d.getMinutes(); }
/** An event's time on this day, short: "9–11a", "11a–1p", "9a…" when it runs past midnight. */
function rangeShort(it, ymd) {
  const d0 = dateOf(ymd).getTime(), d1 = dateOf(addDays(ymd, 1)).getTime(), s = minOf(Math.max(it.st, d0));
  if (it.end >= d1) return tShort(s) + '…';
  const e = minOf(it.end), a = tShort(s), b = tShort(e);
  return (a.slice(-1) === b.slice(-1) ? a.slice(0, -1) : a) + '–' + b;
}
/** The outlined NOW tag (readable when the home screen tints everything one color). */
function nowTag(parent, size) {
  const b = parent.addStack(); b.borderWidth = 1; b.borderColor = C.red; b.cornerRadius = 3; b.setPadding(0, 3, 0, 3);
  text(b, 'NOW', size - 1, C.red, 'bold');
}
/**
 * The days as blocks, like QuickCal's, read like a newspaper: today at the top left, the next day under it, and so
 * on down the column; when a column is full the days carry on at the top of the next one (a day can break across,
 * its name repeated, faint). What doesn't fit at the very end: "+2 more".
 * - an event is a tinted card with its calendar's color strip, name and time; a longer one is a little taller (Large);
 *   one going on now is outlined, with NOW;
 * - inside a long event (a call in a shift): the long event's color wraps around what's in it, as one square block,
 *   like the cards inside cards in QuickCal;
 * - an event that starts before the one above it ends: the one above carries on down beside it, joined, square;
 * - tasks are a circle and a name; all-day events a thin pill;
 * - today starts at now (with the time in red when nothing is going on).
 * Tap a block for that item, a day's name for that day.
 */
function dayColumns(w, d, key, o) {
  const today = ymdOf(new Date()), now = Date.now(), gap = 5, G = 3, RAIL = 7, RIGHT = 4, FOOT = 4, DAYGAP = 8;
  const colW = Math.floor((o.w - gap * (o.n - 1)) / o.n);
  const lh = pt => Math.ceil(pt * 1.22);
  const baseH = 5 + lh(o.name) + lh(o.time), lineH = lh(o.name) + 2, slimH = lh(o.name) + 7, pillH = lh(o.time) + 4, moreH = lh(o.time) + 2, headH = lh(o.head) + 4;
  // a little taller for longer events: +5 points an hour past the first, up to o.grow (Large: 15; Medium: none, no room)
  const cardH = i => baseH + Math.round(Math.min(o.grow || 0, Math.max(0, ((i.end - i.st) / 60000 - 60) / 60 * 5)));

  /**
   * A day's rows in order. Each: {kind, i, card (its own height), h (the row's, with what joins it to the next and
   * a long event's bottom edge), gap (space after), par (the long event it's in), nub (the event above it overlaps),
   * square, kids (a long event with things inside, right under it)}.
   */
  function rows(ymd, k) {
    const its = dayItems(d, ymd).filter(i => !i.done && !i.late), out = [];
    its.filter(i => i.k === 'event' && i.allDay).forEach(i => out.push({ i, kind: 'pill', card: pillH }));
    const timed = its.filter(i => startOf(i, ymd) != null && !(i.k === 'event' && i.allDay))
      .filter(i => k > 0 || (i.k === 'event' ? i.end > now : startOf(i, ymd) + 30 * 60000 > now)) // today: from now on
      .sort((a, b) => startOf(a, ymd) - startOf(b, ymd) || (b.end || 0) - (a.end || 0));
    const long = timed.filter(i => i.k === 'event' && i.end - i.st >= 3 * 3600000);
    const going = k === 0 ? timed.filter(i => i.k === 'event' && i.st <= now && i.end > now) : [];
    // The time now, as a red line where you are in the day. In a long event going on now (a shift) it goes inside
    // it, between what's in it, like QuickCal. Not over an ordinary card: that one says NOW instead.
    let lineDue = k === 0 && !going.some(i => !long.includes(i)) && timed.length > 0, prev = null;
    const pushNow = () => {
      const par = long.filter(p => p.st <= now && p.end > now).sort((a, b) => (a.end - a.st) - (b.end - b.st))[0];
      const e = { kind: 'now', card: lh(o.time) + 2, par };
      if (par) { e.square = true; const above = out[out.length - 1]; if (above && above.i === par) { above.kids = true; above.square = true; } }
      out.push(e); lineDue = false; prev = null;
    };
    timed.forEach(i => {
      const s = startOf(i, ymd);
      if (lineDue && s > now) pushNow();
      // inside a long event: the innermost one that holds it
      const par = long.filter(p => p !== i && p.st <= s && (i.k === 'task' ? p.end > s : p.end >= i.end && p.end - p.st > i.end - i.st))
        .sort((a, b) => (a.end - a.st) - (b.end - b.st))[0];
      const e = { i, kind: i.k === 'event' ? 'card' : 'task', card: i.k === 'event' ? cardH(i) : lineH, now: going.includes(i), par };
      if (!par && i.k === 'event' && prev && prev.kind === 'card' && !prev.par && s < prev.i.end) { e.nub = prev.i; prev.joinNub = true; e.square = prev.square = true; }
      if (par) { e.square = true; const above = out[out.length - 1]; if (above && above.i === par) { above.kids = true; above.square = true; } }
      out.push(e); prev = e;
    });
    if (lineDue && going.length) pushNow(); // nothing after it: at the end of the long event you're in
    its.filter(i => i.k === 'task' && i.minutes == null).forEach(i => out.push({ i, kind: 'task', card: lineH }));
    // heights: rows in the same long event join through the space between them; the last one gets its bottom edge
    out.forEach((e, j) => {
      const next = out[j + 1];
      // (overlapping the one above, with the next row inside that one: its strip runs on through the space too)
      e.join = next && ((e.par && next.par === e.par) || (e.nub && next.par === e.nub)) ? G : 0;
      e.foot = e.par && !(next && next.par === e.par) ? FOOT : 0;
      e.h = e.card + e.join + e.foot;
      e.gap = e.join || e.kids || e.joinNub ? 0 : G;
    });
    return out;
  }

  // lay out: down the first column, then the next, a day breaking across when it has to
  const cols = Array.from({ length: o.n }, () => []);
  let ci = 0, left = o.h;
  for (let k = 0; k < 21 && ci < o.n; k++) {
    const ymd = addDays(today, k), ents = rows(ymd, k);
    if (k > 0 && !ents.length) continue; // an empty day: skipped (the dates show it)
    let from = 0, cont = false;
    while (ci < o.n) {
      const top = cols[ci].length ? DAYGAP : 0, lastCol = ci === o.n - 1;
      const avail = left - top - headH;
      let used = 0, j = from;
      while (j < ents.length) {
        const e = ents[j];
        if (used + e.h + e.gap <= avail) { used += e.h + e.gap; j++; continue; }
        // a card that doesn't quite fit: one line (name and time) to use the space left, instead of leaving it empty
        const plain = e.kind === 'card' && !e.par && !e.nub && !e.kids && !e.joinNub && !e.join && !e.slim;
        const tail = lastCol && j + 1 < ents.length ? moreH : 0;
        if (plain && used + slimH + e.gap + tail <= avail) { e.full = e.card; e.slim = true; e.card = e.h = slimH; used += e.h + e.gap; j++; continue; }
        break;
      }
      const unslim = e => { if (e.slim) { e.slim = false; e.card = e.h = e.full; } };
      // a long event isn't left at the bottom of a column without what's inside it: it moves on with them
      if (!lastCol && j < ents.length && j > from && ents[j - 1].kids && j - 1 > from) { j--; used -= ents[j].h + ents[j].gap; unslim(ents[j]); }
      // the very end: room for "+N more"
      if (lastCol && j < ents.length) while (j > from && used + moreH > avail) { j--; used -= ents[j].h + ents[j].gap; unslim(ents[j]); }
      // nothing of it fits here (and this column already has something): the next column
      if (j === from && ents.length && cols[ci].length) {
        if (!lastCol) { ci++; left = o.h; continue; }
        if (avail >= moreH) cols[ci].push({ ymd, k, ents, from, to: j, cont, top, more: ents.length - j }); // the last one: "Thu 17 · +2 more"
        ci = o.n; break;
      }
      cols[ci].push({ ymd, k, ents, from, to: j, cont, top, more: lastCol && j < ents.length ? ents.length - j : 0 });
      left -= top + headH + used + (!ents.length || (lastCol && j < ents.length) ? moreH : 0);
      if (j >= ents.length || lastCol) { if (lastCol && j < ents.length) ci = o.n; break; }
      from = j; cont = true; ci++; left = o.h; // the rest of this day: top of the next column
    }
  }

  const tint = tintOf;
  /** The time now in red, then a red line across the rest (its width worked out from the time's, so "5:03p" fits). */
  const nowLine = (parent, W, h) => {
    const r = parent.addStack(); r.size = new Size(W, h); r.centerAlignContent();
    const t = tShort(minOf(now)), tw = Math.ceil(t.length * o.time * 0.58) + 2;
    r.addSpacer(2); const tx = text(r, t, o.time, C.red, 'bold'); tx.lineLimit = 1; r.addSpacer(3);
    const ln = r.addStack(); ln.size = new Size(Math.max(8, W - tw - 6), 1.5); ln.backgroundColor = C.now;
    r.addSpacer();
  };
  const row = w.addStack(); row.topAlignContent();
  cols.forEach((segs, ci2) => {
    const col = row.addStack(); col.layoutVertically(); col.size = new Size(colW, o.h);
    segs.forEach(sg => {
      if (sg.top) col.addSpacer(sg.top);
      const dt = dateOf(sg.ymd), hd = col.addStack(); hd.centerAlignContent(); hd.url = appUrl(key) + '&d=' + sg.ymd;
      const name = sg.k === 0 ? 'Today' : dt.toLocaleDateString('en-US', { weekday: 'short' });
      text(hd, name, o.head, sg.cont ? C.muted : sg.k === 0 ? C.blue : C.text, 'bold');
      hd.addSpacer(4); text(hd, String(dt.getDate()) + (sg.cont ? ' ›' : ''), o.head, C.muted, 'semi'); hd.addSpacer();
      col.addSpacer(4);
      for (let j = sg.from; j < sg.to; j++) {
        const e = sg.ents[j], last = j === sg.to - 1;
        const join = last ? 0 : e.join, foot = e.foot || (last && e.par ? FOOT : 0), H = e.card + join;
        if (e.kind === 'pill') {
          const p = col.addStack(); p.size = new Size(colW, pillH); p.cornerRadius = 4; p.setPadding(0, 5, 0, 5); p.centerAlignContent();
          p.backgroundColor = tint(e.i.color); p.url = itemUrl(e.i, key);
          if (shared(e.i)) sharedMark(p, o.time - 1, C.text);
          text(p, e.i.name, o.time, C.text, 'semi'); p.addSpacer();
        } else {
          const r = col.addStack(); r.topAlignContent();
          let W = colW;
          // Inside a long event: the whole row in its color (the space between rows too), its strip down the left,
          // the same width all the way. Overlapping the one above: that one's strip and color carry on beside it.
          if (e.par) { r.size = new Size(colW, H); r.backgroundGradient = stripBg(e.par.color, colW); r.addSpacer(RAIL); W -= RAIL + RIGHT; }
          else if (e.nub) { r.size = new Size(colW, H); r.backgroundGradient = stripBg(e.nub.color, colW, join ? null : RAIL); /* (the space under it, when the next row is in that one too: its color, no gap) */ r.addSpacer(RAIL); W -= RAIL; }
          if (e.kind === 'card') block(r, e.i, sg.ymd, key, o, W, e.card, e);
          else if (e.kind === 'now') nowLine(r, W, e.card);
          else taskLine(r, e.i, key, o, W, null);
          if (e.par) r.addSpacer(RIGHT);
          if (foot) { const ft = col.addStack(); ft.size = new Size(colW, foot); ft.backgroundGradient = stripBg(e.par.color, colW); ft.addSpacer(); } // its bottom edge
        }
        const gp = last ? G : e.gap;
        if (gp) col.addSpacer(gp);
      }
      const note = sg.more ? '+' + sg.more + ' more' : !sg.ents.length ? (sg.k === 0 ? 'Done for today' : 'Nothing planned') : '';
      if (note) { const r = col.addStack(); r.addSpacer(2); text(r, note, o.time, C.muted, 'semi'); r.addSpacer(); }
    });
    col.addSpacer();
    if (ci2 < o.n - 1) row.addSpacer(gap);
  });
}
/**
 * A calendar's color, faint: 22% of it over the widget's background, as one solid color, so a card inside a long
 * event keeps its own color instead of mixing with the one around it.
 */
function tintOf(hex) {
  const h = (hex || '#a8c7fa').replace('#', ''), bg = [0x1f, 0x1f, 0x1f];
  const v = [0, 2, 4].map((k, j) => Math.round(parseInt(h.slice(k, k + 2), 16) * 0.22 + bg[j] * 0.78));
  return new Color('#' + v.map(x => x.toString(16).padStart(2, '0')).join(''));
}
/**
 * A card's background with its color strip down the left: one gradient with hard edges, 3 points of the color, then
 * its tint (to `upto` points, clear after, when given). Drawn this way the strip is the same width everywhere: as a
 * stack of its own, iOS squeezed it thinner in a tight row.
 */
function stripBg(hex, W, upto) {
  const g = new LinearGradient(), c = new Color(hex || '#a8c7fa'), t = tintOf(hex), a = 3 / W;
  g.startPoint = new Point(0, 0.5); g.endPoint = new Point(1, 0.5);
  if (upto == null) { g.colors = [c, c, t, t]; g.locations = [0, a, a, 1]; }
  else { const b = upto / W, clear = new Color(hex || '#a8c7fa', 0); g.colors = [c, c, t, t, clear, clear]; g.locations = [0, a, a, b, b, 1]; }
  return g;
}
/** A task: a circle (red when urgent), its time if it has one, its name. `bg`: the long event it's in. */
function taskLine(parent, it, key, o, W, bg) {
  const r = parent.addStack(); r.size = new Size(W, Math.ceil(o.name * 1.22) + 2); r.centerAlignContent(); r.url = itemUrl(it, key);
  if (bg) r.backgroundColor = bg;
  r.addSpacer(2);
  const ck = r.addStack(); ck.size = new Size(8, 8); ck.cornerRadius = 4; ck.borderWidth = 1.3; ck.borderColor = it.urgent ? C.red : C.muted;
  r.addSpacer(4);
  if (it.minutes != null) { text(r, tShort(it.minutes), o.time, C.muted); r.addSpacer(3); }
  const snz = it.snooze > Date.now();
  text(r, (it.ghost ? '↻ ' : '') + (snz ? '💤 ' : '') + (it.urgent ? '‼️ ' : '') + it.name, o.name - 1, it.ghost || snz ? C.muted : C.text);
  r.addSpacer();
}
/** One event as a block: tinted card, color strip, name, time (or NOW · til 11a). Square when joined to others. */
function block(parent, it, ymd, key, o, W, H, e) {
  const c = parent.addStack(); c.size = new Size(W, H); c.cornerRadius = e.square ? 0 : 4; c.topAlignContent(); c.url = itemUrl(it, key);
  c.backgroundGradient = stripBg(it.color, W);
  if (e.now) { c.borderWidth = 1.5; c.borderColor = C.red; }
  if (e.slim) { // one line, on the left: name, then its time from start to end (going on now: NOW til 5p)
    c.centerAlignContent(); c.addSpacer(8);
    if (shared(it)) sharedMark(c, o.name - 2, C.text);
    const n = text(c, (it.urgent ? '‼️ ' : '') + it.name, o.name, C.text, 'semi'); n.minimumScaleFactor = 0.85;
    c.addSpacer(4);
    if (e.now) { nowTag(c, o.time); c.addSpacer(3); text(c, 'til ' + tShort(minOf(it.end)), o.time, C.red, 'semi'); }
    else text(c, rangeShort(it, ymd), o.time, C.muted);
    c.addSpacer(); // (the rest of the width: without it iOS sets the line in the middle)
    return;
  }
  c.addSpacer(8);
  const tx = c.addStack(); tx.layoutVertically();
  tx.addSpacer(3);
  // each line in its own row with a spacer after it, so it sits on the left
  const nl = tx.addStack(); nl.centerAlignContent(); if (shared(it)) sharedMark(nl, o.name - 2, C.text);
  text(nl, (it.urgent ? '‼️ ' : '') + it.name, o.name, C.text, 'semi'); nl.addSpacer();
  const tl = tx.addStack(); tl.centerAlignContent();
  if (e.now) { nowTag(tl, o.time); tl.addSpacer(3); text(tl, 'til ' + tShort(minOf(it.end)), o.time, C.red, 'semi'); }
  else text(tl, rangeShort(it, ymd), o.time, C.muted);
  tl.addSpacer();
  tx.addSpacer();
  c.addSpacer(4);
}

function nowLine(w) {
  const r = w.addStack(); r.centerAlignContent();
  const t = r.addStack(); t.size = new Size(50, 0); text(t, fmtTime(Date.now()), 11, C.red, 'bold');
  r.addSpacer(4);
  const dot = r.addStack(); dot.size = new Size(8, 8); dot.cornerRadius = 4; dot.backgroundColor = C.now;
  const line = r.addStack(); line.size = new Size(230, 2); line.backgroundColor = C.now;
  r.addSpacer();
  w.addSpacer(5);
}

function lockRect(w, d) {
  const nn = nowNext(d), next = nn.coming[0];
  if (nn.under) text(w, nn.under.name + ' · until ' + fmtTime(nn.under.end), 13, null, 'semi');
  if (next) text(w, fmtTime(startOf(next, nn.today)) + ' ' + next.name, 13, null, nn.under ? null : 'semi');
  if (!nn.under && !next) { text(w, 'Done for today', 13, null, 'semi'); const t = nn.tomorrow[0]; if (t) text(w, 'Tmrw ' + fmtTime(startOf(t, nn.tm)) + ' ' + t.name, 12); }
  const od = (d.overdueItems || []).length;
  if (od) text(w, od + ' overdue', 11);
}
function lockInline(w, d) {
  const nn = nowNext(d), next = nn.coming[0];
  text(w, next ? fmtTime(startOf(next, nn.today)) + ' ' + next.name : nn.under ? nn.under.name + ' until ' + fmtTime(nn.under.end) : 'Done for today', 12);
}

// ---------- updating itself ----------
/**
 * Replaces this script with the newest one from QuickCal's site when that one is newer (the widget looks at most every
 * 15 minutes; a Shortcut, ↻ or running it in the app look every time). The new code runs from the next time.
 * Returns the new version, or ''.
 */
async function updateSelf(force) {
  try {
    const UK = 'quickcal-update', last = Keychain.contains(UK) ? +Keychain.get(UK) : 0;
    if (!force && Date.now() - last < 15 * 60000) return '';
    Keychain.set(UK, String(Date.now()));
    const req = new Request(APP + 'widget.js?t=' + Date.now()); req.timeoutInterval = 10;
    const src = await req.loadString();
    const num = v => { const m = String(v).match(/v(\d+)\.(\d+)\.(\d+)/); return m ? +m[1] * 1e6 + +m[2] * 1e3 + +m[3] : 0; };
    const theirs = (src.match(/const VERSION = '(v[\d.]+)'/) || [])[1];
    // only a whole QuickCal widget, and only newer (never back to an older one)
    if (!theirs || !src.includes('QuickCal widget for Scriptable') || !src.includes('async function updateSelf(') || num(theirs) <= num(VERSION)) return '';
    // in iCloud Drive (Scriptable's usual place) or on the phone
    const fm = /Mobile Documents/.test(module.filename) ? FileManager.iCloud() : FileManager.local();
    fm.writeString(module.filename, src);
    if (fm.readString(module.filename) !== src) return '';
    return theirs;
  } catch (e) { return ''; } // offline: next time
}

// ---------- run ----------
async function build(family) {
  const w = new ListWidget();
  const key = await getKey();
  if (!key) { text(w, 'Open this script in Scriptable once to add your QuickCal key.', 12, C.text); w.backgroundColor = C.bg; return w; }
  w.url = appUrl(key);
  let d;
  try { d = await getData(key); OWN = d.calendars || null; }
  catch (e) { w.backgroundColor = C.bg; text(w, 'QuickCal', 14, C.blue, 'bold'); text(w, 'Couldn\'t load: ' + (e.message || e), 11, C.muted).lineLimit = 3; return w; }
  if (!family.startsWith('accessory')) { w.backgroundColor = C.bg; w.setPadding(12, 14, 10, 14); }
  if (family === 'small') small(w, d, key);
  else if (family === 'medium') medium(w, d, key);
  else if (family === 'accessoryRectangular') lockRect(w, d);
  else if (family === 'accessoryInline' || family === 'accessoryCircular') lockInline(w, d);
  else large(w, d, key);
  if (params().includes('refresh')) w.url = refreshUrl();
  // refresh by the next start (or in 15 minutes); iOS decides the exact time
  const nn = nowNext(d), next = nn.coming[0];
  let at = Date.now() + 15 * 60000;
  if (next && startOf(next, nn.today) + 60000 < at) at = startOf(next, nn.today) + 60000;
  if (nn.under && nn.under.end + 60000 < at) at = nn.under.end + 60000;
  w.refreshAfterDate = new Date(at);
  return w;
}

/** Gets fresh data and saves it for the widget: '' when it worked, else what went wrong. */
async function reload() {
  const key = await getKey(); if (!key) return 'No key yet.';
  try { const d = await getData(key, true); return d.stale ? d.err || 'No answer.' : ''; } catch (e) { return String(e && e.message || e); }
}

if (config.runsInWidget) {
  Script.setWidget(await build(config.widgetFamily || 'large'));
  await updateSelf();
} else if (!config.runsInApp) {
  // from a Shortcut with "Run In App" off: no screens, just fresh data for the widget
  const err = Keychain.contains(KC) ? await reload() : 'Open the script in Scriptable once to add your key.';
  const newer = await updateSelf(true);
  Script.setShortcutOutput((err ? 'QuickCal: ' + err : 'QuickCal widget updated') + (newer ? ' · new version ' + newer : ''));
} else if (args.queryParameters && args.queryParameters.refresh) {
  // from the widget's ↻: fresh data now (a second or two); the widget redraws from it when you go back home.
  // Only a problem gets a message: when it worked, there's nothing to tap.
  const err = await reload();
  const newer = await updateSelf(true); // and a newer widget, right away
  if (newer) {
    const u = new Alert(); u.title = 'QuickCal widget updated to ' + newer; u.message = 'The new version shows from the next refresh: tap ↻ again in a moment.'; u.addAction('Done'); await u.presentAlert();
  }
  if (err) {
    const a = new Alert();
    a.title = 'Couldn\'t reach QuickCal';
    a.message = err + '\n\nTap ↻ again in a moment.';
    a.addAction('Done'); a.addAction('Open QuickCal');
    if (await a.presentAlert() === 1) Safari.open(APP);
  }
} else {
  const ok = !(await reload()); // running it in the app reloads the widget too
  const newer = await updateSelf(true); // and looks for a newer widget
  const a = new Alert();
  a.title = newer ? 'QuickCal widget updated to ' + newer : 'QuickCal widget ' + VERSION + (ok ? ' · up to date' : '');
  a.message = (newer ? 'The new version runs from the next time the widget refreshes (or run this again). ' : '') + 'Preview a size. To use it: long-press your home screen → + → Scriptable, then pick this script in the widget\'s settings. Tap ↻ on the widget to reload it.';
  ['Small', 'Medium', 'Large'].forEach(s => a.addAction(s));
  a.addDestructiveAction('Change key');
  a.addCancelAction('Close');
  const pick = await a.presentSheet();
  if (pick === 3) { Keychain.remove(KC); await getKey(); }
  else if (pick >= 0 && pick <= 2) {
    const fam = ['small', 'medium', 'large'][pick], w = await build(fam);
    if (fam === 'small') await w.presentSmall(); else if (fam === 'medium') await w.presentMedium(); else await w.presentLarge();
  }
}
Script.complete();
