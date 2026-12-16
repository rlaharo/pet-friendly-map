#!/usr/bin/env python3
"""
'함께가개' 산책·공원 레이어 빌더
  - 전국도시공원정보표준데이터(15012890)에서 산책에 적합한 공원만 추려 시도별로 분리
  - 지자체 반려견 놀이터·출입허용 공원 자료(경기도·고양시·성남시·파주시·동대문구·한국도로공사)를 합침
  - 기존 문화시설 데이터(21,130곳)에 있던 공원·놀이터류(여행지 439곳)는 cat 'park'으로 재분류
  - 반려견 놀이터 데이터와 같은 곳은 기존 문화시설 항목을 빼고 수칙(limits)을 합침

입력(작업 폴더 work/pet-map-data/):
  park_std_raw_20260622.json
  regional/경기도_반려동물 출입허용 공원 현황_20221230.csv      (15111569, 경기데이터드림)
  regional/경기도 고양시_반려견 놀이터 현황_20260515.csv        (15084468)
  regional/경기도 성남시_반려견 놀이터 현황_20260304.csv        (15142285)
  regional/경기도 파주시_반려견놀이터_20260515.csv              (15143812)
  regional/서울특별시 동대문구_반려견 놀이터_20260827.csv       (15160268)
  regional/한국도로공사_휴게소 반려동물 편의시설(놀이터) 현황_20260731.csv (15064250)
  regional/rest_area_geocode.json — 휴게소·동대문 항목 좌표(OSM Nominatim 검색, 근사치)

출력:
  repo/data/park/index.json, repo/data/park/<시도코드>.json
  repo/data/index.json, repo/data/<시도코드>.json (공원류 재분류·중복 제거 반영)
"""
import csv, io, json, os, re, math, collections, datetime

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
ROOT = os.path.dirname(REPO)
DATA = os.path.join(REPO, 'data')
PARKOUT = os.path.join(DATA, 'park')

SIDO_CODE = {
    '서울특별시': 'seoul', '부산광역시': 'busan', '대구광역시': 'daegu', '인천광역시': 'incheon',
    '광주광역시': 'gwangju', '대전광역시': 'daejeon', '울산광역시': 'ulsan', '세종특별자치시': 'sejong',
    '경기도': 'gyeonggi', '강원특별자치도': 'gangwon', '강원도': 'gangwon',
    '충청북도': 'chungbuk', '충청남도': 'chungnam',
    '전북특별자치도': 'jeonbuk', '전라북도': 'jeonbuk',
    '전라남도': 'jeonnam', '전남광주통합특별시': 'jeonnam',
    '경상북도': 'gyeongbuk', '경상남도': 'gyeongnam', '제주특별자치도': 'jeju',
}
SIDO_ABBR = {'서울': 'seoul', '부산': 'busan', '대구': 'daegu', '인천': 'incheon', '광주': 'gwangju',
             '대전': 'daejeon', '울산': 'ulsan', '세종': 'sejong', '경기': 'gyeonggi', '강원': 'gangwon',
             '충북': 'chungbuk', '충남': 'chungnam', '전북': 'jeonbuk', '전남': 'jeonnam',
             '경북': 'gyeongbuk', '경남': 'gyeongnam', '제주': 'jeju'}
REGION_ORDER = ['seoul', 'busan', 'daegu', 'incheon', 'gwangju', 'daejeon', 'ulsan', 'sejong',
                'gyeonggi', 'gangwon', 'chungbuk', 'chungnam', 'jeonbuk', 'jeonnam',
                'gyeongbuk', 'gyeongnam', 'jeju']
REGION_LABEL = {'seoul': ('서울', '서울특별시'), 'busan': ('부산', '부산광역시'), 'daegu': ('대구', '대구광역시'),
                'incheon': ('인천', '인천광역시'), 'gwangju': ('광주', '광주광역시'), 'daejeon': ('대전', '대전광역시'),
                'ulsan': ('울산', '울산광역시'), 'sejong': ('세종', '세종특별자치시'), 'gyeonggi': ('경기', '경기도'),
                'gangwon': ('강원', '강원특별자치도'), 'chungbuk': ('충북', '충청북도'), 'chungnam': ('충남', '충청남도'),
                'jeonbuk': ('전북', '전북특별자치도'), 'jeonnam': ('전남', '전라남도'), 'gyeongbuk': ('경북', '경상북도'),
                'gyeongnam': ('경남', '경상남도'), 'jeju': ('제주', '제주특별자치도')}
