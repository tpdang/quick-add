/**
 * Reads a date and time out of everyday phrases, and returns what's left as the title.
 *   "Brother's Wedding tomorrow 3 to 6pm"  -> Brother's Wedding, tomorrow, 3:00pm-6:00pm
 *   "Dentist Friday at 2"                   -> Dentist, Friday, 2:00pm
 *   "Pay rent on the 1st at 9am"            -> Pay rent, the 1st, 9:00am
 * Returns {title, date (yyyy-MM-dd or null), start, end (minutes after midnight or null), allDay, duration}.
 * The QuickCal page uses an exact copy, web/parse.js, for its live preview: copy this file there after changing it.
 */

var MONTH_RE_ = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';
var DAY_RE_ = '(monday|mon|tuesday|tues|tue|wednesday|wed|thursday|thurs|thur|thu|friday|fri|saturday|sunday)';
var NUM_WORDS_ = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, half: 0.5 };

/**
 * Spoken times as digits, so dictation works like typing: "at seven" -> "at 7", "seven thirty pm" -> "7:30 pm",
 * "from seven to eleven" -> "from 7 to 11", "half past three" -> "3:30", "quarter to five" -> "4:45".
 * Only next to a time word (at, from, by, until, around, between, am/pm, o'clock), so "talk to two people" stays.
 */
var HOUR_WORDS_ = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
var MINUTE_WORDS_ = { 'oh five': 5, 'o five': 5, ten: 10, fifteen: 15, twenty: 20, 'twenty five': 25, thirty: 30, 'thirty five': 35,
  forty: 40, 'forty five': 45, fifty: 50, 'fifty five': 55 };
function wordTimes_(text) {
  var H = '(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)';
  var M = '(?:\\s+(oh five|o five|twenty[ -]five|thirty[ -]five|forty[ -]five|fifty[ -]five|fifteen|twenty|thirty|forty|fifty|ten))?';
  function h(w) { return HOUR_WORDS_[w.toLowerCase()]; }
  function mm(w) { return w ? ':' + ('0' + MINUTE_WORDS_[w.toLowerCase().replace(/-/g, ' ')]).slice(-2) : ''; }
  return String(text || '')
    .replace(new RegExp('\\bhalf past ' + H + '\\b', 'gi'), function (m, a) { return h(a) + ':30'; })
    .replace(new RegExp('\\bquarter past ' + H + '\\b', 'gi'), function (m, a) { return h(a) + ':15'; })
    .replace(new RegExp('\\bquarter (?:to|till|of) ' + H + '\\b', 'gi'), function (m, a) { return (h(a) === 1 ? 12 : h(a) - 1) + ':45'; })
    .replace(new RegExp('\\b(at|from|until|till|til|by|around|between)\\s+' + H + M + '\\b', 'gi'), function (m, p, a, b) { return p + ' ' + h(a) + mm(b); })
    .replace(new RegExp('(\\d(?::\\d\\d)?\\s*(?:am|pm)?\\s*(?:to|-|until|till|and)\\s+)' + H + M + '\\b', 'gi'), function (m, p, a, b) { return p + h(a) + mm(b); })
    .replace(new RegExp('\\b' + H + M + '(?=\\s*(?:am|pm|a\\.m|p\\.m|o\\s?\'?clock)\\b)', 'gi'), function (m, a, b) { return h(a) + mm(b); });
}

