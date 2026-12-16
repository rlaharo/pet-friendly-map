#!/usr/bin/env python3
"""
식약처 '반려동물 동반출입 음식점' 현황(xlsx) -> 시도별 JSON

입력: pet_restaurant_current_20261216.xlsx
  출처: 식품안전나라 / 식품의약품안전처 「반려동물 동반 가능 업소 현황」
        https://www.foodsafetykorea.go.kr/portal/petKorea.do  (실시간 조회·엑셀 다운로드)
        제도 시행 2026-03-01(식품위생법 시행규칙), 영업자 신고제
출력: dist/data/food/index.json, dist/data/food/<시도코드>.json

주의: 이 목록에는 좌표가 없다(업소명·업종·지역·주소만). 지도에 점으로 찍으려면
      주소 지오코딩이 필요하다(카카오 로컬 API 등 무료 키). 그 전까지는 목록으로 제공.
"""
import openpyxl, csv, json, os, collections, datetime, sys

SRC = "pet_restaurant_current_20261216.xlsx"
OUT = "dist/data/food"

SIDO = {'서울': '서울특별시', '부산': '부산광역시', '대구': '대구광역시', '인천': '인천광역시',
        '광주': '광주광역시', '대전': '대전광역시', '울산': '울산광역시', '세종': '세종특별자치시',
        '경기': '경기도', '강원': '강원도', '충북': '충청북도', '충남': '충청남도',
        '전북': '전라북도', '전남광주': '전라남도', '전남': '전라남도',
        '경북': '경상북도', '경남': '경상남도', '제주': '제주특별자치도'}
CODE = {'서울특별시': 'seoul', '부산광역시': 'busan', '대구광역시': 'daegu', '인천광역시': 'incheon',
        '광주광역시': 'gwangju', '대전광역시': 'daejeon', '울산광역시': 'ulsan', '세종특별자치시': 'sejong',
        '경기도': 'gyeonggi', '강원도': 'gangwon', '충청북도': 'chungbuk', '충청남도': 'chungnam',
        '전라북도': 'jeonbuk', '전라남도': 'jeonnam', '경상북도': 'gyeongbuk', '경상남도': 'gyeongnam',
        '제주특별자치도': 'jeju'}
LABEL = {'서울특별시': '서울', '부산광역시': '부산', '대구광역시': '대구', '인천광역시': '인천',
         '광주광역시': '광주', '대전광역시': '대전', '울산광역시': '울산', '세종특별자치시': '세종',
         '경기도': '경기', '강원도': '강원', '충청북도': '충북', '충청남도': '충남',
         '전라북도': '전북', '전라남도': '전남', '경상북도': '경북', '경상남도': '경남',
         '제주특별자치도': '제주'}
ORDER = ['서울특별시', '부산광역시', '대구광역시', '인천광역시', '광주광역시', '대전광역시',
         '울산광역시', '세종특별자치시', '경기도', '강원도', '충청북도', '충청남도',
         '전라북도', '전라남도', '경상북도', '경상남도', '제주특별자치도']


def main():
    wb = openpyxl.load_workbook(SRC, data_only=True)
    ws = wb[wb.sheetnames[0]]
    rows = [r for r in ws.iter_rows(min_row=2, values_only=True) if r[1]]
    by = collections.defaultdict(list)
    for r in rows:
        name, kind, sido_raw, addr = str(r[1]).strip(), str(r[2]).strip(), r[3], str(r[4]).strip()
        sido = SIDO.get(sido_raw, sido_raw)
        if sido not in CODE:
            print('skip', sido_raw, name); continue
        by[sido].append([name, kind, addr])

    os.makedirs(OUT, exist_ok=True)
    idx = {"updated": datetime.date.today().isoformat(),
           "source": "식품의약품안전처·식품안전나라 「반려동물 동반 가능 업소 현황」(식품위생법 시행규칙, 2026-03-01 시행)",
           "sourceUrl": "https://www.foodsafetykorea.go.kr/portal/petKorea.do",
           "license": "공공데이터(식약처 공개 자료) — 출처 표시",
           "note": "좌표 없음(업소명·업종·주소만). 지도 표시는 지오코딩 후 가능.",
           "schema": ["name", "kind", "addr"],
           "regions": []}
    total = 0
    for sido in ORDER:
        items = by.get(sido, [])
        if not items:
            continue
        items.sort(key=lambda x: (x[1], x[0]))
        code = CODE[sido]
        p = os.path.join(OUT, code + '.json')
        json.dump(items, open(p, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
        idx['regions'].append({"code": code, "name": LABEL[sido], "full": sido,
                               "count": len(items), "bytes": os.path.getsize(p)})
        total += len(items)
    idx['total'] = total
    json.dump(idx, open(os.path.join(OUT, 'index.json'), 'w', encoding='utf-8'),
              ensure_ascii=False, separators=(',', ':'))
    print(f"{len(rows)}행 -> {total}곳 / {len(idx['regions'])}개 시도 파일")
    for r in idx['regions']:
        print(f"  {r['name']:3s} {r['count']:5d}  {r['bytes']/1024:6.1f}KB")


if __name__ == '__main__':
    main()