GWANGJU_GU = ('동구', '서구', '남구', '북구', '광산구')

PARK_NAME_KW = ('공원', '놀이터', '산책', '숲', '호수', '한강', '하천')
INCLUDE_ALWAYS = {'근린공원', '수변공원', '체육공원', '문화공원', '역사공원', '문화공원수변공원'}
PET_NAME_KW = ('반려견', '반려동물', '애견', '산책')
LAKE_KW = ('호수', '한강', '하천', '숲', '생태')
GENERIC_TOKENS = {'반려견', '반려동물', '애견', '놀이터', '놀이공원', '놀이공간', '애견쉼터', '쉼터',
                  '공원', '동물', '동반', '시민쉼터', '내', '휴게소', '근린공원', '애견공원'}
PLAYGROUND_MARK = ('놀이터', '쉼터', '애견')

# park 레이어 행 스키마 (배열)
SCHEMA = ['name', 'kind', 'lat', 'lng', 'addr', 'sigungu', 'dong', 'area', 'fac',
          'tel', 'hours', 'fee', 'note', 'updated', 'src']


# ---------- 공통 도우미 ----------
def clean(s):
    return re.sub(r'\s+', ' ', str(s or '')).strip()


def norm(s):
    return re.sub(r'[\s()\[\]·\-]', '', str(s or ''))


def tokens(s):
    return [t for t in re.findall(r'[가-힣]{2,}', str(s or '')) if t not in GENERIC_TOKENS]


def sim_names(a, b):
    if a == b:
        return True
    if len(a) >= 4 and len(b) >= 4 and (a in b or b in a):
        return True
    return False


def haversine_m(lat1, lng1, lat2, lng2):
    dy = (lat1 - lat2) * 111320
    dx = (lng1 - lng2) * 111320 * math.cos(math.radians(lat1))
    return math.hypot(dx, dy)


SIDO_RX = r'(?:경개도|서울특별시|부산광역시|대구광역시|인천광역시|광주광역시|대전광역시|울산광역시|세종특별자치시|경기도|강원특별자치도|강원도|충청북도|충청남도|전북특별자치도|전라북도|전라남도|전남광주통합특별시|경상북도|경상남도|제주특별자치도|서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충북|충남|전북|전남|경북|경남|제주)'


def strip_admin(addr):
    a = clean(addr)
    m = re.match(r'^' + SIDO_RX + r'\s*', a)
    if m:
        a = a[m.end():]
    m = re.match(r'^([가-힣]+?(?:시|군))\s*([가-힣]+?구)?', a)
    if m:
        return a[m.end():].strip()
    m = re.match(r'^([가-힣]+?구)', a)
    if m:
        return a[m.end():].strip()
    return a


def sigungu_of(addr):
    a = clean(addr)
    m = re.match(r'^' + SIDO_RX + r'\s*(.*)$', a)
    rest = m.group(1) if m else a
    if re.match(r'^세종특별자치시', a):
        return ''
    if rest.startswith('연수구') or rest.startswith('미추홀구') or rest.startswith('영종구'):
        pass
    m = re.match(r'^([가-힣]+?(?:시|군))\s*([가-힣]+?구)?', rest)
    if m:
        if m.group(2):
            return f'{m.group(1)} {m.group(2)}'
        return m.group(1)
    m = re.match(r'^([가-힣]+?구)', rest)
    if m:
        return m.group(1)
    return ''


def dong_of(road, jibun):
    for src in (road, jibun):
        s = clean(src)
        if not s:
            continue
        m = re.search(r'\(([^()]*)\)', s)
        if m:
            first = m.group(1).strip().split()[0].split(',')[0] if m.group(1).strip() else ''
            if re.search(r'(동|리|가|읍|면)$', first) and len(first) <= 8:
                return first
        rest = strip_admin(s)
        m = re.match(r'^([가-힣0-9]{1,7}?(?:동|리|읍|면|가))(?=\s|$|\d)', rest)
        if m:
            return m.group(1)
        # '진관동13-2, 12-1' 처럼 동명에 바로 번지가 붙은 경우
        m = re.match(r'^([가-힣0-9]{1,7}?(?:동|리|읍|면|가))(?:\d|,)', rest)
        if m:
            return m.group(1)
    return ''


