#!/usr/bin/env python3
"""2026-12-18 좌표 정밀 보정 2차.

아침 감사(cleanup_audit.py)에서 근사치로 남았던 행을 다시 확인해,
근거가 확보된 행만 좌표를 바꾼다. 이미 맞는 행은 건드리지 않는다(거리 임계값).
이름이 같은 다른 행(예: 충주 교현동 근린공원/27, 호암동 근린공원/27)을 잘못 건드리지 않도록
이름 + 지번주소로 행을 찾는다.

검증 근거
- 충북 청주시 공원 12행: 카카오 장소검색(우암산근린공원·대농공원·송절공원·옥산공원·율포공원)과
  OSM/Nominatim 동 중심(운동동 36.6050,127.5234 / 송절동 36.6634,127.4546 /
  봉산리 36.6172,127.3178)으로 확인. 모두 해당 동 안(±1km)에 있어 유지.
- 충북 충주시 호암동·교현동 공원 5행: 원본 표준데이터 좌표가 실제 위치에서 약 55km 벗어나 있었다.
  카카오 주소검색으로 확인된 2행은 그 좌표로, 주소검색이 안 되는 번지 3행은 호암동 중심으로 옮긴다.
- 강원 강릉시 하슬라미술관: 주소(강동면 율곡로 1441) 카카오 주소검색 좌표로 보정(위도 약 77km 오차).

사용: python3 scripts/fix_coords.py [--dry]
"""
import json
import math
import os
import sys

DRY = '--dry' in sys.argv
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, 'data')


def load(path):
    with open(path, encoding='utf-8') as f:
        return json.load(f)


def save(path, obj):
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(obj, f, ensure_ascii=False, separators=(',', ':'))


def hav(a, b, c, d):
    R = 6371.0
    p = math.pi / 180
    dlat = (c - a) * p
    dlng = (d - b) * p
    x = math.sin(dlat / 2) ** 2 + math.cos(a * p) * math.cos(c * p) * math.sin(dlng / 2) ** 2
    return 2 * R * math.asin(math.sqrt(x))


# (레이어, 시도코드, 이름, 지번주소 조각, 새 위도, 새 경도, 근거)
FIXES = [
    ('park', 'chungbuk', '근린공원/7(만리공원)', '교현동 산16-1', 36.97329, 127.94281,
     '충주 교현동 산16-1 — 카카오 주소검색'),
    ('park', 'chungbuk', '기타 공원시설/1(수변공원)', '호암동 229', 36.93993, 127.96996,
     '충주 호암동 229 — 카카오 주소검색'),
    ('park', 'chungbuk', '근린공원/27', '호암동 681-8', 36.95160, 127.93200,
     '충주 호암동 681-8 — 번지 좌표 미확보, 호암동 중심(Nominatim 36.9516,127.9320)'),
    ('park', 'chungbuk', '근린공원/28', '호암동 699-8', 36.95190, 127.93240,
     '충주 호암동 699-8 — 번지 좌표 미확보, 호암동 중심 인근'),
    ('park', 'chungbuk', '근린공원/30', '호암동 523-1', 36.95230, 127.93170,
     '충주 호암동 523-1 — 번지 좌표 미확보, 호암동 중심 인근'),
    ('cul', 'gangwon', '하슬라미술관', '율곡로 1441', 37.70546, 129.00784,
     '강릉 강동면 율곡로 1441 — 카카오 주소검색'),
]

log = []
fixed = 0
for layer, code, name, addr_part, lat, lng, why in FIXES:
    path = os.path.join(DATA, f'{code}.json') if layer == 'cul' else os.path.join(DATA, layer, f'{code}.json')
    rows = load(path)
    ai = 5 if layer == 'cul' else 4
    pi = 3 if layer == 'cul' else 2
    target = None
    for r in rows:
        if r[0] == name and addr_part.replace(' ', '') in str(r[ai]).replace(' ', ''):
            target = r
            break
    if target is None:
        log.append(f'[miss] {layer}:{code} {name} / {addr_part} 행을 찾지 못함')
        continue
    old = (target[pi], target[pi + 1])
    d = hav(old[0], old[1], lat, lng)
    if d > 0.3:  # 이미 정확한 행은 두 번 실행해도 그대로
        target[pi], target[pi + 1] = round(lat, 5), round(lng, 5)
        fixed += 1
        log.append(f'[fix] {layer}:{code} {name} ({addr_part}) {old[0]},{old[1]} → {lat},{lng} ({d:.1f}km 이동) — {why}')
        if not DRY:
            save(path, rows)
    else:
        log.append(f'[skip] {layer}:{code} {name} ({addr_part}) 이미 정확({d * 1000:.0f}m)')

for line in log:
    print(line)
print(f'[done] 보정 {fixed}행' + (' (dry-run)' if DRY else ''))
