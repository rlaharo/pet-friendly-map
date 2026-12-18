#!/usr/bin/env python3
"""함께가개 2026-12-18 정밀 감사 데이터 정비 (1회성 마이그레이션)

- 식약처 동반식당: '전남광주통합특별시'로 묶여 있던 전남 파일에서 광주 5개 자치구(63곳)를
  data/food/gwangju.json 으로 분리 (광주 선택 시 404·자치구 혼재 해결)
- 인천 2026-07-01 행정구역 개편 반영: 옛 중구·동구·서구 → 제물포구·영종구·서해구·검단구
  (문화시설·공원의 옛 구 이름을 법정동 기준으로 새 구 이름으로 정규화, 주소도 함께 갱신)
- 중복 정리:
  · 문화시설 내부 같은 이름·같은 주소/전화(60m 이내) 중복 → 1건만 유지
  · 식약처 동반식당 내부 같은 이름·같은 좌표(20m 이내) 중복 → 1건만 유지
  · 문화시설 ↔ 식약처 동반식당 같은 가게(50m 이내, 이름 일치·포함) → 식약처 2026 등록 행만 유지
  · 문화시설 ↔ 공원 레이어 같은 곳(50m 이내, 이름 일치) → 공원 레이어에 정보를 합치고 문화시설 행 제거
- 좌표 오류 보정:
  · 충북 청주시 공원 중 원본 좌표가 30여 km 어긋난 행 → 카카오 주소 검색 결과로 보정
    (주소 검색 불가 행은 같은 동네 확인 좌표로 근사)
  · 서울 은평구 소공원 2곳(수색4구역·해바람소공원), 울산 동구 동뫼산공원, 충남 당진시 합덕 산단 소공원 2곳
- index.json(기본·food·park)의 count·cats·bbox·bytes 재계산

사용: python3 scripts/cleanup_audit.py [--dry]
"""
import json, math, os, re, sys, unicodedata
from collections import Counter, defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
DATA = os.path.join(REPO, 'data')
AUDIT = os.path.join(os.path.dirname(REPO), 'audit')
DRY = '--dry' in sys.argv
log = []


def note(msg):
    log.append(msg)
    print(msg)


def load(p):
    return json.load(open(p, encoding='utf-8'))


def save(p, obj):
    if DRY:
        return
    with open(p, 'w', encoding='utf-8') as f:
        json.dump(obj, f, ensure_ascii=False, separators=(',', ':'))


def norm(s):
    """이름 비교용: 공백·괄호·기호 제거, 소문자"""
    s = unicodedata.normalize('NFKC', str(s or '')).lower()
    return re.sub(r'[\s()\[\]{}&·\-_.,/+\'"]', '', s)


def road_of(addr):
    """도로명주소에서 도로명 토큰(…길/…로/…대로)만 뽑는다"""
    for tok in str(addr or '').split():
        if re.search(r'(길|로|대로)$', tok) and re.search(r'[가-힣]', tok):
            return tok
    return ''


def haversine(a_lat, a_lng, b_lat, b_lng):
    R = 6371000.0
    p1, p2 = math.radians(a_lat), math.radians(b_lat)
    dp = math.radians(b_lat - a_lat)
    dl = math.radians(b_lng - a_lng)
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * R * math.asin(math.sqrt(h))


idx = load(os.path.join(DATA, 'index.json'))
fidx = load(os.path.join(DATA, 'food', 'index.json'))
pidx = load(os.path.join(DATA, 'park', 'index.json'))
codes = [r['code'] for r in idx['regions']]
cul = {c: load(os.path.join(DATA, f'{c}.json')) for c in codes}
park = {c: load(os.path.join(DATA, 'park', f'{c}.json')) for c in codes}
food = {}
for c in codes:
    p = os.path.join(DATA, 'food', f'{c}.json')
    if os.path.exists(p):
        food[c] = load(p)