def region_of(addr):
    a = clean(addr)
    toks = a.split()
    if not toks:
        return None
    t0 = toks[0]
    if t0.startswith('인천광역시'):
        return 'incheon'
    if t0 == '경개도':
        return 'gyeonggi'
    if t0 == '전남광주통합특별시':
        sg = toks[1] if len(toks) > 1 else ''
        return 'gwangju' if sg in GWANGJU_GU else 'jeonnam'
    return SIDO_CODE.get(t0) or SIDO_ABBR.get(t0)


def yymm(datestr):
    m = re.match(r'^(\d{4})[-.]?(\d{2})', str(datestr or '').strip())
    if not m:
        return ''
    return m.group(1)[2:4] + m.group(2)


def fmt_area(v):
    s = clean(v).replace('㎡', '').replace('제곱미터', '').strip()
    if not s:
        return ''
    try:
        f = float(s.replace(',', ''))
    except ValueError:
        return clean(v)
    if f <= 0:
        return ''
    return f'{round(f):,}㎡'


def fac_summary(r):
    mv = r.get('MVM_FCLTY') or ''
    am = r.get('AMSMT_FCLTY') or ''
    cn = r.get('CNVNNC_FCLTY') or ''
    cl = r.get('CLTR_FCLTY') or ''
    et = r.get('ETC_FCLTY') or ''
    allt = '+'.join([mv, am, cn, cl, et])
    out = []
    if '산책로' in allt or '산책길' in allt or '둘레길' in allt:
        out.append('산책로')
    if mv.strip():
        out.append('운동시설')
    if am.strip():
        out.append('놀이시설')
    if '화장실' in cn or '화장실' in et:
        out.append('화장실')
    if '주차' in cn or '주차' in et:
        out.append('주차장')
    if '음수' in allt:
        out.append('음수대')
    if any(k in (cn + et) for k in ('파고라', '정자', '벤치', '쉼터', '퍼걸러')):
        out.append('쉼터')
    if '자전거' in (cn + et):
        out.append('자전거보관대')
    if any(k in cl for k in ('무대', '공연')):
        out.append('야외무대')
    if '광장' in et:
        out.append('광장')
    if '분수' in et or '수경' in et:
        out.append('분수')
    if any(k in allt for k in ('반려견', '애견', '반려동물')):
        out.append('반려견놀이터')
    return '·'.join(out[:5])


# ---------- 1) 표준 공원 데이터 ----------
def load_standard_parks():
    rows = json.load(open(os.path.join(ROOT, 'park_std_raw_20260622.json'), encoding='utf-8'))
    cand = []
    for r in rows:
        try:
            lat = float(r['LATITUDE']); lng = float(r['LONGITUDE'])
        except (ValueError, TypeError):
            continue
        if not (33.0 <= lat <= 38.7 and 124.4 <= lng <= 131.2):
            continue  # 한국 범위 밖(오타 1건 등)
        se = clean(r['PARK_SE']); nm = clean(r['PARK_NM'])
        try:
            area = float(str(r['PARK_AR'] or 0).replace(',', ''))
        except ValueError:
            area = 0
        keep = False
        if any(k in nm for k in PET_NAME_KW):
            keep = True
        elif se in INCLUDE_ALWAYS:
            keep = True
        elif se == '소공원':
            keep = area >= 1500 or any(k in nm for k in LAKE_KW)
        elif se == '기타':
            keep = area >= 1500 and any(k in nm for k in LAKE_KW)
        # 어린이공원·묘지공원·도시농업공원·가로공원 등은 제외
        if not keep:
            continue
        cand.append((r, se, nm, lat, lng))

    # 같은 공원이 여러 제공기관에서 중복 등록된 행 정리: 이름이 같거나 포함관계 + 60m 이내 → 최신 기준일 유지
    cand.sort(key=lambda x: clean(x[0].get('REFERENCE_DATE')), reverse=True)
    kept, grid = [], collections.defaultdict(list)
    for r, se, nm, lat, lng in cand:
        cx, cy = int(lat * 1000), int(lng * 1000)
        dup = False
        n = norm(nm)
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for o in grid.get((cx + dx, cy + dy), []):
                    dd = haversine_m(lat, lng, o[3], o[4])
                    if (dd <= 60 and sim_names(n, norm(o[2]))) or (dd <= 120 and n == norm(o[2])):
                        dup = True; break
                if dup: break
            if dup: break
        if not dup:
            kept.append((r, se, nm, lat, lng))
            grid[(cx, cy)].append((r, se, nm, lat, lng))

    out = []
    for r, se, nm, lat, lng in kept:
        road = clean(r.get('RDNMADR')); jib = clean(r.get('LNMADR'))
        addr = road or jib
        item = {
            'name': nm, 'kind': se, 'lat': round(lat, 5), 'lng': round(lng, 5),
            'addr': addr, 'sigungu': sigungu_of(addr), 'dong': dong_of(road, jib),
            'area': fmt_area(r.get('PARK_AR')), 'fac': fac_summary(r),
            'tel': clean(r.get('PHONE_NUMBER')),
            'hours': '', 'fee': '', 'note': '',
            'updated': yymm(r.get('REFERENCE_DATE')), 'src': 'park',
        }
        item['_region'] = region_of(addr)
        out.append(item)
    return len(rows), out


