/* 함께가개 — 전국 반려견 동반·산책 지도 (카카오맵 SDK)
   데이터: data/index.json + data/<시도>.json (문화시설·공원 21,120)
           data/food/index.json + data/food/<시도>.json (식약처 동반출입 3,017, 좌표 포함)
           data/park/index.json + data/park/<시도>.json (산책·공원 6,242 — 지연 로딩)
   문화시설 행: [name, cat, detail, lat, lng, addr, sigungu, tel, hours, closed,
                 parking, indoor, outdoor, maxSize, extraFee, limits, updated, dong]
   식약처 행:   [name, kind, addr, lat, lng, dong, road]
   공원 행:     [name, kind, lat, lng, addr, sigungu, dong, area, fac, tel, hours, fee, note, updated, src] */
'use strict';

const CATS = {
  hp:      { name: '동물병원',   color: '#e5484d' },
  ph:      { name: '동물약국',   color: '#0d9488' },
  cafe:    { name: '카페·식당',  color: '#d97706' },
  food:    { name: '동반식당',   color: '#16a34a' },
  stay:    { name: '숙박',       color: '#7c3aed' },
  park:    { name: '산책·공원',  color: '#15803d' },
  tour:    { name: '여행지',     color: '#2563eb' },
  culture: { name: '문화시설',   color: '#db2777' },
  shop:    { name: '용품·미용',  color: '#6b7280' }
};
const CAT_ORDER = ['hp', 'ph', 'cafe', 'food', 'park', 'stay', 'tour', 'culture', 'shop'];

const F = { name: 0, cat: 1, detail: 2, lat: 3, lng: 4, addr: 5, sigungu: 6,
            tel: 7, hours: 8, closed: 9, parking: 10, indoor: 11, outdoor: 12,
            maxSize: 13, extraFee: 14, limits: 15, updated: 16, dong: 17 };
const DATA_VER = '20261218q';
const P = { name: 0, kind: 1, lat: 2, lng: 3, addr: 4, sigungu: 5, dong: 6,
            area: 7, fac: 8, tel: 9, hours: 10, fee: 11, note: 12, updated: 13, src: 14 };

const NOTICE = {
  culture: '방문 전 영업 및 동반 조건 확인',
  medical: '방문 전 진료시간 확인',
  park: '목줄·배변봉투 지참 및 공원별 출입 수칙 확인',
  food: '2026 식약처 동반출입 등록 업소',
  foodList: '2026년 3월 신고제 시행 뒤 식약처에 등록된 동반출입 업소예요. 신고하지 않은 업소도 동반 출입이 가능할 수 있어요.'
};

/* 쿠팡 파트너스 설정 — 외출 용품 전용 단축 링크가 생기면 outingUrl만 교체 */
const COUPANG_CONFIG = {
  partnerTag: 'AF5329276',
  outingUrl: 'https://link.coupang.com/a/jxg0OCRk7M'
};
const KOREA_BOUNDS = { minLat: 33.05, minLng: 124.5, maxLat: 38.65, maxLng: 131.1 };

const $ = id => document.getElementById(id);
const SORT_KEY = 'hk_sort_v1';
function loadSort () {
  try { return localStorage.getItem(SORT_KEY) === 'name' ? 'name' : 'dist'; } catch (e) { return 'dist'; }
}
const state = {
  index: null, foodIndex: null, parkIndex: null,
  itemCache: new Map(), allItems: null,
  region: '', sigungu: '', sgKey: null, cat: '', q: '',
  regionPicked: false, favOnly: false,
  searchIndex: null, searchPromise: null, itemPending: null,
  extraRegions: [],
  origin: null, fitPending: true,
  visible: [], selected: null, loading: 0,
  /* 1위 기능: 현 지도에서 재검색 · 거리순/이름순 정렬 */
  sortBy: loadSort(), mapFilter: null, mapCodes: null, lastItems: null
};

/* ---------- 즐겨찾기 (localStorage) ---------- */
const FAV_KEY = 'hk_fav_v1';
let favSet = loadFav();
function loadFav () {
  try {
    const a = JSON.parse(localStorage.getItem(FAV_KEY) || '[]');
    return new Set(Array.isArray(a) ? a : []);
  } catch (e) { return new Set(); }
}
function saveFav () {
  try { localStorage.setItem(FAV_KEY, JSON.stringify([...favSet])); } catch (e) {}
}
function favId (it) { return `${it.name}|${Number(it.lat).toFixed(5)}|${Number(it.lng).toFixed(5)}`; }
function isFav (it) { return favSet.has(favId(it)); }
function updateFavCount () {
  const el = $('favCount');
  if (el) el.textContent = favSet.size ? favSet.size.toLocaleString() : '';
}
function toggleFav (it) {
  const k = favId(it);
  if (favSet.has(k)) favSet.delete(k); else favSet.add(k);
  saveFav();
  document.querySelectorAll('[data-fav]').forEach(b => {
    if (b.dataset.fav !== k) return;
    const on = favSet.has(k);
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
    if (b.classList.contains('detail-fav')) b.textContent = on ? '★ 즐겨찾기' : '☆ 즐겨찾기';
    else b.textContent = on ? '★' : '☆';
  });
  updateFavCount();
  if (state.favOnly) refresh();
}
function favBtnCard (it) {
  const on = isFav(it);
  return `<button class="card-fav${on ? ' on' : ''}" type="button" data-fav="${esc(favId(it))}" aria-pressed="${on}" aria-label="즐겨찾기" title="즐겨찾기">${on ? '★' : '☆'}</button>`;
}
function favBtnDetail (it) {
  const on = isFav(it);
  return `<button class="fav-btn detail-fav${on ? ' on' : ''}" type="button" data-fav="${esc(favId(it))}" aria-pressed="${on}">${on ? '★ 즐겨찾기' : '☆ 즐겨찾기'}</button>`;
}

