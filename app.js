/* 댕댕맵 프로토타입 — 데이터: data/index.json + data/<시도>.json
   행 형식(배열): [name, cat, detail, lat, lng, addr, sigungu, tel, hours, closed,
                  parking, indoor, outdoor, maxSize, extraFee, limits, updated, dong] */
const CATS = {
  hp:      { name: '동물병원', color: '#e5484d' },
  ph:      { name: '동물약국', color: '#0d9488' },
  cafe:    { name: '카페·식당', color: '#d97706' },
  stay:    { name: '숙박',      color: '#7c3aed' },
  tour:    { name: '여행지',    color: '#2563eb' },
  culture: { name: '문화시설',  color: '#db2777' },
  shop:    { name: '용품·미용', color: '#6b7280' }
};
const F = { name: 0, cat: 1, detail: 2, lat: 3, lng: 4, addr: 5, sigungu: 6,
            tel: 7, hours: 8, closed: 9, parking: 10, indoor: 11, outdoor: 12,
            maxSize: 13, extraFee: 14, limits: 15, updated: 16, dong: 17 };

/* 출처·기준 안내 — 문화시설 데이터(2022~2025)는 영업 여부가 없어 '확인 필요',
   식약처 등록 음식점(2026)은 '등록' 배지로 구분한다. */
const NOTICE = {
  culture: '방문 전 영업 여부·동반 조건 확인 필요',
  cultureList: '2022~2025년 공공데이터예요. 방문 전 영업 여부·동반 조건을 꼭 확인하세요.',
  food: '2026 식약처 등록',
  foodList: '2026년 3월 등록제 시행 뒤 식약처에 신고된 업소예요. 신고하지 않은 업소도 동반 출입이 가능할 수 있어요.'
};

/* '2211' -> '2022.11' */
function basisText (updated) {
  const v = String(updated || '');
  if (v.length < 4 || !/^\d{4}$/.test(v)) return '';
  return `20${v.slice(0, 2)}.${v.slice(2)}`;
}

const state = {
  index: null,
  cache: new Map(),      // code -> rows
  region: '',            // '' = 전국
  sigungu: '',           // '' = 전체 시/군/구
  sgKey: null,           // 시/군/구 목록을 다시 만들 기준(모드|시도)
  cat: '',
  q: '',
  origin: null,          // {lat,lng}
  fitPending: true,      // 지역이 바뀔 때만 지도 범위를 맞춘다
  visible: [],
  mode: 'map',           // 'map' | 'food'
  food: {},              // code -> [[name,kind,addr],...]
  foodIndex: null,
  foodVisible: []
};

const map = L.map('map', { zoomControl: false }).setView([37.5665, 126.978], 10);
L.control.zoom({ position: 'bottomright' }).addTo(map);
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19,
  attribution: '&copy; OpenStreetMap'
}).addTo(map);

const clusters = L.markerClusterGroup({
  chunkedLoading: true,
  maxClusterRadius: 55,
  disableClusteringAtZoom: 17,
  spiderfyOnMaxZoom: true
});
map.addLayer(clusters);

const $ = id => document.getElementById(id);

const iconCache = new Map();
function dotIcon (color) {
  if (!iconCache.has(color)) {
    iconCache.set(color, L.divIcon({
      className: 'pin',
      html: `<span style="background:${color}"></span>`,
      iconSize: [12, 12],
      iconAnchor: [6, 6]
    }));
  }
  return iconCache.get(color);
}

/* ---------- 데이터 로딩 ---------- */
async function loadIndex () {
  state.index = await fetch('data/index.json').then(r => r.json());
  try {
    state.foodIndex = await fetch('data/food/index.json').then(r => r.json());
  } catch (e) { state.foodIndex = null; }
  $('totalCount').textContent = state.index.total.toLocaleString();
  const sel = $('region');
  state.index.regions
    .slice().sort((a, b) => b.count - a.count)
    .forEach(r => {
      const o = document.createElement('option');
      o.value = r.code;
      o.textContent = `${r.name} (${r.count.toLocaleString()})`;
      sel.appendChild(o);
    });
  // 카테고리 칩
  const box = $('cats');
  Object.entries(CATS).forEach(([key, c]) => {
    if (!state.index.regions.some(r => r.cats[key])) return;
    const b = document.createElement('button');
    b.className = 'chip';
    b.dataset.cat = key;
    b.textContent = c.name;
    box.appendChild(b);
  });
}