# ---------- 2) 반려견 놀이터·출입허용 공원 ----------
def rd_csv(path, enc):
    raw = open(path, 'rb').read().decode(enc)
    return list(csv.DictReader(io.StringIO(raw)))


def load_playgrounds():
    reg = os.path.join(ROOT, 'regional')
    items = []

    def add(name, lat, lng, addr, area, hours, fee, note, tel, updated, src, org=''):
        items.append(dict(name=clean(name), lat=round(float(lat), 5), lng=round(float(lng), 5),
                          addr=clean(addr), area=fmt_area(area) if re.match(r'^[\d,.]+$', str(area or '').strip()) else clean(area),
                          hours=clean(hours), fee=clean(fee), note=clean(note), tel=clean(tel),
                          updated=yymm(updated), src=src, org=clean(org)))

    # 경기도 반려동물 출입허용 공원 현황 (15111569) — 기준일자 컬럼 없음 → 포털 수정일 2025-08 기준
    for r in rd_csv(os.path.join(reg, '경기도_반려동물 출입허용 공원 현황_20221230.csv'), 'cp949'):
        add(r['공원명'], r['정제WGS84위도'], r['정제WGS84경도'], r['도로명주소'] or r['지번주소'],
            r['규모시설면적'], r['출입허용시간'],
            (r['비용'] + (' · ' + r['이용요금'] if clean(r['이용요금']) else '')),
            r['특이사항'], r['대표전화번호'], '2025-08-19', 'pet', r['운영기관명'])

    # 경기도 고양시 반려견 놀이터 현황 (15084468)
    for r in rd_csv(os.path.join(reg, '경기도 고양시_반려견 놀이터 현황_20260515.csv'), 'cp949'):
        addr = clean(r['도로명주소'] or r['지번주소'])
        if addr.startswith('경기도 덕양구'):
            addr = '경기도 고양시 ' + addr[len('경기도 '):]
        add(r['시설명'], r['위도'], r['경도'], addr, '', '', '', '',
            r['전화번호'], r['데이터기준일'], 'pet', r['관리기관'])

    # 경기도 성남시 반려견 놀이터 현황 (15142285)
    for r in rd_csv(os.path.join(reg, '경기도 성남시_반려견 놀이터 현황_20260304.csv'), 'utf-8-sig'):
        note = ' · '.join(x for x in [
            ('대상 ' + clean(r['대상'])) if clean(r['대상']) else '',
            ('위치 ' + clean(r['상세위치'])) if clean(r['상세위치']) else '',
            ('배변함 ' + clean(r['배변함 설치여부'])) if clean(r['배변함 설치여부']) else ''] if x)
        add(clean(r['설치장소']) + ' 반려견 놀이터', r['위도'], r['경도'], r['소재지주소'],
            r['총면적(제곱미터)'], '', '', note, r['연락처'], r['데이터 기준일자'], 'pet', r['담당부서'])

    # 경기도 파주시 반려견놀이터 (15143812)
    for r in rd_csv(os.path.join(reg, '경기도 파주시_반려견놀이터_20260515.csv'), 'utf-8-sig'):
        note = ' · '.join(x for x in [
            clean(r['출입제한기준']), clean(r['기타사항']),
            ('실내외 ' + clean(r['실내구분'])) if clean(r['실내구분']) else '',
            ('목줄 ' + ('의무' if clean(r['목줄착용의무여부']) == '여' else '자율')) if clean(r['목줄착용의무여부']) else ''] if x)
        add(r['시설명'], r['위도'], r['경도'], r['소재지도로명주소'] or r['소재지지번주소'],
            r['총면적'], r['운영시간'], r['이용요금'], note,
            r['관리부서전화번호'], r['데이터기준일자'], 'pet', r['관리기관명'])

    geo = json.load(open(os.path.join(reg, 'rest_area_geocode.json'), encoding='utf-8'))

    # 서울특별시 동대문구 반려견 놀이터 (15160268) — 원본에 좌표 없음(Nominatim 검색 좌표)
    for r in rd_csv(os.path.join(reg, '서울특별시 동대문구_반려견 놀이터_20260827.csv'), 'utf-8-sig'):
        nm = clean(r['공원명'])
        key = '@장안교' if '장안교' in nm else '@용두공원'
        g = geo.get(key)
        if not g:
            continue
        note = ' · '.join(x for x in [clean(r['주소']), ('주차 ' + clean(r['주차여부'])) if clean(r['주차여부']) else '',
                                      '좌표는 지도 검색 기반 위치'] if x)
        add(nm, g['lat'], g['lng'], '서울특별시 동대문구 ' + clean(r['주소']).split(' ')[0] + ' 일원',
            r['면적'], r['운영시간'], '', note, r['전화번호'], r['데이터제공일자'], 'pet', r['관리기관'])

    # 한국도로공사 휴게소 반려동물 편의시설(놀이터) 현황 (15064250) — 좌표 없음(Nominatim 검색)
    rows = rd_csv(os.path.join(reg, '한국도로공사_휴게소 반려동물 편의시설(놀이터) 현황_20260731.csv'), 'cp949')
    by = collections.OrderedDict()
    for r in rows:
        by.setdefault(clean(r['휴게소명']), []).append(r)
    for name, rs in by.items():
        g = geo.get(name)
        if not g:
            continue  # OSM에서 찾지 못한 4곳(덕평·단양팔경·마장·정읍)은 좌표 없이 넣지 않음
        m = re.match(r'^([^(]+)(?:\(([^)]+)\))?$', name)
        base = m.group(1).strip(); direction = m.group(2)
        nm = f'{base}휴게소 반려견 놀이터' + (f' ({direction}방향)' if direction else '')
        info = ' · '.join(f"{clean(x['위치'])} ({clean(x['운영시간'])}, {clean(x['휴장일'])})" for x in rs)
        addr = addr_from_display(g['display'], base)
        note = info + ' · 좌표는 지도 검색 기반 위치'
        add(nm, g['lat'], g['lng'], addr, '', rs[0]['운영시간'] if len(rs) == 1 else '', '', note,
            '', '2026-07-31', 'pet', '한국도로공사')
        items[-1]['_rest'] = name
    return items