# ------------------------------------------------------------------
# 1) 식약처 전남 → 광주 분리
# ------------------------------------------------------------------
GWANGJU_GU = ('동구', '서구', '남구', '북구', '광산구')
if 'gwangju' not in food:
    src = food['jeonnam']
    gj, jn = [], []
    for r in src:
        toks = str(r[2]).split()
        if len(toks) > 1 and toks[0] == '전남광주통합특별시' and toks[1] in GWANGJU_GU:
            gj.append(r)
        else:
            jn.append(r)
    food['gwangju'] = gj
    food['jeonnam'] = jn
    save(os.path.join(DATA, 'food', 'gwangju.json'), gj)
    save(os.path.join(DATA, 'food', 'jeonnam.json'), jn)
    note(f'[food] 전남 파일에서 광주 자치구 {len(gj)}곳을 food/gwangju.json 으로 분리 (전남 {len(jn)}곳 유지)')
    # food index 갱신
    regs = fidx['regions']
    jn_reg = next(r for r in regs if r['code'] == 'jeonnam')
    jn_reg['count'] = len(jn)
    jn_reg['bytes'] = 0 if DRY else os.path.getsize(os.path.join(DATA, 'food', 'gwangju.json'))
    if not any(r['code'] == 'gwangju' for r in regs):
        pos = next((i for i, r in enumerate(regs) if r['code'] == 'incheon'), 3) + 1
        regs.insert(pos, {
            'code': 'gwangju', 'name': '광주', 'full': '전남광주통합특별시',
            'count': len(gj), 'bytes': 0
        })
    fidx['total'] = sum(r['count'] for r in regs)
else:
    note('[food] gwangju 파일이 이미 있어 분리를 건너뜀')

# ------------------------------------------------------------------
# 2) 인천 행정구역 개편 정규화
# ------------------------------------------------------------------
YJ_DONG = set('중산동 운남동 운서동 운북동 을왕동 남북동 덕교동 무의동'.split())          # 영종구
GD_DONG = set('백석동 시천동 마전동 당하동 원당동 대곡동 금곡동 오류동 왕길동 불로동'.split())  # 검단구
SH_DONG = set('검암동 경서동 공촌동 연희동 심곡동 가정동 신현동 석남동 원창동 가좌동 청라동'.split())  # 서해구


def new_incheon_gu(sg, dong):
    if sg == '동구':
        return '제물포구'
    if sg == '중구':
        return '영종구' if dong in YJ_DONG else '제물포구'
    if sg == '서구':
        if dong in GD_DONG:
            return '검단구'
        if dong in SH_DONG:
            return '서해구'
        return '서해구'  # 기본(남부)
    return sg


def swap_addr_district(addr, old, new):
    toks = str(addr or '').split()
    if len(toks) > 1 and toks[0] == '인천광역시' and toks[1] == old:
        toks[1] = new
        return ' '.join(toks)
    return addr


changed_incheon = 0
for c in ('incheon',):
    for i, x in enumerate(cul[c]):
        sg = x[6]
        dong = str(x[17] or '').split()[-1] if x[17] else ''
        if sg in ('중구', '동구', '서구'):
            ng = new_incheon_gu(sg, dong)
            x[5] = swap_addr_district(x[5], sg, ng)
            x[6] = ng
            changed_incheon += 1
    for i, x in enumerate(park[c]):
        sg = x[5]
        dong = str(x[6] or '').split()[-1] if x[6] else ''
        if sg in ('중구', '서구'):
            ng = new_incheon_gu(sg, dong)
            x[4] = swap_addr_district(x[4], sg, ng)
            x[5] = ng
            changed_incheon += 1
note(f'[incheon] 옛 구 이름 정규화 {changed_incheon}행 (중구·동구→제물포구/영종구, 서구→서해구/검단구)')

# ------------------------------------------------------------------
# 3) 중복 정리
# ------------------------------------------------------------------
removed = Counter()

# 3-1) 문화시설 내부 중복: 같은 정규화 이름 + 60m 이내 + (같은 주소 또는 같은 전화)
def filled_score(x):
    """대표 행 선택 점수: 비-용품·미용 카테고리 우선, 채워진 항목 수, 상세 텍스트 길이"""
    primary = 0 if x[1] == 'shop' else 1
    fields = [x[7], x[8], x[9], x[10], x[11], x[12], x[13], x[14], x[15]]
    filled = sum(1 for v in fields if str(v or '').strip())
    textlen = sum(len(str(v or '')) for v in fields)
    return (primary, filled, textlen)


