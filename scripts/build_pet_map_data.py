#!/usr/bin/env python3
"""
전국 반려동물 동반 가능 문화시설 CSV -> GitHub Pages용 시도별 JSON 변환

입력: culture_pet_raw_20250324.csv
  출처: 한국문화정보원_전국 반려동물 동반 가능 문화시설 위치 데이터_20250324
        https://www.data.go.kr/data/15111389/fileData.do (이용허락범위 제한 없음)
출력: dist/data/index.json, dist/data/<시도코드>.json

정리 규칙
  - (시설명, 도로명주소|지번주소) 기준 중복 제거, 같은 시설이면 최종작성일이 최신인 행 유지
    (원본 70,650행 -> 실제 고유 시설 약 23.9천곳; 같은 약국이 최대 40번 반복됨)
  - '반려동물 동반 가능정보' == 'N' 은 지도에서 제외 (N은 반려동물 동반 불가라는 뜻)
  - 카테고리3을 6개 그룹으로 묶고, 세부 구분(d)은 원문 유지
  - 좌표는 소수 5자리(약 1m)로 반올림
"""
import csv, json, os, hashlib, collections, datetime

SRC = os.environ.get("SRC", "culture_pet_raw_20250324.csv")
OUT = os.environ.get("OUT", "dist/data")

SIDO_CODE = {
    "서울특별시": "seoul", "부산광역시": "busan", "대구광역시": "daegu",
    "인천광역시": "incheon", "광주광역시": "gwangju", "대전광역시": "daejeon",
    "울산광역시": "ulsan", "세종특별자치시": "sejong", "경기도": "gyeonggi",
    "강원도": "gangwon", "강원특별자치도": "gangwon",
    "충청북도": "chungbuk", "충청남도": "chungnam",
    "전라북도": "jeonbuk", "전북특별자치도": "jeonbuk",
    "전라남도": "jeonnam", "전남광주통합특별시": "jeonnam",
    "경상북도": "gyeongbuk", "경상남도": "gyeongnam",
    "제주특별자치도": "jeju",
}
SIDO_ORDER = ["서울특별시", "부산광역시", "대구광역시", "인천광역시", "광주광역시",
              "대전광역시", "울산광역시", "세종특별자치시", "경기도", "강원도",
              "충청북도", "충청남도", "전라북도", "전라남도", "경상북도",
              "경상남도", "제주특별자치도"]
SIDO_LABEL = {"서울특별시": "서울", "부산광역시": "부산", "대구광역시": "대구",
              "인천광역시": "인천", "광주광역시": "광주", "대전광역시": "대전",
              "울산광역시": "울산", "세종특별자치시": "세종", "경기도": "경기",
              "강원도": "강원", "충청북도": "충북", "충청남도": "충남",
              "전라북도": "전북", "전라남도": "전남", "경상북도": "경북",
              "경상남도": "경남", "제주특별자치도": "제주"}
SIDO_NORMAL = {"강원특별자치도": "강원도", "전북특별자치도": "전라북도",
               "전남광주통합특별시": "전라남도"}

# 원본 카테고리3 -> (그룹코드, 그룹이름)
CAT = {
    "동물병원": ("hp", "동물병원"),
    "동물약국": ("ph", "동물약국"),
    "카페": ("cafe", "카페·식당"),
    "식당": ("cafe", "카페·식당"),
    "펜션": ("stay", "숙박"),
    "호텔": ("stay", "숙박"),
    "여행지": ("tour", "여행지"),
    "박물관": ("culture", "문화시설"),
    "미술관": ("culture", "문화시설"),
    "문예회관": ("culture", "문화시설"),
    "반려동물용품": ("shop", "용품·미용"),
    "미용": ("shop", "용품·미용"),
    "위탁관리": ("shop", "용품·미용"),
}
CAT_ORDER = ["hp", "ph", "cafe", "stay", "tour", "culture", "shop"]
CAT_NAME = {v[0]: v[1] for v in CAT.values()}


def s(v, default=""):
    v = (v or "").strip()
    return "" if v in ("정보없음", "해당없음", "없음") else v