def addr_from_display(display, name_hint):
    parts = [p.strip() for p in display.split(',')]
    name = parts[0]
    do = si = gu = dong = ''
    for p in parts[1:]:
        if p == '대한민국' or re.match(r'^\d+$', p) or '고속도로' in p or re.search(r'\d', p):
            continue
        if '기업도시' in p or '신도시' in p or '혁신도시' in p:
            continue
        if not do and re.search(r'(특별시|광역시|도)$', p) and len(p) <= 8:
            do = p
        elif not si and (re.search(r'(시|군)$', p) or p in ('울산광역시', '대전광역시')):
            if re.search(r'(광역시|특별시)$', p):
                if not do:
                    do = p
            else:
                si = p
        elif not gu and re.search(r'구$', p):
            gu = p
        elif not dong and re.search(r'(동|리|읍|면|가)$', p) and len(p) <= 8:
            dong = p
    bits = [do] if do else []
    if si and si != do:
        bits.append(si)
    if gu and gu not in (do, si):
        bits.append(gu)
    if dong:
        bits.append(dong)
    nice_name = name if name_hint in name else (name_hint + '휴게소')
    bits.append(nice_name)
    return ' '.join(b for b in bits if b)


def cluster_playgrounds(items):
    """같은 놀이터가 여러 지자체 자료에 중복된 경우 합치기 (우선순위: 경기 → 고양 → 성남 → 파주 → 동대문 → 휴게소)."""
    prio = {'pet': 0}
    clusters = []
    for it in items:
        placed = False
        for cl in clusters:
            rep = cl[0]
            d = haversine_m(it['lat'], it['lng'], rep['lat'], rep['lng'])
            ta_name = set(tokens(it['name']))
            tb = set(tokens(rep['name']))
            overlap = bool((ta_name | set(tokens(it['addr']))) & tb)
            same_core = bool(ta_name) and ta_name == tb
            if (d <= 60) or (d <= 150 and (sim_names(norm(it['name']), norm(rep['name'])) or overlap)) \
                    or (d <= 600 and same_core):
                cl.append(it); placed = True; break
        if not placed:
            clusters.append([it])
    merged = []
    for cl in clusters:
        rep = dict(cl[0])
        for other in cl[1:]:
            for k in ('addr', 'area', 'hours', 'fee', 'note', 'tel'):
                if not rep.get(k) and other.get(k):
                    rep[k] = other[k]
            if other.get('updated', '') > rep.get('updated', ''):
                rep['updated'] = other['updated']
        # 휴게소 양방향이 같은 좌표로 합쳐지면 이름에 (양방향) 표기
        dirs = set()
        for x in cl:
            mm = re.search(r'\(([^()]*방향)\)', x['name'])
            if mm:
                dirs.add(mm.group(1))
        if len(dirs) > 1 and '휴게소' in rep['name']:
            rep['name'] = re.sub(r'\s*\([^()]*방향\)', ' (양방향)', rep['name'])
        # 이름이 '반려견 놀이터' 뿐이면 지역명을 붙인다
        if rep['name'].startswith('반려견 놀이터'):
            sg = sigungu_of(rep['addr'])
            if sg:
                rep['name'] = sg + ' ' + rep['name']
        merged.append(rep)
    return merged