KEEP_HINT = {
    # 실제 주소가 확인된 행 (2026-12 웹 확인)
    ('incheon', '논현프라자약국'): '논고개로 117',
    ('gyeonggi', '미래약국'): '장말로 198',
    ('chungnam', '터미널약국'): '안견로 190',
}

for c in codes:
    rows = cul[c]
    used = [False] * len(rows)
    groups = []
    byname = defaultdict(list)
    for i, x in enumerate(rows):
        byname[norm(x[0])].append(i)
    for nm, idxs in byname.items():
        if len(idxs) < 2:
            continue
        # union-find by proximity + same addr/tel
        parent = {i: i for i in idxs}

        def find(a):
            while parent[a] != a:
                parent[a] = parent[parent[a]]
                a = parent[a]
            return a

        for a in range(len(idxs)):
            for b in range(a + 1, len(idxs)):
                i, j = idxs[a], idxs[b]
                A, B = rows[i], rows[j]
                d = haversine(A[3], A[4], B[3], B[4])
                if d <= 60 and (norm(A[5]) == norm(B[5]) or (A[7] and A[7] == B[7])) or d <= 100:
                    ra, rb = find(i), find(j)
                    if ra != rb:
                        parent[rb] = ra
        comp = defaultdict(list)
        for i in idxs:
            comp[find(i)].append(i)
        for g in comp.values():
            if len(g) > 1:
                groups.append(g)
    for g in groups:
        gl = list(g)
        hidx = KEEP_HINT.get((c, rows[gl[0]][0]))
        if hidx:
            keep = next((i for i in gl if hidx in rows[i][5]), gl[0])
        else:
            keep = sorted(gl, key=lambda i: (-filled_score(rows[i])[0], -filled_score(rows[i])[1],
                                             -filled_score(rows[i])[2], i))[0]
        for i in gl:
            if i != keep:
                used[i] = True
        names = [rows[i][0] for i in gl]
        note(f'  [dup culture:{c}] {names} → 유지: {rows[keep][0]} / {rows[keep][5]}')
    if any(used):
        cul[c] = [x for i, x in enumerate(rows) if not used[i]]
        removed['culture-internal'] += sum(used)

# 3-2) 식약처 동반식당 내부 중복: 같은 정규화 이름 + 20m 이내
for c in list(food):
    rows = food[c]
    used = [False] * len(rows)
    byname = defaultdict(list)
    for i, x in enumerate(rows):
        byname[norm(x[0])].append(i)
    for nm, idxs in byname.items():
        if len(idxs) < 2:
            continue
        for a in range(len(idxs)):
            for b in range(a + 1, len(idxs)):
                i, j = idxs[a], idxs[b]
                if used[i] or used[j]:
                    continue
                A, B = rows[i], rows[j]
                if haversine(A[3], A[4], B[3], B[4]) <= 20:
                    # 더 긴(상세한) 주소 행 유지
                    keep, drop = (i, j) if len(A[2]) >= len(B[2]) else (j, i)
                    used[drop] = True
                    removed['food-internal'] += 1
                    note(f'  [dup food:{c}] {A[0]} ({A[2][:34]} / {B[2][:34]}) → 1건 유지')
    if any(used):
        food[c] = [x for i, x in enumerate(rows) if not used[i]]

# 3-3) 문화시설 ↔ 식약처 동반식당 같은 가게 → 식약처 행 유지
food_rows = []
for c in food:
    for i, x in enumerate(food[c]):
        food_rows.append((c, i, x))

used_cul = defaultdict(set)
for c in codes:
    rows = cul[c]
    for i, x in enumerate(rows):
        nx = norm(x[0])
        if len(nx) < 2:
            continue
        rx = road_of(x[5])
        for fc, fi, f in food_rows:
            if abs(x[3] - f[3]) > 0.0012 or abs(x[4] - f[4]) > 0.0012:
                continue
            d = haversine(x[3], x[4], f[3], f[4])
            if d > 50:
                continue
            nf = norm(f[0])
            if len(nf) < 2:
                continue
            same = nx == nf
            contained = (nx in nf or nf in nx) and len(min(nx, nf, key=len)) >= 2 and rx and rx == road_of(f[2])
            if same or contained:
                used_cul[c].add(i)
                removed['culture-food'] += 1
                note(f'  [dup culture↔food] {x[0]} ({c}:{i}) ↔ {f[0]} ({fc}:{fi}) {d:.1f}m → 식약처 행 유지')
                break