/* ---------- 도우미 ---------- */
function esc (v) {
  return String(v == null ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function basisText (updated) {
  const v = String(updated || '');
  if (!/^\d{4}$/.test(v)) return '';
  return `20${v.slice(0, 2)}.${v.slice(2)}`;
}
function haversine (lat1, lng1, lat2, lng2) {
  const R = 6371, toRad = d => d * Math.PI / 180;
  const dLat = toRad(lat2 - lat1), dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 +
            Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}
function distText (km) {
  if (km == null) return '';
  return km < 1 ? `${Math.round(km * 1000)}m` : `${km.toFixed(1)}km`;
}
function cleanTel (tel) {
  return String(tel || '').replace(/[^0-9+]/g, '');
}
const PROVINCE = /^(서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충북|충남|전북|전남|경북|경남|제주)$/;
function sigunguOf (addr) {
  const t = String(addr || '').trim().split(/\s+/);
  let i = 0;
  if (t[0] && /(특별시|광역시|특별자치시|특별자치도|도)$/.test(t[0])) i = 1;
  if (PROVINCE.test(t[0] || '')) i = 1;
  let tok = t[i] || '';
  if (PROVINCE.test(tok)) { i += 1; tok = t[i] || ''; }
  if (!/^[가-힣]+$/.test(tok) || !/(시|군|구)$/.test(tok)) return '';
  if (/(특별시|광역시|특별자치시|특별자치도)$/.test(tok)) return '';
  return tok;
}
/* 시·군·구 필터는 '시' 단위로 통일한다.
   원자료는 문화시설·공원이 '수원시 권선구'처럼 구를 붙이고 식약처 식당은 주소에서
   '수원시'만 뽑아내, 같은 동네가 필터에서 갈라지던 문제를 막는다. */
function sigCity (value) {
  const s = String(value || '').trim();
  if (!s) return '';
  const first = s.split(/\s+/)[0];
  return /(시|군|구)$/.test(first) ? first : s;
}
const isDesktop = () => window.matchMedia('(min-width: 861px)').matches;

/* ---------- 정규화 ---------- */
function cultureItem (r, code) {
  const o = {
    name: r[F.name], cat: r[F.cat], detail: r[F.detail] || '',
    lat: r[F.lat], lng: r[F.lng], addr: r[F.addr] || '',
    sigungu: sigCity(r[F.sigungu] || sigunguOf(r[F.addr])),
    dong: r[F.dong] || '', road: '', kind: '',
    tel: r[F.tel] || '', hours: r[F.hours] || '', closed: r[F.closed] || '',
    parking: r[F.parking] || '', indoor: r[F.indoor] || '', outdoor: r[F.outdoor] || '',
    maxSize: r[F.maxSize] || '', extraFee: r[F.extraFee] || '',
    limits: r[F.limits] || '', updated: r[F.updated] || '',
    src: 'culture', region: code
  };
  o._q = (o.name + o.addr + o.dong + ' ' + ((CATS[o.cat] || {}).name || '') + ' ' + o.detail).replace(/\s/g, '').toLowerCase();
  return o;
}
function parkItem (r, code) {
  const fac = r[P.fac] || '';
  const o = {
    name: r[P.name], cat: 'park', detail: r[P.kind] || '',
    lat: r[P.lat], lng: r[P.lng], addr: r[P.addr] || '',
    sigungu: sigCity(r[P.sigungu] || sigunguOf(r[P.addr])), dong: r[P.dong] || '', road: '', kind: r[P.kind] || '',
    tel: r[P.tel] || '', hours: r[P.hours] || '', closed: '',
    parking: fac.includes('주차') ? 'Y' : '', indoor: '', outdoor: 'Y',
    maxSize: '', extraFee: r[P.fee] || '', limits: r[P.note] || '',
    area: r[P.area] || '', fac, updated: r[P.updated] || '',
    src: r[P.src] || 'park', region: code
  };
  o._q = (o.name + o.addr + o.dong + ' 산책 공원 ' + o.detail + ' ' + fac).replace(/\s/g, '').toLowerCase();
  return o;
}
function foodItem (r, code) {
  const o = {
    name: r[0], kind: r[1] || '', addr: r[2] || '', lat: r[3], lng: r[4],
    dong: r[5] || '', road: r[6] || '', sigungu: sigunguOf(r[2]),
    cat: 'food', detail: r[1] || '', tel: r[13] || '', hours: r[7] || '', closed: '',
    parking: r[8] || '', indoor: r[9] || '', outdoor: r[10] || '',
    maxSize: r[11] || '', extraFee: r[12] || '', limits: '', updated: '',
    src: 'food', region: code
  };
  o._q = (o.name + o.addr + o.dong + ' 동반식당 음식점 식당 ' + (o.kind || '')).replace(/\s/g, '').toLowerCase();
  return o;
}
function itemIcon (item) {
  if (item.src === 'food') return '🍽️';
  return { hp: '🏥', ph: '💊', cafe: '☕', park: '🌳', stay: '🏡', tour: '🧭', culture: '🎨', shop: '🧴' }[item.cat] || '🐾';
}

/* ---------- 지도 ---------- */
let map = null, clusterer = null, markers = [];
function initMap () {
  const el = $('map');
  map = new kakao.maps.Map(el, {
    center: new kakao.maps.LatLng(37.5665, 126.978),
    level: 9
  });
  map.addControl(new kakao.maps.ZoomControl(), kakao.maps.ControlPosition.RIGHT);
  map.addControl(new kakao.maps.MapTypeControl(), kakao.maps.ControlPosition.TOPRIGHT);
  kakao.maps.event.addListener(map, 'idle', onMapIdle);
  kakao.maps.event.addListener(map, 'dragstart', () => { suppressIdleUntil = 0; });
  kakao.maps.event.addListener(map, 'zoomstart', () => { suppressIdleUntil = 0; });
  /* 첫 화면 맞춤(fitCurrent) 뒤에 뜨는 idle을 재검색 버튼으로 오해하지 않게 기준을 잡아 둔다 */
  suppressIdleUntil = Date.now() + 2000;
  baselineBoundsKey = boundsKeyOf(map.getBounds());

  const st = (size, bg, fs) => ({
    width: `${size}px`, height: `${size}px`, background: bg, color: '#fff',
    textAlign: 'center', lineHeight: `${size - 4}px`, borderRadius: '50%',
    fontWeight: '800', fontSize: fs, border: '2px solid rgba(255,255,255,.95)',
    boxShadow: '0 2px 8px rgba(15,23,42,.22)', letterSpacing: '-.02em'
  });
  clusterer = new kakao.maps.MarkerClusterer({
    map,
    averageCenter: true,
    minLevel: 6,
    gridSize: 70,
    disableClickZoom: false,
    calculator: [10, 100, 1000],
    styles: [st(34, 'rgba(34,197,94,.94)', '11px'), st(42, 'rgba(22,163,74,.95)', '12px'),
             st(52, 'rgba(21,128,61,.96)', '13px'), st(62, 'rgba(22,101,52,.96)', '14px')]
  });
}
const iconCache = new Map();
function markerImage (color) {
  if (!iconCache.has(color)) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16">` +
      `<circle cx="8" cy="8" r="6.3" fill="${color}" stroke="#ffffff" stroke-width="2"/></svg>`;
    iconCache.set(color, new kakao.maps.MarkerImage(
      'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg),
      new kakao.maps.Size(16, 16), { offset: new kakao.maps.Point(8, 8) }
    ));
  }
  return iconCache.get(color);
}
function drawMarkers (list) {
  if (!clusterer) return;
  clusterer.clear();
  const next = new Array(list.length);
  for (let i = 0; i < list.length; i++) {
    const it = list[i];
    const c = (CATS[it.cat] || {}).color || '#6b7280';
    const m = new kakao.maps.Marker({
      position: new kakao.maps.LatLng(it.lat, it.lng),
      image: markerImage(c),
      title: it.name,
      clickable: true
    });
    m._item = it;
    kakao.maps.event.addListener(m, 'click', () => select(it));
    next[i] = m;
  }
  markers = next;
  clusterer.addMarkers(markers);
}
function mapPadding () {
  if (!isDesktop()) return [30, 24, 90, 24];
  return [34, 420, 40, 380];
}
function trimmedBounds (list, trim) {
  const bs = new kakao.maps.LatLngBounds();
  if (list.length < 40) {
    list.forEach(it => bs.extend(new kakao.maps.LatLng(it.lat, it.lng)));
    return bs;
  }
  const lats = list.map(it => it.lat).sort((a, b) => a - b);
  const lngs = list.map(it => it.lng).sort((a, b) => a - b);
  const k = Math.floor(list.length * trim);
  bs.extend(new kakao.maps.LatLng(lats[k], lngs[k]));
  bs.extend(new kakao.maps.LatLng(lats[list.length - 1 - k], lngs[list.length - 1 - k]));
  return bs;
}
function fitCurrent () {
  if (!map) return;
  const pad = mapPadding();
  suppressIdleUntil = Date.now() + 1600;
  const nationwide = (state.q && !state.regionPicked) || state.favOnly;
  if ((state.sigungu || nationwide) && state.visible.length) {
    if (state.visible.length === 1) {
      map.setLevel(5);
      map.panTo(new kakao.maps.LatLng(state.visible[0].lat, state.visible[0].lng));
      return;
    }
    map.setBounds(trimmedBounds(state.visible, 0.002), pad[0], pad[1], pad[2], pad[3]);
    return;
  }
  if (!state.region && state.visible.length > 100) {
    /* 전국: 독도·울릉 같은 극단 좌표 0.2%를 빼고 맞춤(핀은 그대로 다 그림) */
    map.setBounds(trimmedBounds(state.visible, 0.002), pad[0], pad[1], pad[2], pad[3]);
    return;
  }
  let b = null;
  if (state.region) {
    const r = state.index.regions.find(x => x.code === state.region);
    if (r && r.bbox) {
      b = new kakao.maps.LatLngBounds(
        new kakao.maps.LatLng(r.bbox[0], r.bbox[1]),
        new kakao.maps.LatLng(r.bbox[2], r.bbox[3]));
    }
  }
  if (!b) {
    b = new kakao.maps.LatLngBounds(
      new kakao.maps.LatLng(KOREA_BOUNDS.minLat, KOREA_BOUNDS.minLng),
      new kakao.maps.LatLng(KOREA_BOUNDS.maxLat, KOREA_BOUNDS.maxLng));
  }
  map.setBounds(b, pad[0], pad[1], pad[2], pad[3]);
}

/* ---------- 현 지도에서 재검색 · 거리 기준 ---------- */
let suppressIdleUntil = 0;
let baselineBoundsKey = '';
function boundsKeyOf (b) {
  const sw = b.getSouthWest(), ne = b.getNorthEast();
  return [sw.getLat(), sw.getLng(), ne.getLat(), ne.getLng()].map(v => v.toFixed(4)).join(',');
}
function showRescan (on) {
  const btn = $('mapRescan');
  if (!btn) return;
  btn.hidden = !on;
  btn.classList.toggle('on', !!on);
}
function onMapIdle () {
  if (!map) return;
  const key = boundsKeyOf(map.getBounds());
  /* 프로그램이 옮긴 지도(내 위치·장소 선택·결과 맞춤) 뒤에는 버튼을 띄우지 않고 기준만 갱신 */
  if (Date.now() < suppressIdleUntil) { baselineBoundsKey = key; showRescan(false); return; }
  showRescan(key !== baselineBoundsKey);
}
/* 거리 기준: 내 위치가 있으면 내 위치, 없으면 지도 중심 */
function distOrigin () {
  if (state.origin) return state.origin;
  if (map) {
    const c = map.getCenter();
    return { lat: c.getLat(), lng: c.getLng(), fromMap: true };
  }
  return null;
}
function inBounds (it, b) {
  return it.lat >= b.minLat && it.lat <= b.maxLat && it.lng >= b.minLng && it.lng <= b.maxLng;
}
function clearMapFilter () {
  state.mapFilter = null;
  state.mapCodes = null;
  showRescan(false);
}
async function rescanCurrentView () {
  if (!map || !state.index) return;
  const b = map.getBounds();
  const box = {
    minLat: b.getSouthWest().getLat(), minLng: b.getSouthWest().getLng(),
    maxLat: b.getNorthEast().getLat(), maxLng: b.getNorthEast().getLng()
  };
  const codes = state.index.regions.filter(r =>
    r.bbox[0] <= box.maxLat && r.bbox[2] >= box.minLat &&
    r.bbox[1] <= box.maxLng && r.bbox[3] >= box.minLng).map(r => r.code);
  baselineBoundsKey = boundsKeyOf(b);
  showRescan(false);
  if (!codes.length || codes.length > 6) {
    /* 지도가 넓으면(시·도 7곳 이상) 시·도 파일을 통째로 받지 않고 좁히도록 안내 */
    clearMapFilter();
    state.fitPending = false;
    toast(codes.length ? '지도가 넓어요 — 조금 확대한 뒤 ↻를 눌러 주세요' : '지도 안에 지역이 없어요');
    refresh();
    return;
  }
  state.mapFilter = box;
  state.mapCodes = codes;
  state.fitPending = false;
  /* 지도 안 결과는 여러 시·도에 걸칠 수 있으니 시·도 드롭다운은 '전국'으로 보여 준다 */
  state.region = '';
  state.regionPicked = true;
  if ($('region')) $('region').value = '';
  state.sigungu = '';
  state.sgKey = null;
  if ($('sigungu')) $('sigungu').value = '';
  setFavOnly(false);
  closeDetail();
  $('shown').innerHTML = `<span class="loading"></span> 지도 안에서 찾는 중…`;
  refresh();
}
function setSortBy (mode) {
  state.sortBy = mode === 'name' ? 'name' : 'dist';
  try { localStorage.setItem(SORT_KEY, state.sortBy); } catch (e) {}
  updateSortUI();
  if (state.lastItems) render(state.lastItems); else refresh();
}
function updateSortUI () {
  document.querySelectorAll('.sortbtn').forEach(b => {
    const on = (b.dataset.sort || 'dist') === state.sortBy;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  });
  const hint = $('sortHint');
  if (hint) hint.textContent = state.origin ? '내 위치 기준' : '지도 중심 기준';
}

/* ---------- 데이터 ---------- */
async function loadIndex () {
  state.index = await fetch(`data/index.json?v=${DATA_VER}`).then(r => r.json());
  try { state.foodIndex = await fetch(`data/food/index.json?v=${DATA_VER}`).then(r => r.json()); }
  catch (e) { state.foodIndex = null; }
  try { state.parkIndex = await fetch(`data/park/index.json?v=${DATA_VER}`).then(r => r.json()); }
  catch (e) { state.parkIndex = null; }

  const foodBy = new Map();
  let foodTotal = 0;
  if (state.foodIndex) {
    state.foodIndex.regions.forEach(r => { foodBy.set(r.code, r.count); foodTotal += r.count; });
    if (!foodTotal && state.foodIndex.total) foodTotal = state.foodIndex.total;
  }
  const parkBy = new Map();
  let parkTotal = 0;
  if (state.parkIndex) {
    state.parkIndex.regions.forEach(r => { parkBy.set(r.code, r.count); parkTotal += r.count; });
    if (!parkTotal && state.parkIndex.total) parkTotal = state.parkIndex.total;
  }
  const total = state.index.total + foodTotal + parkTotal;
  $('totalCount').textContent = total.toLocaleString();

  const sel = $('region');
  const regs = state.index.regions.slice().map(r => ({
    ...r, total: r.count + (foodBy.get(r.code) || 0) + (parkBy.get(r.code) || 0)
  })).sort((a, b) => b.total - a.total);
  regs.forEach(r => {
    const o = document.createElement('option');
    o.value = r.code;
    o.textContent = `${r.name} (${r.total.toLocaleString()})`;
    sel.appendChild(o);
  });

  const box = $('cats');
  CAT_ORDER.forEach(key => {
    if (key !== 'food' && key !== 'park' && !state.index.regions.some(r => r.cats && r.cats[key])) return;
    if (key === 'food' && !state.foodIndex) return;
    if (key === 'park' && !state.parkIndex && !state.index.regions.some(r => r.cats && r.cats.park)) return;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip' + (key === 'food' ? ' food' : '') + (key === 'park' ? ' parkchip' : '');
    b.dataset.cat = key;
    b.innerHTML = `${itemIcon({ cat: key, src: key === 'food' ? 'food' : 'culture' })} ${esc(CATS[key].name)}`;
    box.appendChild(b);
  });
  const fav = document.createElement('button');
  fav.type = 'button';
  fav.id = 'favChip';
  fav.className = 'chip fav';
  fav.setAttribute('aria-pressed', 'false');
  fav.innerHTML = `⭐ 즐겨찾기 <span id="favCount"></span>`;
  box.appendChild(fav);
  updateFavCount();

  state.foodCodes = new Set(((state.foodIndex && state.foodIndex.regions) || []).map(r => r.code));
  state.parkCodes = new Set(((state.parkIndex && state.parkIndex.regions) || []).map(r => r.code));
}

async function fetchJson (url, tries) {
  let lastErr = null;
  for (let k = 0; k < (tries || 2); k++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return await res.json();
    } catch (e) {
      lastErr = e;
      await new Promise(r => setTimeout(r, 400 * (k + 1)));
    }
  }
  throw lastErr || new Error('fetch failed');
}