function parseWhen_(text, now) {
  var s = ' ' + wordTimes_(text).replace(/\b([ap])\.\s?m\.?/gi, '$1m').replace(/\s+/g, ' ') + ' ';
  var low = s.toLowerCase();
  var today = ymd_(now), nowMin = nowMinutes_(now), wd = weekday_(now);
  var r = { date: null, start: null, end: null, allDay: false, duration: null, hint: null };

  // Finds the first match, lets fn accept or reject it, and blanks it out so nothing reads it twice.
  function take(pattern, fn) {
    var re = new RegExp(pattern, 'g'), m;
    while ((m = re.exec(low))) {
      if (fn(m) !== false) {
        low = low.slice(0, m.index) + new Array(m[0].length + 1).join('\u0000') + low.slice(m.index + m[0].length);
        return true;
      }
      re.lastIndex = m.index + 1;
    }
    return false;
  }
  var B = '(?<![\\w@])', E = '(?![\\w])'; // word edges

  take(B + 'all[ -]day' + E, function () { r.allDay = true; });
  take(B + '(tonight|this evening|in the evening)' + E, function () { r.hint = 'pm'; if (!r.date) r.date = today; });
  take(B + '(this morning|in the morning)' + E, function () { r.hint = 'am'; if (!r.date) r.date = today; });
  take(B + '(this afternoon|in the afternoon)' + E, function () { r.hint = 'pm'; if (!r.date) r.date = today; });

  // A run of days (an all-day event over several days): "December 3rd through December 5th", "Dec 3 to 5",
  // "3rd to 5th of December", "Friday to Sunday", "12/3-12/5". Read before times, or "3 to 5" would be 3pm to 5pm.
  // r.endDate is the last day. With a time as well ("gym Monday to Friday at 6") it's one event on the first day.
  var C = ' ?(?:through|thru|to|until|till|til|-|–) ?', ORD = '(?:st|nd|rd|th)?', NOTIME = '(?! ?(?:am|pm|:\\d|o\'?clock))';
  function range(m1, d1, y1, m2, d2, y2) {
    var a = {}, b = {};
    if (setMonthDay_(a, today, m1, d1, y1) === false || !a.date) return false;
    if (setMonthDay_(b, a.date, m2 || m1, d2, y2 || null) === false || !b.date || b.date <= a.date) return false; // ("Dec 30 to Jan 2": into next year)
    r.date = a.date; r.endDate = b.date;
  }
  var yr = function (x) { return x ? (x.length === 2 ? '20' + x : x) : null; };
  take(B + '(?:from )?' + MONTH_RE_ + ' (?:the )?(\\d{1,2})' + ORD + '(?:,? (\\d{4}))?' + C + '(?:' + MONTH_RE_ + ' )?(?:the )?(\\d{1,2})' + ORD + '(?:,? (\\d{4}))?' + NOTIME + E, function (m) {
    return range(monthNumber_(m[1]), +m[2], m[3], m[4] ? monthNumber_(m[4]) : null, +m[5], m[6]);
  }) ||
  take(B + '(?:from )?(?:the )?(\\d{1,2})' + ORD + ' (?:of )?' + MONTH_RE_ + '(?:,? (\\d{4}))?' + C + '(?:the )?(\\d{1,2})' + ORD + '(?: (?:of )?' + MONTH_RE_ + ')?(?:,? (\\d{4}))?' + NOTIME + E, function (m) {
    return range(monthNumber_(m[2]), +m[1], m[3], m[5] ? monthNumber_(m[5]) : null, +m[4], m[6]);
  }) ||
  take(B + '(?:from )?(?:the )?(\\d{1,2})(?:st|nd|rd|th)' + C + '(?:the )?(\\d{1,2})' + ORD + ' (?:of )?' + MONTH_RE_ + '(?:,? (\\d{4}))?' + E, function (m) {
    return range(monthNumber_(m[3]), +m[1], m[4], null, +m[2], m[4]);
  }) ||
  take(B + '(\\d{1,2})/(\\d{1,2})(?:/(\\d{2,4}))?' + C + '(\\d{1,2})/(\\d{1,2})(?:/(\\d{2,4}))?' + E, function (m) {
    return range(+m[1], +m[2], yr(m[3]), +m[4], +m[5], yr(m[6]));
  }) ||
  take(B + '(?:from )?' + DAY_RE_ + C + DAY_RE_ + E, function (m) {
    var t1 = weekdayNumber_(m[1]), t2 = weekdayNumber_(m[2]);
    r.date = addDaysYmd_(today, (t1 - wd + 7) % 7); r.endDate = addDaysYmd_(r.date, ((t2 - t1 + 7) % 7) || 7);
  });

  take(B + 'for (an?|one|two|three|four|five|six|half an?|\\d+(?:\\.\\d+)?) ?(hours?|hrs?|h|minutes?|mins?)' + E, function (m) {
    var n = /^half/.test(m[1]) ? 0.5 : (NUM_WORDS_[m[1]] || parseFloat(m[1]));
    r.duration = Math.round(/^h/.test(m[2]) ? n * 60 : n);
  });

  // From now: "in 2 hours", "in 30 minutes", "in an hour and a half", "in half an hour".
  take(B + 'in (an?|one|two|three|four|five|six|seven|eight|nine|ten|half an?|\\d+(?:\\.\\d+)?) ?(hours?|hrs?|minutes?|mins?)( and a half)?' + E, function (m) {
    var n = /^half/.test(m[1]) ? 0.5 : (NUM_WORDS_[m[1]] || parseFloat(m[1]));
    if (!n) return false;
    if (m[3]) n += 0.5;
    var at = nowMin + Math.round(/^h/.test(m[2]) ? n * 60 : n);
    r.date = addDaysYmd_(today, Math.floor(at / 1440));
    r.start = at % 1440;
  });

  // Times. A range first ("3 to 6pm", "from 10 to 2", "3-5:30pm", "between 1 and 3").
  take(B + '(from |between )?(\\d{1,2})(?::(\\d{2}))? ?(am|pm)? ?(-|–|to|until|till|and) ?(\\d{1,2})(?::(\\d{2}))? ?(am|pm)?' + E, function (m) {
    if (m[5] === 'and' && m[1] !== 'between ') return false;
    var h1 = +m[2], m1 = +(m[3] || 0), h2 = +m[6], m2 = +(m[7] || 0);
    if (h1 > 23 || h2 > 23 || m1 > 59 || m2 > 59) return false;
    if (!m[1] && !m[4] && !m[8] && (h1 > 12 || h2 > 12)) return false;
    var end = clockMinutes_(h2, m2, m[8], r.hint);
    var start;
    if (m[4]) start = clockMinutes_(h1, m1, m[4]);
    else if (h1 > 12) start = h1 * 60 + m1;
    else {
      start = (h1 % 12) * 60 + m1 + (end >= 12 * 60 && h1 !== 12 ? 12 * 60 : 0);
      if (start > end) start -= 12 * 60;
      if (start < 0) start += 12 * 60;
    }
    r.start = start; r.end = end;
  }) ||
  take(B + '(?:at |@ ?|by |around )?(\\d{1,2})(?::(\\d{2}))? ?(am|pm)' + E, function (m) {
    if (+m[1] > 12 || +(m[2] || 0) > 59) return false;
    r.start = clockMinutes_(+m[1], +(m[2] || 0), m[3]);
  }) ||
  take(B + '(?:at |@ ?|by |around )?(noon|midday|midnight)' + E, function (m) {
    r.start = m[1] === 'midnight' ? 0 : 12 * 60;
  }) ||
  take(B + '(?:at |@ ?|by |around )?(\\d{1,2}):(\\d{2})' + E, function (m) {
    if (+m[1] > 23 || +m[2] > 59) return false;
    r.start = +m[1] > 12 ? +m[1] * 60 + +m[2] : clockMinutes_(+m[1], +m[2], null, r.hint);
  }) ||
  take(B + '(?:at |@ ?|around )(\\d{1,2})(?: ?o\'?clock)?' + E, function (m) {
    if (+m[1] > 23) return false;
    r.start = +m[1] > 12 ? +m[1] * 60 : clockMinutes_(+m[1], 0, null, r.hint);
  }) ||
  take(B + '(\\d{1,2}) ?o\'?clock' + E, function (m) {
    if (+m[1] > 12) return false;
    r.start = clockMinutes_(+m[1], 0, null, r.hint);
  });

  // Dates.
  take(B + '(?:the )?day after tomorrow' + E, function () { r.date = addDaysYmd_(today, 2); }) ||
  take(B + '(tomorrow|tmrw|tmr)(?: (morning|afternoon|evening|night))?' + E, function (m) { r.date = addDaysYmd_(today, 1); }) ||
  take(B + 'today' + E, function () { r.date = today; }) ||
  take(B + 'in (a|an|one|two|three|four|five|six|seven|eight|nine|ten|\\d+) (days?|weeks?)' + E, function (m) {
    var n = NUM_WORDS_[m[1]] || +m[1];
    r.date = addDaysYmd_(today, /^w/.test(m[2]) ? n * 7 : n);
  }) ||
  take(B + 'next week' + E, function () { r.date = addDaysYmd_(today, 7); }) ||
  take(B + '(?:on )?(?:the )?(\\d{1,2})(?:st|nd|rd|th)? (?:of )?' + MONTH_RE_ + '(?:,? (\\d{4}))?' + E, function (m) {
    return setMonthDay_(r, today, monthNumber_(m[2]), +m[1], m[3]);
  }) ||
  take(B + '(?:on )?' + MONTH_RE_ + ' (?:the )?(\\d{1,2})(?:st|nd|rd|th)?(?:,? (\\d{4}))?' + E, function (m) {
    return setMonthDay_(r, today, monthNumber_(m[1]), +m[2], m[3]);
  }) ||
  take(B + '(?:on )?(\\d{1,2})/(\\d{1,2})(?:/(\\d{2,4}))?' + E, function (m) {
    var y = m[3] ? (m[3].length === 2 ? '20' + m[3] : m[3]) : null;
    return setMonthDay_(r, today, +m[1], +m[2], y);
  }) ||
  take(B + '(?:on )?the (\\d{1,2})(?:st|nd|rd|th)' + E, function (m) {
    var p = today.split('-'), day = +m[1];
    if (day < 1 || day > 31) return false;
    var month = +p[1], year = +p[0];
    if (day < +p[2]) { month++; if (month > 12) { month = 1; year++; } }
    return setMonthDay_(r, today, month, day, String(year));
  }) ||
  take(B + '(?:on )?(?:(next|this) )?' + DAY_RE_ + '(?: (?:morning|afternoon|evening|night))?' + E, function (m) {
    var target = { mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6, sun: 7 }[m[2].slice(0, 3)];
    var ahead = (target - wd + 7) % 7;
    if (ahead === 0 && m[1] === 'next') ahead = 7;
    r.date = addDaysYmd_(today, ahead);
  });

  // Title: what's left, without dangling little words.
  var title = '';
  for (var i = 0; i < s.length; i++) title += low.charAt(i) === '\u0000' ? ' ' : s.charAt(i);
  var edge = '(?:on|at|from|by|this|next|the|for|in|around|between|and|due|,|-|–)';
  var prev;
  do {
    prev = title;
    title = title.replace(/\s+/g, ' ').trim()
      .replace(new RegExp('^' + edge + '(?: |$)', 'i'), '')
      .replace(new RegExp('(?:^| )' + edge + '$', 'i'), '');
  } while (title !== prev);

  if (r.endDate && (r.start != null || r.duration)) delete r.endDate; // a time too: one event, on the first day
  r.title = title;
  r.hasDate = !!r.date;
  r.hasTime = r.start != null;
  r.nowMin = nowMin;
  r.today = today;
  return r;
}