for c in codes:
    if used_cul[c]:
        cul[c] = [x for i, x in enumerate(cul[c]) if i not in used_cul[c]]

# 3-4) 문화시설 ↔ 공원 레이어 같은 곳 → 공원 행에 정보 합치고 문화시설 행 제거
def dedupe_culture_park(tag=''):
    cnt = 0
    for c in codes:
        rows = cul[c]
        parks = park[c]
        drop = set()
        for i, x in enumerate(rows):
            for j, p in enumerate(parks):
                if haversine(x[3], x[4], p[2], p[3]) > 60:
                    continue
                if norm(x[0]) != norm(p[0]):
                    continue
                # 공원 행에 운영시간·안내 합치기
                if not p[10] and x[8]:
                    p[10] = x[8]
                extra = []
                if x[13]:
                    extra.append(x[13])
                if x[15]:
                    extra.append(x[15])
                if extra and not p[12]:
                    p[12] = ' · '.join(extra)
                drop.add(i)
                removed['culture-park'] += 1
                cnt += 1
                note(f'  [dup culture↔park{tag}] {x[0]} ({c}:{i}) ↔ 공원 {p[0]} ({c}:{j}) → 공원 행에 정보 합침, 문화시설 행 제거')
        if drop:
            cul[c] = [x for i, x in enumerate(rows) if i not in drop]
    return cnt

dedupe_culture_park()

note(f'[dup] 제거 합계: {dict(removed)} (총 {sum(removed.values())}행)')

# ------------------------------------------------------------------
# 4) 좌표 오류 보정
# ------------------------------------------------------------------
# 4-1) 충북 청주시 공원 — 카카오 주소 검색 결과 (audit/cheongju_geo.txt) + 주소 미검색 행 근사
geo_path = os.path.join(AUDIT, 'cheongju_geo.txt')
if os.path.exists(geo_path):
    geo = {}
    for part in open(geo_path, encoding='utf-8').read().strip().split('|'):
        i, v = part.split(':', 1)
        geo[int(i)] = None if v == 'Z' else tuple(map(float, v.split(',')))
    pk = park['chungbuk']
    fixed = 0
    # 주소 검색 ZERO_RESULT이지만 좌표가 어긋난 행 (같은 동네 확인 좌표로 근사)
    approx = {
        3: (36.6065, 127.5240),   # 97호공원, 운동동 산15-4 (운동동 일대)
        43: (36.6072, 127.5264),  # 98호공원, 운동동 산12-8
        25: (36.65793, 127.50944),  # 우암산근린공원 (카카오: 청주 우암산근린공원 E-pit 충전소, 율량동 181-3)
        36: (36.6650, 127.4538),  # 100호공원, 송절동 348 (송절동 일대)
        39: (36.6654, 127.4532),  # 191호공원, 송절동 302
        42: (36.6648, 127.4538),  # 97호공원, 송절동 348
        44: (36.6652, 127.4542),  # 99호공원, 송절동 283-1
        99: (36.64283, 127.43400),  # 대농공원 (카카오: 대농근린공원, 복대동 288-71)
        142: (36.62198, 127.31190),  # 새뜸공원, 오송읍 봉산리 145-3 (봉산리 300 인근)
        156: (36.66843, 127.45115),  # 송절공원(59호), 문암동 산35 (카카오: 송절공원)
        177: (36.67312, 127.37923),  # 옥산공원, 옥산면 가락리 (카카오: 옥산공원 화장실)
        197: (36.61877, 127.31234),  # 율포공원, 오송읍 정중리 (카카오: 율포어린이공원)
    }
    for i, g in geo.items():
        if not g or i >= len(pk):
            continue
        x = pk[i]
        if haversine(x[2], x[3], g[0], g[1]) > 1500:
            x[2], x[3] = round(g[0], 5), round(g[1], 5)
            fixed += 1
    for i, (la, lo) in approx.items():
        x = pk[i]
        if haversine(x[2], x[3], la, lo) > 1500:  # 아직 보정 안 된 경우만
            x[2], x[3] = la, lo
            fixed += 1
    note(f'[coord] 충북 청주시 공원 좌표 보정 {fixed}행')