async function itemsForRegion (code) {
  if (state.itemCache.has(code)) return state.itemCache.get(code);
  /* 같은 지역을 동시에 두 번 받지 않게 진행 중인 요청을 재사용 */
  if (!state.itemPending) state.itemPending = new Map();
  if (state.itemPending.has(code)) return state.itemPending.get(code);
  const job = (async () => {
    const hasFood = !state.foodCodes || state.foodCodes.has(code);
    const hasPark = !state.parkCodes || state.parkCodes.has(code);
    /* 한 파일이라도 받지 못하면 캐시하지 않는다 — 일시 실패한 지역이 빈 결과로 굳어버리지 않게 */
    const [cul, food, park] = await Promise.all([
      fetchJson(`data/${code}.json?v=${DATA_VER}`),
      hasFood ? fetchJson(`data/food/${code}.json?v=${DATA_VER}`).catch(() => []) : Promise.resolve([]),
      hasPark ? fetchJson(`data/park/${code}.json?v=${DATA_VER}`).catch(() => []) : Promise.resolve([])
    ]);
    const items = cul.map(r => cultureItem(r, code))
      .concat(food.map(r => foodItem(r, code)))
      .concat(park.map(r => parkItem(r, code)));
    state.itemCache.set(code, items);
    state.itemPending.delete(code);
    return items;
  })();
  state.itemPending.set(code, job);
  job.catch(() => state.itemPending.delete(code));
  return job;
}

async function allItems (progress) {
  if (state.allItems) return state.allItems;
  const codes = state.index.regions.map(r => r.code);
  const out = [];
  let failed = 0;
  for (let i = 0; i < codes.length; i++) {
    if (progress) progress(i + 1, codes.length);
    try {
      out.push(...await itemsForRegion(codes[i]));
    } catch (e) { failed++; }
    await new Promise(r => setTimeout(r, 0));
  }
  /* 한 지역이라도 실패하면 완성본으로 캐시하지 않고, 다음 새로고침에서 다시 시도한다 */
  if (!failed && out.length) state.allItems = out;
  return out;
}

async function currentItems (isCurrent) {
  const live = typeof isCurrent === 'function' ? isCurrent : () => true;
  const allProgress = (i, n) => { if (live()) $('shown').innerHTML = `<span class="loading"></span> 전국 데이터 ${i}/${n}`; };
  /* 현 지도에서 재검색: 화면에 걸친 시·도의 자료만 읽어 온다 */
  if (state.mapCodes && state.mapCodes.length) {
    if (live()) $('shown').innerHTML = `<span class="loading"></span> 지도 안에서 찾는 중…`;
    return loadCodes(state.mapCodes).then(list => list);
  }
  /* 즐겨찾기 보기: 즐겨찾기한 이름이 있는 시도만 받아온다 */
  if (state.favOnly) {
    const favCodes = await codesForNames([...favSet].map(k => k.split('|')[0]));
    if (state.q && !state.regionPicked) {
      if (state.q.length < 2) return [];
      const qCodes = await codesForQuery(state.q);
      const codes = [...new Set([...favCodes, ...qCodes])];
      return codes.length ? loadCodes(codes) : [];
    }
    if (favCodes.length && favCodes.length < state.index.regions.length) return loadCodes(favCodes);
    return allItems(allProgress);
  }
  /* 검색어만 입력한 경우(지역 필터를 고르지 않음): 색인으로 해당 시도만 받아온다 */
  if (state.q && (!state.regionPicked || !state.region)) {
    /* 한 글자는 전국 어디에나 걸려 5MB를 받게 되므로 두 글자부터 찾는다 */
    if (state.q.length < 2) return [];
    if (live()) $('shown').innerHTML = `<span class="loading"></span> 전국에서 찾는 중…`;
    const codes = await codesForQuery(state.q);
    if (codes.length) return loadCodes(codes);
    return [];
  }
  if (state.region) {
    const extra = state.origin ? state.extraRegions.filter(c => c !== state.region) : [];
    if (!extra.length) return itemsForRegion(state.region);
    const codes = [state.region, ...extra];
    const lists = await Promise.all(codes.map(c => itemsForRegion(c)));
    const out = [].concat(...lists);
    if (!state.origin) return out;
    /* 경계 지역에서 바로 옆 시·도 장소까지 이어 보여주되, 지도가 무거워지지 않게 반경 제한 */
    return out.filter(it => haversine(state.origin.lat, state.origin.lng, it.lat, it.lng) <= MERGE_RADIUS_KM);
  }
  return allItems((i, n) => {
    $('shown').innerHTML = `<span class="loading"></span> 전국 데이터 ${i}/${n}`;
  });
}
function searchAllNationwide () {
  state.region = '';
  state.regionPicked = true;
  state.sigungu = '';
  state.sgKey = null;
  clearMapFilter();
  $('region').value = '';
  $('sigungu').value = '';
  state.fitPending = true;
  refresh();
}

