#!/usr/bin/env python3
"""Parse free-text hours in data/listings.json into the approved structured form.

Usage:
  python3 scripts/parse_hours.py            # report only: prints every parse and every skip
  python3 scripts/parse_hours.py --apply    # writes hours_structured onto records that parse cleanly

Output shape (approved schema, kept in `hours_structured` until the site reads
`hours` as an object):
  {"weekly": {"mon": [["08:00", "17:00"]], ...}, "open_months": [5, 6, 7] | null,
   "source": "parsed", "parsed_from": "<the hours string>"}

Conservative by design. Anything with nth-weekday schedules, appointments,
"hours vary", one-off dates or a season without named months is skipped, so the
site never claims "Open now" from a guess. Existing hours_structured is never
overwritten. The hours string stays the display text. Python 3.9, stdlib only.
"""
import json
import re
import sys

DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']
DAY_RE = (r'(mon(?:day)?s?|tue(?:s(?:day)?)?s?|wed(?:nesday)?s?|thu(?:r(?:s(?:day)?)?)?s?|'
          r'fri(?:day)?s?|sat(?:urday)?s?|sun(?:day)?s?)(?:\.|\b)')
MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
MONTH_RE = (r'(january|february|march|april|may|june|july|august|september|october|november|december|'
            r'jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)\b')
REFUSE = re.compile(r'\b(first|second|third|fourth|last|1st|2nd|3rd|4th|appointment|arrangement|vary|varies|'
                    r'select|catch|reservation|order pickup|events?|by request|from mid|until sold out)\b')
TIME = r'(\d{1,2})(?::(\d{2}))?\s*(am|pm)?'


def norm(s):
    s = s.lower()
    s = s.replace('\u2013', '-').replace('\u2014', '-').replace('\u2019', "'")
    s = re.sub(r'\ba\.\s?m\.?', 'am', s)
    s = re.sub(r'\bp\.\s?m\.?', 'pm', s)
    s = re.sub(r'\bnoon\b', '12pm', s)
    s = re.sub(r'\bthru\b', 'through', s)
    s = re.sub(r'\bseven days(?: a week)?\b|\bevery day\b|\bdaily\b|\bopen daily\b', ' mon through sun ', s)
    s = re.sub(r'\bweekdays\b', ' mon through fri ', s)
    s = re.sub(r'\bweekends\b', ' sat and sun ', s)
    return s


def day_idx(tok):
    return DAYS.index(tok[:3])


def month_idx(tok):
    return MONTHS.index(tok[:3]) + 1


def hm(h, m, ap):
    h = int(h)
    m = int(m or 0)
    if ap == 'pm' and h != 12:
        h += 12
    if ap == 'am' and h == 12:
        h = 0
    return h, m


def parse_range(a, b):
    """a, b are (h, m, ap) tuples. Infer missing am/pm from the other side."""
    (h1, m1, p1), (h2, m2, p2) = a, b
    if not p1 and not p2:
        return None
    if not p1:
        # "1 to 6 pm" -> 1 pm; "11 to 2 pm" -> 11 am
        p1 = p2 if int(h1) < int(h2) or int(h2) == 12 else ('am' if p2 == 'pm' else 'pm')
        if int(h1) == 12:
            p1 = 'pm'
    if not p2:
        p2 = 'pm' if p1 == 'am' and int(h2) <= int(h1) else p1
    s = hm(h1, m1, p1)
    e = hm(h2, m2, p2)
    if e <= s:
        return None
    return '%02d:%02d' % s, '%02d:%02d' % e


TOKEN = re.compile(
    r'(?P<closed>\bclosed\b)|'
    r'(?P<drange>\b' + DAY_RE + r'\s*(?:-|through|to)\s*' + DAY_RE + r')|'
    r'(?P<day>\b' + DAY_RE + r')|'
    r'(?P<trange>\b' + TIME + r'\s*(?:-|to|until)\s*' + TIME + r')'
)


def tokens(s):
    out = []
    for m in TOKEN.finditer(s):
        if m.group('closed'):
            out.append(('closed', None))
        elif m.group('drange'):
            parts = re.match(r'\s*' + DAY_RE + r'\s*(?:-|through|to)\s*' + DAY_RE, m.group('drange'))
            a, b = day_idx(parts.group(1)), day_idx(parts.group(2))
            days = []
            i = a
            while True:
                days.append(i)
                if i == b:
                    break
                i = (i + 1) % 7
            out.append(('days', days))
        elif m.group('day'):
            out.append(('days', [day_idx(m.group('day'))]))
        elif m.group('trange'):
            g = re.match(r'\s*' + TIME + r'\s*(?:-|to|until)\s*' + TIME, m.group('trange'))
            r = parse_range((g.group(1), g.group(2), g.group(3)), (g.group(4), g.group(5), g.group(6)))
            if r is None:
                return None
            out.append(('time', r))
    return out


def merge_adjacent_days(toks):
    """'tue, thu, sat' arrive as three day tokens; join runs of day tokens."""
    out = []
    for t in toks:
        if t[0] == 'days' and out and out[-1][0] == 'days':
            out[-1] = ('days', out[-1][1] + t[1])
        else:
            out.append(t)
    return out


