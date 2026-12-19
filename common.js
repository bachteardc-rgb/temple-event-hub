/* 사찰 행사 신청·관리 (범용판) — 신청 페이지와 관리자 페이지가 함께 쓰는 공통 스크립트 */
(function () {
  'use strict';

  // ---------------------------------------------------------------------------
  // 기본 도우미
  // ---------------------------------------------------------------------------

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function show(el) { if (el) el.hidden = false; }
  function hide(el) { if (el) el.hidden = true; }

  function esc(v) {
    return String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, function (ch) {
      if (ch === '&') return '&amp;';
      if (ch === '<') return '&lt;';
      if (ch === '>') return '&gt;';
      if (ch === '"') return '&quot;';
      return '&#39;';
    });
  }

  function comma(n) {
    var v = Math.round(Number(n) || 0);
    var neg = v < 0;
    var s = String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (neg ? '-' : '') + s;
  }
  function won(n) { return comma(n) + '원'; }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function pad3(n) { var s = String(n); return s.length >= 3 ? s : ('000' + s).slice(-3); }

  function nowStamp(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function todayStr(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function isValidDateStr(str) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(str || ''));
    if (!m) return false;
    var y = parseInt(m[1], 10), mo = parseInt(m[2], 10), d = parseInt(m[3], 10);
    if (mo < 1 || mo > 12 || d < 1) return false;
    var days = new Date(y, mo, 0).getDate();
    return d <= days;
  }

  function onlyDigits(v) { return String(v === null || v === undefined ? '' : v).replace(/\D/g, ''); }

  /* 휴대폰 뒤 8자리 → 0000-0000 (010으로 시작하는 11자리를 붙여 넣으면 앞 010은 떼고 받는다) */
  function phone8(v) {
    var d = onlyDigits(v);
    if (d.length >= 11 && d.slice(0, 3) === '010') d = d.slice(3);
    d = d.slice(0, 8);
    if (d.length <= 4) return d;
    return d.slice(0, 4) + '-' + d.slice(4);
  }
  /* 입력값(뒤 8자리 또는 전체 번호) → 010 + 가운데 - 가 들어간 휴대폰 번호로 맞춘다 */
  function toPhone(v) {
    var d = onlyDigits(v);
    if (d.length === 11 && d.slice(0, 3) === '010') return '010-' + d.slice(3, 7) + '-' + d.slice(7, 11);
    if (d.length === 8) return '010-' + d.slice(0, 4) + '-' + d.slice(4, 8);
    return String(v || '').trim();
  }
  function isValidPhone(v) { return /^01[016789]-\d{3,4}-\d{4}$/.test(String(v || '').trim()); }

  /* 주민등록번호 13자리 → 000000-0000000 */
  function rrn13(v) {
    var d = onlyDigits(v).slice(0, 13);
    if (d.length <= 6) return d;
    return d.slice(0, 6) + '-' + d.slice(6);
  }
  function isValidRrn(v) { return /^\d{6}-\d{7}$/.test(String(v || '').trim()); }

  /* 이미지 주소로 써도 되는 것만 통과 (http/https, data:image) */
  function safeUrl(u) {
    var s = String(u || '').trim();
    if (/^https?:\/\//i.test(s)) return s;
    if (/^data:image\/(png|jpe?g|gif|webp|svg\+xml);/i.test(s)) return s;
    return '';
  }

  // ---------------------------------------------------------------------------
  // 이름표
  // ---------------------------------------------------------------------------

  var TYPE_LABEL = { family_kids: '가족·아동', individual: '개인·성인', prayer: '기도·접수', bus: '이동·좌석' };
  var FEE_LABEL = { free: '무료', fixed: '정액', tiered: '차등', donation: '자율보시금' };
  var STATUS_LABEL = { open: '접수중', closed: '마감', upcoming: '예정', archived: '종료·보관' };
  var ROLE_LABEL = { family_kids: '아동', individual: '신청자', prayer: '명단', bus: '신청자' };

  function typeLabel(t) { return TYPE_LABEL[t] || t || ''; }
  function feeLabel(t) { return FEE_LABEL[t] || t || ''; }
  function statusLabel(s) { return STATUS_LABEL[s] || s || ''; }
  function statusClass(s) {
    if (s === 'open') return 'pill--open';
    if (s === 'upcoming') return 'pill--upcoming';
    if (s === 'archived') return 'pill--archived';
    return 'pill--closed';
  }
  function payClass(status) {
    if (status === '입금확인') return 'tog--green';
    if (status === '취소·환불') return 'tog--gray';
    return 'tog--rose';
  }
  function attClass(att) { return att === '출석' ? 'tog--green' : 'tog--rose'; }
  function attLabel(att) { return att === '출석' ? '출석(수령)' : '미출석'; }

  /* 차등 참가비 기준 문자열("동참:30000\n영가:50000") → { 동참: 30000, ... } */
  function parseTiers(text) {
    var map = {};
    String(text || '').split(/\n|,/).forEach(function (line) {
      var m = /^\s*([^:：]+?)\s*[:：]\s*([0-9,]+)\s*$/.exec(line);
      if (!m) return;
      map[m[1].trim()] = parseInt(m[2].replace(/,/g, ''), 10) || 0;
    });
    return map;
  }

  function feeMainText(ev) {
    if (!ev) return '';
    if (ev.feeType === 'free') return '무료';
    if (ev.feeType === 'donation') return '자율보시금';
    if (ev.feeType === 'tiered') return '차등 접수';
    var unit = ev.type === 'family_kids' ? '아동 1명' : ev.type === 'bus' ? '1인 (버스 인원)' : '1인';
    return won(ev.feeAmount) + ' / ' + unit;
  }

  function boardingList(ev) {
    var raw = String((ev && ev.boardingPlaces) || '').trim();
    if (!raw) return ['사찰 정문', '시내 중심가'];
    return raw.split(/[\n,]/).map(function (s) { return s.trim(); }).filter(Boolean);
  }

  // ---------------------------------------------------------------------------
  // 서버 연결
  //   1순위 Supabase RPC (/rest/v1/rpc/teh_api)
  //   2순위 Apps Script /exec  (TEH_SUPABASE_* 가 비어 있을 때)
  //   둘 다 없으면 내장 체험 모드
  // ---------------------------------------------------------------------------

  function supabaseUrl() { return String(window.TEH_SUPABASE_URL || '').trim().replace(/\/+$/, ''); }
  function supabaseKey() { return String(window.TEH_SUPABASE_ANON_KEY || '').trim(); }
  function isSupabase() { return !!(supabaseUrl() && supabaseKey()); }
  function gasUrl() { return String(window.TEH_GAS_URL || '').trim(); }
  function isGas() { return !isSupabase() && !!gasUrl(); }
  function hasServer() { return isSupabase() || isGas(); }
  function serverLabel() {
    if (isSupabase()) return 'Supabase 연동';
    if (isGas()) return '구글 시트 연동';
    return '체험 모드';
  }

  function mergeResult(data) {
    var merged = { ok: true };
    Object.keys(data).forEach(function (k) {
      if (k !== 'data' && k !== 'ok') merged[k] = data[k];
    });
    if (data.data && typeof data.data === 'object') {
      Object.keys(data.data).forEach(function (k) { merged[k] = data.data[k]; });
    }
    return merged;
  }

  function callApi(action, payload) {
    payload = payload || {};
    if (!hasServer()) {
      if (!window.TEH_DEMO || typeof window.TEH_DEMO.api !== 'function') {
        return Promise.resolve({ ok: false, message: '체험 모듈을 불러오지 못했습니다. 페이지를 새로고침해 주세요.' });
      }
      try {
        var out = window.TEH_DEMO.api(action, payload);
        if (out && typeof out.then === 'function') return out;
        return Promise.resolve(out);
      } catch (e) {
        return Promise.resolve({ ok: false, message: (e && e.message) || '체험 처리 중 문제가 생겼습니다.' });
      }
    }

    if (isSupabase()) {
      var key = supabaseKey();
      return fetch(supabaseUrl() + '/rest/v1/rpc/teh_api', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': key,
          'Authorization': 'Bearer ' + key
        },
        body: JSON.stringify({ p_action: action, p_payload: payload })
      }).then(function (resp) {
        return resp.text().then(function (txt) {
          var data = null;
          try { data = JSON.parse(txt); } catch (e1) { data = null; }
          if (!data || typeof data !== 'object') {
            if (!resp.ok) throw new Error('서버 응답이 올바르지 않습니다 (HTTP ' + resp.status + ').');
            throw new Error('서버 응답을 읽지 못했습니다. 잠시 후 다시 시도해 주세요.');
          }
          if (data.ok === true) return mergeResult(data);
          if (data.ok === false) return { ok: false, code: data.code, message: data.message || data.error || '요청을 처리하지 못했습니다.' };
          if (!resp.ok) throw new Error(data.message || ('서버 응답이 올바르지 않습니다 (HTTP ' + resp.status + ').'));
          return { ok: false, code: data.code, message: data.message || '요청을 처리하지 못했습니다.' };
        });
      });
    }

    return fetch(gasUrl(), {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'api', args: [action, payload] })
    }).then(function (resp) {
      if (!resp.ok) throw new Error('서버 응답이 올바르지 않습니다 (HTTP ' + resp.status + ').');
      return resp.text();
    }).then(function (txt) {
      var data = null;
      try { data = JSON.parse(txt); } catch (e1) { data = null; }
      if (!data || typeof data !== 'object') throw new Error('서버 응답을 읽지 못했습니다. 잠시 후 다시 시도해 주세요.');
      if (data.ok === true) return mergeResult(data);
      return { ok: false, code: data.code, message: data.message || data.error || '요청을 처리하지 못했습니다.' };
    });
  }

  // ---------------------------------------------------------------------------
  // 알림·모달
  // ---------------------------------------------------------------------------

  var toastTimer = null;
  function toast(msg, isErr) {
    var el = $('#toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'toast';
      el.className = 'toast';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.className = 'toast ' + (isErr ? 'err' : 'ok');
    el.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 3600);
  }

  function modalEls() {
    var m = $('#modal');
    if (!m) return null;
    return { root: m, title: $('#modalTitle', m), body: $('#modalBody', m), actions: $('#modalActions', m) };
  }

  var modalOnClose = null;

  function closeModal() {
    var m = modalEls();
    if (!m) return;
    m.root.hidden = true;
    m.body.innerHTML = '';
    m.actions.innerHTML = '';
    var fn = modalOnClose;
    modalOnClose = null;
    if (fn) {
      try { fn(); } catch (e) { /* 무시 */ }
    }
  }

  function openModal(opts) {
    var m = modalEls();
    if (!m) return;
    opts = opts || {};
    modalOnClose = (typeof opts.onClose === 'function') ? opts.onClose : null;
    m.title.textContent = opts.title || '';
    m.body.innerHTML = opts.body || '';
    m.actions.innerHTML = '';
    (opts.actions || []).forEach(function (a) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn ' + (a.cls || 'btn--ghost');
      if (a.id) b.id = a.id;
      if (a.disabled) b.disabled = true;
      b.textContent = a.label;
      b.addEventListener('click', function () { if (a.onClick) a.onClick(); });
      m.actions.appendChild(b);
    });
    m.root.hidden = false;
    if (opts.onOpen) {
      try { opts.onOpen(m.root); } catch (e) { /* 무시 */ }
    }
  }

  function infoDialog(title, bodyHtml) {
    openModal({
      title: title,
      body: bodyHtml,
      actions: [{ label: '확인', cls: '', onClick: closeModal }]
    });
  }

  function confirmDialog(title, message, okLabel, onOk) {
    openModal({
      title: title,
      body: '<p>' + esc(message) + '</p>',
      actions: [
        { label: '취소', cls: 'btn--ghost', onClick: closeModal },
        { label: okLabel || '확인', cls: '', onClick: function () { closeModal(); if (onOk) onOk(); } }
      ]
    });
  }

  function copyText(text) {
    text = String(text || '');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return fallbackCopy(text); });
    }
    return Promise.resolve(fallbackCopy(text));
  }
  function fallbackCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', 'readonly');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return !!ok;
    } catch (e) { return false; }
  }

  function downloadFile(filename, content, mime) {
    var blob = new Blob([content], { type: mime || 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      try { document.body.removeChild(a); } catch (e) { /* 무시 */ }
      URL.revokeObjectURL(url);
    }, 1200);
  }

  // 모달 바깥 클릭·ESC 닫기 (한 번만 연결)
  document.addEventListener('click', function (e) {
    var m = $('#modal');
    if (m && !m.hidden && e.target === m) closeModal();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    var m = $('#modal');
    if (m && !m.hidden) { closeModal(); return; }
    var pm = $('#posterModal');
    if (pm && !pm.hidden) pm.hidden = true;
  });

  window.TEH = {
    $: $, $$: $$, show: show, hide: hide, esc: esc, comma: comma, won: won,
    pad2: pad2, pad3: pad3, nowStamp: nowStamp, todayStr: todayStr, isValidDateStr: isValidDateStr,
    onlyDigits: onlyDigits, phone8: phone8, toPhone: toPhone, isValidPhone: isValidPhone,
    rrn13: rrn13, isValidRrn: isValidRrn, safeUrl: safeUrl,
    TYPE_LABEL: TYPE_LABEL, FEE_LABEL: FEE_LABEL, STATUS_LABEL: STATUS_LABEL, ROLE_LABEL: ROLE_LABEL,
    typeLabel: typeLabel, feeLabel: feeLabel, statusLabel: statusLabel, statusClass: statusClass,
    payClass: payClass, attClass: attClass, attLabel: attLabel, parseTiers: parseTiers,
    feeMainText: feeMainText, boardingList: boardingList,
    supabaseUrl: supabaseUrl, supabaseKey: supabaseKey, isSupabase: isSupabase,
    gasUrl: gasUrl, isGas: isGas, hasServer: hasServer, serverLabel: serverLabel, callApi: callApi,
    toast: toast, openModal: openModal, closeModal: closeModal, infoDialog: infoDialog, confirmDialog: confirmDialog,
    copyText: copyText, downloadFile: downloadFile
  };
})();