/* ---------- 전국 검색 색인 (data/search.json — 이름·주소·동네만) ---------- */
function normQ (s) { return String(s || '').replace(/\s/g, '').toLowerCase(); }
async function getSearchIndex () {
  if (state.searchIndex) return state.searchIndex;
  if (!state.searchPromise) {
    state.searchPromise = fetchJson(`data/search.json?v=${DATA_VER}`)
      .then(j => {
        state.searchIndex = (j.rows || []).map(r => ({ n: normQ(r[0] + ' ' + r[3] + ' ' + r[4] + ' ' + r[5]), c: r[1] }));
        return state.searchIndex;
      })
      .catch(() => { state.searchPromise = null; return []; });
  }
  return state.searchPromise;
}
async function codesForQuery (q) {
  const ix = await getSearchIndex();
  const set = new Set();
  for (let i = 0; i < ix.length; i++) if (ix[i].n.includes(q)) set.add(ix[i].c);
  return [...set];
}
async function codesForNames (names) {
  const ix = await getSearchIndex();
  const want = new Set(names.map(normQ).filter(Boolean));
  if (!want.size) return [];
  const set = new Set();
  for (let i = 0; i < ix.length; i++) {
    for (const w of want) {
      if (ix[i].n.startsWith(w)) { set.add(ix[i].c); break; }
    }
  }
  return [...set];
}
async function loadCodes (codes) {
  const lists = await Promise.all(codes.map(c => itemsForRegion(c).catch(() => [])));
  return [].concat(...lists);
}

/* ---------- 내 위치 → 시·도 판별 ---------- */
const MERGE_RADIUS_KM = 40;
const PROVINCE_TO_CODE = {
  서울특별시: 'seoul', 서울: 'seoul',
  부산광역시: 'busan', 부산: 'busan',
  대구광역시: 'daegu', 대구: 'daegu',
  인천광역시: 'incheon', 인천: 'incheon',
  광주광역시: 'gwangju', 광주: 'gwangju',
  대전광역시: 'daejeon', 대전: 'daejeon',
  울산광역시: 'ulsan', 울산: 'ulsan',
  세종특별자치시: 'sejong', 세종: 'sejong',
  경기도: 'gyeonggi', 경기: 'gyeonggi',
  강원특별자치도: 'gangwon', 강원: 'gangwon', 강원도: 'gangwon',
  충청북도: 'chungbuk', 충북: 'chungbuk',
  충청남도: 'chungnam', 충남: 'chungnam',
  전북특별자치도: 'jeonbuk', 전북: 'jeonbuk', 전라북도: 'jeonbuk',
  전라남도: 'jeonnam', 전남: 'jeonnam',
  경상북도: 'gyeongbuk', 경북: 'gyeongbuk',
  경상남도: 'gyeongnam', 경남: 'gyeongnam',
  제주특별자치도: 'jeju', 제주: 'jeju'
};
/* 카카오 좌표→행정구역. 실패하면 null (지오코딩을 못 써도 아래 대체 로직으로 동작) */
function geocodeRegion (lat, lng) {
  return new Promise(resolve => {
    let done = false;
    const finish = v => { if (!done) { done = true; resolve(v); } };
    setTimeout(() => finish(null), 4000);
    try {
      if (!window.kakao || !kakao.maps || !kakao.maps.services || !kakao.maps.services.Geocoder) return finish(null);
      new kakao.maps.services.Geocoder().coord2RegionCode(lng, lat, (data, status) => {
        if (status !== 'OK' || !data || !data.length) return finish(null);
        /* 법정동(B) 우선, 없으면 행정동(H) */
        const row = data.find(r => r.region_type === 'B') || data[0];
        finish({
          province: String(row.region_1depth_name || '').trim(),
          district: String(row.region_2depth_name || '').trim()
        });
      });
    } catch (e) { finish(null); }
  });
}
function codeFromGeocode (geo) {
  if (!geo) return '';
  const p = geo.province.replace(/\s/g, '');
  if (PROVINCE_TO_CODE[p]) return PROVINCE_TO_CODE[p];
  /* 2026 행정통합: '전남광주통합특별시'는 구가 붙으면 광주, 시·군이면 전남 */
  if (/전남광주|광주전남/.test(p)) return /구$/.test(geo.district) ? 'gwangju' : 'jeonnam';
  const hit = Object.keys(PROVINCE_TO_CODE).find(k => p.startsWith(k));
  return hit ? PROVINCE_TO_CODE[hit] : '';
}
/* 지오코딩이 안 될 때: 후보 시·도의 실제 장소 중 가장 가까운 곳이 있는 지역을 고른다 */
async function nearestRegionByPlace (lat, lng, codes) {
  let best = null;
  for (const code of codes) {
    let items;
    try { items = await itemsForRegion(code); } catch (e) { continue; }
    for (const it of items) {
      const d = haversine(lat, lng, it.lat, it.lng);
      if (d < 1e-9) continue;
      if (!best || d < best.d) best = { code, d };
    }
  }
  return best ? best.code : '';
}

/* ---------- 시/군/구 ---------- */
function syncSigungu (items, scoped) {
  const key = `${state.region}|${scoped ? 1 : 0}`;
  if (state.sgKey === key) return;
  state.sgKey = key;
  const sel = $('sigungu');
  if (!sel) return;
  const counts = new Map();
  if (scoped && (state.region || state.mapCodes)) {
    items.forEach(it => { if (it.sigungu) counts.set(it.sigungu, (counts.get(it.sigungu) || 0) + 1); });
  }
  const names = [...counts.keys()].sort((a, b) => a.localeCompare(b, 'ko'));
  let total = 0;
  counts.forEach(v => { total += v; });

  sel.innerHTML = '';
  const all = document.createElement('option');
  all.value = '';
  all.textContent = names.length ? `전체 (${total.toLocaleString()})` : '전체';
  sel.appendChild(all);
  names.forEach(n => {
    const o = document.createElement('option');
    o.value = n;
    o.textContent = `${n} (${counts.get(n).toLocaleString()})`;
    sel.appendChild(o);
  });
  if (state.sigungu && !counts.has(state.sigungu)) state.sigungu = '';
  sel.value = state.sigungu;
  sel.disabled = names.length === 0;
  sel.title = sel.disabled
    ? (scoped ? (state.region ? '이 지역은 시/군/구 구분이 없어요' : '시도를 먼저 고르면 시/군/구를 고를 수 있어요') : '전국 검색·즐겨찾기 보기 중에는 시·군·구 필터를 쓸 수 없어요')
    : '';
}

/* ---------- 필터 ---------- */
function matches (it) {
  if (state.sigungu && it.sigungu !== state.sigungu) return false;
  if (state.cat && it.cat !== state.cat) return false;
  if (state.favOnly && !isFav(it)) return false;
  if (state.q && !it._q.includes(state.q)) return false;
  return true;
}
function resetFilters () {
  state.q = ''; $('q').value = ''; $('qClear').hidden = true;
  state.cat = '';
  [...$('cats').children].forEach(c => {
    if (c.id === 'favChip') return;
    c.classList.toggle('on', (c.dataset.cat || '') === '');
  });
  setFavOnly(false);
  clearMapFilter();
  state.sigungu = ''; $('sigungu').value = '';
  state.region = 'seoul'; state.regionPicked = false; $('region').value = 'seoul';
  state.origin = null; state.extraRegions = [];
  state.sgKey = null; state.fitPending = true;
  closeDetail();
  refresh();
}
function setFavOnly (on) {
  state.favOnly = !!on;
  const fc = $('favChip');
  if (fc) { fc.classList.toggle('on', state.favOnly); fc.setAttribute('aria-pressed', String(state.favOnly)); }
}
function updateResetBtn () {
  const btn = $('resetFilters');
  if (!btn) return;
  btn.hidden = !(state.q || state.cat || state.favOnly || state.sigungu || state.regionPicked || state.mapFilter);
}