def main():
    rows = list(csv.DictReader(open(SRC, encoding="utf-8-sig", newline="")))
    # 1) 중복 제거: 최종작성일 최신 행 유지
    best = {}
    for r in rows:
        addr = s(r["도로명주소"]) or s(r["지번주소"])
        key = (s(r["시설명"]), addr)
        if key not in best or s(r["최종작성일"]) > s(best[key]["최종작성일"]):
            best[key] = r

    dropped_not_allowed = [r for r in best.values() if s(r["반려동물 동반 가능정보"]) == "N"]
    kept = [r for r in best.values() if s(r["반려동물 동반 가능정보"]) != "N"]

    by_sido = collections.defaultdict(list)
    skipped = collections.Counter()
    for r in kept:
        sido_raw = s(r["시도 명칭"])
        sido = SIDO_NORMAL.get(sido_raw, sido_raw)
        cat3 = s(r["카테고리3"])
        if sido not in SIDO_CODE or cat3 not in CAT:
            skipped[(sido_raw, cat3)] += 1
            continue
        g, gname = CAT[cat3]
        lat, lng = round(float(r["위도"]), 5), round(float(r["경도"]), 5)
        v = s(r["최종작성일"])
        # 배열 1행 = 시설 1곳. 필드 순서는 index.json의 schema 참고.
        item = [
            s(r["시설명"]),                      # 0 이름
            g,                                   # 1 그룹코드
            cat3,                                # 2 세부구분(원본 카테고리3)
            lat,                                 # 3 위도
            lng,                                 # 4 경도
            s(r["도로명주소"]) or s(r["지번주소"]),  # 5 주소
            s(r["시군구 명칭"]),                  # 6 시군구
            s(r["전화번호"]),                    # 7 전화
            s(r["운영시간"])[:60],               # 8 운영시간
            s(r["휴무일"])[:30],                 # 9 휴무일
            "Y" if s(r["주차 가능여부"]) == "Y" else "",   # 10 주차
            "Y" if s(r["장소(실내) 여부"]) == "Y" else "",  # 11 실내
            "Y" if s(r["장소(실외)여부"]) == "Y" else "",   # 12 실외
            "" if s(r["입장 가능 동물 크기"]) == "모두 가능" else s(r["입장 가능 동물 크기"])[:20],  # 13 크기제한
            s(r["애견 동반 추가 요금"])[:20],     # 14 추가요금
            s(r["반려동물 제한사항"])[:60],       # 15 제한사항
            (v[2:4] + v[5:7]) if len(v) >= 7 else "",  # 16 최종작성일 YYMM
            s(r["법정읍면동명칭"])[:20],           # 17 법정동(동네 검색용, 예: 중동)
        ]
        by_sido[sido].append(item)

    os.makedirs(OUT, exist_ok=True)
    index = {"updated": datetime.date.today().isoformat(),
             "source": "한국문화정보원_전국 반려동물 동반 가능 문화시설 위치 데이터_20250324 (data.go.kr/15111389)",
             "license": "이용허락범위 제한 없음 (공공데이터포털)",
             "schema": ["name", "cat", "detail", "lat", "lng", "addr", "sigungu", "tel",
                        "hours", "closed", "parking", "indoor", "outdoor", "maxSize",
                        "extraFee", "limits", "updated", "dong"],
             "categories": [{"key": k, "name": CAT_NAME[k]} for k in CAT_ORDER],
             "regions": []}
    total = 0
    for sido in SIDO_ORDER:
        items = by_sido.get(sido, [])
        if not items:
            continue
        items.sort(key=lambda x: (x[1], x[0]))
        code = SIDO_CODE[sido]
        path = os.path.join(OUT, code + ".json")
        json.dump(items, open(path, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
        cats = collections.Counter(x[1] for x in items)
        index["regions"].append({
            "code": code, "name": SIDO_LABEL[sido], "full": sido, "count": len(items),
            "cats": {k: cats.get(k, 0) for k in CAT_ORDER},
            "bbox": [min(x[3] for x in items), min(x[4] for x in items),
                     max(x[3] for x in items), max(x[4] for x in items)],
            "bytes": os.path.getsize(path),
        })
        total += len(items)
    index["total"] = total
    json.dump(index, open(os.path.join(OUT, "index.json"), "w", encoding="utf-8"),
              ensure_ascii=False, separators=(",", ":"))

    print(f"원본 {len(rows)}행 -> 고유 {len(best)}곳")
    print(f"반려동물 동반 불가(N) 제외 {len(dropped_not_allowed)}곳 -> 지도 대상 {len(kept)}곳 / 기록 {total}곳")
    if skipped:
        print("건너뜀(시도/카테고리 미매핑):", skipped.most_common(10))
    print(f"index.json + {len(index['regions'])}개 시도 파일, 합계 {total}곳")
    for r in index["regions"]:
        print(f"  {r['name']:3s} {r['count']:5d}곳 {r['bytes']/1024:7.1f}KB  {r['cats']}")
    print("dist 총 용량 %.1f KB" % (sum(r["bytes"] for r in index["regions"]) / 1024 + os.path.getsize(os.path.join(OUT, "index.json")) / 1024))


if __name__ == "__main__":
    main()