# ---------- 3) 문화시설 공원류 재분류 + 중복 정리 ----------
def culture_detail(name, old):
    if '놀이터' in name:
        return '반려견 놀이터'
    if '공원' in name:
        return '공원'
    if '산책' in name:
        return '산책로'
    if '숲' in name:
        return '숲'
    if '호수' in name:
        return '호수'
    if '한강' in name:
        return '한강'
    if '하천' in name:
        return '하천'
    return old


def main():
    n_raw, std = load_standard_parks()
    print(f'표준데이터 원본 {n_raw:,}행 → 산책 적합 {len(std):,}곳(중복 정리 후)')

    # --- 문화시설 데이터 읽기 & 공원류 재분류 ---
    culture = {}
    idx_path = os.path.join(DATA, 'index.json')
    idx = json.load(open(idx_path, encoding='utf-8'))
    reclass = 0
    for code in REGION_ORDER:
        p = os.path.join(DATA, code + '.json')
        rows = json.load(open(p, encoding='utf-8')) if os.path.exists(p) else []
        culture[code] = rows
        for r in rows:
            if r[1] == 'tour' and any(k in r[0] for k in PARK_NAME_KW):
                r[1] = 'park'
                r[2] = culture_detail(r[0], r[2])
                reclass += 1
    print(f'문화시설 여행지 → 산책·공원 재분류 {reclass}곳')

    # --- 반려견 놀이터 ---
    pg = cluster_playgrounds(load_playgrounds())
    print(f'반려견 놀이터·출입허용 공원 {len(pg)}곳(중복 합침 후)')

    # 문화시설 공원류 목록(좌표·이름)
    cult_parks = []
    for code, rows in culture.items():
        for r in rows:
            if r[1] == 'park':
                cult_parks.append(dict(code=code, row=r, name=r[0], n=norm(r[0]), lat=r[3], lng=r[4]))

    # 3-1) 놀이터 데이터와 같은 문화시설 '놀이터/쉼터/애견' 항목은 제거하고 수칙을 놀이터 note에 합침
    dropped_cult = 0
    for p in pg:
        hit = None
        for c in cult_parks:
            d = haversine_m(p['lat'], p['lng'], c['lat'], c['lng'])
            if d > 300:
                continue
            pg_type = any(k in c['name'] for k in PLAYGROUND_MARK)
            if not pg_type:
                continue
            same_sg = sigungu_of(p['addr']) and sigungu_of(p['addr']) == sigungu_of(c['row'][5])
            if d <= 120 or (d <= 300 and (same_sg or set(tokens(c['name'])) & set(tokens(p['name']) + tokens(p['addr'])))):
                if hit is None or d < hit[0]:
                    hit = (d, c)
        if hit:
            c = hit[1]
            limits = clean(c['row'][15])
            if limits and limits != '제한사항 없음':
                p['note'] = (p['note'] + ' · 동반 수칙: ' + limits).strip(' ·')
            c['row'][1] = '__drop__'
            dropped_cult += 1
    for code in culture:
        culture[code] = [r for r in culture[code] if r[1] != '__drop__']
    print(f'반려견 놀이터와 중복되는 문화시설 항목 {dropped_cult}곳 제거(수칙 합침)')

    # 문화시설 공원류 목록 갱신
    cult_parks = []
    for code, rows in culture.items():
        for r in rows:
            if r[1] == 'park':
                cult_parks.append(dict(code=code, row=r, name=r[0], n=norm(r[0]), lat=r[3], lng=r[4]))

    # 3-2) 표준 공원 중 문화시설 공원류와 같은 곳 제거
    grid = collections.defaultdict(list)
    for c in cult_parks:
        grid[(int(c['lat'] * 1000), int(c['lng'] * 1000))].append(c)

    def is_cult_dup(r):
        n = norm(r['name'])
        cx, cy = int(r['lat'] * 1000), int(r['lng'] * 1000)
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for c in grid.get((cx + dx, cy + dy), []):
                    d = haversine_m(r['lat'], r['lng'], c['lat'], c['lng'])
                    if d > 170:
                        continue
                    if any(k in c['name'] for k in ('놀이터', '쉼터')):
                        continue  # 공원 안의 놀이터는 별도 시설 → 둘 다 유지
                    if d <= 40 or sim_names(n, c['n']):
                        return True
        return False

    std_kept = [r for r in std if not is_cult_dup(r)]
    print(f'문화시설 공원과 중복되는 표준공원 {len(std) - len(std_kept)}곳 제외 → {len(std_kept):,}곳')

    # --- 3-3) 시군구 표기를 기존 데이터와 맞춘다 (예: '부천시 원미구' → '부천시') ---
    culture_sg = collections.defaultdict(set)
    for code, rows in culture.items():
        for r in rows:
            if r[6]:
                culture_sg[code].add(r[6])
    fixed = 0
    for it in std_kept + pg:
        code = it.get('_region') or region_of(it['addr'])
        sg = it.get('sigungu') or sigungu_of(it['addr'])
        if not sg or not code:
            it['sigungu'] = sg
            continue
        pool = culture_sg.get(code, set())
        if sg in pool:
            continue
        cand = [s for s in pool if sg.startswith(s + ' ') or sg.startswith(s)]
        if cand:
            best = max(cand, key=len)
            it['sigungu'] = best
            fixed += 1
        else:
            it['sigungu'] = sg
    print(f'시군구 표기 통일 {fixed}곳')

    # --- 4) park 레이어 행 합치기 ---
    park_items = std_kept + pg
    by_region = collections.defaultdict(list)
    for it in park_items:
        code = it.get('_region') or region_of(it['addr'])
        if not code:
            print('  ! 지역 판별 실패:', it['name'], it['addr'])
            continue
        kind = '반려견 놀이터' if it['src'] == 'pet' else it.get('kind', '')
        row = [it['name'], kind, it['lat'], it['lng'], it['addr'],
               it.get('sigungu') or sigungu_of(it['addr']),
               it.get('dong') or dong_of(it['addr'], ''),
               it['area'], it.get('fac', ''), it['tel'], it['hours'], it['fee'], it['note'], it['updated'], it['src']]
        by_region[code].append(row)

    os.makedirs(PARKOUT, exist_ok=True)
    # 이전 산출물 정리
    for f in os.listdir(PARKOUT):
        if f.endswith('.json'):
            os.remove(os.path.join(PARKOUT, f))

    idx_park = {
        'updated': datetime.date.today().isoformat(),
        'basis': '',
        'source': '국토교통부·지방자치단체 「전국도시공원정보표준데이터」(data.go.kr/15012890, 2026-06-22 수정) · '
                  '경기도 「반려동물 출입허용 공원 현황」(15111569) · 경기도 고양시·성남시·파주시·서울 동대문구 「반려견 놀이터」 · '
                  '한국도로공사 「휴게소 반려동물 편의시설(놀이터) 현황」(15064250)',
        'license': '이용허락범위 제한 없음 (공공데이터포털) — 출처 표시',
        'note': '전국도시공원정보표준데이터에서 근린·수변·체육·문화·역사공원과 1,500㎡ 이상 소공원 등 산책에 적합한 공원만 추림. '
                '어린이공원·작은 자투리 소공원·묘지공원 등 제외. 문화시설 데이터에 이미 있던 공원류는 문화시설 파일(data/<시도>.json, cat=park)에 그대로 두고 중복 제외. '
                '휴게소·동대문 항목 좌표는 지도 검색(OSM) 기반 근사치.',
        'schema': SCHEMA,
        'regions': [],
        'total': 0,
    }
    total = 0
    max_upd = ''
    for code in REGION_ORDER:
        rows = by_region.get(code, [])
        if not rows:
            continue
        rows.sort(key=lambda x: (-len(x[7]), x[0]))
        p = os.path.join(PARKOUT, code + '.json')
        json.dump(rows, open(p, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
        name, full = REGION_LABEL[code]
        idx_park['regions'].append({'code': code, 'name': name, 'full': full, 'count': len(rows),
                                    'bytes': os.path.getsize(p)})
        total += len(rows)
        for r in rows:
            if r[13] > max_upd:
                max_upd = r[13]
    idx_park['total'] = total
    idx_park['basis'] = f'20{max_upd[:2]}.{max_upd[2:]}' if len(max_upd) == 4 else ''
    json.dump(idx_park, open(os.path.join(PARKOUT, 'index.json'), 'w', encoding='utf-8'),
              ensure_ascii=False, separators=(',', ':'))
    print(f'park 레이어 {total:,}곳 / {len(idx_park["regions"])}개 시도 파일, 기준 {idx_park["basis"]}')

    # --- 5) 문화시설 데이터·index.json 갱신 ---
    # categories 에 park 추가
    cats = idx.get('categories', [])
    if not any(c.get('key') == 'park' for c in cats):
        pos = next((i for i, c in enumerate(cats) if c.get('key') == 'tour'), len(cats))
        cats.insert(pos, {'key': 'park', 'name': '산책·공원'})
    idx['categories'] = cats
    new_total = 0
    reg_map = {r['code']: r for r in idx['regions']}
    for code in REGION_ORDER:
        rows = culture.get(code, [])
        p = os.path.join(DATA, code + '.json')
        json.dump(rows, open(p, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
        new_total += len(rows)
        c = collections.Counter(r[1] for r in rows)
        if code in reg_map:
            reg_map[code]['count'] = len(rows)
            reg_map[code]['cats'] = {k: v for k, v in sorted(c.items())}
            reg_map[code]['bytes'] = os.path.getsize(p)
    idx['total'] = new_total
    json.dump(idx, open(idx_path, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print(f'문화시설 데이터 갱신: {new_total:,}곳 (park {sum(1 for rows in culture.values() for r in rows if r[1] == "park")}곳)')
    print('시도별 park 레이어:')
    for r in idx_park['regions']:
        print(f"  {r['name']:3s} {r['count']:5d}  {r['bytes']/1024:6.1f}KB")
    print('전체 지도 합계:', new_total, '+ 3,017(식약처) +', total, '(park) =', new_total + 3017 + total)


if __name__ == '__main__':
    main()