/* ---------- 목록 ---------- */
function isMedical (it) {
  return it.cat === 'hp' || it.cat === 'ph' || it.cat === '동물병원' || it.cat === '동물약국';
}
function badgeHtml (it, small) {
  /* 목록 카드는 식약처 등록 초록 배지만 표시하고, 공공데이터 시설의 노란 배지는 붙이지 않는다 */
  if (it.src === 'food') return `<span class="badge ok"${small ? ' title="2026 식약처 동반출입 등록 업소"' : ''}>${NOTICE.food}</span>`;
  if (it.src === 'pet') return `<span class="badge park"${small ? ' title="지자체 공공데이터에 등록된 반려견 놀이터"' : ''}>🐕 반려견 놀이터</span>`;
  return '';
}
function tagsOf (it) {
  const t = [];
  if (it.cat === 'park') {
    if (it.area) t.push([`📐 ${it.area}`, 'size']);
    if (it.fac) t.push([it.fac.split('·').slice(0, 3).join('·'), '']);
    if (it.extraFee && it.extraFee !== '무료') t.push([`💰 ${it.extraFee}`, 'fee']);
    return t.map(([s, c]) => `<span class="${c}">${esc(s)}</span>`).join('');
  }
  if (it.parking) t.push(['🅿️ 주차', '']);
  if (it.indoor) t.push(['실내', '']);
  if (it.outdoor) t.push(['실외', '']);
  if (it.maxSize) t.push([`🐕 ${it.maxSize}`, 'size']);
  if (it.extraFee) t.push([`💰 ${it.extraFee}`, 'fee']);
  if (it.limits && it.limits.replace(/\s/g, '') !== '제한사항없음') t.push(['⚠️ 제한 있음', 'fee']);
  return t.map(([s, c]) => `<span class="${c}">${esc(s)}</span>`).join('');
}
function linksOf (it) {
  const naver = `https://map.naver.com/p/search/${encodeURIComponent(it.name + ' ' + (it.road || it.addr))}`;
  const kakaoTo = `https://map.kakao.com/link/to/${encodeURIComponent(it.name)},${it.lat},${it.lng}`;
  const tel = cleanTel(it.tel);
  return { naver, kakaoTo, tel };
}
function cardHtml (it, i) {
  const c = CATS[it.cat] || { name: it.cat };
  const dl = it._d != null ? `${distText(it._d)} · ` : '';
  const sub = it.src === 'food'
    ? `${dl}${esc(it.kind || '음식점')}${it.dong ? ' · ' + esc(it.dong) : ''}`
    : it.cat === 'park'
      ? `${dl}${it.dong ? esc(it.dong) + ' · ' : ''}${esc(it.detail || '공원')}`
      : `${dl}${esc(it.detail || c.name)}`;
  const meta = it.cat !== 'park' && (it.hours || it.closed)
    ? `<div class="card-meta"><span class="k">🕒</span> ${esc(it.hours || '')}${it.closed ? `${it.hours ? ' · ' : ''}휴무 ${esc(it.closed)}` : ''}</div>`
    : '';
  const tags = tagsOf(it);
  const l = linksOf(it);
  const acts = [
    l.tel ? `<a class="tel" href="tel:${esc(l.tel)}">☎️ 전화</a>` : '',
    `<a href="${l.naver}" target="_blank" rel="noopener">네이버</a>`,
    `<a href="${l.kakaoTo}" target="_blank" rel="noopener">길찾기</a>`
  ].join('');
  return `<li class="card${state.selected === it ? ' sel' : ''}" data-i="${i}">
    <div class="card-top">
      <span class="dot" style="background:${c.color}"></span>
      <span class="name">${esc(it.name)}</span>
      ${badgeHtml(it, true)}
      ${favBtnCard(it)}
    </div>
    <div class="card-sub">${sub}</div>
    ${meta}
    ${tags ? `<div class="card-tags">${tags}</div>` : ''}
    <div class="card-addr" title="${esc(it.addr)}">📍 ${esc(it.addr)}</div>
    <div class="card-acts">${acts}</div>
  </li>`;
}

function renderList (list) {
  const ul = $('list');
  const max = 200;
  if (!list.length) {
    const nationwide = (state.q && !state.regionPicked) || state.favOnly;
    const tooShort = nationwide && state.q && state.q.length < 2;
    const hint = tooShort
      ? '전국에서 찾을 때는 두 글자 이상 입력해 주세요. (예: 부천, 중동, 산책)'
      : state.mapFilter
        ? '지도 안에 조건에 맞는 곳이 없어요. 지도를 조금 넓혀 ↻를 다시 눌러 보세요.'
      : state.favOnly && !state.q && !state.cat
      ? '아직 즐겨찾기한 곳이 없어요. 목록이나 상세의 ☆ 단추를 누르면 여기에 모여요.'
      : nationwide
        ? '전국에서 찾아봤지만 결과가 없어요. 검색어 철자를 확인하거나 다른 검색어로 찾아보세요.'
        : '지역을 넓히거나 검색어를 지워 보세요.';
    ul.innerHTML = `<li class="empty"><b>조건에 맞는 곳이 없어요</b>
      <span class="empty-sub">${hint}</span>
      <span class="empty-acts">
        ${state.q && state.regionPicked && state.region ? '<button type="button" class="empty-btn" data-search-all>전국에서 찾기</button>' : ''}
        <button type="button" class="empty-btn primary" data-reset>검색·필터 초기화</button>
      </span></li>`;
    return;
  }
  ul.innerHTML = list.slice(0, max).map(cardHtml).join('') +
    (list.length > max ? `<li class="more">목록은 ${max}곳까지만 보여드려요. 지도를 확대하거나 검색으로 좁혀 보세요.</li>` : '');
}

function renderNote () {
  const medicalCat = state.cat === 'hp' || state.cat === 'ph';
  const allBtn = state.q && state.regionPicked && state.region
    ? ` · <button class="linkish" type="button" data-search-all>전국에서 찾기</button>` : '';
  $('listNote').innerHTML = (state.cat === 'food'
    ? `<span class="badge ok">${NOTICE.food}</span> ${NOTICE.foodList}`
    : state.cat === 'park'
      ? `📅 ${parkBasis()} 공공데이터 기준 · ${NOTICE.park}`
      : medicalCat
        ? `📅 공공데이터 기준 · ${NOTICE.medical}`
        : state.cat
          ? `📅 공공데이터 기준 · ${NOTICE.culture}`
          : `📅 공공데이터 기준 · ${NOTICE.culture} · <span class="badge ok">${NOTICE.food}</span> 표시`) + allBtn;
}
function parkBasis () {
  return (state.parkIndex && state.parkIndex.basis) || '공공데이터';
}

