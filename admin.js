/* 사찰 행사 신청·관리 (범용판) — 관리자·직원 페이지 스크립트 */
(function () {
  'use strict';

  var $ = TEH.$, $$ = TEH.$$, esc = TEH.esc, comma = TEH.comma, won = TEH.won,
    show = TEH.show, hide = TEH.hide, toast = TEH.toast, openModal = TEH.openModal, closeModal = TEH.closeModal,
    infoDialog = TEH.infoDialog, confirmDialog = TEH.confirmDialog, callApi = TEH.callApi,
    hasServer = TEH.hasServer, copyText = TEH.copyText, downloadFile = TEH.downloadFile,
    onlyDigits = TEH.onlyDigits, phone8 = TEH.phone8, rrn13 = TEH.rrn13, todayStr = TEH.todayStr, nowStamp = TEH.nowStamp,
    statusLabel = TEH.statusLabel, statusClass = TEH.statusClass, typeLabel = TEH.typeLabel, feeLabel = TEH.feeLabel,
    payClass = TEH.payClass, attClass = TEH.attClass, attLabel = TEH.attLabel, parseTiers = TEH.parseTiers, safeUrl = TEH.safeUrl;

  var TOKEN_KEY = 'teh_token_v1';

  var ALL_TABS = [
    { id: 'stats', label: '통계' },
    { id: 'roster', label: '전체 명단' },
    { id: 'payments', label: '입금내역서' },
    { id: 'waitlist', label: '대기자 명단' },
    { id: 'report', label: '보고서' },
    { id: 'events', label: '행사 관리', adminOnly: true },
    { id: 'privacy', label: '개인정보·보관', adminOnly: true },
    { id: 'accounts', label: '계정 관리', adminOnly: true },
    { id: 'settings', label: '설정', adminOnly: true }
  ];

  var state = {
    token: null,
    user: null,
    events: [],
    settings: {},
    archives: [],
    sheetUrl: '',
    eventId: null,
    eventData: null,
    tab: 'stats',
    // 전체 명단
    rosterQuery: '',
    rosterPay: 'all',
    rosterAtt: 'all',
    rosterSort: 'createdAt',
    rosterDir: 'desc',
    rosterRrn: false,
    // 입금내역서
    payQuery: '',
    // 보고서
    reportRrn: false,
    // 행사 관리
    editNew: false,
    editId: null,
    editorPoster: '',
    // 계정
    accounts: null
  };

  function el(id) { return document.getElementById(id); }
  function val(id) { var e = el(id); return e ? e.value : ''; }
  function isAdmin() { return !!(state.user && state.user.role === '관리자'); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function byAppNo(a, b) { return String(a.appNo).localeCompare(String(b.appNo)); }
  function byWaitNo(a, b) { return String(a.waitNo).localeCompare(String(b.waitNo)); }

  function currentEventFromState() {
    for (var i = 0; i < state.events.length; i++) if (state.events[i].id === state.eventId) return state.events[i];
    return null;
  }
  function findApp(appNo) {
    if (!state.eventData) return null;
    return (state.eventData.applications || []).filter(function (a) { return a.appNo === appNo; })[0] || null;
  }
  function findAccount(id) {
    return (state.accounts || []).filter(function (a) { return a.id === id; })[0] || null;
  }

  // ---------------------------------------------------------------------------
  // 토큰 저장
  // ---------------------------------------------------------------------------

  function getStoredToken() {
    try { return sessionStorage.getItem(TOKEN_KEY) || null; } catch (e) { return state.token; }
  }
  function setStoredToken(t) {
    state.token = t || null;
    try {
      if (t) sessionStorage.setItem(TOKEN_KEY, t);
      else sessionStorage.removeItem(TOKEN_KEY);
    } catch (e) { /* 저장소를 못 쓰면 메모리에만 둡니다 */ }
  }

  // ---------------------------------------------------------------------------
  // 시작
  // ---------------------------------------------------------------------------

  document.addEventListener('DOMContentLoaded', init);

  function init() {
    bindHeader();
    bindTabDelegation();
    bindReportModal();

    var t = getStoredToken();
    if (t) {
      state.token = t;
      resumeSession();
    } else {
      openLogin();
      // 로그인 입력하는 동안 서버를 미리 깨워 첫 응답 시간을 줄인다. (Apps Script 전용 · Supabase는 깨울 필요 없음)
      if (TEH.isGas()) {
        try { fetch(TEH.gasUrl(), { method: 'GET', mode: 'no-cors', cache: 'no-store' }).catch(function () {}); } catch (e) { /* 무시 */ }
      }
    }
  }

  function bindHeader() {
    var loginForm = el('loginForm');
    if (loginForm) loginForm.addEventListener('submit', onLoginSubmit);
    el('refreshBtn').addEventListener('click', onManualRefresh);
    el('pwBtn').addEventListener('click', openChangePassword);
    el('logoutBtn').addEventListener('click', onLogout);
    el('eventSelect').addEventListener('change', onEventSelectChange);
    el('tabs').addEventListener('click', function (e) {
      var tab = e.target.closest ? e.target.closest('.tab') : null;
      if (tab) switchTab(tab.getAttribute('data-tab'));
    });
  }

  function bindReportModal() {
    el('reportCloseBtn').addEventListener('click', function () { el('reportModal').hidden = true; });
    el('reportPrintBtn').addEventListener('click', printReport);
    el('reportModal').addEventListener('click', function (e) { if (e.target === el('reportModal')) el('reportModal').hidden = true; });
  }

  function bindTabDelegation() {
    var host = el('tabContent');
    host.addEventListener('click', onTabClick);
    host.addEventListener('input', onTabInput);
    host.addEventListener('change', onTabChange);
    host.addEventListener('submit', onTabSubmit);
  }

  function errToast(res) {
    if (res && res.code === 'AUTH') { handleAuthExpired(res.message); return; }
    toast((res && res.message) || '처리하지 못했습니다.', true);
  }
  function netErr() { toast('서버와 통신하지 못했습니다. 잠시 후 다시 시도해 주세요.', true); }

  // ---------------------------------------------------------------------------
  // 로그인 · 세션
  // ---------------------------------------------------------------------------

  function openLogin(msg) {
    hide(el('staffView'));
    hide(el('adminTop'));
    show(el('loginView'));
    var a = el('loginAlert');
    if (msg) { a.hidden = false; a.textContent = msg; } else { a.hidden = true; a.textContent = ''; }
    el('loginForm').reset();
    var btn = el('loginSubmitBtn');
    btn.disabled = false;
    btn.textContent = '로그인';
    el('loginHint').textContent = TEH.isSupabase()
      ? '계정은 관리자가 부여합니다. 초기 비밀번호와 계정 관리는 README.md · supabase/schema.sql 안내를 확인해 주세요.'
      : hasServer()
      ? '계정은 관리자가 부여합니다. 초기 비밀번호와 계정 관리는 gas/배포_안내.md를 확인해 주세요.'
      : '체험 모드에서 동작 중입니다. admin 또는 직원1~직원10 / 비밀번호 temple1234 로 들어올 수 있습니다.';
    setTimeout(function () { try { el('loginId').focus(); } catch (e) { /* 무시 */ } }, 30);
  }

  function onLoginSubmit(e) {
    e.preventDefault();
    var id = el('loginId').value.trim();
    var pw = el('loginPw').value;
    var alertEl = el('loginAlert');
    alertEl.hidden = true;
    if (!id || !pw) {
      alertEl.hidden = false;
      alertEl.textContent = '아이디와 비밀번호를 모두 입력해 주세요.';
      return;
    }
    var btn = el('loginSubmitBtn');
    btn.disabled = true;
    btn.textContent = '로그인 중...';
    var wantEvent = new URLSearchParams(location.search).get('event') || '';
    callApi('login', { id: id, password: pw, includeAll: true, eventId: wantEvent }).then(function (res) {
      if (res && res.ok) {
        setStoredToken(res.token);
        state.user = res.user;
        state.tab = 'stats';
        state.eventId = null;
        state.accounts = null;
        if (res.adminData) {
          applyAdminData(res.adminData);
          if (res.eventData && res.eventData.event && res.eventData.event.id === state.eventId) {
            state.eventData = res.eventData;
            renderEventSelect();
            showStaff();
            btn.disabled = false;
            btn.textContent = '로그인';
            return;
          }
          btn.textContent = '불러오는 중...';
          return refreshEventData().then(function () {
            btn.disabled = false;
            btn.textContent = '로그인';
            showStaff();
          });
        }
        btn.textContent = '불러오는 중...';
        return bootWithSession().then(function () {
          btn.disabled = false;
          btn.textContent = '로그인';
        });
      }
      btn.disabled = false;
      btn.textContent = '로그인';
      alertEl.hidden = false;
      alertEl.textContent = (res && res.message) || '로그인하지 못했습니다.';
    }).catch(function () {
      btn.disabled = false;
      btn.textContent = '로그인';
      alertEl.hidden = false;
      alertEl.textContent = '서버와 통신하지 못했습니다. 잠시 후 다시 시도해 주세요.';
    });
  }

  function resumeSession() {
    bootWithSession().catch(function () {
      setStoredToken(null);
      openLogin('서버와 연결하지 못했습니다. 잠시 후 다시 로그인해 주세요.');
    });
  }

  function bootWithSession() {
    return callApi('getAdminData', { token: state.token }).then(function (res) {
      if (!res || !res.ok) {
        setStoredToken(null);
        openLogin((res && res.message) || '로그인이 만료되었습니다. 다시 로그인해 주세요.');
        return;
      }
      applyAdminData(res);
      return refreshEventData().then(function () { showStaff(); });
    });
  }

  function applyAdminData(res) {
    state.user = res.user;
    state.events = res.events || [];
    state.settings = res.settings || {};
    state.archives = res.archives || [];
    state.sheetUrl = res.sheetUrl || '';
    if (!state.eventId || !state.events.some(function (e) { return e.id === state.eventId; })) {
      state.eventId = pickDefaultEventId();
    }
  }

  function pickDefaultEventId() {
    var params = new URLSearchParams(location.search);
    var want = params.get('event');
    if (want && state.events.some(function (e) { return e.id === want; })) return want;
    var active = state.events.filter(function (e) { return e.status !== 'archived'; })[0];
    return active ? active.id : (state.events[0] ? state.events[0].id : null);
  }

  function refreshEventData() {
    if (!state.eventId) { state.eventData = null; return Promise.resolve(false); }
    var eventId = state.eventId;
    return callApi('getEventData', { token: state.token, eventId: eventId }).then(function (res) {
      if (eventId !== state.eventId) return false; // 그사이 다른 행사를 골랐으면 무시
      if (!res || !res.ok) {
        if (res && res.code === 'AUTH') { handleAuthExpired(res.message); return false; }
        toast((res && res.message) || '행사 자료를 불러오지 못했습니다.', true);
        return false;
      }
      state.eventData = res;
      renderEventSelect();
      return true;
    });
  }

  function reloadAll() {
    return callApi('getAdminData', { token: state.token }).then(function (res) {
      if (!res || !res.ok) { errToast(res); return false; }
      applyAdminData(res);
      return refreshEventData().then(function (ok) {
        if (ok) { renderHeader(); renderTabs(); }
        return ok;
      });
    }).catch(function () { netErr(); return false; });
  }

  function showStaff() {
    hide(el('loginView'));
    show(el('adminTop'));
    show(el('staffView'));
    renderHeader();
    renderTabs();
    if (!getVisibleTabs().some(function (t) { return t.id === state.tab; })) state.tab = 'stats';
    renderTab();
    window.scrollTo(0, 0);
  }

  function onLogout() {
    var token = state.token;
    setStoredToken(null);
    state.user = null;
    state.eventData = null;
    state.events = [];
    state.accounts = null;
    if (token) {
      try { callApi('logout', { token: token }); } catch (e) { /* 무시 */ }
    }
    openLogin();
  }

  function handleAuthExpired(msg) {
    setStoredToken(null);
    state.user = null;
    state.accounts = null;
    state.eventData = null;
    openLogin(msg || '로그인이 만료되었습니다. 다시 로그인해 주세요.');
  }

  function onManualRefresh() {
    reloadAll().then(function (ok) {
      if (!ok) return;
      renderTab();
      toast('새로고침했습니다.');
    });
  }

  // ---------------------------------------------------------------------------
  // 상단 바 · 탭
  // ---------------------------------------------------------------------------

  function renderHeader() {
    var temple = (state.settings && state.settings.templeName) || '○○사찰';
    var mark = el('admTemple');
    if (mark) mark.textContent = temple;
    document.title = temple + ' 행사 신청·관리';
    if (state.user) {
      el('stUserName').textContent = state.user.name + ' (' + state.user.id + ')';
      var role = el('stUserRole');
      role.textContent = state.user.role;
      role.className = 'pill ' + (state.user.role === '관리자' ? 'pill--open' : 'pill--upcoming');
    }
    renderEventSelect();
  }

  function renderEventSelect() {
    var sel = el('eventSelect');
    if (!sel) return;
    sel.innerHTML = state.events.map(function (e) {
      return '<option value="' + esc(e.id) + '">' + esc(e.title) + ' [' + esc(statusLabel(e.status)) + ']</option>';
    }).join('');
    if (state.eventId) sel.value = state.eventId;
  }

  function getVisibleTabs() {
    var admin = isAdmin();
    return ALL_TABS.filter(function (t) { return !t.adminOnly || admin; });
  }

  function renderTabs() {
    var host = el('tabs');
    if (!host) return;
    var waitCount = 0;
    if (state.eventData && state.eventData.waitlist) {
      waitCount = state.eventData.waitlist.filter(function (w) { return w.status === '대기'; }).length;
    }
    host.innerHTML = getVisibleTabs().map(function (t) {
      var sel = t.id === state.tab;
      var label = t.id === 'waitlist' && waitCount ? (t.label + ' (' + waitCount + ')') : t.label;
      return '<button type="button" class="tab" role="tab" aria-selected="' + (sel ? 'true' : 'false') + '" data-tab="' + t.id + '">' + esc(label) + '</button>';
    }).join('');
  }

  function switchTab(id) {
    if (!getVisibleTabs().some(function (t) { return t.id === id; })) return;
    state.tab = id;
    if (id === 'events') {
      state.editNew = false;
      state.editId = state.eventId;
      var ev = (state.eventData && state.eventData.event) || currentEventFromState() || {};
      state.editorPoster = ev.poster || '';
    }
    renderTabs();
    renderTab();
  }

  function onEventSelectChange(e) {
    state.eventId = e.target.value;
    state.editNew = false;
    state.editId = null;
    state.editorPoster = '';
    state.rosterQuery = '';
    state.rosterPay = 'all';
    state.rosterAtt = 'all';
    state.payQuery = '';
    refreshEventData().then(function (ok) {
      if (!ok) return;
      if (state.tab === 'events') {
        state.editId = state.eventId;
        var ev = (state.eventData && state.eventData.event) || {};
        state.editorPoster = ev.poster || '';
      }
      renderTabs();
      renderTab();
    });
  }

  function renderTab() {
    var host = el('tabContent');
    if (!host) return;
    if (state.tab === 'accounts') { renderAccountsTab(host); return; }
    if (state.tab === 'settings') { renderSettingsTab(host); return; }
    if (!state.eventData) {
      host.innerHTML = '<div class="empty">표시할 행사 자료가 없습니다. 행사를 새로 만들거나 새로고침해 주세요.</div>';
      return;
    }
    if (state.tab === 'stats') renderStatsTab(host);
    else if (state.tab === 'roster') renderRosterTab(host);
    else if (state.tab === 'payments') renderPaymentsTab(host);
    else if (state.tab === 'waitlist') renderWaitlistTab(host);
    else if (state.tab === 'report') renderReportTab(host);
    else if (state.tab === 'events') renderEventsTab(host);
    else if (state.tab === 'privacy') renderPrivacyTab(host);
    else { state.tab = 'stats'; renderStatsTab(host); }
  }

  function emptyState(msg) { return '<div class="table-wrap"><div class="empty">' + esc(msg) + '</div></div>'; }

  // ---------------------------------------------------------------------------
  // 공통 집계·검색 도우미
  // ---------------------------------------------------------------------------

  function detailsByApp() {
    var map = {};
    ((state.eventData && state.eventData.details) || []).forEach(function (d) {
      (map[d.appNo] = map[d.appNo] || []).push(d);
    });
    return map;
  }

  function detailsSummary(app, dets) {
    dets = dets || [];
    if (app.type === 'family_kids') {
      return dets.filter(function (d) { return d.role === '아동'; }).map(function (d) {
        var meta = [d.gender, d.birth].filter(Boolean).join(', ');
        return d.name + (meta ? ' (' + meta + ')' : '') + (d.school ? ' · ' + d.school : '');
      }).join(' / ');
    }
    if (app.type === 'prayer') {
      return dets.map(function (d) { return d.role + ' ' + d.name + (d.extra ? ' (' + d.extra + ')' : ''); }).join(' / ');
    }
    if (dets[0]) return dets[0].extra || '';
    return '';
  }

  function hayFor(app, dets) {
    var parts = [app.appNo, app.eventTitle, app.applicantName, app.phone, onlyDigits(app.phone), app.depositor, app.depositDate, app.summary, app.wish, app.paymentStatus, attLabel(app.attended)];
    (dets || []).forEach(function (d) {
      parts.push(d.role, d.name, d.gender, d.birth, d.school, d.extra, d.phone, d.note);
    });
    return parts.join(' ').toLowerCase();
  }

  function computeStats(apps, details, waitlist, ev) {
    apps = apps || [];
    var active = apps.filter(function (a) { return a.paymentStatus !== '취소·환불'; });
    var cancelled = apps.filter(function (a) { return a.paymentStatus === '취소·환불'; });
    var paid = active.filter(function (a) { return a.paymentStatus === '입금확인'; });
    var unpaid = active.filter(function (a) { return a.paymentStatus === '미확인'; });
    var attended = active.filter(function (a) { return a.attended === '출석'; });
    function sum(list, key) { return list.reduce(function (s, a) { return s + (Number(a[key]) || 0); }, 0); }
    var head = sum(active, 'headcount');
    var cap = ev ? (Number(ev.capacity) || 0) : 0;
    var waits = (waitlist || []);
    return {
      totalCount: apps.length, activeCount: active.length, cancelledCount: cancelled.length,
      headcount: head, capacity: cap, remaining: Math.max(0, cap - head),
      pct: cap ? Math.min(100, Math.round((head / cap) * 1000) / 10) : 0,
      paidCount: paid.length, unpaidCount: unpaid.length,
      paidAmount: sum(paid, 'fee'), unpaidAmount: sum(unpaid, 'fee'), totalFee: sum(active, 'fee'),
      attendedCount: attended.length, notAttendedCount: active.length - attended.length,
      waitCount: waits.filter(function (w) { return w.status === '대기'; }).length, waitTotal: waits.length
    };
  }

  // ---------------------------------------------------------------------------
  // 1. 통계 탭
  // ---------------------------------------------------------------------------

  function renderStatsTab(host) {
    var d = state.eventData;
    var ev = d.event;
    var s = computeStats(d.applications, d.details, d.waitlist, ev);
    var recent = (d.applications || []).slice().sort(function (a, b) {
      return String(b.createdAt).localeCompare(String(a.createdAt));
    }).slice(0, 5);

    var html = '<div class="tab-head">' +
      '<div class="tab-head__title"><p class="eyebrow">STATISTICS</p>' +
        '<h2 class="tab-title">' + esc(ev.title) + ' <em>통계</em></h2>' +
        '<p class="tab-desc">' + esc(ev.schedule) + (ev.place ? ' · ' + esc(ev.place) : '') + ' <span class="pill ' + statusClass(ev.status) + '">' + esc(statusLabel(ev.status)) + '</span></p></div>' +
      '</div>' +
      '<div class="stat-grid">' +
        '<div class="stat-card"><span class="stat-card__label">신청 현황</span><span class="stat-card__value">' + comma(s.activeCount) + '<small>건</small></span><span class="stat-card__note">총 ' + comma(s.headcount) + '명' + (s.cancelledCount ? ' · 취소·환불 ' + comma(s.cancelledCount) + '건' : '') + '</span></div>' +
        '<div class="stat-card stat-card--flat"><span class="stat-card__label">정원 진행</span><span class="stat-card__value">' + s.pct + '<small>%</small></span><div class="progress stat-card__bar" role="img" aria-label="정원 대비 신청 인원"><i style="width:' + s.pct + '%"></i></div><span class="stat-card__note">' + comma(s.headcount) + ' / ' + comma(s.capacity) + '명 · 남은 자리 ' + comma(s.remaining) + '명</span></div>' +
        statCardButton('ok', '입금 확인액', won(s.paidAmount), s.paidCount + '건 · 누르면 확인 명단으로 이동', 'data-stat-go="pay" data-pay="입금확인"', '확인 명단 보기 →') +
        statCardButton('rose', '미확인액', won(s.unpaidAmount), s.unpaidCount + '건 · 누르면 미확인 명단으로 이동', 'data-stat-go="pay" data-pay="미확인"', '미확인 명단 보기 →') +
      '</div>' +
      '<div class="stat-grid" style="margin-top:14px">' +
        statCardButton('', '출석(수령)', comma(s.attendedCount) + '<small>명</small>', '미출석 ' + comma(s.notAttendedCount) + '명', 'data-stat-go="att" data-att="출석"', '출석 명단 보기 →') +
        statCardButton('', '미출석', comma(s.notAttendedCount) + '<small>명</small>', '누르면 미출석 명단으로 이동', 'data-stat-go="att" data-att="미출석"', '미출석 명단 보기 →') +
        statCardButton('flat', '대기자', comma(s.waitCount) + '<small>명</small>', '대기 중 · 전체 ' + s.waitTotal + '명', 'data-stat-go="wait"', '대기자 명단 보기 →') +
        '<div class="stat-card"><span class="stat-card__label">입금 합계 (취소 제외)</span><span class="stat-card__value">' + won(s.totalFee) + '</span><span class="stat-card__note">확인 ' + won(s.paidAmount) + ' · 미확인 ' + won(s.unpaidAmount) + '</span></div>' +
      '</div>';

    html += '<div class="panel"><div class="panel__title">최근 신청 <span class="panel__sub">최신 5건</span></div>';
    if (!recent.length) {
      html += '<div class="empty">아직 신청이 없습니다. 신청 링크를 신도분들께 나눠 주세요.</div>';
    } else {
      html += '<div class="table-wrap"><table class="tbl tbl--mini"><thead><tr><th>접수번호</th><th>신청자</th><th>내용</th><th class="num">인원</th><th class="num">참가비</th><th>입금</th><th>접수일시</th></tr></thead><tbody>' +
        recent.map(function (a) {
          return '<tr><td>' + esc(a.appNo) + '</td><td class="cell-name">' + esc(a.applicantName) + '</td><td>' + esc(a.summary || '') + '</td><td class="num">' + comma(a.headcount) + '</td><td class="num">' + comma(a.fee) + '</td><td><span class="tog ' + payClass(a.paymentStatus) + '">' + esc(a.paymentStatus) + '</span></td><td>' + esc(a.createdAt) + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    html += '</div>';

    host.innerHTML = html;
  }

  function statCardButton(tone, label, valueHtml, note, attrs, goText) {
    return '<button type="button" class="stat-card' + (tone ? ' stat-card--' + tone : '') + '" ' + attrs + '>' +
      '<span class="stat-card__label">' + esc(label) + '</span>' +
      '<span class="stat-card__value">' + valueHtml + '</span>' +
      '<span class="stat-card__note">' + esc(note) + '</span>' +
      '<span class="stat-card__go">' + esc(goText) + '</span>' +
      '</button>';
  }

  function onStatGo(btn) {
    var go = btn.getAttribute('data-stat-go');
    if (go === 'pay') {
      state.rosterQuery = '';
      state.rosterPay = btn.getAttribute('data-pay') || 'all';
      state.rosterAtt = 'all';
    } else if (go === 'att') {
      state.rosterQuery = '';
      state.rosterAtt = btn.getAttribute('data-att') || 'all';
      state.rosterPay = 'all';
    } else if (go === 'wait') {
      switchTab('waitlist');
      return;
    } else return;
    state.tab = 'roster';
    renderTabs();
    renderTab();
    try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) { window.scrollTo(0, 0); }
  }

  // ---------------------------------------------------------------------------
  // 행 상태 바꾸기 (입금·출석·취소)
  // ---------------------------------------------------------------------------

  function replaceApp(updated) {
    if (!state.eventData || !updated) return;
    state.eventData.applications = (state.eventData.applications || []).map(function (a) {
      return a.appNo === updated.appNo ? updated : a;
    });
    var ev = state.eventData.event;
    var active = state.eventData.applications.filter(function (a) { return a.paymentStatus !== '취소·환불'; });
    var head = active.reduce(function (s, a) { return s + (Number(a.headcount) || 0); }, 0);
    ev.appliedCount = active.length;
    ev.appliedHeadcount = head;
    ev.remaining = Math.max(0, (Number(ev.capacity) || 0) - head);
    ev.isFull = ev.remaining <= 0;
    var top = currentEventFromState();
    if (top) {
      top.appliedCount = ev.appliedCount;
      top.appliedHeadcount = ev.appliedHeadcount;
      top.remaining = ev.remaining;
      top.isFull = ev.isFull;
    }
    renderEventSelect();
    renderTabs();
  }

  function refreshAfterRowChange() {
    if (state.tab === 'roster') renderRosterArea();
    else if (state.tab === 'payments') renderPayArea();
    else if (state.tab === 'stats') renderTab();
    else if (state.tab === 'waitlist') renderWaitlistArea();
  }

  function setPayment(appNo, status) {
    callApi('setPaymentStatus', { token: state.token, eventId: state.eventId, appNo: appNo, status: status }).then(function (res) {
      if (!res || !res.ok) return errToast(res);
      replaceApp(res.application);
      toast(res.application.applicantName + ' · "' + res.application.paymentStatus + '"(으)로 바꿨습니다.');
      refreshAfterRowChange();
    }).catch(netErr);
  }

  function togglePayment(appNo) {
    var app = findApp(appNo);
    if (!app || app.paymentStatus === '취소·환불') return;
    setPayment(appNo, app.paymentStatus === '입금확인' ? '미확인' : '입금확인');
  }

  function toggleAttend(appNo) {
    var app = findApp(appNo);
    if (!app) return;
    var target = app.attended === '출석' ? '미출석' : '출석';
    callApi('toggleAttend', { token: state.token, eventId: state.eventId, appNo: appNo, attended: target }).then(function (res) {
      if (!res || !res.ok) return errToast(res);
      replaceApp(res.application);
      toast(res.application.applicantName + ' · ' + attLabel(res.application.attended) + '(으)로 바꿨습니다.');
      refreshAfterRowChange();
    }).catch(netErr);
  }

  function askCancel(appNo) {
    var app = findApp(appNo);
    if (!app) return;
    confirmDialog('신청 취소·환불', '접수번호 ' + app.appNo + ' (' + app.applicantName + ') 신청을 취소·환불로 바꿀까요? 입금 확인 금액과 신청 인원에서 빠집니다.', '취소·환불로 바꾸기', function () {
      setPayment(appNo, '취소·환불');
    });
  }

  // ---------------------------------------------------------------------------
  // 2. 전체 명단 탭
  // ---------------------------------------------------------------------------

  function renderRosterTab(host) {
    var ev = state.eventData.event;
    host.innerHTML = '<div class="tab-head">' +
        '<div class="tab-head__title"><p class="eyebrow">ROSTER</p><h2 class="tab-title">' + esc(ev.title) + ' <em>전체 명단</em></h2>' +
        '<p class="tab-desc">칼럼 제목을 누르면 오름차순·내림차순으로 정렬됩니다. 색상 버튼을 누르면 입금·출석 상태가 바로 바뀝니다.</p></div>' +
      '</div>' +
      '<div class="toolbar">' +
        '<div class="toolbar__group"><div class="search"><input class="input" id="rosterSearch" type="search" placeholder="이름·연락처·법명·탑승지·접수번호 검색" value="' + esc(state.rosterQuery) + '" aria-label="명단 검색"></div></div>' +
        '<div class="toolbar__group">' +
          '<select class="select" id="rosterPayFilter" aria-label="입금 상태 필터">' +
            '<option value="all">입금 상태 전체</option><option value="미확인">미확인</option><option value="입금확인">입금확인</option><option value="취소·환불">취소·환불</option>' +
          '</select>' +
          '<select class="select" id="rosterAttFilter" aria-label="출석 상태 필터">' +
            '<option value="all">출석 상태 전체</option><option value="미출석">미출석</option><option value="출석">출석(수령)</option>' +
          '</select>' +
          (isAdmin() ? '<button type="button" class="btn btn--ghost btn--sm" id="rosterRrnBtn">' + (state.rosterRrn ? '주민등록번호 가리기' : '주민등록번호 보기') + '</button>' : '') +
        '</div>' +
      '</div>' +
      '<div class="roster-meta" id="rosterMeta"></div>' +
      '<div id="rosterArea"></div>';

    el('rosterPayFilter').value = state.rosterPay;
    el('rosterAttFilter').value = state.rosterAtt;
    renderRosterArea();
  }

  function rosterSorted(list) {
    var k = state.rosterSort, dir = state.rosterDir === 'asc' ? 1 : -1;
    return list.slice().sort(function (a, b) {
      var va, vb;
      if (k === 'headcount' || k === 'fee') { va = Number(a[k]) || 0; vb = Number(b[k]) || 0; return (va - vb) * dir; }
      if (k === 'attended') { va = attLabel(a.attended); vb = attLabel(b.attended); }
      else { va = String(a[k] === undefined || a[k] === null ? '' : a[k]); vb = String(b[k] === undefined || b[k] === null ? '' : b[k]); }
      return va.localeCompare(vb, 'ko') * dir;
    });
  }

  function sortTh(key, label, cls) {
    var active = state.rosterSort === key;
    var aria = active ? (state.rosterDir === 'asc' ? 'ascending' : 'descending') : 'none';
    var arrow = active ? (state.rosterDir === 'asc' ? '▲' : '▼') : '';
    return '<th class="' + (cls || '') + '" aria-sort="' + aria + '"><button type="button" class="th-sort" data-sort="' + key + '" title="누르면 정렬">' + esc(label) + ' <span class="arrow">' + arrow + '</span></button></th>';
  }

  function renderRosterArea() {
    var wrap = el('rosterArea');
    if (!wrap || !state.eventData) return;
    var apps = state.eventData.applications || [];
    var dmap = detailsByApp();
    var q = state.rosterQuery.trim().toLowerCase();
    var details = state.eventData.details || [];

    var filtered = apps.filter(function (app) {
      if (state.rosterPay !== 'all' && app.paymentStatus !== state.rosterPay) return false;
      if (state.rosterAtt !== 'all' && app.attended !== state.rosterAtt) return false;
      if (q && hayFor(app, dmap[app.appNo] || []).indexOf(q) === -1) return false;
      return true;
    });

    var list = rosterSorted(filtered);
    var headSum = filtered.filter(function (a) { return a.paymentStatus !== '취소·환불'; })
      .reduce(function (s, a) { return s + (Number(a.headcount) || 0); }, 0);
    var feeSum = filtered.filter(function (a) { return a.paymentStatus !== '취소·환불'; })
      .reduce(function (s, a) { return s + (Number(a.fee) || 0); }, 0);
    var meta = el('rosterMeta');
    if (meta) {
      var bits = ['전체 ' + comma(apps.length) + '건', '표시 ' + comma(filtered.length) + '건 · ' + comma(headSum) + '명 · ' + won(feeSum)];
      if (state.rosterPay !== 'all') bits.push('입금 상태: ' + state.rosterPay);
      if (state.rosterAtt !== 'all') bits.push('출석 상태: ' + attLabel(state.rosterAtt));
      if (q) bits.push('검색어: "' + state.rosterQuery.trim() + '"');
      meta.textContent = bits.join(' · ');
    }

    if (!list.length) {
      wrap.innerHTML = emptyState(apps.length ? '조건에 맞는 신청이 없습니다. 검색어나 필터를 바꿔 보세요.' : '이 행사에는 아직 신청이 없습니다.');
      return;
    }

    var rows = list.map(function (app) {
      var dets = dmap[app.appNo] || [];
      var dsum = detailsSummary(app, dets);
      var rrnVals = dets.map(function (d) { return d.rrn; }).filter(Boolean);
      var isCancelled = app.paymentStatus === '취소·환불';

      var payCell = isCancelled
        ? '<span class="tog tog--gray" title="취소·환불된 신청">취소·환불</span>'
        : '<button type="button" class="tog ' + payClass(app.paymentStatus) + '" data-toggle-pay="' + esc(app.appNo) + '" title="누르면 ' + (app.paymentStatus === '입금확인' ? '미확인' : '입금확인') + '(으)로 바뀝니다">' + esc(app.paymentStatus) + '</button>';
      var attCell = '<button type="button" class="tog ' + attClass(app.attended) + '" data-toggle-att="' + esc(app.appNo) + '" title="누르면 상태가 바뀝니다">' + esc(attLabel(app.attended)) + '</button>';
      var actionCell = isCancelled
        ? '<button type="button" class="btn btn--ghost btn--sm" data-uncancel="' + esc(app.appNo) + '">취소 해제</button>'
        : '<button type="button" class="btn btn--ghost btn--sm" data-cancel="' + esc(app.appNo) + '">취소·환불</button>';

      var rrnCellHtml = '';
      if (isAdmin()) {
        if (!rrnVals.length) rrnCellHtml = '<td><span class="sub">-</span></td>';
        else if (state.rosterRrn) rrnCellHtml = '<td class="rrn-cell">' + rrnVals.map(esc).join('<br>') + '</td>';
        else rrnCellHtml = '<td class="rrn-cell">••••••-•••••••' + (rrnVals.length > 1 ? ' <span class="sub">(' + rrnVals.length + '명)</span>' : '') + '</td>';
      }

      return '<tr' + (isCancelled ? ' class="is-cancelled"' : '') + '>' +
        '<td><span class="nowrap">' + esc(app.appNo) + '</span><span class="cell-sub">' + esc(app.createdAt) + '</span></td>' +
        '<td><span class="cell-name">' + esc(app.applicantName) + '</span>' + (app.depositor && app.depositor !== app.applicantName ? '<span class="cell-sub">입금 ' + esc(app.depositor) + '</span>' : '') + '</td>' +
        '<td class="nowrap">' + esc(app.phone) + '</td>' +
        '<td>' + esc(app.summary || '') + (dsum ? '<span class="cell-sub">' + esc(dsum) + '</span>' : '') + (app.wish ? '<span class="cell-sub">' + esc(app.wish) + '</span>' : '') + '</td>' +
        '<td class="num">' + comma(app.headcount) + '</td>' +
        '<td class="num">' + comma(app.fee) + '</td>' +
        '<td>' + payCell + '</td>' +
        '<td>' + attCell + '</td>' +
        rrnCellHtml +
        '<td>' + actionCell + '</td>' +
      '</tr>';
    }).join('');

    var head = '<tr>' +
      sortTh('appNo', '접수번호') +
      sortTh('applicantName', '신청자') +
      sortTh('phone', '연락처') +
      '<th>내용</th>' +
      sortTh('headcount', '인원', 'num') +
      sortTh('fee', '참가비', 'num') +
      sortTh('paymentStatus', '입금') +
      sortTh('attended', '출석') +
      (isAdmin() ? '<th>' + (state.rosterRrn ? '주민등록번호' : '주민번호(가림)') + '</th>' : '') +
      '<th>관리</th>' +
    '</tr>';

    wrap.innerHTML = '<div class="table-wrap"><table class="tbl list-tbl"><thead>' + head + '</thead><tbody>' + rows + '</tbody></table></div>';
  }

  function onSortClick(key) {
    if (state.rosterSort === key) state.rosterDir = state.rosterDir === 'asc' ? 'desc' : 'asc';
    else {
      state.rosterSort = key;
      state.rosterDir = (key === 'headcount' || key === 'fee') ? 'desc' : 'asc';
    }
    renderRosterArea();
  }

  // ---------------------------------------------------------------------------
  // 3. 입금내역서 탭
  // ---------------------------------------------------------------------------

  function renderPaymentsTab(host) {
    var ev = state.eventData.event;
    host.innerHTML = '<div class="tab-head">' +
        '<div class="tab-head__title"><p class="eyebrow">PAYMENTS</p><h2 class="tab-title">' + esc(ev.title) + ' <em>입금내역서</em></h2>' +
        '<p class="tab-desc">날짜별 입금 합계와 건별 확인표입니다. 색상 버튼을 누르면 입금 상태를 바로 바꿀 수 있습니다.</p></div>' +
      '</div>' +
      '<div class="toolbar">' +
        '<div class="toolbar__group"><div class="search"><input class="input" id="paySearch" type="search" placeholder="보호자·신청자·아동·입금자명 검색" value="' + esc(state.payQuery) + '" aria-label="입금내역 검색"></div></div>' +
        '<p class="result-count" id="payCount"></p>' +
      '</div>' +
      '<div id="payArea"></div>';
    renderPayArea();
  }

  function renderPayArea() {
    var wrap = el('payArea');
    if (!wrap || !state.eventData) return;
    var apps = state.eventData.applications || [];
    var dmap = detailsByApp();
    var q = state.payQuery.trim().toLowerCase();

    var filtered = apps.filter(function (a) {
      if (!q) return true;
      return hayFor(a, dmap[a.appNo] || []).indexOf(q) !== -1;
    });
    var active = filtered.filter(function (a) { return a.paymentStatus !== '취소·환불'; });
    var cancelledCount = filtered.length - active.length;

    // 날짜별 합계
    var dates = {};
    active.forEach(function (a) {
      var key = a.depositDate || '미입력';
      if (!dates[key]) dates[key] = { count: 0, paid: 0, unpaid: 0, total: 0 };
      var g = dates[key];
      g.count += 1;
      g.total += Number(a.fee) || 0;
      if (a.paymentStatus === '입금확인') g.paid += Number(a.fee) || 0;
      else g.unpaid += Number(a.fee) || 0;
    });
    var dateKeys = Object.keys(dates).sort(function (a, b) {
      if (a === '미입력') return 1;
      if (b === '미입력') return -1;
      return a.localeCompare(b);
    });
    var tot = { count: 0, paid: 0, unpaid: 0, total: 0 };
    var dateRows = dateKeys.map(function (d) {
      var g = dates[d];
      tot.count += g.count; tot.paid += g.paid; tot.unpaid += g.unpaid; tot.total += g.total;
      return '<tr><td>' + esc(d) + '</td><td class="num">' + comma(g.count) + '건</td><td class="num">' + won(g.paid) + '</td><td class="num">' + won(g.unpaid) + '</td><td class="num">' + won(g.total) + '</td></tr>';
    }).join('');

    var summaryHtml = dateKeys.length
      ? '<div class="table-wrap"><table class="tbl tbl--mini"><thead><tr><th>입금일자</th><th class="num">건수</th><th class="num">입금 확인액</th><th class="num">미확인액</th><th class="num">합계</th></tr></thead><tbody>' + dateRows + '</tbody>' +
        '<tfoot><tr><td>합계</td><td class="num">' + comma(tot.count) + '건</td><td class="num">' + won(tot.paid) + '</td><td class="num">' + won(tot.unpaid) + '</td><td class="num">' + won(tot.total) + '</td></tr></tfoot></table></div>'
      : '<div class="table-wrap"><div class="empty">조건에 맞는 입금 내역이 없습니다.</div></div>';

    var sorted = filtered.slice().sort(function (a, b) {
      var da = a.depositDate || '9999-99-99';
      var db = b.depositDate || '9999-99-99';
      if (da !== db) return da.localeCompare(db);
      return String(a.appNo).localeCompare(String(b.appNo));
    });

    var detailRows = sorted.map(function (a) {
      var dets = dmap[a.appNo] || [];
      var dsum = detailsSummary(a, dets);
      var isCancelled = a.paymentStatus === '취소·환불';
      var payCell = isCancelled
        ? '<span class="tog tog--gray">취소·환불</span>'
        : '<button type="button" class="tog ' + payClass(a.paymentStatus) + '" data-toggle-pay="' + esc(a.appNo) + '" title="누르면 ' + (a.paymentStatus === '입금확인' ? '미확인' : '입금확인') + '(으)로 바뀝니다">' + esc(a.paymentStatus) + '</button>';
      return '<tr' + (isCancelled ? ' class="is-cancelled"' : '') + '>' +
        '<td>' + payCell + '</td>' +
        '<td><span class="nowrap">' + esc(a.appNo) + '</span></td>' +
        '<td><span class="cell-name">' + esc(a.applicantName) + '</span>' + (dsum ? '<span class="cell-sub">' + esc(dsum) + '</span>' : '') + '</td>' +
        '<td>' + esc(a.depositor || '-') + '</td>' +
        '<td class="nowrap">' + esc(a.depositDate || '-') + '</td>' +
        '<td class="num">' + comma(a.fee) + '</td>' +
        '<td>' + esc(a.checkedBy || '-') + '</td>' +
        '<td class="nowrap">' + esc(a.checkedAt || '-') + '</td>' +
      '</tr>';
    }).join('');

    var detailHtml = sorted.length
      ? '<div class="table-wrap"><table class="tbl tbl--mini"><thead><tr><th>입금확인</th><th>접수번호</th><th>신청자 · 대상</th><th>입금자명</th><th>입금일자</th><th class="num">참가비</th><th>확인자</th><th>확인시각</th></tr></thead><tbody>' + detailRows + '</tbody></table></div>'
      : '<div class="table-wrap"><div class="empty">조건에 맞는 입금 내역이 없습니다.</div></div>';

    var countEl = el('payCount');
    if (countEl) countEl.textContent = '표시 ' + comma(filtered.length) + '건' + (cancelledCount ? ' (취소·환불 ' + comma(cancelledCount) + '건 제외 합계)' : '');

    wrap.innerHTML = '<div class="panel"><div class="panel__title">날짜별 합계 <span class="panel__sub">취소·환불은 합계에서 제외</span></div>' + summaryHtml + '</div>' +
      '<div class="panel"><div class="panel__title">건별 확인표 <span class="panel__sub">색상 버튼을 누르면 입금 상태가 바뀝니다</span></div>' + detailHtml + '</div>';
  }

  // ---------------------------------------------------------------------------
  // 4. 대기자 명단 탭
  // ---------------------------------------------------------------------------

  function renderWaitlistTab(host) {
    var ev = state.eventData.event;
    host.innerHTML = '<div class="tab-head">' +
        '<div class="tab-head__title"><p class="eyebrow">WAITLIST</p><h2 class="tab-title">' + esc(ev.title) + ' <em>대기자 명단</em></h2>' +
        '<p class="tab-desc">정원이 찬 뒤 등록된 대기자입니다. 자리가 생기면 대기 순서대로 연락하고 "연락 완료"로 바꿔 주세요.</p></div>' +
      '</div>' +
      '<div id="waitArea"></div>';
    renderWaitlistArea();
  }

  function renderWaitlistArea() {
    var wrap = el('waitArea');
    if (!wrap || !state.eventData) return;
    var list = (state.eventData.waitlist || []).slice().sort(byWaitNo);
    if (!list.length) {
      wrap.innerHTML = emptyState('이 행사에는 대기자가 없습니다.');
      return;
    }
    var rows = list.map(function (w) {
      var isDone = w.status === '연락완료';
      var btnLabel = isDone ? '대기로 되돌리기' : '연락 완료로';
      return '<tr>' +
        '<td><span class="wait-num">' + esc(w.waitNo) + '</span></td>' +
        '<td class="nowrap">' + esc(w.createdAt || '') + '</td>' +
        '<td class="cell-name">' + esc(w.name) + '</td>' +
        '<td class="nowrap">' + esc(w.phone) + '</td>' +
        '<td class="num">' + comma(w.headcount) + '</td>' +
        '<td>' + esc(w.memo || '-') + '</td>' +
        '<td><span class="pill ' + (isDone ? 'pill--green' : 'pill--rose') + '">' + esc(w.status) + '</span></td>' +
        '<td>' + esc(w.handledBy || '-') + '<span class="cell-sub">' + esc(w.handledAt || '') + '</span></td>' +
        '<td><button type="button" class="btn ' + (isDone ? 'btn--ghost' : 'btn--green') + ' btn--sm" data-wait-toggle="' + esc(w.waitNo) + '">' + btnLabel + '</button></td>' +
      '</tr>';
    }).join('');
    wrap.innerHTML = '<div class="table-wrap"><table class="tbl"><thead><tr><th>대기번호</th><th>등록일시</th><th>신청자</th><th>연락처</th><th class="num">인원</th><th>메모</th><th>상태</th><th>처리자</th><th>처리</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
  }

  function toggleWait(waitNo) {
    var w = (state.eventData.waitlist || []).filter(function (x) { return x.waitNo === waitNo; })[0];
    if (!w) return;
    var target = w.status === '연락완료' ? '대기' : '연락완료';
    callApi('setWaitStatus', { token: state.token, eventId: state.eventId, waitNo: waitNo, status: target }).then(function (res) {
      if (!res || !res.ok) return errToast(res);
      state.eventData.waitlist = state.eventData.waitlist.map(function (x) { return x.waitNo === waitNo ? res.wait : x; });
      toast(res.wait.name + ' · "' + res.wait.status + '"(으)로 바꿨습니다.');
      renderTabs();
      renderWaitlistArea();
    }).catch(netErr);
  }

  // ---------------------------------------------------------------------------
  // 5. 보고서 탭
  // ---------------------------------------------------------------------------

  var REPORT_CSS = '' +
    '.report-sheet{background:#FFFFFF;color:#1F1A1B;padding:42px 40px;border:1px solid rgba(31,26,27,.12);font-family:"Noto Sans KR","Apple SD Gothic Neo","Malgun Gothic",sans-serif;font-size:12.5px;line-height:1.65;-webkit-print-color-adjust:exact;print-color-adjust:exact;}' +
    '.report-sheet .rep-eyebrow{font-size:10px;letter-spacing:.22em;color:#8F4A54;text-transform:uppercase;margin:0 0 8px;}' +
    '.report-sheet .rep-title{font-family:"Noto Serif KR","Apple SD Gothic Neo",serif;font-size:27px;letter-spacing:-.03em;font-weight:500;margin:0 0 6px;line-height:1.35;}' +
    '.report-sheet .rep-meta{color:#7C6F72;margin:0 0 20px;font-size:11.5px;}' +
    '.report-sheet h3{font-size:14px;margin:24px 0 8px;padding-bottom:5px;border-bottom:1px solid #1F1A1B;letter-spacing:-.01em;}' +
    '.report-sheet table{width:100%;border-collapse:collapse;font-size:11.5px;margin:6px 0 10px;}' +
    '.report-sheet th,.report-sheet td{border:1px solid #CFC6C8;padding:5px 7px;text-align:left;vertical-align:top;}' +
    '.report-sheet th{background:#FAF0F2;font-weight:600;white-space:nowrap;}' +
    '.report-sheet td.num,.report-sheet th.num{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums;}' +
    '.report-sheet .rep-kv td:first-child{width:130px;background:#FAF0F2;font-weight:600;white-space:nowrap;}' +
    '.report-sheet .rep-note{font-size:10.5px;color:#7C6F72;margin-top:18px;line-height:1.7;}' +
    '.report-sheet .rep-sub{color:#7C6F72;font-size:10.5px;}' +
    'body{margin:0;background:#FFFFFF;}' +
    '@media print{@page{size:A4;margin:13mm;}.report-sheet{border:0;padding:0;font-size:10.5px;}}';

  function renderReportTab(host) {
    var ev = state.eventData.event;
    var s = computeStats(state.eventData.applications, state.eventData.details, state.eventData.waitlist, ev);
    host.innerHTML = '<div class="tab-head">' +
        '<div class="tab-head__title"><p class="eyebrow">REPORT</p><h2 class="tab-title">' + esc(ev.title) + ' <em>보고서</em></h2>' +
        '<p class="tab-desc">신청 명단·입금 합계·대기자 명단을 보고서 한 장으로 묶어 PDF·HTML·CSV로 저장하거나 바로 인쇄합니다.</p></div>' +
      '</div>' +
      '<div class="form-section">' +
        '<h3 class="form-section__title"><span class="form-section__eyebrow">REPORT OPTIONS</span> 보고서 만들기</h3>' +
        (isAdmin()
          ? '<div class="field field--check"><label class="check-row"><input type="checkbox" id="repRrnChk"' + (state.reportRrn ? ' checked' : '') + '><span>주민등록번호 포함 (관리자만 · 행사보험 명단 확인용)</span></label></div>'
          : '<p class="field-hint">직원 계정 응답에는 주민등록번호가 아예 전달되지 않으므로 보고서에도 포함되지 않습니다.</p>') +
        '<div class="form-actions" style="justify-content:flex-start">' +
          '<button type="button" class="btn" id="repPreviewBtn">미리보기 · PDF</button>' +
          '<button type="button" class="btn btn--ghost" id="repHtmlBtn">HTML 저장</button>' +
          '<button type="button" class="btn btn--ghost" id="repCsvBtn">구글시트·엑셀(CSV) 저장</button>' +
          '<button type="button" class="btn btn--ghost" id="repPrintBtn">바로 인쇄</button>' +
          '<button type="button" class="btn btn--ghost" id="repSheetBtn">' + (TEH.isSupabase() ? '데이터 보관 위치' : '구글 시트 열기') + '</button>' +
        '</div>' +
        '<p class="field-hint">"미리보기 · PDF"를 누르면 보고서를 먼저 확인한 뒤 인쇄 창에서 PDF로 저장하실 수 있습니다. "구글시트·엑셀(CSV) 저장"은 엑셀이나 구글 시트에서 바로 열 수 있는 파일을 내려받습니다.</p>' +
      '</div>' +
      '<div class="form-section">' +
        '<h3 class="form-section__title"><span class="form-section__eyebrow">SUMMARY</span> 지금 기준 요약</h3>' +
        '<div class="table-wrap"><table class="tbl tbl--mini"><tbody>' +
          '<tr><th>신청 현황</th><td>' + comma(s.activeCount) + '건 · ' + comma(s.headcount) + '명 (취소·환불 ' + comma(s.cancelledCount) + '건 제외)</td><th>정원</th><td>' + comma(s.capacity) + '명 · 남은 자리 ' + comma(s.remaining) + '명</td></tr>' +
          '<tr><th>입금 확인액</th><td>' + won(s.paidAmount) + ' (' + s.paidCount + '건)</td><th>미확인액</th><td>' + won(s.unpaidAmount) + ' (' + s.unpaidCount + '건)</td></tr>' +
          '<tr><th>출석(수령)</th><td>' + comma(s.attendedCount) + '명</td><th>미출석</th><td>' + comma(s.notAttendedCount) + '명</td></tr>' +
          '<tr><th>대기자</th><td>' + comma(s.waitCount) + '명 대기</td><th>주민등록번호</th><td>' + (isAdmin() ? (ev.rrnPurgedAt ? '파기 완료 (' + esc(ev.rrnPurgedAt) + ')' : '보관 중') : '표시 안 함') + '</td></tr>' +
        '</tbody></table></div>' +
      '</div>';
  }

  function reportFileName(ext) {
    return (state.eventId || 'event') + '_보고서_' + todayStr().replace(/-/g, '') + '.' + ext;
  }

  function buildReportHtml(includeRrn) {
    if (!state.eventData) return '';
    var d = state.eventData;
    var ev = d.event;
    var apps = (d.applications || []).slice().sort(byAppNo);
    var dmap = detailsByApp();
    var s = computeStats(d.applications, d.details, d.waitlist, ev);
    var withRrn = !!includeRrn && isAdmin();
    var temple = (state.settings && state.settings.templeName) || '';

    var rosterHead = '<tr><th>접수번호</th><th>신청자</th><th>연락처</th><th>요약</th><th>세부명단</th><th class="num">인원</th><th class="num">참가비</th><th>입금</th><th>출석</th>' + (withRrn ? '<th>주민등록번호</th>' : '') + '</tr>';
    var rosterRows = apps.length ? apps.map(function (a) {
      var dets = dmap[a.appNo] || [];
      var rrn = dets.map(function (x) { return x.rrn; }).filter(Boolean).join(', ');
      return '<tr>' +
        '<td class="nw">' + esc(a.appNo) + '</td>' +
        '<td>' + esc(a.applicantName) + (a.depositor && a.depositor !== a.applicantName ? '<br><span class="rep-sub">입금 ' + esc(a.depositor) + '</span>' : '') + '</td>' +
        '<td class="nw">' + esc(a.phone) + '</td>' +
        '<td>' + esc(a.summary || '') + '</td>' +
        '<td>' + esc(detailsSummary(a, dets)) + '</td>' +
        '<td class="num">' + comma(a.headcount) + '</td>' +
        '<td class="num">' + comma(a.fee) + '</td>' +
        '<td class="nw">' + esc(a.paymentStatus) + '</td>' +
        '<td class="nw">' + esc(attLabel(a.attended)) + '</td>' +
        (withRrn ? '<td>' + (rrn ? esc(rrn) : '-') + '</td>' : '') +
      '</tr>';
    }).join('') : '<tr><td colspan="' + (withRrn ? 10 : 9) + '">신청 내역이 없습니다.</td></tr>';

    // 날짜별 입금 합계
    var dateMap = {};
    apps.filter(function (a) { return a.paymentStatus !== '취소·환불'; }).forEach(function (a) {
      var k = a.depositDate || '미입력';
      if (!dateMap[k]) dateMap[k] = { count: 0, paid: 0, unpaid: 0, total: 0 };
      dateMap[k].count += 1; dateMap[k].total += Number(a.fee) || 0;
      if (a.paymentStatus === '입금확인') dateMap[k].paid += Number(a.fee) || 0; else dateMap[k].unpaid += Number(a.fee) || 0;
    });
    var dateKeys = Object.keys(dateMap).sort(function (a, b) { if (a === '미입력') return 1; if (b === '미입력') return -1; return a.localeCompare(b); });
    var dateRows = dateKeys.map(function (k) {
      var g = dateMap[k];
      return '<tr><td>' + esc(k) + '</td><td class="num">' + comma(g.count) + '건</td><td class="num">' + comma(g.paid) + '</td><td class="num">' + comma(g.unpaid) + '</td><td class="num">' + comma(g.total) + '</td></tr>';
    }).join('') || '<tr><td colspan="5">입금 내역이 없습니다.</td></tr>';

    var waits = (d.waitlist || []).slice().sort(byWaitNo);
    var waitRows = waits.length ? waits.map(function (w) {
      return '<tr><td>' + esc(w.waitNo) + '</td><td>' + esc(w.name) + '</td><td>' + esc(w.phone) + '</td><td class="num">' + comma(w.headcount) + '</td><td>' + esc(w.memo || '') + '</td><td>' + esc(w.status) + '</td><td>' + esc(w.createdAt || '') + '</td></tr>';
    }).join('') : '<tr><td colspan="7">대기자가 없습니다.</td></tr>';

    return '<div class="report-sheet">' +
      '<p class="rep-eyebrow">EVENT REPORT · ' + esc(temple) + '</p>' +
      '<h2 class="rep-title">' + esc(ev.title) + ' 운영 보고서</h2>' +
      '<p class="rep-meta">' + esc(ev.schedule) + (ev.place ? ' · ' + esc(ev.place) : '') + ' · 작성일시 ' + esc(nowStamp()) + '</p>' +
      '<table class="rep-kv"><tbody>' +
        '<tr><td>행사 유형</td><td>' + esc(typeLabel(ev.type)) + '</td><td>참가비</td><td>' + esc(TEH.feeMainText(ev)) + (ev.feeNote ? ' — ' + esc(ev.feeNote) : '') + '</td></tr>' +
        '<tr><td>정원 / 신청</td><td>' + comma(s.capacity) + '명 / ' + comma(s.activeCount) + '건 · ' + comma(s.headcount) + '명 (남은 자리 ' + comma(s.remaining) + '명)</td><td>취소·환불</td><td>' + comma(s.cancelledCount) + '건</td></tr>' +
        '<tr><td>입금 확인액</td><td>' + won(s.paidAmount) + ' (' + s.paidCount + '건)</td><td>미확인액</td><td>' + won(s.unpaidAmount) + ' (' + s.unpaidCount + '건)</td></tr>' +
        '<tr><td>출석(수령)</td><td>' + comma(s.attendedCount) + '명</td><td>미출석</td><td>' + comma(s.notAttendedCount) + '명</td></tr>' +
        '<tr><td>대기자</td><td>' + comma(s.waitCount) + '명 대기 (전체 ' + comma(s.waitTotal) + '명)</td><td>행사 상태</td><td>' + esc(statusLabel(ev.status)) + '</td></tr>' +
      '</tbody></table>' +
      '<h3>1. 신청 명단 (' + comma(apps.length) + '건)</h3>' +
      '<table><thead>' + rosterHead + '</thead><tbody>' + rosterRows + '</tbody></table>' +
      '<h3>2. 입금 내역 (날짜별 합계 · 취소·환불 제외)</h3>' +
      '<table><thead><tr><th>입금일자</th><th class="num">건수</th><th class="num">입금 확인액</th><th class="num">미확인액</th><th class="num">합계</th></tr></thead><tbody>' + dateRows + '</tbody>' +
      '<tfoot><tr><th>합계</th><th class="num">' + comma(s.activeCount) + '건</th><th class="num">' + comma(s.paidAmount) + '</th><th class="num">' + comma(s.unpaidAmount) + '</th><th class="num">' + comma(s.totalFee) + '</th></tr></tfoot></table>' +
      '<h3>3. 대기자 명단 (' + comma(waits.length) + '건)</h3>' +
      '<table><thead><tr><th>대기번호</th><th>신청자</th><th>연락처</th><th class="num">인원</th><th>메모</th><th>상태</th><th>등록일시</th></tr></thead><tbody>' + waitRows + '</tbody></table>' +
      '<p class="rep-note">' + (withRrn ? '주민등록번호는 행사보험 가입 목적에만 사용하며 행사 종료 후 파기해야 합니다. 이 보고서를 출력하거나 저장할 때는 개인정보가 포함되어 있으니 보관에 주의해 주세요.' : '이 보고서에는 주민등록번호가 포함되지 않았습니다.') + ' · ' + esc(temple) + ' · ' + esc(nowStamp()) + ' 기준</p>' +
      '</div>';
  }

  function openReportPreview() {
    el('reportPreview').innerHTML = buildReportHtml(state.reportRrn);
    el('reportModal').hidden = false;
    el('reportModal').scrollTop = 0;
  }

  function printReport() {
    el('printArea').innerHTML = buildReportHtml(state.reportRrn);
    setTimeout(function () {
      try { window.print(); } catch (e) { toast('인쇄 창을 열지 못했습니다.', true); }
    }, 80);
  }

  function downloadReportHtml() {
    var body = buildReportHtml(state.reportRrn);
    var doc = '<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
      '<title>' + esc(state.eventData.event.title) + ' 운영 보고서</title><style>' + REPORT_CSS + '</style></head><body>' + body + '</body></html>';
    downloadFile(reportFileName('html'), doc, 'text/html;charset=utf-8');
    toast('보고서를 HTML 파일로 저장했습니다.');
  }

  function csvEscape(v) {
    var s = String(v === null || v === undefined ? '' : v);
    if (/[",\n\r]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function downloadReportCsv() {
    var d = state.eventData;
    var ev = d.event;
    var dmap = detailsByApp();
    var withRrn = state.reportRrn && isAdmin();
    var head = ['구분', '접수번호', '행사명', '유형', '신청자', '연락처', '입금자명', '입금일자', '인원', '참가비', '입금상태', '출석상태', '요약', '세부명단', '축원·요청'];
    if (withRrn) head.push('주민등록번호');
    head = head.concat(['접수일시', '확인자', '확인일시', '출석처리자', '출석일시']);
    var rows = [head];

    (d.applications || []).slice().sort(byAppNo).forEach(function (a) {
      var dets = dmap[a.appNo] || [];
      var row = ['신청', a.appNo, a.eventTitle, typeLabel(a.type), a.applicantName, a.phone, a.depositor, a.depositDate, a.headcount, a.fee, a.paymentStatus, attLabel(a.attended), a.summary, detailsSummary(a, dets), a.wish];
      if (withRrn) row.push(dets.map(function (x) { return x.rrn; }).filter(Boolean).join(' '));
      row = row.concat([a.createdAt, a.checkedBy, a.checkedAt, a.attendedBy, a.attendedAt]);
      rows.push(row);
    });

    (d.waitlist || []).slice().sort(byWaitNo).forEach(function (w) {
      var row = ['대기', w.waitNo, w.eventTitle, typeLabel(ev.type), w.name, w.phone, '', '', w.headcount, '', w.status, '', w.memo, '', ''];
      if (withRrn) row.push('');
      row = row.concat([w.createdAt, w.handledBy, w.handledAt, '', '']);
      rows.push(row);
    });

    var csv = '\uFEFF' + rows.map(function (r) { return r.map(csvEscape).join(','); }).join('\r\n') + '\r\n';
    downloadFile(reportFileName('csv'), csv, 'text/csv;charset=utf-8');
    toast('보고서를 CSV 파일로 저장했습니다. 엑셀·구글 시트에서 바로 열 수 있습니다.');
  }

  function openSheet() {
    if (TEH.isSupabase()) {
      infoDialog('데이터 보관 위치', '<p>지금은 <strong>Supabase</strong>(서울 리전 PostgreSQL)에 저장하고 있습니다.</p><p style="margin-top:8px">신청·행사·계정 자료는 모두 비공개 표(teh_*)에 들어가고 외부에는 <code>teh_api</code> 하나만 열려 있습니다. 자료를 직접 보거나 내려받으려면 관리자 화면의 보고서·CSV 저장을 쓰세요.</p>');
      return;
    }
    if (state.sheetUrl) {
      window.open(state.sheetUrl, '_blank', 'noopener');
      return;
    }
    infoDialog('구글 시트 열기', '<p>지금은 구글 시트가 연결되어 있지 않습니다(체험 모드 또는 시트 주소 없음).</p><p style="margin-top:8px">운영을 시작할 때 <code>gas/Code.gs</code>를 Apps Script에 넣고 <code>setupAll()</code>을 실행한 뒤, <code>config.js</code>의 <code>window.TEH_GAS_URL</code>에 웹 앱 주소(<code>/exec</code>)를 넣어 주세요. 그러면 이 버튼으로 실제 구글 시트를 열 수 있습니다.</p>');
  }

  // ---------------------------------------------------------------------------
  // 6. 행사 관리 탭 (관리자 전용)
  // ---------------------------------------------------------------------------

  function blankEventObj() {
    return {
      id: '', title: '', type: 'family_kids', schedule: '', place: '', capacity: 60,
      feeType: 'fixed', feeAmount: 20000, feeNote: '', feeTiers: '',
      bankName: '', accountNumber: '', accountHolder: '',
      notice: '', detail: '', supplies: '', contact: (state.settings && state.settings.defaultContact) || '',
      boardingPlaces: '', poster: '', status: 'open'
    };
  }

  function renderEventsTab(host) {
    var isNew = state.editNew;
    var existing = null;
    if (!isNew) {
      existing = state.events.filter(function (e) { return e.id === (state.editId || state.eventId); })[0] || null;
      if (!existing) { isNew = true; state.editNew = true; }
    }
    var ev = existing ? existing : blankEventObj();
    if (isNew && state.editNew) ev.id = '';
    if (isNew) state.editorPoster = state.editorPoster || '';

    var typeOpts = [['family_kids', '가족·아동형 (불교학교 · 자녀 최대 6명 · 보험용 주민등록번호)'], ['individual', '개인·성인형 (템플스테이 · 수계법회 · 숙박 선택)'], ['prayer', '기도·접수형 (백중 · 연등 · 명단 다중 입력 · 축원)'], ['bus', '이동·좌석형 (성지순례 · 방생 버스 · 탑승 장소)']];
    var feeOpts = [['free', '무료'], ['fixed', '정액 (1단위당 금액)'], ['tiered', '차등 (구분별 금액 · 기도형)'], ['donation', '자율보시금 (신청자가 금액 입력)']];
    var statusOpts = [['open', '접수중'], ['closed', '마감'], ['upcoming', '예정'], ['archived', '종료·보관']];

    function opt(list, cur) { return list.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === cur ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join(''); }

    var html = '<div class="tab-head">' +
      '<div class="tab-head__title"><p class="eyebrow">EVENT SETTINGS</p><h2 class="tab-title">행사 <em>관리</em></h2>' +
      '<p class="tab-desc">행사를 새로 만들거나 제목·일정·정원·참가비·공지사항·포스터·상태를 바꿉니다. 변경 내용은 "행사 저장"을 눌러야 반영됩니다.</p></div>' +
      '<div class="tab-head__actions">' +
        '<button type="button" class="btn btn--ghost btn--sm" id="evNewBtn">새 행사 만들기</button>' +
        (!isNew ? '<button type="button" class="btn btn--ghost btn--sm" id="evCopyLinkBtn">신청 링크 복사</button><a class="btn btn--ghost btn--sm" id="evOpenLinkBtn" href="/?event=' + encodeURIComponent(ev.id) + '" target="_blank" rel="noopener">신청 페이지 열기</a>' : '') +
      '</div>' +
    '</div>' +
    '<p class="editing-note">' + (isNew ? '새 행사를 만드는 중입니다. 저장하면 행사 목록에 추가됩니다.' : '지금 편집 중: <strong>' + esc(ev.title) + '</strong> (' + esc(ev.id) + ')') + '</p>' +
    (!isNew ? '<div class="status-switch" role="group" aria-label="행사 상태 전환"><span class="status-switch__label">상태 전환</span>' +
      ['open', 'closed', 'upcoming', 'archived'].map(function (st) {
        var on = ev.status === st;
        return '<button type="button" class="sbtn' + (on ? ' is-on' + (st === 'archived' ? ' is-on--archived' : '') : '') + '" data-status-switch="' + st + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + esc(statusLabel(st)) + '</button>';
      }).join('') + '</div>' : '') +

    '<form id="eventForm" novalidate>' +
      '<div class="form-section">' +
        '<h3 class="form-section__title"><span class="form-section__eyebrow">01</span> 기본 정보</h3>' +
        '<div class="form-grid">' +
          '<div class="field"><label for="evTitle">행사명 <span class="req">필수</span></label><input class="input" id="evTitle" maxlength="60" value="' + esc(ev.title) + '" placeholder="예: 여름불교학교"><p class="field-error"></p></div>' +
          '<div class="field"><label for="evId">행사ID <span class="req">필수</span></label><input class="input" id="evId" maxlength="30" value="' + esc(ev.id) + '" placeholder="예: summer2027"' + (!isNew ? ' readonly' : '') + '><p class="field-hint">신청 링크 주소(/?event=행사ID)에 쓰입니다. 영문 소문자·숫자·_·- (2~30자)</p><p class="field-error"></p></div>' +
          '<div class="field"><label for="evType">행사 유형 <span class="req">필수</span></label><select class="input" id="evType">' + opt(typeOpts, ev.type) + '</select><p class="field-hint" id="evTypeHint"></p></div>' +
          '<div class="field"><label for="evStatus">행사 상태</label><select class="input" id="evStatus">' + opt(statusOpts, ev.status) + '</select></div>' +
          '<div class="field"><label for="evSchedule">일시 <span class="req">필수</span></label><input class="input" id="evSchedule" maxlength="100" value="' + esc(ev.schedule) + '" placeholder="예: 2027. 7. 24(토) ~ 7. 26(월) · 2박 3일"><p class="field-error"></p></div>' +
          '<div class="field"><label for="evPlace">장소</label><input class="input" id="evPlace" maxlength="100" value="' + esc(ev.place) + '" placeholder="예: ○○사찰 교육관 · 대웅전"></div>' +
          '<div class="field"><label for="evCapacity">정원 (1 ~ 10,000명) <span class="req">필수</span></label><input class="input" id="evCapacity" type="number" min="1" max="10000" step="1" value="' + esc(ev.capacity) + '"><p class="field-hint" id="evCapHint"></p><p class="field-error"></p></div>' +
          '<div class="field"><label for="evContact">문의처</label><input class="input" id="evContact" maxlength="100" value="' + esc(ev.contact) + '"></div>' +
        '</div>' +
      '</div>' +

      '<div class="form-section">' +
        '<h3 class="form-section__title"><span class="form-section__eyebrow">02</span> 참가비 · 입금 계좌</h3>' +
        '<div class="form-grid">' +
          '<div class="field"><label for="evFeeType">참가비 유형</label><select class="input" id="evFeeType">' + opt(feeOpts, ev.feeType) + '</select></div>' +
          '<div class="field" data-fee-show="fixed"><label for="evFeeAmount">참가비 금액 (원)</label><input class="input" id="evFeeAmount" type="number" min="0" step="100" value="' + esc(ev.feeAmount) + '"><p class="field-hint">정액형: 1단위(아동 1명 · 1인 · 버스 1인)당 금액입니다.</p><p class="field-error"></p></div>' +
          '<div class="field" data-fee-show="tiered" style="grid-column:1/-1"><label for="evFeeTiers">차등 기준 (구분:금액, 한 줄에 하나)</label><textarea class="input" id="evFeeTiers" rows="3" placeholder="동참:30000&#10;영가:50000&#10;가족:10000">' + esc(ev.feeTiers) + '</textarea><p class="field-hint">기도·접수형에서 구분(동참·영가·가족)별 금액을 자동 계산할 때 씁니다.</p><p class="field-error"></p></div>' +
          '<div class="field" style="grid-column:1/-1"><label for="evFeeNote">참가비 안내문</label><input class="input" id="evFeeNote" maxlength="300" value="' + esc(ev.feeNote) + '" placeholder="예: 아동 1인당 20,000원 (보호자 동반 무료)"></div>' +
          '<div class="field"><label for="evBankName">은행명</label><input class="input" id="evBankName" maxlength="40" value="' + esc(ev.bankName) + '"></div>' +
          '<div class="field"><label for="evAccountNumber">입금 계좌번호</label><input class="input" id="evAccountNumber" maxlength="60" value="' + esc(ev.accountNumber) + '" placeholder="예: 000 0000 0000 00"></div>' +
          '<div class="field"><label for="evAccountHolder">예금주</label><input class="input" id="evAccountHolder" maxlength="40" value="' + esc(ev.accountHolder) + '"></div>' +
        '</div>' +
      '</div>' +

      '<div class="form-section">' +
        '<h3 class="form-section__title"><span class="form-section__eyebrow">03</span> 안내문</h3>' +
        '<div class="field"><label for="evNotice">공지사항 (신청 페이지 상단 배너에 강조 표시)</label><textarea class="input" id="evNotice" rows="3" maxlength="1000" placeholder="예: 여름불교학교 신청을 받습니다. 정원이 차면 대기자로 접수해 주세요.">' + esc(ev.notice) + '</textarea></div>' +
        '<div class="field"><label for="evDetail">상세 안내문</label><textarea class="input" id="evDetail" rows="7" maxlength="5000" placeholder="일정·대상·프로그램 등 자세한 안내를 적어 주세요.">' + esc(ev.detail) + '</textarea></div>' +
        '<div class="form-grid">' +
          '<div class="field"><label for="evSupplies">준비물</label><input class="input" id="evSupplies" maxlength="500" value="' + esc(ev.supplies) + '" placeholder="예: 편한 복장, 세면도구"></div>' +
          '<div class="field" data-type-show="bus"><label for="evBoardPlaces">탑승 장소 (쉼표로 구분)</label><input class="input" id="evBoardPlaces" maxlength="300" value="' + esc(ev.boardingPlaces) + '" placeholder="예: 사찰 정문, 잠실역 8번 출구, 광화문역 5번 출구"><p class="field-hint">이동·좌석형에서 신청서의 탑승 장소 선택지로 쓰입니다.</p></div>' +
        '</div>' +
      '</div>' +

      '<div class="form-section">' +
        '<h3 class="form-section__title"><span class="form-section__eyebrow">04</span> 포스터 이미지</h3>' +
        '<div class="poster-edit">' +
          '<div class="poster-edit__preview" id="evPosterPreview"></div>' +
          '<div class="poster-edit__fields">' +
            '<div class="field"><label for="evPosterUrl">포스터 이미지 주소 (URL)</label><input class="input" id="evPosterUrl" maxlength="3000" value="' + (/^https?:/i.test(state.editorPoster) ? esc(state.editorPoster) : '') + '" placeholder="https://... 또는 아래에서 이미지 파일을 골라 주세요"><p class="field-hint">주소를 직접 넣거나, 아래에서 이미지 파일을 골라 주세요. (파일은 자동으로 압축되어 저장됩니다)</p></div>' +
            '<div class="file-row"><input type="file" class="file-input" id="evPosterFile" accept="image/*" aria-label="포스터 이미지 파일 고르기"><button type="button" class="btn btn--ghost btn--sm" id="posterClearBtn">포스터 비우기</button></div>' +
            '<p class="field-hint" id="evPosterStatus">파일을 고르면 포스터가 알맞게 압축되어 저장 준비됩니다. 파일을 고른 뒤 아래 "행사 저장"을 눌러야 반영됩니다.</p>' +
          '</div>' +
        '</div>' +
      '</div>' +

      '<div class="form-actions">' +
        '<button type="button" class="btn btn--ghost" id="evResetBtn">' + (isNew ? '입력 비우기' : '변경 취소') + '</button>' +
        '<button type="submit" class="btn btn--lg" id="evSaveBtn">' + (isNew ? '새 행사 저장' : '행사 저장') + '</button>' +
      '</div>' +
      '<div class="alert alert--rose" id="evFormAlert" role="alert" hidden style="margin-top:12px"></div>' +
    '</form>';

    host.innerHTML = html;
    syncEventFormVisibility();
    updatePosterPreview();
  }

  var TYPE_HINTS = {
    family_kids: '보호자 + 자녀 최대 6명 · 보험용 주민등록번호(자동 하이픈) · 법정대리인 동의. 정원은 아동 수 기준입니다.',
    individual: '본인 정보 · 법명 · 성별 · 숙박(1박 2일/당일) 선택. 정원은 신청 건수(1인) 기준입니다.',
    prayer: '신청자 정보 · 동참/영가/가족 명단(최대 20명) · 축원 문구. 정원은 명단 인원 기준입니다.',
    bus: '신청자 정보 · 탑승 장소 · 동행 인원 → 버스 인원(본인 포함). 정원은 버스 인원 기준입니다.'
  };
  var CAP_HINTS = {
    family_kids: '정원은 아동 수 기준입니다. (예: 아동 12명)',
    individual: '정원은 신청 인원(1인) 기준입니다.',
    prayer: '정원은 명단 인원 합계 기준입니다.',
    bus: '정원은 버스 인원(신청자 + 동행) 합계 기준입니다.'
  };

  function syncEventFormVisibility() {
    var ft = val('evFeeType');
    $$('[data-fee-show]').forEach(function (f) { f.hidden = f.getAttribute('data-fee-show') !== ft; });
    var tp = val('evType');
    $$('[data-type-show]').forEach(function (f) { f.hidden = f.getAttribute('data-type-show') !== tp; });
    var th = el('evTypeHint');
    if (th) th.textContent = TYPE_HINTS[tp] || '';
    var ch = el('evCapHint');
    if (ch) ch.textContent = CAP_HINTS[tp] || '';
  }

  function updatePosterPreview() {
    var box = el('evPosterPreview');
    if (!box) return;
    var src = safeUrl(state.editorPoster || '');
    if (src) box.innerHTML = '<img src="' + esc(src) + '" alt="포스터 미리보기">';
    else box.textContent = '포스터 없음';
  }

  function posterStatus(msg) {
    var s = el('evPosterStatus');
    if (s) s.textContent = msg;
  }

  function showEventFormAlert(msg) {
    var a = el('evFormAlert');
    if (!a) return;
    if (msg) { a.hidden = false; a.textContent = msg; } else { a.hidden = true; a.textContent = ''; }
  }

  function readEventForm() {
    return {
      id: val('evId').trim().toLowerCase(),
      title: val('evTitle').trim(),
      type: val('evType'),
      status: val('evStatus'),
      schedule: val('evSchedule').trim(),
      place: val('evPlace').trim(),
      capacity: parseInt(val('evCapacity'), 10) || 0,
      feeType: val('evFeeType'),
      feeAmount: parseInt(val('evFeeAmount'), 10) || 0,
      feeNote: val('evFeeNote').trim(),
      feeTiers: val('evFeeTiers').trim(),
      bankName: val('evBankName').trim(),
      accountNumber: val('evAccountNumber').trim(),
      accountHolder: val('evAccountHolder').trim(),
      notice: val('evNotice').trim(),
      detail: val('evDetail').trim(),
      supplies: val('evSupplies').trim(),
      contact: val('evContact').trim(),
      boardingPlaces: val('evBoardPlaces') ? val('evBoardPlaces').trim() : '',
      poster: state.editorPoster || ''
    };
  }

  function saveEventFromForm() {
    var form = el('eventForm');
    if (!form) return;
    clearErrors(form);
    showEventFormAlert('');
    var raw = readEventForm();
    var bad = [];
    if (!raw.title) { markInput(el('evTitle'), '행사명을 입력해 주세요.'); bad.push(el('evTitle')); }
    if (state.editNew) {
      if (!/^[a-z][a-z0-9_-]{1,29}$/.test(raw.id)) { markInput(el('evId'), '영문 소문자로 시작하는 2~30자의 영문·숫자·밑줄·붙임표로 지어 주세요.'); bad.push(el('evId')); }
    }
    if (!raw.schedule) { markInput(el('evSchedule'), '일시를 입력해 주세요.'); bad.push(el('evSchedule')); }
    if (!(raw.capacity >= 1 && raw.capacity <= 10000)) { markInput(el('evCapacity'), '정원은 1명에서 10,000명 사이로 입력해 주세요.'); bad.push(el('evCapacity')); }
    if (raw.feeType === 'fixed' && !(raw.feeAmount >= 1)) { markInput(el('evFeeAmount'), '정액 참가비 금액을 입력해 주세요.'); bad.push(el('evFeeAmount')); }
    if (raw.feeType === 'tiered' && Object.keys(parseTiers(raw.feeTiers)).length === 0) { markInput(el('evFeeTiers'), '차등 기준을 "동참:30000" 같은 줄 형식으로 입력해 주세요.'); bad.push(el('evFeeTiers')); }
    if (bad.length) {
      try { bad[0].scrollIntoView({ behavior: 'smooth', block: 'center' }); bad[0].focus({ preventScroll: true }); } catch (e) { /* 무시 */ }
      toast('빠졌거나 고칠 항목이 있습니다.', true);
      return;
    }

    var payload = { token: state.token, event: raw };
    if (!state.editNew) payload.eventId = state.editId || state.eventId;
    var btn = el('evSaveBtn');
    var old = btn.textContent;
    btn.disabled = true;
    btn.textContent = '저장 중...';

    callApi('saveEvent', payload).then(function (res) {
      btn.disabled = false;
      btn.textContent = old;
      if (!res || !res.ok) { showEventFormAlert((res && res.message) || '저장하지 못했습니다.'); errToast(res); return; }
      var saved = res.event;
      toast('"' + saved.title + '" 행사를 저장했습니다.');
      state.editNew = false;
      state.editId = saved.id;
      state.eventId = saved.id;
      state.editorPoster = saved.poster || '';
      reloadAll().then(function (ok) {
        if (ok) { renderTab(); state.tab === 'events' && window.scrollTo(0, 0); }
      });
    }).catch(function () {
      btn.disabled = false;
      btn.textContent = old;
      netErr();
    });
  }

  function quickSetStatus(status) {
    var ev = currentEventFromState();
    if (!ev) return;
    var doIt = function () {
      var payloadEv = clone(ev);
      payloadEv.status = status;
      callApi('saveEvent', { token: state.token, eventId: ev.id, event: payloadEv }).then(function (res) {
        if (!res || !res.ok) return errToast(res);
        toast('"' + ev.title + '" 상태를 "' + statusLabel(status) + '"(으)로 바꿨습니다.');
        state.editorPoster = res.event.poster || '';
        reloadAll().then(function (ok) { if (ok) renderTab(); });
      }).catch(netErr);
    };
    if (status === 'archived') {
      confirmDialog('종료·보관으로 전환', '이 행사를 종료·보관 상태로 바꾸면 신청 페이지 목록에서 내려갑니다. 자료는 "개인정보·보관" 탭에서 보관_연도로 옮길 수 있습니다. 계속할까요?', '종료·보관으로 바꾸기', doIt);
    } else doIt();
  }

  function shrinkImage(file, maxSide, quality) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onerror = function () { reject(new Error('파일을 읽지 못했습니다.')); };
      reader.onload = function () {
        var dataUrl = String(reader.result || '');
        var isSvgOrGif = /^data:image\/(svg\+xml|gif)/i.test(dataUrl);
        if (isSvgOrGif || (file.size <= 260 * 1024 && /^data:image\/(jpeg|png|webp)/i.test(dataUrl))) {
          resolve(dataUrl);
          return;
        }
        var img = new Image();
        img.onload = function () {
          try {
            var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
            var scale = Math.min(1, maxSide / Math.max(w, h));
            var cw = Math.max(1, Math.round(w * scale)), ch = Math.max(1, Math.round(h * scale));
            var canvas = document.createElement('canvas');
            canvas.width = cw;
            canvas.height = ch;
            var ctx = canvas.getContext('2d');
            ctx.fillStyle = '#FAF0F2';
            ctx.fillRect(0, 0, cw, ch);
            ctx.drawImage(img, 0, 0, cw, ch);
            resolve(canvas.toDataURL('image/jpeg', quality || 0.84));
          } catch (err) { resolve(dataUrl); }
        };
        img.onerror = function () { resolve(dataUrl); };
        img.src = dataUrl;
      };
      reader.readAsDataURL(file);
    });
  }

  function onPosterFileChange(input) {
    var file = input.files && input.files[0];
    input.value = '';
    if (!file) return;
    if (!/^image\//.test(file.type)) {
      posterStatus('이미지 파일만 올릴 수 있습니다.');
      toast('이미지 파일만 올릴 수 있습니다.', true);
      return;
    }
    if (file.size > 9 * 1024 * 1024) {
      posterStatus('9MB 이하의 이미지를 올려 주세요.');
      toast('이미지가 너무 큽니다. 9MB 이하로 올려 주세요.', true);
      return;
    }
    posterStatus('이미지를 준비하는 중...');
    shrinkImage(file, 1200, 0.84).then(function (dataUrl) {
      posterStatus('포스터를 저장하는 중...');
      return callApi('uploadPoster', { token: state.token, fileName: file.name, mimeType: file.type, dataUrl: dataUrl });
    }).then(function (res) {
      if (!res || !res.ok) { posterStatus((res && res.message) || '포스터를 올리지 못했습니다.'); errToast(res); return; }
      state.editorPoster = res.url;
      var u = el('evPosterUrl');
      if (u) u.value = /^https?:/i.test(res.url) ? res.url : '';
      updatePosterPreview();
      posterStatus('포스터가 준비되었습니다. 아래 "행사 저장"을 눌러야 반영됩니다.');
      toast('포스터를 준비했습니다. "행사 저장"을 눌러 주세요.');
    }).catch(function (err) {
      posterStatus('포스터를 올리지 못했습니다. ' + ((err && err.message) || ''));
      toast('포스터를 올리지 못했습니다.', true);
    });
  }

  // ---------------------------------------------------------------------------
  // 7. 개인정보·보관 탭 (관리자 전용)
  // ---------------------------------------------------------------------------

  function renderPrivacyTab(host) {
    var d = state.eventData;
    var ev = d.event;
    var year = nowStamp().slice(0, 4);
    var rrnCount = (d.details || []).filter(function (x) { return !!x.rrn; }).length;
    var hasRows = (d.applications || []).length + (d.details || []).length + (d.waitlist || []).length > 0;
    var archives = state.archives || [];

    var archiveList = archives.length
      ? '<div class="table-wrap"><table class="tbl tbl--mini"><thead><tr><th>보관함</th><th>보관일시</th><th>행사</th><th class="num">신청</th><th class="num">세부명단</th><th class="num">대기자</th></tr></thead><tbody>' +
        archives.map(function (a) {
          return '<tr><td>' + esc(a.sheetName) + '</td><td class="nowrap">' + esc(a.at) + '</td><td>' + esc(a.eventTitle) + ' <span class="sub">' + esc(a.eventId) + '</span></td><td class="num">' + comma(a.applications) + '건</td><td class="num">' + comma(a.details) + '행</td><td class="num">' + comma(a.waitlist) + '건</td></tr>';
        }).join('') + '</tbody></table></div>'
      : '<div class="empty">아직 보관한 행사가 없습니다.</div>';

    host.innerHTML = '<div class="tab-head">' +
        '<div class="tab-head__title"><p class="eyebrow">PRIVACY &amp; ARCHIVE</p><h2 class="tab-title">개인정보 · <em>보관 관리</em></h2>' +
        '<p class="tab-desc">관리자만 쓰는 화면입니다. 행사가 끝나면 보험용 주민등록번호를 파기하고, 자료를 보관_연도 보관함으로 옮겨 현재 자료를 가볍게 유지합니다.</p></div>' +
      '</div>' +
      '<div class="privacy-grid">' +
        '<section class="form-section">' +
          '<h3 class="form-section__title"><span class="form-section__eyebrow">01</span> 보험용 주민등록번호 일괄 파기</h3>' +
          '<p class="field-hint">이 행사의 세부명단에 있는 주민등록번호를 모두 빈칸으로 안전하게 바꿉니다. 파기 전에 두 번 확인합니다.</p>' +
          '<dl class="info-list">' +
            '<div class="info-row"><dt>대상 행사</dt><dd>' + esc(ev.title) + ' <span class="sub">' + esc(ev.id) + '</span></dd></div>' +
            '<div class="info-row"><dt>남은 주민번호</dt><dd><strong>' + comma(rrnCount) + '건</strong></dd></div>' +
            '<div class="info-row"><dt>파기 기록</dt><dd>' + (ev.rrnPurgedAt ? '파기 완료 · ' + esc(ev.rrnPurgedAt) : '아직 파기하지 않았습니다') + '</dd></div>' +
          '</dl>' +
          '<div class="form-actions" style="justify-content:flex-start"><button type="button" class="btn btn--rose-soft" id="purgeRrnBtn"' + (rrnCount ? '' : ' disabled') + '>보험용 주민등록번호 일괄 파기</button></div>' +
        '</section>' +
        '<section class="form-section">' +
          '<h3 class="form-section__title"><span class="form-section__eyebrow">02</span> 종료 행사 보관 이동</h3>' +
          '<p class="field-hint">이 행사의 신청·세부명단·대기자 자료를 "보관_' + esc(year) + '" 보관함으로 옮기고 행사 상태를 종료·보관으로 바꿉니다. 지금 목록에서는 지워지지만 보관 현황에서 다시 확인할 수 있습니다.</p>' +
          '<dl class="info-list">' +
            '<div class="info-row"><dt>옮길 자료</dt><dd>신청 ' + comma((d.applications || []).length) + '건 · 세부명단 ' + comma((d.details || []).length) + '행 · 대기자 ' + comma((d.waitlist || []).length) + '건</dd></div>' +
            '<div class="info-row"><dt>보관함</dt><dd>' + esc('보관_' + year) + '</dd></div>' +
          '</dl>' +
          '<div class="form-actions" style="justify-content:flex-start"><button type="button" class="btn" id="archiveEventBtn"' + (hasRows ? '' : ' disabled') + '>보관_' + esc(year) + '로 이동</button></div>' +
        '</section>' +
      '</div>' +
      '<section class="form-section" style="margin-top:16px">' +
        '<h3 class="form-section__title"><span class="form-section__eyebrow">03</span> 보관 현황</h3>' + archiveList +
      '</section>' +
      '<div class="alert">개인정보 보호 안내 — 행사보험 가입용 주민등록번호는 행사 종료 후 지체 없이 파기하고, 파기한 뒤에는 보고서에도 주민등록번호가 나오지 않습니다. 신청 자료는 행사 종료 및 정산이 끝난 뒤 보관함으로 옮겨 보관해 주세요.</div>';
  }

  function startPurgeRrn() {
    var n = (state.eventData.details || []).filter(function (x) { return !!x.rrn; }).length;
    if (!n) { toast('파기할 주민등록번호가 없습니다.', true); return; }
    confirmDialog('주민등록번호 일괄 파기', '이 행사의 주민등록번호 ' + n + '건을 모두 빈칸으로 바꿉니다. 한 번 파기하면 되돌릴 수 없습니다. 다음 단계에서 한 번 더 확인합니다.', '다음 단계', function () {
      openPurgeConfirm(n);
    });
  }

  function openPurgeConfirm(n) {
    openModal({
      title: '마지막 확인 — 주민등록번호 일괄 파기',
      body: '<p>되돌릴 수 없습니다. <strong>' + esc(state.eventData.event.title) + '</strong>의 주민등록번호 <strong>' + n + '건</strong>이 빈칸으로 바뀝니다.</p>' +
        '<div class="field"><label for="purgeConfirmInput">확인을 위해 아래 칸에 "파기"라고 입력해 주세요.</label><input class="input" id="purgeConfirmInput" autocomplete="off" placeholder="파기"><p class="field-error" id="purgeConfirmErr"></p></div>',
      actions: [
        { label: '취소', cls: 'btn--ghost', onClick: closeModal },
        { label: '일괄 파기 실행', cls: 'btn--rose-soft', id: 'purgeExecBtn', disabled: true, onClick: executePurgeRrn }
      ],
      onOpen: function (root) {
        var input = $('#purgeConfirmInput', root);
        var btn = $('#purgeExecBtn', root);
        if (input && btn) {
          input.addEventListener('input', function () { btn.disabled = input.value.trim() !== '파기'; });
          try { input.focus(); } catch (e) { /* 무시 */ }
        }
      }
    });
  }

  function executePurgeRrn() {
    var eventId = state.eventId;
    callApi('purgeRrn', { token: state.token, eventId: eventId }).then(function (res) {
      if (!res || !res.ok) {
        var er = el('purgeConfirmErr');
        if (er) er.textContent = (res && res.message) || '파기하지 못했습니다.';
        return;
      }
      closeModal();
      toast('주민등록번호 ' + res.cleared + '건을 파기했습니다.');
      reloadAll().then(function (ok) { if (ok) renderTab(); });
    }).catch(netErr);
  }

  function startArchive() {
    var d = state.eventData;
    var ev = d.event;
    var year = nowStamp().slice(0, 4);
    confirmDialog('종료 행사 보관 이동', '이 행사의 신청 ' + (d.applications || []).length + '건, 세부명단 ' + (d.details || []).length + '행, 대기자 ' + (d.waitlist || []).length + '건을 "보관_' + year + '" 보관함으로 옮기고 행사 상태를 종료·보관으로 바꿉니다. 지금 목록에서는 지워지지만 보관 현황에서 다시 확인할 수 있습니다. 계속할까요?', '보관_' + year + '로 이동', function () {
      callApi('archiveEvent', { token: state.token, eventId: ev.id }).then(function (res) {
        if (!res || !res.ok) return errToast(res);
        toast(res.sheetName + ' 보관함으로 신청 ' + res.applications + '건을 옮겼습니다.');
        reloadAll().then(function (ok) { if (ok) renderTab(); });
      }).catch(netErr);
    });
  }

  // ---------------------------------------------------------------------------
  // 8. 계정 관리 탭 (관리자 전용)
  // ---------------------------------------------------------------------------

  function loadAccounts() {
    return callApi('listAccounts', { token: state.token }).then(function (res) {
      if (!res || !res.ok) { errToast(res); return false; }
      state.accounts = res.accounts || [];
      return true;
    });
  }

  function renderAccountsTab(host) {
    if (state.accounts === null) {
      host.innerHTML = '<div class="empty">계정 목록을 불러오는 중...</div>';
      loadAccounts().then(function (ok) {
        if (ok && state.tab === 'accounts') renderTab();
        else if (!ok && state.tab === 'accounts') host.innerHTML = '<div class="empty">계정 목록을 불러오지 못했습니다.</div>';
      });
      return;
    }
    var list = state.accounts.slice();
    var rows = list.map(function (a) {
      var isSelf = state.user && a.id === state.user.id;
      return '<tr>' +
        '<td class="cell-name">' + esc(a.id) + (isSelf ? ' <span class="sub">(나)</span>' : '') + '</td>' +
        '<td>' + esc(a.name) + '</td>' +
        '<td><span class="pill ' + (a.role === '관리자' ? 'pill--open' : 'pill--upcoming') + '">' + esc(a.role) + '</span></td>' +
        '<td><span class="pill ' + (a.active ? 'pill--green' : 'pill--gray') + '">' + (a.active ? '사용' : '중지') + '</span></td>' +
        '<td class="nowrap">' + esc(a.lastLogin || '-') + '</td>' +
        '<td><div class="cell-actions">' +
          '<button type="button" class="btn btn--ghost btn--sm" data-acct-edit="' + esc(a.id) + '">이름·역할</button>' +
          '<button type="button" class="btn btn--ghost btn--sm" data-acct-pw="' + esc(a.id) + '">비밀번호 초기화</button>' +
          '<button type="button" class="btn ' + (a.active ? 'btn--gray' : 'btn--green') + ' btn--sm" data-acct-toggle="' + esc(a.id) + '"' + (isSelf ? ' disabled' : '') + '>' + (a.active ? '사용 중지' : '사용') + '</button>' +
        '</div></td>' +
      '</tr>';
    }).join('');

    host.innerHTML = '<div class="tab-head">' +
        '<div class="tab-head__title"><p class="eyebrow">ACCOUNTS</p><h2 class="tab-title">계정 <em>관리</em></h2>' +
        '<p class="tab-desc">관리자와 직원 계정을 만들고 이름·역할을 바꾸거나 비밀번호를 초기화합니다. 직원 계정에는 주민등록번호가 서버에서 전달되지 않습니다.</p></div>' +
      '</div>' +
      '<form id="acctNewForm" class="form-section" novalidate>' +
        '<h3 class="form-section__title"><span class="form-section__eyebrow">NEW</span> 새 계정 만들기</h3>' +
        '<div class="acct-form">' +
          '<div class="field"><label for="acctNewId">아이디</label><input class="input" id="acctNewId" maxlength="20" placeholder="예: 직원11" autocomplete="off"></div>' +
          '<div class="field"><label for="acctNewName">이름</label><input class="input" id="acctNewName" maxlength="30" placeholder="예: 김보리"></div>' +
          '<div class="field"><label for="acctNewRole">역할</label><select class="input" id="acctNewRole"><option value="직원">직원</option><option value="관리자">관리자</option></select></div>' +
          '<div class="field"><label for="acctNewPw">초기 비밀번호 (6자 이상)</label><input class="input" id="acctNewPw" type="password" maxlength="60" autocomplete="new-password"></div>' +
          '<button type="submit" class="btn" id="acctNewBtn">계정 추가</button>' +
        '</div>' +
        '<div class="alert alert--rose" id="acctNewAlert" role="alert" hidden></div>' +
      '</form>' +
      '<div class="form-section">' +
        '<h3 class="form-section__title"><span class="form-section__eyebrow">LIST</span> 계정 목록 <span class="panel__sub">' + comma(list.length) + '개</span></h3>' +
        '<div class="table-wrap"><table class="tbl"><thead><tr><th>아이디</th><th>이름</th><th>역할</th><th>상태</th><th>최근 로그인</th><th>처리</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
      '</div>';
  }

  function onAcctNewSubmit() {
    var form = el('acctNewForm');
    clearErrors(form);
    var alertEl = el('acctNewAlert');
    alertEl.hidden = true;
    var id = val('acctNewId').trim(), name = val('acctNewName').trim(), role = val('acctNewRole'), pw = val('acctNewPw');
    var bad = [];
    if (!id) { markInput(el('acctNewId'), '아이디를 입력해 주세요.'); bad.push(el('acctNewId')); }
    if (!name) { markInput(el('acctNewName'), '이름을 입력해 주세요.'); bad.push(el('acctNewName')); }
    if (pw.length < 6) { markInput(el('acctNewPw'), '6자 이상으로 정해 주세요.'); bad.push(el('acctNewPw')); }
    if (bad.length) { focusFirst(bad[0]); return; }
    callApi('createAccount', { token: state.token, id: id, name: name, role: role, password: pw }).then(function (res) {
      if (!res || !res.ok) { alertEl.hidden = false; alertEl.textContent = (res && res.message) || '계정을 만들지 못했습니다.'; errToast(res); return; }
      toast('"' + res.account.id + '" 계정을 만들었습니다.');
      loadAccounts().then(function () { if (state.tab === 'accounts') renderTab(); });
    }).catch(netErr);
  }

  function editAccount(id) {
    var acc = findAccount(id);
    if (!acc) return;
    openModal({
      title: '계정 수정 — ' + acc.id,
      body: '<div class="field"><label for="acctEditName">이름</label><input class="input" id="acctEditName" maxlength="30" value="' + esc(acc.name) + '"></div>' +
        '<div class="field"><label for="acctEditRole">역할</label><select class="input" id="acctEditRole"><option value="직원"' + (acc.role === '직원' ? ' selected' : '') + '>직원</option><option value="관리자"' + (acc.role === '관리자' ? ' selected' : '') + '>관리자</option></select><p class="field-error" id="acctEditErr"></p></div>',
      actions: [
        { label: '취소', cls: 'btn--ghost', onClick: closeModal },
        {
          label: '저장', cls: '', onClick: function () {
            callApi('updateAccount', { token: state.token, id: acc.id, name: val('acctEditName').trim(), role: val('acctEditRole') }).then(function (res) {
              if (!res || !res.ok) { var er = el('acctEditErr'); if (er) er.textContent = (res && res.message) || '저장하지 못했습니다.'; return; }
              closeModal();
              toast('"' + acc.id + '" 계정을 수정했습니다.');
              loadAccounts().then(function () { if (state.tab === 'accounts') renderTab(); });
            }).catch(netErr);
          }
        }
      ]
    });
  }

  function resetAccountPw(id) {
    var acc = findAccount(id);
    if (!acc) return;
    openModal({
      title: '비밀번호 초기화 — ' + acc.id,
      body: '<p>새 비밀번호를 정해 아래에 입력해 주세요. 초기화하면 지금 쓰던 비밀번호는 바로 쓸 수 없습니다.</p>' +
        '<div class="field"><label for="acctPwNew">새 비밀번호 (6자 이상)</label><input class="input" id="acctPwNew" type="password" maxlength="60" autocomplete="new-password"><p class="field-error" id="acctPwErr"></p></div>',
      actions: [
        { label: '취소', cls: 'btn--ghost', onClick: closeModal },
        {
          label: '초기화', cls: '', onClick: function () {
            var pw = val('acctPwNew');
            if (pw.length < 6) { var er = el('acctPwErr'); if (er) er.textContent = '6자 이상으로 정해 주세요.'; return; }
            callApi('resetPassword', { token: state.token, id: acc.id, newPassword: pw }).then(function (res) {
              if (!res || !res.ok) { var e2 = el('acctPwErr'); if (e2) e2.textContent = (res && res.message) || '초기화하지 못했습니다.'; return; }
              closeModal();
              toast('"' + acc.id + '" 계정의 비밀번호를 초기화했습니다. 새 비밀번호를 본인에게 알려 주세요.');
            }).catch(netErr);
          }
        }
      ]
    });
  }

  function toggleAccountActive(id) {
    var acc = findAccount(id);
    if (!acc) return;
    var next = !acc.active;
    confirmDialog(next ? '계정 사용' : '계정 사용 중지', '"' + acc.id + '" 계정을 ' + (next ? '다시 사용할 수 있게' : '사용 중지') + '할까요?' + (next ? '' : ' 사용 중지하면 바로 로그아웃됩니다.'), next ? '사용' : '사용 중지', function () {
      callApi('toggleAccount', { token: state.token, id: acc.id, active: next }).then(function (res) {
        if (!res || !res.ok) return errToast(res);
        toast('"' + acc.id + '" 계정을 ' + (next ? '사용' : '중지') + '했습니다.');
        loadAccounts().then(function () { if (state.tab === 'accounts') renderTab(); });
      }).catch(netErr);
    });
  }

  // ---------------------------------------------------------------------------
  // 9. 설정 탭 (관리자 전용)
  // ---------------------------------------------------------------------------

  function renderSettingsTab(host) {
    var s = state.settings || {};
    host.innerHTML = '<div class="tab-head">' +
        '<div class="tab-head__title"><p class="eyebrow">SETTINGS</p><h2 class="tab-title">설정</h2>' +
        '<p class="tab-desc">신청 페이지와 관리 화면에 쓰이는 사찰명과 안내 문구, 연결 상태를 확인합니다.</p></div>' +
      '</div>' +
      '<form id="settingsForm" class="form-section" novalidate>' +
        '<h3 class="form-section__title"><span class="form-section__eyebrow">SITE</span> 사찰 · 안내 문구</h3>' +
        '<div class="field"><label for="setTemple">사찰명(기관명)</label><input class="input" id="setTemple" maxlength="40" value="' + esc(s.templeName || '') + '"><p class="field-hint">신청 페이지와 관리 화면 상단에 표시됩니다.</p><p class="field-error"></p></div>' +
        '<div class="field"><label for="setContact">기본 문의처</label><input class="input" id="setContact" maxlength="60" value="' + esc(s.defaultContact || '') + '"></div>' +
        '<div class="field"><label for="setIntro">행사 목록 소개문</label><textarea class="input" id="setIntro" rows="3" maxlength="400">' + esc(s.listIntro || '') + '</textarea></div>' +
        '<div class="form-actions" style="justify-content:flex-start"><button type="submit" class="btn" id="settingsSaveBtn">설정 저장</button></div>' +
      '</form>' +
      '<div class="form-section">' +
        '<h3 class="form-section__title"><span class="form-section__eyebrow">CONNECTION</span> 연결 상태</h3>' +
        '<dl class="info-list">' +
          '<div class="info-row"><dt>동작 모드</dt><dd>' + (TEH.isSupabase() ? 'Supabase 연동 중 (PostgreSQL · 서울 리전)' : hasServer() ? '구글 시트(Apps Script) 연동 중' : '체험 모드 — 이 브라우저에만 저장됩니다') + '</dd></div>' +
          (TEH.isSupabase()
            ? '<div class="info-row"><dt>Supabase 프로젝트</dt><dd><code>' + esc(TEH.supabaseUrl().replace(/^https?:\/\//, '')) + '</code></dd></div>'
            : '<div class="info-row"><dt>구글 시트</dt><dd>' + (state.sheetUrl ? '<button type="button" class="link-btn" id="openSheetBtn2">구글 시트 열기</button>' : '연결된 시트가 없습니다.') + '</dd></div>') +
        '</dl>' +
        (TEH.isSupabase()
          ? '<p class="field-hint">운영 자료는 Supabase 프로젝트의 표(teh_*)에 저장되고, 외부에는 <code>teh_api</code> RPC 하나만 열려 있습니다. 비밀 키는 config.js에 넣지 말고 Supabase 대시보드에서만 관리하세요.</p>'
          : '<p class="field-hint">실제 운영은 config.js의 window.TEH_SUPABASE_URL · window.TEH_SUPABASE_ANON_KEY(권장) 또는 window.TEH_GAS_URL에 Apps Script 웹 앱 주소(/exec)를 넣으면 저장됩니다. 자세한 순서는 README.md · gas/배포_안내.md를 참고해 주세요.</p>') +
        (!hasServer() ? '<div class="form-actions" style="justify-content:flex-start"><button type="button" class="btn btn--ghost btn--sm" id="demoResetBtn">체험 자료 처음 상태로 되돌리기</button></div>' : '') +
      '</div>';
  }

  function saveSettingsForm() {
    var form = el('settingsForm');
    clearErrors(form);
    var temple = val('setTemple').trim();
    if (!temple) { markInput(el('setTemple'), '사찰명을 입력해 주세요.'); focusFirst(el('setTemple')); return; }
    var btn = el('settingsSaveBtn');
    btn.disabled = true;
    callApi('saveSettings', { token: state.token, settings: { templeName: temple, defaultContact: val('setContact').trim(), listIntro: val('setIntro').trim() } }).then(function (res) {
      btn.disabled = false;
      if (!res || !res.ok) return errToast(res);
      state.settings = res.settings;
      renderHeader();
      toast('설정을 저장했습니다.');
    }).catch(function () { btn.disabled = false; netErr(); });
  }

  // ---------------------------------------------------------------------------
  // 비밀번호 변경 (본인)
  // ---------------------------------------------------------------------------

  function openChangePassword() {
    openModal({
      title: '비밀번호 변경',
      body: '<div class="field"><label for="pwCur">현재 비밀번호</label><input class="input" id="pwCur" type="password" autocomplete="current-password"></div>' +
        '<div class="field"><label for="pwNew">새 비밀번호 (6자 이상)</label><input class="input" id="pwNew" type="password" autocomplete="new-password"></div>' +
        '<div class="field"><label for="pwNew2">새 비밀번호 확인</label><input class="input" id="pwNew2" type="password" autocomplete="new-password"><p class="field-error" id="pwErr"></p></div>',
      actions: [
        { label: '취소', cls: 'btn--ghost', onClick: closeModal },
        {
          label: '비밀번호 변경', cls: '', onClick: function () {
            var cur = val('pwCur'), n1 = val('pwNew'), n2 = val('pwNew2');
            var er = el('pwErr');
            er.textContent = '';
            if (!cur) { er.textContent = '현재 비밀번호를 입력해 주세요.'; return; }
            if (n1.length < 6) { er.textContent = '새 비밀번호는 6자 이상으로 정해 주세요.'; return; }
            if (n1 !== n2) { er.textContent = '새 비밀번호 확인이 서로 다릅니다.'; return; }
            callApi('changePassword', { token: state.token, currentPassword: cur, newPassword: n1 }).then(function (res) {
              if (!res || !res.ok) { er.textContent = (res && res.message) || '변경하지 못했습니다.'; return; }
              closeModal();
              toast('비밀번호를 바꿨습니다.');
            }).catch(netErr);
          }
        }
      ]
    });
  }

  // ---------------------------------------------------------------------------
  // 폼 오류 표시 도우미
  // ---------------------------------------------------------------------------

  function markInput(input, msg) {
    if (!input) return;
    var f = input.closest ? input.closest('.field') : null;
    if (!f) return;
    f.classList.add('is-err');
    var e = f.querySelector('.field-error');
    if (e) e.textContent = msg;
  }
  function clearErrors(form) {
    if (!form) return;
    $$('.field', form).forEach(function (f) { f.classList.remove('is-err'); });
    $$('.field-error', form).forEach(function (e) { e.textContent = ''; });
  }
  function focusFirst(node) {
    try { node.scrollIntoView({ behavior: 'smooth', block: 'center' }); if (node.focus) node.focus({ preventScroll: true }); } catch (e) { /* 무시 */ }
  }

  // ---------------------------------------------------------------------------
  // 탭 안 이벤트 위임
  // ---------------------------------------------------------------------------

  function onTabClick(e) {
    var t = e.target;
    if (!t || !t.closest) return;

    var sortBtn = t.closest('[data-sort]');
    if (sortBtn) { onSortClick(sortBtn.getAttribute('data-sort')); return; }

    if (t.closest('#rosterRrnBtn')) { state.rosterRrn = !state.rosterRrn; renderRosterTab(el('tabContent')); return; }

    var payBtn = t.closest('[data-toggle-pay]');
    if (payBtn) { togglePayment(payBtn.getAttribute('data-toggle-pay')); return; }

    var attBtn = t.closest('[data-toggle-att]');
    if (attBtn) { toggleAttend(attBtn.getAttribute('data-toggle-att')); return; }

    var canBtn = t.closest('[data-cancel]');
    if (canBtn) { askCancel(canBtn.getAttribute('data-cancel')); return; }

    var uncBtn = t.closest('[data-uncancel]');
    if (uncBtn) { setPayment(uncBtn.getAttribute('data-uncancel'), '미확인'); return; }

    var statBtn = t.closest('[data-stat-go]');
    if (statBtn) { onStatGo(statBtn); return; }

    var waitBtn = t.closest('[data-wait-toggle]');
    if (waitBtn) { toggleWait(waitBtn.getAttribute('data-wait-toggle')); return; }

    if (t.closest('#repPreviewBtn')) { openReportPreview(); return; }
    if (t.closest('#repHtmlBtn')) { downloadReportHtml(); return; }
    if (t.closest('#repCsvBtn')) { downloadReportCsv(); return; }
    if (t.closest('#repPrintBtn')) { printReport(); return; }
    if (t.closest('#repSheetBtn')) { openSheet(); return; }

    if (t.closest('#evNewBtn')) {
      state.editNew = true;
      state.editId = null;
      state.editorPoster = '';
      renderEventsTab(el('tabContent'));
      try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (err) { window.scrollTo(0, 0); }
      return;
    }
    if (t.closest('#evResetBtn')) {
      if (state.editNew) { state.editNew = false; state.editId = state.eventId; }
      var cur = (state.eventData && state.eventData.event) || currentEventFromState() || {};
      state.editorPoster = cur.poster || '';
      renderEventsTab(el('tabContent'));
      return;
    }
    if (t.closest('#evCopyLinkBtn')) {
      var evc = currentEventFromState();
      if (!evc) return;
      var link = location.origin + '/?event=' + encodeURIComponent(evc.id);
      copyText(link).then(function (ok) { toast(ok ? ('신청 링크를 복사했습니다: ' + link) : '복사하지 못했습니다. 주소를 직접 복사해 주세요.', !ok); });
      return;
    }
    var stBtn = t.closest('[data-status-switch]');
    if (stBtn) { quickSetStatus(stBtn.getAttribute('data-status-switch')); return; }

    if (t.closest('#posterClearBtn')) {
      state.editorPoster = '';
      var u = el('evPosterUrl');
      if (u) u.value = '';
      updatePosterPreview();
      return;
    }

    if (t.closest('#purgeRrnBtn')) { startPurgeRrn(); return; }
    if (t.closest('#archiveEventBtn')) { startArchive(); return; }

    var acctEdit = t.closest('[data-acct-edit]');
    if (acctEdit) { editAccount(acctEdit.getAttribute('data-acct-edit')); return; }
    var acctPw = t.closest('[data-acct-pw]');
    if (acctPw) { resetAccountPw(acctPw.getAttribute('data-acct-pw')); return; }
    var acctTog = t.closest('[data-acct-toggle]');
    if (acctTog) { toggleAccountActive(acctTog.getAttribute('data-acct-toggle')); return; }

    if (t.closest('#openSheetBtn2')) { openSheet(); return; }
    if (t.closest('#demoResetBtn')) {
      confirmDialog('체험 자료 되돌리기', '체험 모드에서 바꾼 행사·신청·계정 자료가 모두 지워지고 처음 예시 상태로 돌아갑니다. 계속할까요?', '처음 상태로 되돌리기', function () {
        if (window.TEH_DEMO) window.TEH_DEMO.reset();
        location.reload();
      });
      return;
    }
  }

  function onTabInput(e) {
    var id = e.target && e.target.id;
    if (id === 'rosterSearch') { state.rosterQuery = e.target.value; renderRosterArea(); }
    else if (id === 'paySearch') { state.payQuery = e.target.value; renderPayArea(); }
    else if (id === 'evPosterUrl') { state.editorPoster = e.target.value.trim(); updatePosterPreview(); }
  }

  function onTabChange(e) {
    var t = e.target;
    var id = t && t.id;
    if (id === 'rosterPayFilter') { state.rosterPay = t.value; renderRosterArea(); }
    else if (id === 'rosterAttFilter') { state.rosterAtt = t.value; renderRosterArea(); }
    else if (id === 'repRrnChk') { state.reportRrn = !!t.checked; }
    else if (id === 'evType' || id === 'evFeeType') { syncEventFormVisibility(); }
    else if (id === 'evPosterFile') { onPosterFileChange(t); }
  }

  function onTabSubmit(e) {
    var id = e.target && e.target.id;
    if (id === 'eventForm') { e.preventDefault(); saveEventFromForm(); }
    else if (id === 'settingsForm') { e.preventDefault(); saveSettingsForm(); }
    else if (id === 'acctNewForm') { e.preventDefault(); onAcctNewSubmit(); }
  }

})();
