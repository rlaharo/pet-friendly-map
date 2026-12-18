#!/usr/bin/env python3
"""전국 검색용 경량 색인 data/search.json 생성

전국 검색(지역 미선택)에서 17개 시도 파일(약 5.5MB)을 모두 받지 않도록,
이름·주소·동네만 담은 색인으로 먼저 '어느 시도에 있는지'를 찾고 그 시도 파일만 받는다.
행: [name, code, cat, sigungu, dong, addr]
"""
import json, os

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(os.path.dirname(HERE), 'data')
idx = json.load(open(os.path.join(DATA, 'index.json'), encoding='utf-8'))
codes = [r['code'] for r in idx['regions']]

PROV = ('특별시', '광역시', '특별자치시', '특별자치도', '도')


def addr_core(addr):
    """주소에서 시·도와 시·군·구 첫 토큰을 덜어낸 나머지 (도로명·번지 중심)"""
    toks = str(addr or '').split()
    if toks and (toks[0].endswith(PROV) or toks[0] in ('서울', '부산', '대구', '인천', '광주', '대전', '울산', '세종', '경기', '강원', '충북', '충남', '전북', '전남', '경북', '경남', '제주')):
        toks = toks[1:]
    return ' '.join(toks)


rows = []
for c in codes:
    for x in json.load(open(os.path.join(DATA, f'{c}.json'), encoding='utf-8')):
        rows.append([x[0], c, x[1], x[6] or '', x[17] or '', addr_core(x[5])])
    fp = os.path.join(DATA, 'food', f'{c}.json')
    if os.path.exists(fp):
        for x in json.load(open(fp, encoding='utf-8')):
            sg = ''
            toks = str(x[2]).split()
            if len(toks) > 1:
                sg = toks[1]
            rows.append([x[0], c, 'food', sg, x[5] or '', addr_core(x[2])])
    pp = os.path.join(DATA, 'park', f'{c}.json')
    if os.path.exists(pp):
        for x in json.load(open(pp, encoding='utf-8')):
            rows.append([x[0], c, 'park', x[5] or '', x[6] or '', addr_core(x[4])])

out = {'v': '20261218f', 'n': len(rows), 'rows': rows}
p = os.path.join(DATA, 'search.json')
with open(p, 'w', encoding='utf-8') as f:
    json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
print('rows', len(rows), 'bytes', os.path.getsize(p))