/* ---------- 방문자 제보·후기 (Supabase place_reviews) ---------- */
const REVIEW = {
  endpoint: 'https://zspkmyornxutbunnkxod.supabase.co',
  table: 'place_reviews',
  /* 프론트에만 두는 공개용 publishable 키 (service_role 키 없음) */
  key: 'sb_publishable_aBCs2UkitaIXSWQ1s0gpOw_ivc07LQT',
  max: 300,
  tags: ['야외동반', '실내동반', '목줄필수', '주차편함', '물그릇 제공', '한적해요'],
  cooldownMs: 20000
};
let revSeq = 0;
function placeKeyOf (it) {
  return `${it.region}|${Number(it.lat).toFixed(5)}|${Number(it.lng).toFixed(5)}`;
}
function reviewTime (iso) {
  const t = Date.parse(iso);
  if (!isFinite(t)) return '';
  const s = (Date.now() - t) / 1000;
  if (s < 60) return '방금';
  if (s < 3600) return `${Math.floor(s / 60)}분 전`;
  if (s < 86400) return `${Math.floor(s / 3600)}시간 전`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)}일 전`;
  const d = new Date(t);
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
}
function reviewTagsOf (row) {
  return String(row.visit_tag || '').split(',').map(s => s.trim()).filter(Boolean);
}
function reviewItemHtml (row) {
  const tags = reviewTagsOf(row);
  return `<li class="rev-item">
    <div class="rev-top"><b>${esc(row.nickname || '익명')}</b><span>${esc(reviewTime(row.created_at))}</span></div>
    ${tags.length ? `<div class="rev-tagrow">${tags.map(t => `<span class="rev-tag">${esc(t)}</span>`).join('')}</div>` : ''}
    <p class="rev-txt">${esc(row.comment)}</p>
  </li>`;
}
function reviewSectionHtml (it) {
  const picks = REVIEW.tags.map(t =>
    `<button class="rev-tag-pick" type="button" data-tag="${esc(t)}" aria-pressed="false">${esc(t)}</button>`).join('');
  return `<section class="rev" aria-label="방문자 제보·후기">
    <div class="rev-head">
      <b>🐾 방문자 제보·후기</b>
      <span class="rev-count">불러오는 중…</span>
    </div>
    <div class="rev-sum" hidden></div>
    <ul class="rev-list"></ul>
    <form class="rev-form" novalidate>
      <div class="rev-form-title">다녀오셨다면 한 줄 제보 남겨 주세요</div>
      <div class="rev-tagpick" role="group" aria-label="방문 태그 (최대 3개)">${picks}</div>
      <input class="rev-nick" type="text" maxlength="20" autocomplete="off" placeholder="닉네임 (선택)" aria-label="닉네임 (선택)">
      <textarea class="rev-ta" rows="3" maxlength="300" placeholder="예) 야외석이 넓고 물그릇을 따로 챙겨 주셨어요. 중형견도 편해요." aria-label="제보 내용"></textarea>
      <div class="rev-foot">
        <span class="rev-cnt">0 / 300</span>
        <button class="rev-send" type="submit">제보 남기기</button>
      </div>
      <p class="rev-err" role="alert" hidden></p>
      <p class="rev-note">누구나 볼 수 있고, 작성한 제보는 스스로 지울 수 없어요. 개인정보·연락처는 적지 마세요.</p>
    </form>
  </section>`;
}
function initReviews (it) {
  const sec = $('detailBody').querySelector('.rev');
  if (!sec) return;
  const seq = ++revSeq;
  const key = placeKeyOf(it);
  const listEl = sec.querySelector('.rev-list');
  const countEl = sec.querySelector('.rev-count');
  const sumEl = sec.querySelector('.rev-sum');
  const form = sec.querySelector('.rev-form');
  const ta = sec.querySelector('.rev-ta');
  const nick = sec.querySelector('.rev-nick');
  const cnt = sec.querySelector('.rev-cnt');
  const errEl = sec.querySelector('.rev-err');
  const sendBtn = sec.querySelector('.rev-send');
  const picked = new Set();
  const url = `${REVIEW.endpoint}/rest/v1/${REVIEW.table}?place_key=eq.${encodeURIComponent(key)}` +
    '&select=id,nickname,visit_tag,comment,created_at&order=created_at.desc&limit=30';

  sec.querySelectorAll('.rev-tag-pick').forEach(b => {
    b.addEventListener('click', () => {
      const t = b.dataset.tag;
      if (picked.has(t)) {
        picked.delete(t); b.classList.remove('on'); b.setAttribute('aria-pressed', 'false');
      } else if (picked.size >= 3) {
        toast('태그는 3개까지 고를 수 있어요');
      } else {
        picked.add(t); b.classList.add('on'); b.setAttribute('aria-pressed', 'true');
      }
    });
  });
  ta.addEventListener('input', () => {
    cnt.textContent = `${ta.value.length} / ${REVIEW.max}`;
    cnt.classList.toggle('over', ta.value.length > REVIEW.max);
    errEl.hidden = true;
  });
  form.addEventListener('submit', e => { e.preventDefault(); send(); });

  function paint (rows) {
    if (seq !== revSeq) return;
    countEl.textContent = rows.length ? `${rows.length}개` : '아직 없어요';
    if (!rows.length) {
      listEl.innerHTML = `<li class="rev-empty">아직 제보가 없어요. 다녀오셨다면 첫 제보를 남겨 주세요 🐾</li>`;
      sumEl.hidden = true;
      return;
    }
    listEl.innerHTML = rows.map(reviewItemHtml).join('');
    const c = new Map();
    rows.forEach(r => reviewTagsOf(r).forEach(t => c.set(t, (c.get(t) || 0) + 1)));
    const top = [...c.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
    if (top.length) {
      sumEl.hidden = false;
      sumEl.innerHTML = top.map(([t, n]) => `<span class="rev-tag">${esc(t)} ${n}</span>`).join('');
    } else {
      sumEl.hidden = true;
    }
  }
  function load () {
    return fetch(url, { headers: { apikey: REVIEW.key, Authorization: 'Bearer ' + REVIEW.key } })
      .then(res => res.ok ? res.json() : Promise.reject(new Error('HTTP ' + res.status)))
      .then(rows => paint(Array.isArray(rows) ? rows : []))
      .catch(() => {
        if (seq !== revSeq) return;
        countEl.textContent = '';
        listEl.innerHTML = `<li class="rev-empty">제보를 불러오지 못했어요. 잠시 뒤 다시 열어 주세요.</li>`;
      });
  }
  async function send () {
    const text = ta.value.trim();
    if (!text) { errEl.textContent = '남기실 내용을 적어 주세요.'; errEl.hidden = false; ta.focus(); return; }
    if (text.length > REVIEW.max) {
      errEl.textContent = `제보는 ${REVIEW.max}자까지 남길 수 있어요. 지금은 ${text.length}자예요.`;
      errEl.hidden = false; ta.focus(); return;
    }
    try {
      const last = Number(localStorage.getItem('hk_rev_last') || 0);
      if (Date.now() - last < REVIEW.cooldownMs) {
        errEl.textContent = '잠시 뒤 다시 남겨 주세요.'; errEl.hidden = false; return;
      }
    } catch (e) {}
    sendBtn.disabled = true;
    sendBtn.textContent = '남기는 중…';
    errEl.hidden = true;
    try {
      const res = await fetch(`${REVIEW.endpoint}/rest/v1/${REVIEW.table}`, {
        method: 'POST',
        headers: {
          apikey: REVIEW.key,
          Authorization: 'Bearer ' + REVIEW.key,
          'Content-Type': 'application/json',
          Prefer: 'return=representation'
        },
        body: JSON.stringify({
          place_key: key,
          nickname: nick.value.trim().slice(0, 20) || null,
          visit_tag: picked.size ? [...picked].join(',') : null,
          comment: text
        })
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      ta.value = '';
      cnt.textContent = `0 / ${REVIEW.max}`;
      cnt.classList.remove('over');
      picked.clear();
      sec.querySelectorAll('.rev-tag-pick.on').forEach(b => { b.classList.remove('on'); b.setAttribute('aria-pressed', 'false'); });
      try { localStorage.setItem('hk_rev_last', String(Date.now())); } catch (e) {}
      toast('제보 고마워요! 🐾');
      load();
    } catch (e) {
      errEl.textContent = '제보를 남기지 못했어요. 잠시 후 다시 시도해 주세요.';
      errEl.hidden = false;
    } finally {
      sendBtn.disabled = false;
      sendBtn.textContent = '제보 남기기';
    }
  }
  load();
}

/* ---------- 상세 ---------- */
function rowHtml (label, value) {
  if (!value) return '';
  return `<div class="d-row"><dt>${label}</dt><dd>${value}</dd></div>`;
}
function detailHtml (it) {
  const c = CATS[it.cat] || { name: it.cat };
  const l = linksOf(it);
  const catLabel = it.src === 'food'
    ? `${esc(it.kind || '음식점')} · ${esc(c.name)}`
    : it.cat === 'park'
      ? `${esc(it.detail || '공원')} · ${esc(c.name)}`
      : (() => {
          const d = String(it.detail || '').replace(/\s/g, '');
          const n = String(c.name).replace(/\s/g, '');
          if (!d || n.includes(d) || d.includes(n)) return esc(c.name);
          return `${esc(it.detail)} · ${esc(c.name)}`;
        })();

  const rows = [];
  if (it.addr) {
    rows.push(rowHtml('📍 주소', `${esc(it.addr)}${it.dong && !it.addr.includes(it.dong) ? `<span class="sub">${esc(it.dong)}</span>` : ''}`));
  }
  if (it.tel) {
    rows.push(rowHtml('☎️ 전화', `<a href="tel:${esc(cleanTel(it.tel))}">${esc(it.tel)}</a>`));
  }
  if (it.cat !== 'park' && (it.hours || it.closed)) {
    rows.push(rowHtml('🕒 영업시간', `${esc(it.hours || '-')}${it.closed ? `<span class="sub">휴무 ${esc(it.closed)}</span>` : ''}`));
  } else if (it.src === 'culture' && it.closed) {
    rows.push(rowHtml('🕒 휴무', esc(it.closed)));
  }
  if (it.parking) rows.push(rowHtml('🅿️ 주차', '가능'));
  if (it.cat === 'park') {
    if (it.detail) rows.push(rowHtml('🌳 공원구분', esc(it.detail)));
    if (it.area) rows.push(rowHtml('📐 면적', esc(it.area)));
    if (it.fac) rows.push(rowHtml('🏃 보유시설', esc(it.fac.split('·').join(' · '))));
    if (it.hours) rows.push(rowHtml('🕒 운영시간', esc(it.hours)));
    if (it.extraFee) rows.push(rowHtml('💰 이용요금', esc(it.extraFee)));
    if (it.limits && it.limits.replace(/\s/g, '') !== '제한사항없음') {
      rows.push(rowHtml('📝 안내', esc(it.limits)));
    }
  } else if (it.indoor || it.outdoor) {
    const v = [];
    if (it.indoor) v.push('실내 가능');
    if (it.outdoor) v.push('실외 가능');
    rows.push(rowHtml('🏠 동반 장소', v.join(' · ')));
  }
  if (it.cat !== 'park') {
    if (it.maxSize) rows.push(rowHtml('🐕 입장 크기', esc(it.maxSize)));
    if (it.extraFee) rows.push(rowHtml('💰 추가 요금', esc(it.extraFee)));
    if (it.limits && it.limits.replace(/\s/g, '') !== '제한사항없음') {
      rows.push(rowHtml('⚠️ 제한사항', esc(it.limits)));
    }
  }
  if (it.src === 'food') rows.push(rowHtml('📅 기준일', '2026년 식약처 동반출입 업소 등록 명단'));

  const note = it.src === 'food'
    ? `<div class="d-note ok"><b>✅ ${NOTICE.food}</b>${NOTICE.foodList}</div>`
    : it.cat === 'park'
      ? `<div class="d-note neutral">📅 ${parkBasis()} 공공데이터 기준 · ${NOTICE.park}</div>`
      : `<div class="d-note neutral">📅 ${basisText(it.updated) || '공공데이터'} 기준 · ${isMedical(it) ? NOTICE.medical : NOTICE.culture}</div>`;
  const outing = `<div class="d-outing">
      <a href="${esc(COUPANG_CONFIG.outingUrl)}" target="_blank" rel="sponsored noopener noreferrer">
        <b>🐕 외출 전 필수템 챙기기</b>
        <span>이동가방 · 배변봉투 · 산책물병 보러가기 →</span>
      </a>
      <small>이 포스팅은 쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다.</small>
    </div>`;

  const acts = [
    l.tel ? `<a class="tel" href="tel:${esc(l.tel)}">☎️ 전화</a>` : '',
    `<a class="naver" href="${l.naver}" target="_blank" rel="noopener">네이버 지도</a>`,
    `<a class="kakao" href="${l.kakaoTo}" target="_blank" rel="noopener">카카오 길찾기</a>`,
    `<button class="share" type="button" data-share>🔗 공유</button>`
  ].join('');
  const geoLink = `https://map.kakao.com/link/map/${encodeURIComponent(it.name)},${it.lat},${it.lng}`;

  return `
    <div class="d-cat"><span class="dot" style="background:${c.color}"></span>${catLabel}</div>
    <h2>${esc(it.name)}</h2>
    <div class="d-badges">
      ${badgeHtml(it)}
      ${it._d != null ? `<span class="badge kind dist">📍 ${distText(it._d)}</span>` : ''}
      ${it.region ? `<span class="badge kind">${esc(regionName(it.region))}</span>` : ''}
      ${favBtnDetail(it)}
    </div>
    <div class="d-acts">${acts}</div>
    <dl class="d-rows">${rows.join('') || rowHtml('📍 주소', esc(it.addr || '-'))}</dl>
    ${note}
    ${reviewSectionHtml(it)}
    ${outing}
    <div class="d-foot">
      좌표 ${it.lat.toFixed(5)}, ${it.lng.toFixed(5)} · <a href="${geoLink}" target="_blank" rel="noopener">카카오맵에서 보기</a><br>
      함께가개 · 함께살개 · 공공데이터 기반
    </div>`;
}
function regionName (code) {
  const r = state.index && state.index.regions.find(x => x.code === code);
  if (r) return r.name;
  const f = state.foodIndex && state.foodIndex.regions.find(x => x.code === code);
  return f ? f.name : code;
}