def weekly_from(s):
    toks = tokens(s)
    if not toks:
        return None
    toks = merge_adjacent_days(toks)
    weekly = {}
    closed = set()
    pend_days, pend_time = None, None
    used_closed = set()   # index of a 'closed' token already claimed by the day before it
    i = 0
    while i < len(toks):
        kind, val = toks[i]
        if kind == 'days':
            # "closed monday" or "monday: closed"
            if i > 0 and toks[i - 1][0] == 'closed' and (i - 1) not in used_closed and pend_days is None:
                closed.update(val)
                i += 1
                continue
            if i + 1 < len(toks) and toks[i + 1][0] == 'closed':
                closed.update(val)
                used_closed.add(i + 1)
                i += 2
                continue
            if pend_time:
                for d in val:
                    weekly.setdefault(DAYS[d], []).append(list(pend_time))
                pend_time = None
            else:
                pend_days = val
        elif kind == 'time':
            if pend_days is not None:
                for d in pend_days:
                    weekly.setdefault(DAYS[d], []).append(list(val))
                pend_days = None
            elif pend_time is None:
                pend_time = val
            else:
                return None
        i += 1
    if pend_time is not None and not weekly:
        return None
    for d in closed:
        weekly.pop(DAYS[d], None)
    return weekly or None


def months_from(s):
    if re.search(r'year[ -]round', s):
        return None, True
    m = re.search(r'(?:early |mid |late |mid-)?' + MONTH_RE + r'(?:\s+\d{1,2})?\s*(?:-|through|to|until)\s*'
                  r'(?:early |mid |late |mid-)?' + MONTH_RE, s)
    if m:
        a, b = month_idx(m.group(1)), month_idx(m.group(2))
        out, i = [], a
        while True:
            out.append(i)
            if i == b:
                break
            i = i % 12 + 1
        return out, True
    if re.search(r'\bseason', s) or re.search(MONTH_RE, s):
        return None, False   # seasonal, but the months are not stated: refuse
    return None, True


# Hand-checked corrections where the text carries more than the parser reads.
# A value of None means: do not structure this one.
OVERRIDES = {
    'lyrene-s-blueberry-farm': {'weekly': {d: [['07:00', '12:00']] for d in ('mon', 'tue', 'wed', 'thu', 'sat')},
                                'open_months': [5, 6, 7]},
    'market-in-the-park': {'weekly': {'sat': [['07:30', '12:00']]}, 'open_months': [5, 6, 7, 10, 11]},
    'ken-buck-farms': {'weekly': {d: [['08:00', '17:00']] for d in ('mon', 'tue', 'wed', 'thu', 'fri', 'sat')},
                       'open_months': None},
    'peebles-farm': None,   # posted hours cover May to July only; fall pecan hours unknown
    'sessions-farm-market': {'weekly': {d: [['07:30', '17:30']] for d in ('mon', 'tue', 'wed', 'thu', 'fri', 'sat')},
                             'open_months': None},
    'holland-farms': {'weekly': {d: [['09:00', '18:00']] for d in ('mon', 'tue', 'wed', 'thu', 'fri', 'sat')},
                      'open_months': None},
    'meadowlark-farms-of-fairhope': {'weekly': {'fri': [['07:00', '14:00']], 'sat': [['07:00', '14:00']],
                                                'sun': [['13:00', '17:00']]}, 'open_months': [5, 6, 7]},
}
OVERRIDES['lyrene-s-blueberry-farm']['weekly']['fri'] = [['07:00', '19:00']]


def parse(raw):
    if not raw or not isinstance(raw, str):
        return None, 'empty'
    s = norm(raw)
    if REFUSE.search(s):
        return None, 'refused: ' + REFUSE.search(s).group(0)
    if re.search(r'\b(19|20)\d\d\b', s) and not re.search(r'\b(19|20)\d\d (?:fall |spring )?season', s):
        return None, 'refused: dated schedule'
    months, ok = months_from(s)
    if not ok:
        return None, 'refused: seasonal without months'
    weekly = weekly_from(s)
    if not weekly:
        return None, 'no weekly pattern'
    return {'weekly': {d: weekly[d] for d in DAYS if d in weekly}, 'open_months': months,
            'source': 'parsed', 'parsed_from': raw}, 'ok'


def show(h):
    def t(x):
        hh, mm = int(x[:2]), x[3:]
        ap = 'am' if hh < 12 else 'pm'
        hh = hh % 12 or 12
        return '%d%s%s' % (hh, '' if mm == '00' else ':' + mm, ap)
    parts = []
    for d in DAYS:
        if d in h['weekly']:
            parts.append('%s %s' % (d, ','.join('%s-%s' % (t(a), t(b)) for a, b in h['weekly'][d])))
    om = h['open_months']
    return ' | '.join(parts) + ('  [months %s]' % om if om else '')


def main(argv):
    path = 'data/listings.json'
    data = json.load(open(path))
    apply = '--apply' in argv
    n_ok = n_skip = n_kept = 0
    for l in data:
        if l.get('hours_structured'):
            n_kept += 1
            continue
        if l['id'] in OVERRIDES:
            o = OVERRIDES[l['id']]
            h, why = (None, 'override: skip') if o is None else (
                {'weekly': {d: o['weekly'][d] for d in DAYS if d in o['weekly']}, 'open_months': o['open_months'],
                 'source': 'hand-checked', 'parsed_from': l.get('hours')}, 'ok')
        else:
            h, why = parse(l.get('hours'))
        if h:
            n_ok += 1
            print('OK   %-40s %s\n       <- %s' % (l['id'][:40], show(h), l['hours']))
            if apply:
                l['hours_structured'] = h
        else:
            n_skip += 1
            if l.get('hours'):
                print('SKIP %-40s %s\n       <- %s' % (l['id'][:40], why, l['hours']))
    print('\nparsed %d, skipped %d, already structured %d' % (n_ok, n_skip, n_kept))
    if apply:
        with open(path, 'w') as f:
            json.dump(data, f, indent=2, ensure_ascii=False)
            f.write('\n')
        print('wrote', path)


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