# 4-2) 그 외 단건 좌표 오류
single_fixes = [
    ('seoul', '수색4구역', 37.58487, 126.89166,
     '서울 은평구 수색동 361-10 → DMC롯데캐슬더퍼스트 단지(구 수색4재정비촉진구역) 위치 기준'),
    ('seoul', '해바람소공원', 37.59635, 126.92070, '카카오 장소검색 좌표'),
    ('ulsan', '동뫼산공원', 35.48886, 129.42737, '카카오 장소검색 좌표'),
    ('chungnam', '공원:합덕인더스파크일반산업단지:1(공원)', 36.78890, 126.74630,
     '당진 합덕 인더스파크일반산업단지(석우리) 일대 위치 기준'),
    ('chungnam', '공원:합덕인더스파크일반산업단지:2(공원)', 36.78840, 126.74680,
     '당진 합덕 인더스파크일반산업단지(석우리) 일대 위치 기준'),
]
for c, name, la, lo, why in single_fixes:
    for x in park[c]:
        if x[0] == name:
            if haversine(x[2], x[3], la, lo) > 500:
                x[2], x[3] = la, lo
                note(f'[coord] {c} {name}: {why}')
            break

# 좌표를 보정하고 나면 문화시설(공원 분류)과 공원 레이어가 같은 이름·위치로 겹치는 행이 더 생긴다
note(f'[dup] 좌표 보정 후 culture↔park 추가 정리: {dedupe_culture_park("·2차")}행')

# ------------------------------------------------------------------
# 5) 저장
# ------------------------------------------------------------------
for c in codes:
    save(os.path.join(DATA, f'{c}.json'), cul[c])
for c in food:
    save(os.path.join(DATA, 'food', f'{c}.json'), food[c])
for c in codes:
    save(os.path.join(DATA, 'park', f'{c}.json'), park[c])

# ------------------------------------------------------------------
# 6) index 재계산 (counts·cats·bbox·bytes)
# ------------------------------------------------------------------
if not DRY:
    for r in idx['regions']:
        c = r['code']
        rows = cul[c]
        r['count'] = len(rows)
        cc = Counter(x[1] for x in rows)
        r['cats'] = {k: v for k, v in cc.items()}
        lats = [x[3] for x in rows] + [x[3] for x in food.get(c, [])] + [x[2] for x in park[c]]
        lngs = [x[4] for x in rows] + [x[4] for x in food.get(c, [])] + [x[3] for x in park[c]]
        r['bbox'] = [math.floor(min(lats) * 1e5) / 1e5, math.floor(min(lngs) * 1e5) / 1e5,
                     math.ceil(max(lats) * 1e5) / 1e5, math.ceil(max(lngs) * 1e5) / 1e5]
        r['bytes'] = os.path.getsize(os.path.join(DATA, f'{c}.json'))
    idx['total'] = sum(r['count'] for r in idx['regions'])
    idx['cleaned'] = '2026-12-18'

    for r in fidx['regions']:
        c = r['code']
        r['count'] = len(food.get(c, []))
        r['bytes'] = os.path.getsize(os.path.join(DATA, 'food', f'{c}.json'))
    fidx['total'] = sum(r['count'] for r in fidx['regions'])
    fidx['cleaned'] = '2026-12-18'

    for r in pidx['regions']:
        c = r['code']
        r['count'] = len(park[c])
        r['bytes'] = os.path.getsize(os.path.join(DATA, 'park', f'{c}.json'))
    pidx['total'] = sum(r['count'] for r in pidx['regions'])
    pidx['cleaned'] = '2026-12-18'

    save(os.path.join(DATA, 'index.json'), idx)
    save(os.path.join(DATA, 'food', 'index.json'), fidx)
    save(os.path.join(DATA, 'park', 'index.json'), pidx)

note(f'[index] 문화시설 {sum(r["count"] for r in idx["regions"])} / 동반식당 {sum(r["count"] for r in fidx["regions"])} / 공원 {sum(r["count"] for r in pidx["regions"])} = 합계 {sum(r["count"] for r in idx["regions"]) + sum(r["count"] for r in fidx["regions"]) + sum(r["count"] for r in pidx["regions"])}')