/* 상세 창의 거리 배지: 지도 준비 뒤 거리를 계산해 늦게 열린 상세에도 거리를 붙인다 */
function syncDetailDist () {
  const box = $('detailBody').querySelector('.d-badges');
  if (!box) return;
  const it = state.selected;
  let el = box.querySelector('.badge.dist');
  if (!it || it._d == null) { if (el) el.remove(); return; }
  if (!el) {
    el = document.createElement('span');
    el.className = 'badge kind dist';
    const regionBadge = [...box.querySelectorAll('.badge.kind')].find(b => !b.classList.contains('dist'));
    box.insertBefore(el, regionBadge || box.querySelector('.detail-fav') || null);
  }
  el.textContent = `📍 ${distText(it._d)}`;
}

function select (it, opts) {
  state.selected = it;
  setUrlPlace(it);
  [...$('list').querySelectorAll('.card')].forEach(el => el.classList.remove('sel'));
  const idx = state.visible.indexOf(it);
  if (idx >= 0) {
    const el = $('list').querySelector(`.card[data-i="${idx}"]`);
    if (el) { el.classList.add('sel'); el.scrollIntoView({ block: 'nearest' }); }
  }
  $('detailBody').innerHTML = detailHtml(it);
  $('detail').classList.add('open');
  $('detail').setAttribute('aria-hidden', 'false');
  initReviews(it);
  if (!isDesktop()) $('results').classList.remove('open');
  if (map && !(opts && opts.noPan)) {
    suppressIdleUntil = Date.now() + 1600;
    const pos = new kakao.maps.LatLng(it.lat, it.lng);
    if (map.getLevel() > 5) {
      map.setLevel(5, { anchor: pos });
    } else {
      map.panTo(pos);
    }
    if (isDesktop()) {
      /* 상세 패널이 가리지 않게 마커를 왼쪽으로 살짝 옮긴다 */
      setTimeout(() => {
        try {
          const proj = map.getProjection();
          const p = proj.containerPointFromCoords(pos);
          if (p) map.panTo(proj.coordsFromContainerPoint(new kakao.maps.Point(p.x + 180, p.y)));
        } catch (e) {}
      }, 260);
    }
  }
}
function closeDetail () {
  $('detail').classList.remove('open');
  $('detail').setAttribute('aria-hidden', 'true');
  state.selected = null;
  setUrlPlace(null);
  [...$('list').querySelectorAll('.card')].forEach(el => el.classList.remove('sel'));
}

/* ---------- 장소 공유 링크 (?p=지역|위도|경도) ---------- */
function placeToken (it) {
  return `${it.region}|${Number(it.lat).toFixed(5)}|${Number(it.lng).toFixed(5)}`;
}
function setUrlPlace (it) {
  try {
    const u = new URL(location.href);
    if (it) u.searchParams.set('p', placeToken(it));
    else u.searchParams.delete('p');
    history.replaceState(null, '', u);
  } catch (e) {}
}
function parseUrlPlace () {
  try {
    const v = new URL(location.href).searchParams.get('p');
    if (!v) return null;
    const [region, lat, lng] = v.split('|');
    if (!region || !isFinite(+lat) || !isFinite(+lng)) return null;
    return { region, lat: +lat, lng: +lng };
  } catch (e) { return null; }
}
function toast (msg) {
  let el = $('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    el.className = 'toast';
    el.setAttribute('role', 'status');
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.classList.add('on');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove('on'), 2200);
}
async function shareCurrent () {
  const it = state.selected;
  if (!it) return;
  const url = location.href;
  try {
    if (navigator.share) {
      await navigator.share({ title: `${it.name} — 함께가개`, text: `${it.name} · ${it.addr || ''}`.trim(), url });
      return;
    }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  try {
    await navigator.clipboard.writeText(url);
    toast('장소 링크를 복사했어요');
  } catch (e) {
    toast('주소창의 링크를 복사해 주세요');
  }
}
async function openPlaceFromUrl () {
  const p = parseUrlPlace();
  if (!p || !state.index.regions.some(r => r.code === p.region)) return false;
  clearMapFilter();
  state.region = p.region;
  state.regionPicked = true;
  state.sigungu = '';
  $('sigungu').value = '';
  $('region').value = p.region;
  state.sgKey = null;
  state.fitPending = false;
  const items = await itemsForRegion(p.region).catch(() => []);
  let best = null, bestD = 1e9;
  items.forEach(it => {
    const d = haversine(p.lat, p.lng, it.lat, it.lng);
    if (d < bestD) { bestD = d; best = it; }
  });
  if (!best || bestD > 0.12) { state.fitPending = true; refresh(); return false; }
  render(items);
  select(best);
  return true;
}

function countLabel (n) {
  const label = state.mapFilter ? '지도 안 · '
    : state.sigungu ? `${state.sigungu} · `
    : state.favOnly ? '즐겨찾기 · '
    : state.q && !state.regionPicked ? '전국 검색 · '
    : state.origin ? '내 주변 · '
    : state.region ? `${regionName(state.region)} · ` : '전국 · ';
  return `${label}${n.toLocaleString()}곳`;
}

/* ---------- 렌더 ---------- */
function render (items) {
  state.lastItems = items;
  const nationwide = (state.q && !state.regionPicked) || state.favOnly;
  let list = items.filter(matches);
  if (state.mapFilter) list = list.filter(it => inBounds(it, state.mapFilter));
  /* 지도 안 결과에서는 시·군·구 목록도 지금 보이는 곳 기준으로 보여 준다 */
  syncSigungu(state.mapFilter ? list : items, !nationwide);

  /* 거리 계산: 내 위치가 있으면 내 위치, 없으면 지도 중심 기준 */
  const ref = distOrigin();
  if (ref) {
    list.forEach(it => { it._d = haversine(ref.lat, ref.lng, it.lat, it.lng); });
  } else {
    list.forEach(it => { it._d = null; });
  }
  if (state.sortBy === 'name') {
    list = list.slice().sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'ko'));
  } else if (ref) {
    list = list.slice().sort((a, b) => a._d - b._d);
  }
  state.visible = list;
  drawMarkers(list);
  syncDetailDist();

  $('shown').textContent = countLabel(list.length);
  $('sheetCount').textContent = list.length.toLocaleString();
  updateSortUI();
  renderNote();
  renderList(list);
  updateResetBtn();

  if (state.fitPending) {
    state.fitPending = false;
    requestAnimationFrame(fitCurrent);
  }
  if (!isDesktop() && list.length && !state.initialized) {
    state.initialized = true;
  }
}

let timer;
let refreshSeq = 0;
function refresh () {
  clearTimeout(timer);
  const seq = ++refreshSeq;
  timer = setTimeout(async () => {
    let items;
    try {
      items = await currentItems(() => seq === refreshSeq);
    } catch (e) {
      console.error('[함께가개] 목록 불러오기 실패', e);
      if (seq === refreshSeq) $('shown').textContent = '데이터를 불러오지 못했어요 — 잠시 뒤 다시 시도해 주세요';
      return;
    }
    /* 늦게 도착한 이전 요청 결과가 최신 화면을 덮어쓰지 않게 */
    if (seq !== refreshSeq) return;
    render(items);
  }, 130);
}
window.addEventListener('unhandledrejection', e => {
  console.error('[함께가개] 처리되지 않은 오류', e.reason);
});