/** 3 + "pm" -> 900. With no am/pm: 1-7 are afternoon, 8-11 morning (unless a hint like "tonight"). */
function clockMinutes_(h, m, ampm, hint) {
  if (ampm === 'am') return (h % 12) * 60 + m;
  if (ampm === 'pm') return (h % 12 + 12) * 60 + m;
  if (h > 12) return h * 60 + m;
  if (h === 12) return 12 * 60 + m;
  if (hint === 'pm' || (hint !== 'am' && h >= 1 && h <= 7)) return (h + 12) * 60 + m;
  return h * 60 + m;
}

function monthNumber_(word) {
  return ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(word.slice(0, 3)) + 1;
}

/** Sets r.date; a month/day already past this year means next year. */
function setMonthDay_(r, today, month, day, year) {
  if (!(month >= 1 && month <= 12 && day >= 1 && day <= 31)) return false;
  var y = year ? +year : +today.slice(0, 4);
  var ymd = y + '-' + ('0' + month).slice(-2) + '-' + ('0' + day).slice(-2);
  if (!year && ymd < today) ymd = (y + 1) + ymd.slice(4);
  r.date = ymd;
}

// ---------- repeating ----------

var WEEKDAY_NAMES_ = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
var FULL_DAYS_ = '(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)s';