async function rowsOf (code) {
  if (state.cache.has(code)) return state.cache.get(code);
  const rows = await fetch(`data/${code}.json`).then(r => r.json());
  state.cache.set(code, rows);
  return rows;
}

async function loadRows () {
  if (state.region) return rowsOf(state.region);
  const all = [];
  const regions = state.index.regions;
  for (let i = 0; i < regions.length; i++) {
    $('status').textContent = `전국 데이터 ${i + 1}/${regions.length}`;
    all.push(...await rowsOf(regions[i].code));
    await new Promise(r => setTimeout(r, 0));
  }
  $('status').textContent = '';
  return all;
}

/* ---------- 시/군/구 ---------- */
const PROVINCE = /^(서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충북|충남|전북|전남|경북|경남|제주)$/;

/* 주소에서 시/군/구 한 단계만 뽑는다.
   '경기도 부천시 원미구 …' -> '부천시', '서울특별시 강남구 …' -> '강남구', 세종·동만 있는 주소 -> '' */
function sigunguOf (addr) {
  const t = String(addr || '').trim().split(/\s+/);
  let i = 0;
  if (t[0] && /(특별시|광역시|특별자치시|특별자치도|도)$/.test(t[0])) i = 1;
  if (PROVINCE.test(t[0] || '')) i = 1;          // '경기 부천시' 같은 축약 주소
  let tok = t[i] || '';
  if (PROVINCE.test(tok)) { i += 1; tok = t[i] || ''; }
  if (!/^[가-힣]+$/.test(tok) || !/(시|군|구)$/.test(tok)) return '';
  if (/(특별시|광역시|특별자치시|특별자치도)$/.test(tok)) return '';   // 세종특별자치시 같은 도명
  return tok;
}

/* 행의 시/군/구를 한 번만 계산해 행에 담아 둔다(필터·검색 때 재계산 방지) */
function sgOfRow (row) {
  if (row._sg === undefined) row._sg = sigunguOf(row[F.addr]);
  return row._sg;
}

/* 현재 보고 있는 데이터에서 시/군/구별 건수를 세고 드롭다운을 채운다. */
function syncSigungu (rows, mode) {
  const key = `${mode}|${state.region}`;
  if (state.sgKey === key) return;
  state.sgKey = key;
  const sel = $('sigungu');
  if (!sel) return;

  const counts = new Map();
  if (state.region) {
    rows.forEach(r => {
      const k = mode === 'food' ? sigunguOf(r[2]) : sgOfRow(r);
      if (k) counts.set(k, (counts.get(k) || 0) + 1);
    });
  }
  const names = [...counts.keys()].sort((a, b) => a.localeCompare(b, 'ko'));
  let total = 0;
  counts.forEach(v => { total += v; });

  sel.innerHTML = '';
  const all = document.createElement('option');
  all.value = '';
  all.textContent = names.length ? `전체 시/군/구 (${total.toLocaleString()})` : '전체 시/군/구';
  sel.appendChild(all);
  names.forEach(n => {
    const o = document.createElement('option');
    o.value = n;
    o.textContent = `${n} (${counts.get(n).toLocaleString()})`;
    sel.appendChild(o);
  });

  if (state.sigungu && !counts.has(state.sigungu)) state.sigungu = '';
  sel.value = state.sigungu;
  sel.disabled = names.length === 0;   // 전국 · 시/군/구 구분이 없는 지역(세종)
  sel.title = sel.disabled
    ? (state.region ? '이 지역은 시/군/구 구분이 없어요' : '시도를 먼저 고르면 시/군/구를 고를 수 있어요')
    : '';
}

/* ---------- 필터 & 렌더 ---------- */
function matches (row) {
  if (state.sigungu && sgOfRow(row) !== state.sigungu) return false;
  if (state.cat && row[F.cat] !== state.cat) return false;
  if (state.q) {
    const t = (row[F.name] + row[F.addr] + (row[F.dong] || '')).replace(/\s/g, '').toLowerCase();
    if (!t.includes(state.q)) return false;
  }
  return true;
}

function haversine (lat1, lng1, lat2, lng2) {
  const R = 6371, toRad = d => d * Math.PI / 180;
  const dLat = toRad(lat2 - lat1), dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 +
            Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

function popupHtml (row) {
  const [name, cat, detail, lat, lng, addr, , tel, hours, closed, parking, indoor, outdoor,
         maxSize, extraFee, limits, updated] = row;
  const c = CATS[cat] || { name: cat, color: '#333' };
  const naver = `https://map.naver.com/p/search/${encodeURIComponent(name + ' ' + addr)}`;
  const kakao = `https://map.kakao.com/link/to/${encodeURIComponent(name)},${lat},${lng}`;
  const bits = [];
  if (hours) bits.push(`<li>🕒 ${esc(hours)}${closed ? ` <span class="muted">(${esc(closed)})</span>` : ''}</li>`);
  else if (closed) bits.push(`<li>🕒 휴무 ${esc(closed)}</li>`);
  /* '카페 · 카페·식당'처럼 같은 말이 두 번 나오지 않게 */
  const dClean = String(detail || '').replace(/\s/g, '');
  const nClean = String(c.name || '').replace(/\s/g, '');
  const catLabel = !detail ? c.name
    : (nClean.includes(dClean) || dClean.includes(nClean) ? c.name : `${detail} · ${c.name}`);
  if (addr) bits.push(`<li>📍 ${esc(addr)}${row[F.dong] && !addr.includes(row[F.dong]) ? ` <span class="muted">${esc(row[F.dong])}</span>` : ''}</li>`);
  if (tel) bits.push(`<li>☎️ <a href="tel:${esc(tel.replace(/[^0-9+]/g, ''))}">${esc(tel)}</a></li>`);
  const basis = basisText(updated);
  const notice = `<div class="notice warn">
      <b>⚠️ ${NOTICE.culture}</b>
      <span>${basis ? basis + ' 공공데이터 기준' : '공공데이터 기준'} · 전화 확인을 권장해요</span>
    </div>`;
  const tags = [];
  if (parking) tags.push('주차');
  if (indoor) tags.push('실내');
  if (outdoor) tags.push('실외');
  if (maxSize) tags.push(`입장 ${esc(maxSize)}`);
  if (extraFee) tags.push(`요금 ${esc(extraFee)}`);
  const limitsLine = limits && limits.replace(/\s/g, '') !== '제한사항없음'
    ? `<p class="limits">⚠️ ${esc(limits)}</p>` : '';
  return `<div class="pop">
    <div class="pop-head"><span class="dot" style="background:${c.color}"></span>
      <strong>${esc(name)}</strong></div>
    <div class="pop-cat">${esc(catLabel)}</div>
    ${notice}
    <ul class="pop-info">${bits.join('')}</ul>
    ${tags.length ? `<div class="tags">${tags.map(t => `<span>${t}</span>`).join('')}</div>` : ''}
    ${limitsLine}
    <div class="pop-actions">
      <a href="${naver}" target="_blank" rel="noopener">네이버지도</a>
      <a href="${kakao}" target="_blank" rel="noopener">카카오 길찾기</a>
    </div>
  </div>`;
}

function esc (v) {
  return String(v == null ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function render (rows) {
  syncSigungu(rows, 'map');
  const list = rows.filter(matches);
  if (state.origin) {
    list.forEach(r => { r._d = haversine(state.origin.lat, state.origin.lng, r[F.lat], r[F.lng]); });
    list.sort((a, b) => a._d - b._d);
  } else {
    list.forEach(r => { r._d = null; });
  }
  state.visible = list;

  clusters.clearLayers();
  const layers = [];
  list.forEach((row, idx) => {
    const c = CATS[row[F.cat]] || { color: '#333' };
    const m = L.marker([row[F.lat], row[F.lng]], { icon: dotIcon(c.color) });
    m.bindPopup(() => popupHtml(row), { maxWidth: 300 });
    m._idx = idx;
    row._mk = m;
    layers.push(m);
  });
  clusters.addLayers(layers);

  $('shown').textContent = `${state.sigungu ? state.sigungu + ' · ' : ''}${list.length.toLocaleString()}곳 표시`;
  $('sheetCount').textContent = list.length.toLocaleString();
  setSheetNote('map');
  renderList(list);

  if (state.fitPending) {
    state.fitPending = false;
    fitRegion();
  } else if (state.origin) {
    map.setView([state.origin.lat, state.origin.lng], 13);
  }
}

function fitRegion () {
  /* 시/군/구를 고른 경우 그 항목들의 실제 좌표 범위로 줌인 */
  if (state.sigungu && state.visible.length) {
    map.fitBounds(state.visible.map(r => [r[F.lat], r[F.lng]]), { padding: [24, 24], maxZoom: 14 });
    return;
  }
  if (state.region) {
    const r = state.index.regions.find(x => x.code === state.region);
    if (r) map.fitBounds([[r.bbox[0], r.bbox[1]], [r.bbox[2], r.bbox[3]]], { padding: [24, 24] });
  } else {
    map.fitBounds([[33.1, 124.6], [38.7, 131.0]], { padding: [12, 12] });
  }
}

function renderList (list) {
  const ul = $('list');
  const max = 300;
  ul.innerHTML = list.slice(0, max).map((row, i) => {
    const c = CATS[row[F.cat]] || { name: row[F.cat] };
    const dist = row._d != null ? `${row._d < 1 ? Math.round(row._d * 1000) + 'm' : row._d.toFixed(1) + 'km'} · ` : '';
    const basis = basisText(row[F.updated]);
    const tip = `${NOTICE.culture}${basis ? ` (${basis} 공공데이터 기준)` : ''}`;
    return `<li data-idx="${i}" data-lat="${row[F.lat]}" data-lng="${row[F.lng]}">
      <span class="dot" style="background:${c.color}"></span>
      <span class="li-name">${esc(row[F.name])} <span class="badge warn" title="${esc(tip)}">확인 필요</span></span>
      <span class="li-meta">${dist}${esc(row[F.detail] || c.name)}${row[F.addr] ? ' · ' + esc(row[F.addr]) : ''}</span>
    </li>`;
  }).join('') + (list.length > max ? `<li class="more">목록은 ${max}곳까지만 표시합니다. 지도를 확대하거나 검색해 보세요.</li>` : '');
}

/* 목록 상단의 배지 안내 — 지도(문화시설 데이터) / 식당·카페(식약처 등록) 모드에 따라 문구가 바뀐다 */
function setSheetNote (mode) {
  const el = $('sheetNote');
  if (!el) return;
  el.innerHTML = mode === 'food'
    ? `<span class="badge ok">${NOTICE.food}</span> ${NOTICE.foodList}`
    : `<span class="badge warn">확인 필요</span> ${NOTICE.cultureList}`;
}

function renderFood () {
  const q = state.q;
  const list = (state.foodVisible || []).filter(f => {
    if (state.sigungu && sigunguOf(f[2]) !== state.sigungu) return false;
    if (!q) return true;
    return (f[0] + f[2]).replace(/\s/g, '').toLowerCase().includes(q);
  });
  const ul = $('list');
  const max = 300;
  ul.innerHTML = list.slice(0, max).map(f => {
    const naver = `https://map.naver.com/p/search/${encodeURIComponent(f[0] + ' ' + f[2])}`;
    const kakao = `https://map.kakao.com/?q=${encodeURIComponent(f[2])}`;
    return `<li class="food">
      <span class="li-name">${esc(f[0])} <span class="badge ok">${NOTICE.food}</span></span>
      <span class="li-meta">${esc(f[1])} · ${esc(f[2])}</span>
      <span class="li-links"><a href="${naver}" target="_blank" rel="noopener">네이버</a>
      <a href="${kakao}" target="_blank" rel="noopener">카카오</a></span>
    </li>`;
  }).join('') + (list.length > max ? `<li class="more">${max}곳까지만 표시합니다. 검색으로 좁혀 보세요.</li>` : '');
  $('shown').textContent = `동반출입 식당·카페 ${state.sigungu ? state.sigungu + ' ' : ''}${list.length.toLocaleString()}곳 · 좌표 준비 중`;
  $('sheetCount').textContent = list.length.toLocaleString();
  setSheetNote('food');
  $('sheet').classList.add('open');
}

async function setMode (mode) {
  state.mode = mode;
  $('foodBtn').classList.toggle('on', mode === 'food');
  $('cats').hidden = mode === 'food';   // 식당 목록에는 카테고리 구분이 없다
  if (mode !== 'food') { refresh(); return; }
  if (!state.foodIndex) {
    alert('식당 데이터를 불러오지 못했어요.');
    state.mode = 'map';
    $('foodBtn').classList.remove('on');
    $('cats').hidden = false;
    refresh();
    return;
  }
  $('status').textContent = '식당 목록 불러오는 중…';
  const codes = state.region ? [state.region] : state.foodIndex.regions.map(r => r.code);
  const all = [];
  for (const code of codes) {
    if (!state.food[code]) {
      const rows = await fetch(`data/food/${code}.json`).then(r => r.json()).catch(() => []);
      state.food[code] = rows;
    }
    all.push(...state.food[code]);
  }
  state.foodVisible = all;
  syncSigungu(all, 'food');
  $('status').textContent = '';
  renderFood();
}

/* ---------- 이벤트 ---------- */
let timer;
function refresh () {
  clearTimeout(timer);
  timer = setTimeout(async () => {
    const rows = await loadRows();
    render(rows);
  }, 120);
}

$('region').addEventListener('change', e => {
  state.region = e.target.value;
  state.sigungu = '';
  state.origin = null;
  state.fitPending = true;
  if (state.mode === 'food') { setMode('food'); return; }
  refresh();
});

$('sigungu').addEventListener('change', e => {
  state.sigungu = e.target.value;
  state.fitPending = true;
  if (state.mode === 'food') { renderFood(); return; }
  refresh();
});

$('cats').addEventListener('click', e => {
  const b = e.target.closest('.chip');
  if (!b) return;
  state.cat = b.dataset.cat;
  [...$('cats').children].forEach(c => c.classList.toggle('on', c === b));
  if (state.mode === 'food') { setSheetNote('food'); return; }
  refresh();
});

$('q').addEventListener('input', e => {
  state.q = e.target.value.replace(/\s/g, '').toLowerCase();
  if (state.mode === 'food') { renderFood(); return; }
  refresh();
});

$('foodBtn').addEventListener('click', () => setMode(state.mode === 'food' ? 'map' : 'food'));

$('locate').addEventListener('click', () => {
  if (!navigator.geolocation) { alert('이 브라우저에서는 위치를 쓸 수 없어요.'); return; }
  $('status').textContent = '위치 확인 중…';
  navigator.geolocation.getCurrentPosition(async pos => {
    const { latitude: lat, longitude: lng } = pos.coords;
    state.origin = { lat, lng };
    const near = state.index.regions.filter(r =>
      lat >= r.bbox[0] - 0.05 && lat <= r.bbox[2] + 0.05 &&
      lng >= r.bbox[1] - 0.05 && lng <= r.bbox[3] + 0.05);
    const codes = near.length ? near.map(r => r.code) : [state.region || 'seoul'];
    state.region = codes[0];
    state.sigungu = '';
    state.fitPending = false;
    if ($('sigungu')) $('sigungu').value = '';
    $('region').value = codes[0];
    const all = [];
    for (const code of codes) all.push(...await rowsOf(code));
    $('status').textContent = '';
    if (state.mode === 'food') { setMode('food'); return; }   // 식당 목록 모드면 그 지역 식당을 다시 불러온다
    render(all);
  }, () => {
    $('status').textContent = '';
    alert('위치를 가져오지 못했어요. 지역을 직접 골라 주세요.');
  }, { enableHighAccuracy: true, timeout: 8000 });
});

$('sheetToggle').addEventListener('click', () => {
  const s = $('sheet');
  const open = s.classList.toggle('open');
  $('sheetToggle').setAttribute('aria-expanded', String(open));
});

$('list').addEventListener('click', e => {
  const li = e.target.closest('li[data-idx]');
  if (!li) return;
  const row = state.visible[+li.dataset.idx];
  if (!row) return;
  map.setView([row[F.lat], row[F.lng]], 17);
  if (row._mk) row._mk.openPopup();
  $('sheet').classList.remove('open');
});

/* ---------- 시작 ---------- */
(async () => {
  await loadIndex();
  state.region = 'seoul';
  $('region').value = 'seoul';
  map.setView([37.5665, 126.978], 11);
  refresh();
})();