/* ---------- 이벤트 ---------- */
function bindEvents () {
  $('region').addEventListener('change', e => {
    state.region = e.target.value;
    state.regionPicked = true;
    setFavOnly(false);
    clearMapFilter();
    state.sigungu = '';
    state.origin = null;
    state.extraRegions = [];
    state.fitPending = true;
    state.sgKey = null;
    closeDetail();
    refresh();
  });

  $('sigungu').addEventListener('change', e => {
    state.sigungu = e.target.value;
    state.regionPicked = true;
    setFavOnly(false);
    /* 지도 안에서 찾은 뒤 시·군·구를 좁히면 그 영역 안에서 계속 보여 준다 */
    if (!state.mapFilter) clearMapFilter();
    state.fitPending = true;
    refresh();
  });

  $('cats').addEventListener('click', e => {
    const b = e.target.closest('.chip');
    if (!b) return;
    if (b.id === 'favChip') {
      setFavOnly(!state.favOnly);
      clearMapFilter();
      state.fitPending = true;
      refresh();
      return;
    }
    state.cat = b.dataset.cat;
    [...$('cats').children].forEach(c => { if (c.id !== 'favChip') c.classList.toggle('on', c === b); });
    refresh();
  });

  let qt;
  $('q').addEventListener('input', e => {
    const v = e.target.value;
    $('qClear').hidden = !v;
    /* 기본(서울) 화면에서 검색어를 넣으면 전국 검색으로 전환 — 드롭다운 표시도 '전국'으로 */
    if (!state.regionPicked) $('region').value = v.trim() ? '' : state.region;
    clearTimeout(qt);
    qt = setTimeout(() => {
      state.q = v.replace(/\s/g, '').toLowerCase();
      clearMapFilter();
      state.fitPending = true;
      refresh();
    }, 180);
  });
  $('qClear').addEventListener('click', () => {
    $('q').value = '';
    $('qClear').hidden = true;
    state.q = '';
    clearMapFilter();
    if (!state.regionPicked) $('region').value = state.region;
    state.fitPending = true;
    $('q').focus();
    refresh();
  });
  $('resetFilters').addEventListener('click', resetFilters);
  $('mapRescan').addEventListener('click', () => { rescanCurrentView(); });
  document.querySelectorAll('.sortbtn').forEach(b => {
    b.addEventListener('click', () => setSortBy(b.dataset.sort));
  });
  $('listNote').addEventListener('click', e => {
    if (e.target.closest('[data-search-all]')) searchAllNationwide();
  });
  $('detailBody').addEventListener('click', e => {
    const fb = e.target.closest('[data-fav]');
    if (fb && state.selected) toggleFav(state.selected);
    if (e.target.closest('[data-share]')) shareCurrent();
  });

  $('locate').addEventListener('click', () => {
    if (!navigator.geolocation) { toast('이 브라우저에서는 위치를 쓸 수 없어요.'); return; }
    $('shown').innerHTML = `<span class="loading"></span> 내 위치 확인 중…`;
    navigator.geolocation.getCurrentPosition(async pos => {
      const { latitude: lat, longitude: lng } = pos.coords;
      state.origin = { lat, lng };
      clearMapFilter();
      /* bbox로 걸리는 인접 시·도 후보(경계 지역이면 2~3개) */
      const near = state.index.regions.filter(r =>
        lat >= r.bbox[0] - 0.05 && lat <= r.bbox[2] + 0.05 &&
        lng >= r.bbox[1] - 0.05 && lng <= r.bbox[3] + 0.05);
      let codes = near.map(r => r.code);
      if (!codes.length) {
        codes = state.index.regions.slice()
          .sort((a, b) => {
            const d = r => Math.hypot((r.bbox[0] + r.bbox[2]) / 2 - lat, (r.bbox[1] + r.bbox[3]) / 2 - lng);
            return d(a) - d(b);
          })
          .slice(0, 3).map(r => r.code);
      }
      /* 1순위: 카카오 좌표→행정구역(정확한 현재 시·도)
         2순위: 후보 시·도의 실제 장소 중 가장 가까운 곳 → 그 지역 */
      const geo = await geocodeRegion(lat, lng);
      let exact = codeFromGeocode(geo);
      if (!exact || !state.index.regions.some(r => r.code === exact)) {
        exact = await nearestRegionByPlace(lat, lng, codes);
      }
      if (!exact) exact = codes[0];
      state.region = exact;
      state.regionPicked = true;
      /* 경계 지역: 바로 옆 시·도도 함께 로드해 주변 장소가 끊기지 않게 */
      state.extraRegions = codes.filter(c => c !== exact);
      state.sigungu = '';
      state.sgKey = null;
      state.fitPending = false;
      $('sigungu').value = '';
      $('region').value = exact;
      const items = await currentItems();
      render(items);
      if (map) {
        suppressIdleUntil = Date.now() + 1800;
        map.setLevel(6);
        map.panTo(new kakao.maps.LatLng(lat, lng));
      }
      if (!isDesktop()) $('results').classList.add('open');
    }, () => {
      $('shown').textContent = countLabel(state.visible.length);
      toast('위치를 가져오지 못했어요. 지역을 직접 골라 주세요.');
    }, { enableHighAccuracy: true, timeout: 8000 });
  });

  $('list').addEventListener('click', e => {
    if (e.target.closest('[data-reset]')) { resetFilters(); return; }
    if (e.target.closest('[data-search-all]')) { searchAllNationwide(); return; }
    const fb = e.target.closest('[data-fav]');
    if (fb) {
      e.stopPropagation();
      const card = fb.closest('.card');
      const it = card ? state.visible[+card.dataset.i] : null;
      if (it) toggleFav(it);
      return;
    }
    const a = e.target.closest('a');
    if (a) { e.stopPropagation(); return; }
    const li = e.target.closest('.card');
    if (!li) return;
    const it = state.visible[+li.dataset.i];
    if (it) select(it);
  });

  $('resultsToggle').addEventListener('click', () => {
    const open = $('results').classList.toggle('open');
    $('resultsToggle').setAttribute('aria-expanded', String(open));
  });
  $('listBtn').addEventListener('click', () => {
    const open = $('results').classList.toggle('open');
    $('resultsToggle').setAttribute('aria-expanded', String(open));
  });

  $('detailClose').addEventListener('click', closeDetail);

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') closeDetail();
  });

  window.addEventListener('resize', () => {
    if (map) map.relayout();
  });
}

/* ---------- 시작 ---------- */
function showMapMsg (html) {
  const el = $('mapMsg');
  el.innerHTML = html;
  el.hidden = false;
}

async function boot () {
  bindEvents();
  updateSortUI();
  try {
    await loadIndex();
  } catch (e) {
    $('shown').textContent = '데이터를 불러오지 못했어요';
    return;
  }

  /* PWA 바로가기(?cat=food / ?cat=park)에서 카테고리만 먼저 골라 준다 */
  try {
    const catParam = (new URLSearchParams(location.search).get('cat') || '').trim();
    if (catParam) {
      const chip = [...$('cats').children].find(c => (c.dataset.cat || '') === catParam);
      if (chip) {
        state.cat = catParam;
        [...$('cats').children].forEach(c => { if (c.id !== 'favChip') c.classList.toggle('on', c === chip); });
      }
    }
  } catch (e) {}

  /* PWA: 홈 화면 추가·오프라인 대비 서비스워커 (https에서만) */
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    try { navigator.serviceWorker.register('sw.js', { scope: './' }).catch(() => {}); } catch (e) {}
  }

  if (!window.kakao || !kakao.maps) {
    showMapMsg(`<div><b>카카오맵을 불러오지 못했어요</b>
      지도 스크립트가 차단됐어요. 목록은 그대로 쓸 수 있어요.<br>
      <code>dapi.kakao.com</code> 접속 상태를 확인해 주세요.</div>`);
  } else {
    let mapReady = false;
    kakao.maps.load(() => {
      try {
        initMap();
        mapReady = true;
      } catch (err) {
        showMapMsg(`<div><b>지도 초기화에 실패했어요</b>
          카카오 JavaScript 키의 도메인 등록을 확인해 주세요.<br>
          <code>${esc(location.origin)}</code> 이(가) 등록돼 있어야 해요.</div>`);
      }
      if (mapReady) {
        $('mapMsg').hidden = true;
        requestAnimationFrame(() => {
          /* 공유 딥링크(?p=)로 이미 장소를 열어 둔 경우에는 그 장소를 그대로 두고 지역 전체로 맞추지 않는다 */
          if (!state.selected) fitCurrent();
          state.fitPending = false;
          /* 지도 중심이 정해진 뒤 거리·정렬을 한 번 더 계산해 카드에 거리를 보여 준다 */
          if (state.lastItems) render(state.lastItems);
          else if (state.visible.length) drawMarkers(state.visible);
        });
      }
    });
    setTimeout(() => {
      if (!mapReady && !map) {
        showMapMsg(`<div><b>지도를 준비하고 있어요</b>
          네트워크가 느리면 지도가 늦게 뜰 수 있어요. 목록과 상세 정보는 그대로 쓸 수 있답니다.</div>`);
      }
    }, 5000);
    setTimeout(() => {
      if (!mapReady && !map) {
        showMapMsg(`<div><b>지도를 불러오지 못했어요</b>
          카카오맵 스크립트가 차단됐거나 힘든 상태예요. 목록과 상세 정보는 그대로 쓸 수 있어요.<br>
          <code>dapi.kakao.com</code> 접속 상태와 JavaScript 키의 도메인 등록(<code>${esc(location.origin)}</code>)을 확인해주세요.</div>`);
      }
    }, 12000);
  }

  if (!(await openPlaceFromUrl())) {
    state.region = 'seoul';
    state.regionPicked = false;
    $('region').value = 'seoul';
    refresh();
  }

  setTimeout(() => {
    if (map) map.relayout();
  }, 600);
}

/* 카카오 SDK가 없을 때도 목록은 뜨도록 */
document.addEventListener('DOMContentLoaded', boot);