function weekdayNumber_(word) { return { mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6, sun: 7 }[String(word).toLowerCase().slice(0, 3)]; }

/**
 * Finds a repeat in what was said and takes it out, so parseWhen_ reads the rest as usual.
 *   "Gym every Monday and Wednesday at 6pm"  "Standup weekdays at 9"  "Pay rent every month on the 1st"
 *   "Call mom every other Sunday"  "Meds every day at 8am for 2 weeks"  "Trash every Tuesday until March 1"
 * Returns null, or {text, rule: {freq, days, interval, until, forN}} (until: yyyy-MM-dd; forN: {n, unit}).
 */
function parseRepeat_(text, now) {
  var s = ' ' + String(text || '') + ' ', rule = null, m;
  var DAY1 = DAY_RE_.slice(0, -1) + ')';            // one day name, no trailing group
  var DAYS = DAY1 + 's?';
  var NUM = '(two|three|four|five|six|\\d+)';
  var AND = '(?:,? and |, | ?& | ?\\+ | or )';
  function num(w) { return NUM_WORDS_[String(w).toLowerCase()] || +w; }
  function cut(mm) { s = s.slice(0, mm.index) + ' ' + s.slice(mm.index + mm[0].length); }
  function days(str) {
    var out = [];
    (str.match(new RegExp(DAY1, 'gi')) || []).forEach(function (d) { var n = weekdayNumber_(d); if (out.indexOf(n) < 0) out.push(n); });
    return out.sort();
  }
  var tries = [
    // "every other Monday", "every Monday, Wednesday and Friday", "every 3 Tuesdays"
    [new RegExp('\\s(?:every|each) (other |second |' + NUM + ' )?(' + DAYS + '(?:' + AND + DAYS + ')*)(?=[\\s,])', 'i'), function (mm) {
      return { freq: 'weekly', days: days(mm[3]), interval: mm[1] ? (mm[2] ? num(mm[2]) : 2) : 1 };
    }],
    [/\s(?:every|each) (?:week ?day|weekday)s?(?=[\s,])|\s(?:on )?weekdays(?=[\s,])/i, function () { return { freq: 'weekly', days: [1, 2, 3, 4, 5], interval: 1 }; }],
    [/\s(?:every|each) weekends?(?=[\s,])|\s(?:on )?weekends(?=[\s,])/i, function () { return { freq: 'weekly', days: [6, 7], interval: 1 }; }],
    // "on Mondays and Thursdays", "Tuesdays at 7" (full names only: "tues" and "thurs" are one day)
    [new RegExp('\\s(?:on )?' + FULL_DAYS_ + '(?:' + AND + FULL_DAYS_ + ')*(?=[\\s,])', 'i'), function (mm) {
      return { freq: 'weekly', days: days(mm[0]), interval: 1 };
    }],
    [new RegExp('\\s(?:every|each) (other|second|' + NUM + ') (days?|weeks?|months?|years?)(?=[\\s,])', 'i'), function (mm) {
      var n = /^(other|second)$/i.test(mm[1]) ? 2 : num(mm[1]);
      return { freq: { d: 'daily', w: 'weekly', m: 'monthly', y: 'yearly' }[mm[3].charAt(0).toLowerCase()], interval: n };
    }],
    [/\s(?:every ?day|each day|every single day)(?=[\s,])/i, function () { return { freq: 'daily', interval: 1 }; }],
    [/\s(?:every|each) (morning|evening|night)(?=[\s,])/i, function (mm) { return { freq: 'daily', interval: 1, hint: /morning/i.test(mm[1]) ? 'am' : 'pm' }; }],
    [/\s(?:every|each) week(?=[\s,])/i, function () { return { freq: 'weekly', interval: 1 }; }],
    [/\s(?:every|each) month(?=[\s,])/i, function () { return { freq: 'monthly', interval: 1 }; }],
    [/\s(?:every|each) year(?=[\s,])/i, function () { return { freq: 'yearly', interval: 1 }; }],
    // "daily", "weekly"...: only after the name ("Call mom weekly"), so "Daily standup tomorrow" stays a name.
    [/(\S)\s(daily|nightly|weekly|monthly|yearly|annually)(?=\s*$|\s+(?:at|on|from|starting|until|till|for|@|\d))/i, function (mm) {
      var w = mm[2].toLowerCase();
      return { freq: w === 'nightly' ? 'daily' : w === 'annually' ? 'yearly' : w, interval: 1, hint: w === 'nightly' ? 'pm' : null, keep: mm[1] };
    }]
  ];
  for (var i = 0; i < tries.length && !rule; i++) {
    m = s.match(tries[i][0]);
    if (!m) continue;
    rule = tries[i][1](m);
    if (rule.days && !rule.days.length) { rule = null; continue; }
    cut(m);
    if (rule.keep) { s = s.slice(0, m.index) + rule.keep + s.slice(m.index); delete rule.keep; }
  }
  if (!rule) return null;

  // How long: "until March 1", "until the end of the month", "for 3 weeks", "10 times".
  if ((m = s.match(/\s(?:until|till|through|thru|ending) (?:the )?end of (?:the )?(month|year)(?=[\s,])/i))) {
    var p = ymd_(now).split('-');
    rule.until = /year/i.test(m[1]) ? p[0] + '-12-31'
      : addDaysYmd_((+p[1] === 12 ? (+p[0] + 1) + '-01' : p[0] + '-' + ('0' + (+p[1] + 1)).slice(-2)) + '-01', -1);
    cut(m);
  } else if ((m = s.match(new RegExp('\\s(?:until|till|through|thru|ending(?: on)?) ((?:the )?\\d{1,2}(?:st|nd|rd|th)? (?:of )?' + MONTH_RE_ +
      '|' + MONTH_RE_ + ' (?:the )?\\d{1,2}(?:st|nd|rd|th)?|\\d{1,2}/\\d{1,2}(?:/\\d{2,4})?|next week|' + DAY1 + ')(?:,? \\d{4})?(?=[\\s,])', 'i')))) {
    var u = parseWhen_(m[1], now);
    if (u.date) { rule.until = u.date; cut(m); }
  }
  if (!rule.until && (m = s.match(/\sfor (?:the next )?(a|an|one|two|three|four|five|six|seven|eight|nine|ten|\d+) (days?|weeks?|months?|times)(?=[\s,])/i))) {
    rule.forN = { n: num(m[1]), unit: m[2].toLowerCase().replace(/s$/, '') };
    cut(m);
  } else if (!rule.until && (m = s.match(/\s(two|three|four|five|six|seven|eight|nine|ten|\d+) times(?=[\s,])/i))) {
    rule.forN = { n: num(m[1]), unit: 'time' };
    cut(m);
  }
  s = s.replace(/\s(?:starting|beginning)(?: on| from)?(?=\s)/i, ' ');
  if (rule.hint) s += rule.hint === 'am' ? ' in the morning' : ' in the evening';
  delete rule.hint;
  return { text: s.replace(/\s+/g, ' ').trim(), rule: rule };
}

