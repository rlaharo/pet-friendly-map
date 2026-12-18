#!/usr/bin/env python3
"""식약처 동반식당 행에 문화시설(2022/2025) 상세 정보를 합쳐 넣는다.

중복 정리(cleanup_audit.py 3-3)에서 문화시설 행을 지우고 식약처 행만 남기면서
영업시간·주차·실내외·입장크기·추가요금·전화 정보가 사라지는 문제를 보완한다.
원본(문화시설) 데이터는 git의 정리 직전 커밋에서 읽는다.

식약처 행 확장: [name, kind, addr, lat, lng, dong, road, hours, parking, indoor, outdoor, maxSize, extraFee, tel]
"""
import json, math, os, re, subprocess, unicodedata, sys

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
DATA = os.path.join(REPO, 'data')
BASE = os.environ.get('BASE_COMMIT', '67b1111^')


def norm(s):
    s = unicodedata.normalize('NFKC', str(s or '')).lower()
    return re.sub(r'[\s()\[\]{}&·\-_.,/+\'"]', '', s)


def hav(a, b, c, d):
    R = 6371000.0
    p1, p2 = math.radians(a), math.radians(c)
    dp = math.radians(c - a)
    dl = math.radians(d - b)
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * R * math.asin(math.sqrt(h))


idx = json.load(open(os.path.join(DATA, 'index.json'), encoding='utf-8'))
codes = [r['code'] for r in idx['regions']]
merged = 0
for c in codes:
    fp = os.path.join(DATA, 'food', f'{c}.json')
    if not os.path.exists(fp):
        continue
    try:
        base = json.loads(subprocess.check_output(
            ['git', 'show', f'{BASE}:data/{c}.json'], cwd=REPO))
    except subprocess.CalledProcessError:
        continue
    rows = json.load(open(fp, encoding='utf-8'))
    changed = False
    for r in rows:
        if len(r) > 7:
            continue
        best = None
        bestd = 1e9
        nr = norm(r[0])
        for x in base:
            nx = norm(x[0])
            if not nx or not nr:
                continue
            if nx != nr and not ((nx in nr or nr in nx) and len(min(nx, nr, key=len)) >= 2):
                continue
            d = hav(x[3], x[4], r[3], r[4])
            if d < bestd:
                bestd, best = d, x
        limit = 50 if (best and norm(best[0]) == nr) else 30
        if best and bestd <= limit:
            r.extend([best[8] or '', best[10] or '', best[11] or '', best[12] or '',
                      best[13] or '', best[14] or '', best[7] or ''])
            merged += 1
            changed = True
        else:
            r.extend(['', '', '', '', '', '', ''])
    if changed:
        with open(fp, 'w', encoding='utf-8') as f:
            json.dump(rows, f, ensure_ascii=False, separators=(',', ':'))
print('merged rows', merged)
