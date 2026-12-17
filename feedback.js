/*!
 * 비밀 의견함 (anon 제출 · 조회 불가)
 * 사이트 안에서 모달로 열리고, 의견은 Supabase의 feedback 테이블에만 쌓입니다.
 * 프론트에는 공개용 publishable 키만 있습니다. (service_role 키 없음)
 */
(function () {
  'use strict';

  var CFG = window.FEEDBACK_CONFIG || {};
  var ENDPOINT = 'https://zspkmyornxutbunnkxod.supabase.co';
  var PUBLIC_KEY = 'sb_publishable_aBCs2UkitaIXSWQ1s0gpOw_ivc07LQT';
  var SITE = CFG.site || 'hamkkesalgae';
  var ACCENT = CFG.accent || '#17a06a';
  var ACCENT_DARK = CFG.accentDark || '#0f7d52';
  var DONE_TEXT = '소중한 의견 감사합니다, 추후 반영될수있도록 검토하겠습니다';
  var CATS = ['기능 제안', '정보 수정', '오류 제보', '기타'];
  var MAX = 1000;

  function el(tag, cls, txt) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (txt != null) n.textContent = txt;
    return n;
  }

  var CSS = ''
    + '.fbx-fab{position:fixed;right:16px;bottom:16px;z-index:60;display:inline-flex;align-items:center;gap:7px;'
    + 'padding:11px 16px;border:0;border-radius:999px;cursor:pointer;font:inherit;font-size:14px;font-weight:800;letter-spacing:-.01em;'
    + 'color:#fff;background:' + ACCENT + ';box-shadow:0 10px 24px rgba(35,48,42,.22),0 2px 6px rgba(35,48,42,.14);'
    + 'transition:transform .12s,box-shadow .12s}'
    + '.fbx-fab:hover{transform:translateY(-1px);box-shadow:0 14px 30px rgba(35,48,42,.26)}'
    + '.fbx-fab:active{transform:none}'
    + '.fbx-inline{display:inline-flex;align-items:center;gap:6px;padding:7px 13px;border:1px solid #e6e1d6;border-radius:999px;'
    + 'background:#fff;color:#46534c;font:inherit;font-size:12.5px;font-weight:700;cursor:pointer;text-decoration:none}'
    + '.fbx-inline:hover{background:#f2faf5;border-color:#c8e8d6;color:' + ACCENT_DARK + '}'
    + '.fbx{position:fixed;inset:0;z-index:70;display:flex;align-items:center;justify-content:center;padding:18px}'
    + '.fbx[hidden]{display:none}'
    + '.fbx-bd{position:absolute;inset:0;background:rgba(28,38,33,.42);backdrop-filter:blur(3px);opacity:0;transition:opacity .18s}'
    + '.fbx.on .fbx-bd{opacity:1}'
    + '.fbx-card{position:relative;width:min(100%,452px);max-height:min(90dvh,640px);overflow:auto;background:#fffdf8;'
    + 'border:1px solid #e9e3d7;border-radius:22px;box-shadow:0 24px 60px rgba(28,38,33,.24);padding:20px 20px 18px;'
    + 'transform:translateY(10px) scale(.985);opacity:0;transition:transform .2s cubic-bezier(.22,.8,.28,1),opacity .18s;'
    + 'font-family:-apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Malgun Gothic","Noto Sans KR",system-ui,sans-serif;color:#23302a}'
    + '.fbx.on .fbx-card{transform:none;opacity:1}'
    + '.fbx-x{position:absolute;right:12px;top:12px;width:32px;height:32px;display:grid;place-items:center;border:0;border-radius:50%;'
    + 'background:transparent;color:#7b8780;font-size:15px;line-height:1;cursor:pointer}'
    + '.fbx-x:hover{background:#f1ede3;color:#23302a}'
    + '.fbx-head{display:flex;align-items:flex-start;gap:11px;padding-right:30px}'
    + '.fbx-emoji{flex:0 0 auto;width:40px;height:40px;display:grid;place-items:center;border-radius:14px;font-size:20px;'
    + 'background:#dcf5e8;border:1px solid #c8e8d6}'
    + '.fbx-title{margin:1px 0 2px;font-size:18px;font-weight:800;letter-spacing:-.03em}'
    + '.fbx-sub{margin:0;font-size:12px;line-height:1.5;color:#7b8780}'
    + '.fbx-form{margin-top:16px}'
    + '.fbx-cats{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:13px}'
    + '.fbx-chip{padding:7px 12px;border:1px solid #e6e1d6;border-radius:999px;background:#fff;color:#46534c;font:inherit;'
    + 'font-size:12.5px;font-weight:700;cursor:pointer;transition:background .12s,color .12s,border-color .12s}'
    + '.fbx-chip:hover{background:#f7f3ea}'
    + '.fbx-chip.on{background:' + ACCENT + ';border-color:' + ACCENT + ';color:#fff}'
    + '.fbx-lbl{display:block;font-size:12.5px;font-weight:800;color:#46534c;margin-bottom:6px}'
    + '.fbx-ta{display:block;width:100%;min-height:118px;resize:vertical;padding:12px 13px;border:1px solid #e2dcd0;border-radius:14px;'
    + 'background:#fff;color:#23302a;font:inherit;font-size:14px;line-height:1.6}'
    + '.fbx-ta::placeholder{color:#a7a196}'
    + '.fbx-ta:focus{outline:none;border-color:' + ACCENT + ';box-shadow:0 0 0 3px rgba(23,160,106,.16)}'
    + '.fbx-meta{display:flex;justify-content:flex-end;margin-top:5px}'
    + '.fbx-count{font-size:11px;color:#a7a196;font-variant-numeric:tabular-nums}'
    + '.fbx-count.over{color:#b3261e;font-weight:700}'
    + '.fbx-err{margin:8px 0 0;padding:9px 11px;border-radius:11px;background:#fdeceb;border:1px solid #f6cfcb;color:#b3261e;font-size:12.5px;line-height:1.5}'
    + '.fbx-send{display:block;width:100%;margin-top:14px;padding:13px 16px;border:0;border-radius:14px;background:' + ACCENT + ';color:#fff;'
    + 'font:inherit;font-size:14.5px;font-weight:800;letter-spacing:-.01em;cursor:pointer;transition:background .12s,transform .1s}'
    + '.fbx-send:hover{background:' + ACCENT_DARK + '}'
    + '.fbx-send:active{transform:translateY(1px)}'
    + '.fbx-send[disabled]{background:#b9c6bf;cursor:default;transform:none}'
    + '.fbx-note{margin:9px 0 0;text-align:center;font-size:11px;color:#a7a196}'
    + '.fbx-done{padding:14px 2px 4px;text-align:center}'
    + '.fbx-done-ico{width:56px;height:56px;margin:0 auto 12px;display:grid;place-items:center;border-radius:50%;font-size:26px;'
    + 'background:#dcf5e8;border:1px solid #c8e8d6}'
    + '.fbx-done-tx{margin:0 auto;max-width:330px;font-size:15px;line-height:1.65;font-weight:700;color:#0f7d52;letter-spacing:-.01em}'
    + '.fbx-done .fbx-send{margin-top:18px}'
    + '.fbx button:focus-visible,.fbx a:focus-visible{outline:2px solid ' + ACCENT_DARK + ';outline-offset:2px}'
    + '@media (max-width:560px){.fbx{align-items:flex-end;padding:0}'
    + '.fbx-card{width:100%;max-width:none;max-height:92dvh;border-radius:20px 20px 0 0;border-width:1px 0 0;'
    + 'padding:18px 16px calc(16px + env(safe-area-inset-bottom))}'
    + '.fbx-fab{right:12px;bottom:calc(12px + env(safe-area-inset-bottom));padding:10px 14px;font-size:13px}}'
    + '@media (prefers-reduced-motion:reduce){.fbx-card,.fbx-bd,.fbx-fab{transition:none}}';

  var root, form, ta, count, err, chipWrap, donePanel, sendBtn, lastFocus, curCat = CATS[0];

  function ensureDom() {
    if (root) return;
    var style = el('style');
    style.textContent = CSS;
    document.head.appendChild(style);

    root = el('div', 'fbx');
    root.hidden = true;
    root.innerHTML = ''
      + '<div class="fbx-bd" data-fbx-close></div>'
      + '<div class="fbx-card" role="dialog" aria-modal="true" aria-labelledby="fbxTitle">'
      + '  <button class="fbx-x" type="button" aria-label="닫기" data-fbx-close>✕</button>'
      + '  <div class="fbx-head">'
      + '    <span class="fbx-emoji" aria-hidden="true">💬</span>'
      + '    <div>'
      + '      <h2 class="fbx-title" id="fbxTitle">비밀 의견함</h2>'
      + '      <p class="fbx-sub">이름·연락처 없이 익명으로 남겨 주세요. 운영자만 봅니다.</p>'
      + '    </div>'
      + '  </div>'
      + '  <form class="fbx-form" novalidate>'
      + '    <div class="fbx-cats" role="group" aria-label="의견 종류"></div>'
      + '    <label class="fbx-lbl" for="fbxMsg">하고 싶은 말</label>'
      + '    <textarea id="fbxMsg" class="fbx-ta" maxlength="' + MAX + '" rows="5" placeholder="불편했던 점, 틀린 정보, 있으면 좋겠는 기능… 편하게 적어 주세요."></textarea>'
      + '    <div class="fbx-meta"><span class="fbx-count" aria-live="polite">0 / ' + MAX + '</span></div>'
      + '    <p class="fbx-err" role="alert" hidden></p>'
      + '    <button class="fbx-send" type="submit">의견 보내기</button>'
      + '    <p class="fbx-note">보낸 의견은 다른 사람에게 보이지 않아요.</p>'
      + '  </form>'
      + '  <div class="fbx-done" hidden>'
      + '    <div class="fbx-done-ico" aria-hidden="true">🐾</div>'
      + '    <p class="fbx-done-tx">' + DONE_TEXT + '</p>'
      + '    <button class="fbx-send" type="button" data-fbx-close>닫기</button>'
      + '  </div>'
      + '</div>';
    document.body.appendChild(root);

    form = root.querySelector('.fbx-form');
    ta = root.querySelector('.fbx-ta');
    count = root.querySelector('.fbx-count');
    err = root.querySelector('.fbx-err');
    chipWrap = root.querySelector('.fbx-cats');
    donePanel = root.querySelector('.fbx-done');
    sendBtn = form.querySelector('.fbx-send');

    CATS.forEach(function (name, i) {
      var b = el('button', 'fbx-chip' + (i === 0 ? ' on' : ''), name);
      b.type = 'button';
      b.setAttribute('data-cat', name);
      b.setAttribute('aria-pressed', i === 0 ? 'true' : 'false');
      chipWrap.appendChild(b);
    });

    chipWrap.addEventListener('click', function (e) {
      var b = e.target.closest('.fbx-chip');
      if (!b) return;
      curCat = b.getAttribute('data-cat');
      Array.prototype.forEach.call(chipWrap.children, function (c) {
        var on = c === b;
        c.classList.toggle('on', on);
        c.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    });

    ta.addEventListener('input', function () {
      var n = ta.value.length;
      count.textContent = n + ' / ' + MAX;
      count.classList.toggle('over', n > MAX);
      hideErr();
    });

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      submit();
    });

    root.addEventListener('click', function (e) {
      if (e.target.closest('[data-fbx-close]')) close();
    });

    root.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { e.stopPropagation(); close(); return; }
      if (e.key !== 'Tab') return;
      var f = root.querySelectorAll('button, textarea, [href], input, select');
      var vis = Array.prototype.filter.call(f, function (n) { return !n.disabled && n.offsetParent !== null; });
      if (!vis.length) return;
      var first = vis[0], last = vis[vis.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
  }

  function hideErr() { err.hidden = true; err.textContent = ''; }
  function showErr(msg) { err.textContent = msg; err.hidden = false; }

  function reset() {
    form.hidden = false;
    donePanel.hidden = true;
    ta.value = '';
    count.textContent = '0 / ' + MAX;
    count.classList.remove('over');
    sendBtn.disabled = false;
    sendBtn.textContent = '의견 보내기';
    hideErr();
  }

  function open() {
    ensureDom();
    lastFocus = document.activeElement;
    reset();
    root.hidden = false;
    requestAnimationFrame(function () { root.classList.add('on'); });
    document.documentElement.style.overflow = 'hidden';
    setTimeout(function () { try { ta.focus({ preventScroll: true }); } catch (e) { ta.focus(); } }, 60);
  }

  function close() {
    if (!root || root.hidden) return;
    root.classList.remove('on');
    document.documentElement.style.overflow = '';
    setTimeout(function () { root.hidden = true; }, 180);
    if (lastFocus && lastFocus.focus) { try { lastFocus.focus({ preventScroll: true }); } catch (e) {} }
  }

  function submit() {
    var msg = ta.value.trim();
    if (!msg) { showErr('하고 싶은 말을 적어 주세요.'); ta.focus(); return; }
    if (msg.length > MAX) { showErr('의견은 ' + MAX + '자까지 보낼 수 있어요. 지금은 ' + msg.length + '자예요.'); ta.focus(); return; }

    sendBtn.disabled = true;
    sendBtn.textContent = '보내는 중…';
    hideErr();

    fetch(ENDPOINT + '/rest/v1/feedback', {
      method: 'POST',
      headers: {
        'apikey': PUBLIC_KEY,
        'Authorization': 'Bearer ' + PUBLIC_KEY,
        'Content-Type': 'application/json',
        'Prefer': 'return=minimal'
      },
      body: JSON.stringify({ site: SITE, category: curCat, message: msg })
    }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      form.hidden = true;
      donePanel.hidden = false;
      var okBtn = donePanel.querySelector('.fbx-send');
      if (okBtn) { try { okBtn.focus({ preventScroll: true }); } catch (e) {} }
    }).catch(function () {
      sendBtn.disabled = false;
      sendBtn.textContent = '의견 보내기';
      showErr('지금은 의견을 보낼 수 없어요. 잠시 뒤 다시 시도해 주세요.');
    });
  }

  function bindTriggers() {
    var triggers = document.querySelectorAll('[data-feedback-open]');
    Array.prototype.forEach.call(triggers, function (t) {
      t.addEventListener('click', function (e) { e.preventDefault(); open(); });
    });
    if (!triggers.length && !CFG.noFab) {
      var fab = el('button', 'fbx-fab');
      fab.type = 'button';
      fab.innerHTML = '<span aria-hidden="true">💬</span><span>비밀 의견함</span>';
      fab.setAttribute('aria-haspopup', 'dialog');
      fab.addEventListener('click', open);
      document.body.appendChild(fab);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindTriggers);
  else bindTriggers();

  window.openFeedback = open;
})();