/** The first day of a repeat: the asked-for date (or today), moved on to a day the rule allows and not already past. */
function firstOccurrence_(rule, r) {
  var d = r.hasDate && r.date > r.today ? r.date : r.today;
  if (d === r.today && r.start != null && !r.allDay && r.start <= r.nowMin) d = addDaysYmd_(d, 1);
  if (rule.days) for (var i = 0; i < 7 && rule.days.indexOf(weekday_(makeDate_(d, 12 * 60))) < 0; i++) d = addDaysYmd_(d, 1);
  return d;
}

/** Fills rule.until or rule.times from "for 3 weeks" / "10 times", counting from the first day. */
function repeatEnd_(rule, first) {
  if (!rule.forN) return;
  var n = rule.forN.n, u = rule.forN.unit;
  if (u === 'time') rule.times = n;
  else if (u === 'day') rule.until = addDaysYmd_(first, n - 1);
  else if (u === 'week') rule.until = addDaysYmd_(first, n * 7 - 1);
  else if (u === 'month') {
    var p = first.split('-'), mm = +p[1] - 1 + n;
    rule.until = addDaysYmd_((+p[0] + Math.floor(mm / 12)) + '-' + ('0' + (mm % 12 + 1)).slice(-2) + '-' + p[2], -1);
  }
  delete rule.forN;
}

/** "every Monday and Wednesday", "every other week", "every weekday", "every month on the 1st until Mar 1". */
function repeatLabel_(rule, first) {
  var every = rule.interval === 2 ? 'every other ' : rule.interval > 2 ? 'every ' + rule.interval + ' ' : 'every ';
  var plural = rule.interval > 2 ? 's' : '';
  var unit = { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' }[rule.freq];
  var days = rule.days ? rule.days.join() : '', out;
  if (days === '1,2,3,4,5' && rule.interval === 1) out = 'every weekday';
  else if (days === '6,7' && rule.interval === 1) out = 'every weekend';
  else if (rule.days) {
    var names = rule.days.map(function (d) { return WEEKDAY_NAMES_[d] + plural; });
    out = every + (names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : names[0]);
  } else if (rule.freq === 'monthly' && first) out = every + unit + plural + ' on the ' + ordinal_(+first.slice(8));
  else out = every + unit + plural;
  if (rule.until) out += ' until ' + fmt_(makeDate_(rule.until, 12 * 60), 'MMM d');
  if (rule.times) out += ', ' + rule.times + ' times';
  return out;
}

function ordinal_(n) { var s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }
