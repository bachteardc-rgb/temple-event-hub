/* 사찰 행사 신청·관리 (범용판) — 신청 페이지(보호자·신도 전용) 스크립트 */
(function () {
  'use strict';

  var $ = TEH.$, $$ = TEH.$$, esc = TEH.esc, comma = TEH.comma, won = TEH.won,
    show = TEH.show, hide = TEH.hide, toast = TEH.toast, openModal = TEH.openModal, closeModal = TEH.closeModal,
    callApi = TEH.callApi, typeLabel = TEH.typeLabel, feeLabel = TEH.feeLabel,
    statusLabel = TEH.statusLabel, statusClass = TEH.statusClass, payClass = TEH.payClass,
    attLabel = TEH.attLabel, parseTiers = TEH.parseTiers, feeMainText = TEH.feeMainText,
    boardingList = TEH.boardingList, safeUrl = TEH.safeUrl, onlyDigits = TEH.onlyDigits,
    phone8 = TEH.phone8, rrn13 = TEH.rrn13, isValidDateStr = TEH.isValidDateStr, todayStr = TEH.todayStr,
    hasServer = TEH.hasServer, copyText = TEH.copyText;

  var MAX_CHILDREN = 6;
  var MAX_ENTRIES = 20;

  var state = {
    events: [],
    settings: {},
    event: null,
    listFilter: 'all',
    lastSubmit: null,
    lookupResult: null
  };

  function el(id) { return document.getElementById(id); }
  function val(id) { var e = el(id); return e ? e.value : ''; }
  function setText(id, t) { var e = el(id); if (e) e.textContent = t; }

  // ---------------------------------------------------------------------------
  // 시작
  // ---------------------------------------------------------------------------

  document.addEventListener('DOMContentLoaded', init);

  function init() {
    bindStaticEvents();
    var params = new URLSearchParams(location.search);
    var eventId = params.get('event');

    callApi('bootstrap', {}).then(function (res) {
      if (!res || !res.ok) {
        showBootError((res && res.message) || '행사 정보를 불러오지 못했습니다. 잠시 후 새로고침해 주세요.');
        return;
      }
      state.events = res.events || [];
      state.settings = res.settings || {};
      applySettings();
      if (eventId) openEvent(eventId, false);
      else showList(false);
    }).catch(function () {
      showBootError('서버와 연결하지 못했습니다. 잠시 후 새로고침해 주세요.');
    });

    window.addEventListener('popstate', function () {
      var id = new URLSearchParams(location.search).get('event');
      if (id) openEvent(id, false);
      else showList(false);
    });
  }

  function showBootError(msg) {
    hide(el('listView'));
    var dv = el('detailView');
    dv.innerHTML = '<div class="wrap detail-main"><div class="alert alert--rose" role="alert">' + esc(msg) + '</div>' +
      '<div style="margin-top:16px"><button type="button" class="btn" id="bootRetryBtn">다시 불러오기</button></div></div>';
    show(dv);
    var b = el('bootRetryBtn');
    if (b) b.addEventListener('click', function () { location.reload(); });
  }

  function applySettings() {
    var s = state.settings || {};
    var temple = s.templeName || '○○사찰';
    setText('brandMark', temple);
    setText('heroTemple', temple);
    setText('footTemple', temple);
    setText('footContact', s.defaultContact || '사무실');
    setText('footCopy', temple + ' 행사 신청 안내');
    setText('listIntro', s.listIntro || '사찰에서 마련한 행사 일정을 확인하고 신청하실 수 있습니다.');
    var mode = el('footMode');
    if (mode) mode.textContent = TEH.isSupabase() ? 'Supabase 연동' : hasServer() ? '구글 시트 연동' : '체험 모드 · 예시 자료로 동작하며 이 브라우저에만 저장됩니다.';
    document.title = temple + ' 행사 신청';
  }

  function setTopNav(which) {
    var listBtn = el('navListBtn');
    var lookupBtn = el('lookupOpenBtn');
    var isLookup = (which === 'lookup');
    if (listBtn) {
      listBtn.classList.toggle('navbtn--solid', !isLookup);
      if (!isLookup) listBtn.setAttribute('aria-current', 'page');
      else listBtn.removeAttribute('aria-current');
    }
    if (lookupBtn) {
      lookupBtn.classList.toggle('navbtn--solid', isLookup);
      lookupBtn.setAttribute('aria-pressed', isLookup ? 'true' : 'false');
    }
  }

  function bindStaticEvents() {
    setTopNav('list');
    var lookupBtn = el('lookupOpenBtn');
    if (lookupBtn) lookupBtn.addEventListener('click', function () { openLookup(); });

    ['navListBtn', 'brandLink'].forEach(function (id) {
      var a = el(id);
      if (a) a.addEventListener('click', function (e) {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        e.preventDefault();
        showList(true);
      });
    });

    var pm = el('posterModal');
    if (pm) pm.addEventListener('click', function (e) {
      if (e.target === pm || e.target.id === 'posterModalClose') pm.hidden = true;
    });
    var pmClose = el('posterModalClose');
    if (pmClose) pmClose.addEventListener('click', function () { if (pm) pm.hidden = true; });

    // 행사 카드·링크 이동 (목록 또는 상세 안의 링크)
    document.addEventListener('click', function (e) {
      var a = e.target.closest ? e.target.closest('[data-open-event]') : null;
      if (!a) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      e.preventDefault();
      openEvent(a.getAttribute('data-open-event'), true);
    });

    // 휴대폰·주민번호 자동 하이픈 + 금액 실시간 계산
    document.addEventListener('input', function (e) {
      var t = e.target;
      if (!t || !t.classList) return;
      if (t.classList.contains('js-phone8')) {
        var p = phone8(t.value);
        if (t.value !== p) t.value = p;
      }
      if (t.classList.contains('js-rrn')) {
        var r = rrn13(t.value);
        if (t.value !== r) t.value = r;
      }
      var host = el('applyHost');
      if (host && host.contains(t)) syncFee();
    });
    document.addEventListener('change', function (e) {
      var host = el('applyHost');
      if (host && host.contains(e.target)) syncFee();
    });

    // 상세 화면 안의 동적 버튼·폼
    var dv = el('detailView');
    if (dv) {
      dv.addEventListener('click', onDetailClick);
      dv.addEventListener('submit', onDetailSubmit);
    }
  }

  // ---------------------------------------------------------------------------
  // 행사 목록
  // ---------------------------------------------------------------------------

  function showList(push) {
    state.event = null;
    setTopNav('list');
    hide(el('detailView'));
    show(el('listView'));
    if (push) history.pushState({}, '', '/');
    document.title = (state.settings.templeName || '사찰') + ' 행사 신청';
    renderList();
    window.scrollTo(0, 0);
  }

  function listEvents() {
    return state.events.filter(function (e) { return e.status !== 'archived'; });
  }

  function renderList() {
    var all = listEvents();
    var filters = [
      { id: 'all', label: '전체' },
      { id: 'open', label: '접수중' },
      { id: 'upcoming', label: '예정' },
      { id: 'closed', label: '마감' }
    ];
    var chips = filters.map(function (f) {
      var n = f.id === 'all' ? all.length : all.filter(function (e) { return e.status === f.id; }).length;
      return '<button type="button" class="chip' + (state.listFilter === f.id ? ' is-on' : '') + '" data-filter="' + f.id + '">' + esc(f.label) + ' ' + n + '</button>';
    }).join('');
    var chipsEl = el('statusChips');
    chipsEl.innerHTML = chips;
    $$('.chip', chipsEl).forEach(function (b) {
      b.addEventListener('click', function () { state.listFilter = b.getAttribute('data-filter'); renderList(); });
    });

    var order = { open: 0, upcoming: 1, closed: 2 };
    var list = all.filter(function (e) { return state.listFilter === 'all' || e.status === state.listFilter; });
    list.sort(function (a, b) {
      var d = (order[a.status] || 9) - (order[b.status] || 9);
      if (d !== 0) return d;
      return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
    });

    setText('listCount', '행사 ' + comma(list.length) + '개');
    var grid = el('eventGrid');
    grid.innerHTML = list.map(eventCardHtml).join('');
    el('listEmpty').hidden = list.length > 0;
  }

  function eventCardHtml(ev) {
    var poster = safeUrl(ev.poster);
    var href = '/?event=' + encodeURIComponent(ev.id);
    var pct = ev.capacity ? Math.min(100, Math.round((ev.appliedHeadcount / ev.capacity) * 1000) / 10) : 0;
    var posterHtml = poster
      ? '<img src="' + esc(poster) + '" alt="' + esc(ev.title) + ' 포스터" loading="lazy">'
      : '<span>' + esc(ev.title) + '</span>';
    var remainMain, remainSub;
    if (ev.status === 'upcoming') {
      remainMain = '접수 시작 전';
      remainSub = '정원 ' + comma(ev.capacity) + '명';
    } else if (ev.isFull) {
      remainMain = '정원 마감';
      remainSub = ev.status === 'open' ? '대기자 등록 가능' : '접수 마감';
    } else {
      remainMain = '남은 자리 ' + comma(ev.remaining) + '명';
      remainSub = '정원 ' + comma(ev.capacity) + '명 · 신청 ' + comma(ev.appliedCount) + '건';
    }
    var cta;
    if (ev.status === 'open' && !ev.isFull) {
      cta = '<a class="btn btn--sm" href="' + esc(href) + '" data-open-event="' + esc(ev.id) + '">신청하기</a>';
    } else if (ev.status === 'open' && ev.isFull) {
      cta = '<a class="btn btn--sm btn--rose-soft" href="' + esc(href) + '" data-open-event="' + esc(ev.id) + '">대기자 등록</a>';
    } else if (ev.status === 'upcoming') {
      cta = '<a class="btn btn--sm btn--ghost" href="' + esc(href) + '" data-open-event="' + esc(ev.id) + '">안내 보기</a>';
    } else {
      cta = '<a class="btn btn--sm btn--ghost" href="' + esc(href) + '" data-open-event="' + esc(ev.id) + '">안내 보기</a>';
    }
    return '<article class="event-card">' +
      '<a class="event-card__poster' + (poster ? '' : ' event-card__poster--empty') + '" href="' + esc(href) + '" data-open-event="' + esc(ev.id) + '" aria-label="' + esc(ev.title) + ' 자세히 보기">' + posterHtml + '</a>' +
      '<div class="event-card__body">' +
        '<div class="event-card__tags"><span class="pill ' + statusClass(ev.status) + '">' + esc(statusLabel(ev.status)) + '</span><span class="mark">' + esc(typeLabel(ev.type)) + '</span></div>' +
        '<h2 class="event-card__title"><a href="' + esc(href) + '" data-open-event="' + esc(ev.id) + '">' + esc(ev.title) + '</a></h2>' +
        '<div class="event-card__meta"><span>' + esc(ev.schedule) + '</span><span>' + esc(ev.place || '') + '</span></div>' +
        '<div class="event-card__remain"><div class="event-card__remain-text"><strong>' + esc(remainMain) + '</strong><span>' + esc(remainSub) + '</span></div><div class="progress" role="img" aria-label="정원 대비 신청 인원"><i style="width:' + pct + '%"></i></div></div>' +
        '<div class="event-card__foot"><span class="event-card__fee">' + esc(feeLabel(ev.feeType)) + (ev.feeType === 'fixed' ? ' · ' + won(ev.feeAmount) : '') + '</span>' + cta + '</div>' +
      '</div>' +
    '</article>';
  }

  // ---------------------------------------------------------------------------
  // 행사 상세
  // ---------------------------------------------------------------------------

  function openEvent(eventId, push) {
    callApi('getEvent', { eventId: eventId }).then(function (res) {
      if (!res || !res.ok) {
        showList(false);
        toast((res && res.message) || '행사를 찾을 수 없습니다.', true);
        return;
      }
      state.event = res.event;
      if (push) history.pushState({ event: eventId }, '', '/?event=' + encodeURIComponent(eventId));
      hide(el('listView'));
      show(el('detailView'));
      document.title = res.event.title + ' 신청 · ' + (state.settings.templeName || '');
      renderDetail();
      window.scrollTo(0, 0);
    }).catch(function () {
      toast('행사 정보를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.', true);
    });
  }

  function infoRow(label, value) {
    return '<div class="info-row"><dt>' + esc(label) + '</dt><dd>' + esc(value) + '</dd></div>';
  }

  function feeBoxHtml(ev) {
    var tiers = parseTiers(ev.feeTiers);
    var keys = Object.keys(tiers);
    var tierHtml = keys.length ? '<div class="fee-box__tiers">' + keys.map(function (k) {
      return '<span class="mark">' + esc(k) + ' ' + won(tiers[k]) + '</span>';
    }).join('') + '</div>' : '';
    return '<div class="fee-box">' +
      '<div class="fee-box__top"><span class="capacity-box__label">참가비</span><span class="fee-box__value"><strong>' + esc(feeMainText(ev)) + '</strong></span></div>' +
      tierHtml +
      (ev.feeNote ? '<p class="fee-box__note">' + esc(ev.feeNote) + '</p>' : '') +
      '</div>';
  }

  function accountBoxHtml(ev) {
    if (ev.feeType === 'free' || !ev.accountNumber) return '';
    return '<div class="account-box">' +
      '<div class="account-box__head"><span class="capacity-box__label">입금 계좌</span><button type="button" class="link-btn" id="copyAccountBtn">계좌번호 복사</button></div>' +
      '<div class="account-box__bank">' + esc(ev.bankName || '') + '</div>' +
      '<div class="account-box__num">' + esc(ev.accountNumber) + '</div>' +
      '<div class="account-box__holder">예금주 ' + esc(ev.accountHolder || '') + '</div>' +
      '</div>';
  }

  function renderDetail() {
    var ev = state.event;
    var poster = safeUrl(ev.poster);
    var pct = ev.capacity ? Math.min(100, Math.round((ev.appliedHeadcount / ev.capacity) * 1000) / 10) : 0;
    var noticeHtml = ev.notice
      ? '<div class="notice-banner" role="note"><span class="notice-banner__eyebrow">공지사항 · NOTICE</span><p class="notice-banner__text">' + esc(ev.notice) + '</p></div>'
      : '';
    var posterHtml = poster
      ? '<button type="button" class="poster-btn" id="posterZoomBtn" aria-label="' + esc(ev.title) + ' 포스터 크게 보기"><img src="' + esc(poster) + '" alt="' + esc(ev.title) + ' 포스터"></button><p class="poster-cap">포스터를 누르면 크게 볼 수 있습니다.</p>'
      : '<div class="poster-empty">' + esc(ev.title) + '<br>포스터 준비 중</div>';
    var capSub;
    if (ev.status === 'upcoming') capSub = '접수 시작 전입니다.';
    else if (ev.status === 'archived') capSub = '종료된 행사입니다.';
    else if (ev.isFull) capSub = '정원이 마감되었습니다.' + (ev.status === 'open' ? ' 지금은 대기자로 등록할 수 있습니다.' : '');
    else capSub = '남은 자리 ' + comma(ev.remaining) + '명 · 신청 ' + comma(ev.appliedCount) + '건';

    var html = '<div class="wrap detail-main">' +
      '<button type="button" class="crumb" id="backToList">← 행사 목록</button>' +
      noticeHtml +
      '<div class="detail-grid">' +
        '<div class="poster-col">' + posterHtml + '</div>' +
        '<div class="detail-info">' +
          '<div class="detail-tags"><span class="pill ' + statusClass(ev.status) + '">' + esc(statusLabel(ev.status)) + '</span><span class="mark">' + esc(typeLabel(ev.type)) + '</span><span class="mark mark--quiet">' + esc(feeLabel(ev.feeType)) + '</span></div>' +
          '<h1 class="detail-title">' + esc(ev.title) + '</h1>' +
          '<dl class="info-list">' +
            infoRow('일시', ev.schedule) +
            infoRow('장소', ev.place || '안내 참고') +
            infoRow('문의처', ev.contact || (state.settings.defaultContact || '사무실')) +
            infoRow('준비물', ev.supplies || '별도 준비물 없음') +
          '</dl>' +
          '<div class="capacity-box">' +
            '<div class="capacity-box__top"><span class="capacity-box__label">모집 정원</span><span class="capacity-box__num"><strong>' + comma(ev.appliedHeadcount) + '</strong> / ' + comma(ev.capacity) + '명</span></div>' +
            '<div class="progress" role="img" aria-label="정원 대비 신청 인원"><i style="width:' + pct + '%"></i></div>' +
            '<p class="capacity-box__sub">' + esc(capSub) + '</p>' +
          '</div>' +
          feeBoxHtml(ev) +
          accountBoxHtml(ev) +
          (ev.detail ? '<div class="detail-note"><span class="detail-note__label">상세 안내</span><p class="detail-note__text">' + esc(ev.detail) + '</p></div>' : '') +
          '<div><a class="btn btn--lg" href="#applySection" id="goApplyBtn">신청서 작성으로 이동</a></div>' +
        '</div>' +
      '</div>' +
      '<section class="apply-section" id="applySection" aria-labelledby="applyTitle">' +
        '<div class="sec-head"><p class="eyebrow">APPLICATION</p><h2 class="sec-title" id="applyTitle">신청서 <em>작성</em></h2><p class="sec-desc" id="applyDesc"></p></div>' +
        '<div id="applyHost"></div>' +
      '</section>' +
    '</div>';
    el('detailView').innerHTML = html;
    renderApplySection();
  }

  // ---------------------------------------------------------------------------
  // 신청 영역 (폼·대기자·접수 완료)
  // ---------------------------------------------------------------------------

  function renderApplySection() {
    var ev = state.event;
    var host = el('applyHost');
    var desc = el('applyDesc');
    if (desc) desc.textContent = '아래 신청서를 작성해 제출해 주세요. 정원이 차면 대기자로 등록할 수 있습니다.';

    if (ev.status === 'upcoming') {
      host.innerHTML = '<div class="alert alert--rose" role="status">아직 접수 기간이 아닙니다. 접수 기간이 되면 이곳에서 신청하실 수 있습니다.</div>';
      return;
    }
    if (ev.status === 'archived') {
      host.innerHTML = '<div class="alert" role="status">종료된 행사입니다. 신청이 마감되었습니다.</div>';
      return;
    }
    if (ev.status === 'closed') {
      host.innerHTML = '<div class="alert" role="status">접수가 마감되었습니다. 다음 행사를 기다려 주세요.</div>';
      return;
    }
    if (ev.isFull) {
      renderWaitlistForm('정원이 마감되었습니다. 대기자로 등록하시면 자리가 생길 때 접수 순서대로 연락드립니다.');
      return;
    }
    renderApplicationForm();
  }

  function consentBoxHtml(type) {
    if (type === 'family_kids') {
      return '<div class="consent-box">' +
        '<p><strong>수집·이용 항목</strong> 보호자 성명·휴대폰 번호, 자녀 성명·성별·생년월일·소속·주민등록번호(행사보험 가입용), 입금자명·입금일자</p>' +
        '<p><strong>수집·이용 목적</strong> 행사 운영 및 행사보험 가입</p>' +
        '<p><strong>보유·이용 기간</strong> 행사 종료 후 지체 없이 파기 (주민등록번호는 보험 가입 절차 후 일괄 파기)</p>' +
        '<p><strong>동의를 거부할 권리와 불이익</strong> 개인정보 수집·이용 동의를 거부할 권리가 있습니다. 다만 필수 항목에 동의하지 않으면 신청할 수 없습니다.</p>' +
        '</div>' +
        '<div class="field field--check"><label class="check-row"><input type="checkbox" id="agree1"><span>위 개인정보 수집·이용 내용을 확인했으며 이에 동의합니다.</span></label><p class="field-error"></p></div>' +
        '<div class="field field--check"><label class="check-row"><input type="checkbox" id="agree2"><span>본인은 만 14세 미만 아동의 법정대리인(보호자)입니다.</span></label><p class="field-error"></p></div>';
    }
    return '<div class="consent-box">' +
      '<p><strong>수집·이용 항목</strong> 신청자 성명·휴대폰 번호, 신청 내용(법명·성별·숙박 형태·명단·탑승 장소·인원), 입금자명·입금일자</p>' +
      '<p><strong>수집·이용 목적</strong> 행사 접수·운영·연락 및 입금 확인</p>' +
      '<p><strong>보유·이용 기간</strong> 행사 종료 후 파기</p>' +
      '<p><strong>동의를 거부할 권리와 이익</strong> 개인정보 수집·이용 동의를 거부할 권리가 있습니다. 다만 필수 항목에 동의하지 않으면 신청할 수 없습니다.</p>' +
      '</div>' +
      '<div class="field field--check"><label class="check-row"><input type="checkbox" id="agree1"><span>위 개인정보 수집·이용 내용을 확인했으며 이에 동의합니다.</span></label><p class="field-error"></p></div>';
  }

  function applicantFieldsHtml(extraHtml) {
    return '<div class="form-grid">' +
      '<div class="field"><label for="applicantName">신청자 성명 <span class="req">필수</span></label><input class="input" id="applicantName" maxlength="30" autocomplete="name" placeholder="이름"><p class="field-error"></p></div>' +
      '<div class="field"><label for="phoneInput">휴대폰 번호 <span class="req">필수</span></label>' +
        '<div class="phone-group"><span class="phone-prefix">010-</span><input class="input js-phone8" id="phoneInput" inputmode="numeric" maxlength="9" autocomplete="tel-national" placeholder="0000-0000" aria-label="휴대폰 번호 뒤 8자리"></div>' +
        '<p class="field-hint">010 뒤 숫자 8자리만 입력하면 가운데에 -가 자동으로 들어갑니다.</p><p class="field-error"></p></div>' +
      (extraHtml || '') +
      '</div>';
  }

  function depositSectionHtml(ev, legend) {
    if (ev.feeType === 'free') {
      return '<section class="form-card"><h3 class="form-card__legend">' + esc(legend) + '</h3><div class="alert alert--green">참가비가 없는 행사입니다. 별도 입금 없이 신청만 하시면 됩니다.</div></section>';
    }
    var amountField = ev.feeType === 'donation'
      ? '<div class="field"><label for="amountInput">보시 예정 금액 (원)</label><input class="input" id="amountInput" type="number" min="0" step="1000" inputmode="numeric" placeholder="예: 50000"><p class="field-hint">자율보시금입니다. 비워 두셔도 신청할 수 있으며, 입금하실 때 금액을 정하셔도 됩니다.</p><p class="field-error"></p></div>'
      : '';
    return '<section class="form-card">' +
      '<h3 class="form-card__legend">' + esc(legend) + '</h3>' + amountField +
      '<div class="fee-total" aria-live="polite"><span class="fee-total__label">총 참가비</span><strong class="fee-total__value" id="feeValue">0원</strong><span class="fee-total__calc" id="feeCalc"></span></div>' +
      (ev.accountNumber ? '<div class="alert">입금 계좌: <strong>' + esc(ev.bankName || '') + ' ' + esc(ev.accountNumber) + '</strong> (예금주 ' + esc(ev.accountHolder || '') + ')</div>' : '') +
      '<div class="form-grid">' +
        '<div class="field"><label for="depositor">입금자명 <span class="req">필수</span></label><input class="input" id="depositor" maxlength="30" placeholder="통장에 표시된 입금자 이름" autocomplete="off"><p class="field-hint">신청자 이름과 다르면 실제 입금자 이름을 적어 주세요.</p><p class="field-error"></p></div>' +
        '<div class="field"><label for="depositDate">입금일자 <span class="req">필수</span></label><input class="input" type="date" id="depositDate"><p class="field-error"></p></div>' +
      '</div>' +
      '</section>';
  }

  function formFootHtml() {
    return '<div class="alert alert--rose" id="formAlert" role="alert" hidden></div>' +
      '<button type="submit" class="btn btn--lg btn--block" id="applySubmitBtn">신청서 제출</button>';
  }

  function renderApplicationForm() {
    var ev = state.event;
    var html = '';

    if (ev.type === 'family_kids') {
      html = '<form id="applyForm" novalidate>' +
        '<section class="form-card">' +
          '<h3 class="form-card__legend">1. 개인정보 수집·이용 및 법정대리인 동의 <span class="req">필수</span></h3>' +
          consentBoxHtml('family_kids') +
        '</section>' +
        '<section class="form-card">' +
          '<h3 class="form-card__legend">2. 보호자 정보</h3>' +
          '<div class="form-grid">' +
            '<div class="field"><label for="applicantName">보호자 성명 <span class="req">필수</span></label><input class="input" id="applicantName" maxlength="30" autocomplete="name" placeholder="보호자 이름"><p class="field-error"></p></div>' +
            '<div class="field"><label for="phoneInput">보호자 휴대폰 번호 <span class="req">필수</span></label>' +
              '<div class="phone-group"><span class="phone-prefix">010-</span><input class="input js-phone8" id="phoneInput" inputmode="numeric" maxlength="9" autocomplete="tel-national" placeholder="0000-0000" aria-label="휴대폰 번호 뒤 8자리"></div>' +
              '<p class="field-hint">010 뒤 숫자 8자리만 입력하면 가운데에 -가 자동으로 들어갑니다.</p><p class="field-error"></p></div>' +
          '</div>' +
        '</section>' +
        '<section class="form-card">' +
          '<h3 class="form-card__legend">3. 자녀 정보 <span class="req">필수</span></h3>' +
          '<p class="field-hint">자녀는 최소 1명, 최대 6명까지 입력할 수 있습니다. 주민등록번호는 행사보험 가입에만 사용하며 행사 종료 후 파기합니다.</p>' +
          '<div id="childrenList"></div>' +
          '<div class="add-row"><button type="button" class="btn btn--ghost btn--sm" id="addChildBtn">자녀 추가</button><span class="field-hint" id="childCountHint">현재 1명 / 최대 6명</span></div>' +
        '</section>' +
        depositSectionHtml(ev, '4. 참가비 입금 정보') +
        formFootHtml() +
        '</form>';
    } else if (ev.type === 'individual') {
      html = '<form id="applyForm" novalidate>' +
        '<section class="form-card"><h3 class="form-card__legend">1. 개인정보 수집·이용 동의 <span class="req">필수</span></h3>' + consentBoxHtml('individual') + '</section>' +
        '<section class="form-card"><h3 class="form-card__legend">2. 신청자 정보</h3>' +
          applicantFieldsHtml(
            '<div class="field"><label for="genderInput">성별 <span class="req">필수</span></label><select class="input" id="genderInput"><option value="">선택</option><option value="여">여</option><option value="남">남</option></select><p class="field-error"></p></div>' +
            '<div class="field"><label for="dharmaNameInput">법명 (선택)</label><input class="input" id="dharmaNameInput" maxlength="20" placeholder="법명이 있으면 적어 주세요" autocomplete="off"></div>' +
            '<div class="field"><label for="birthInput">생년월일 (선택)</label><input class="input" type="date" id="birthInput"><p class="field-error"></p></div>'
          ) + '</section>' +
        '<section class="form-card"><h3 class="form-card__legend">3. 참가 형태</h3>' +
          '<div class="form-grid">' +
            '<div class="field"><label for="stayTypeInput">숙박 선택 <span class="req">필수</span></label><select class="input" id="stayTypeInput"><option value="">선택</option><option value="1박 2일">1박 2일</option><option value="당일 참석">당일 참석</option></select><p class="field-error"></p></div>' +
            '<div class="field"><label for="hopeInput">희망 사항 (선택)</label><input class="input" id="hopeInput" maxlength="60" placeholder="예: 처음 참여, 차담 희망"><p class="field-hint">요청하실 내용이 있으면 함께 적어 주세요.</p></div>' +
          '</div>' +
          '<div class="field"><label for="hopeMemo">요청 사항 (선택)</label><textarea class="input" id="hopeMemo" rows="3" placeholder="함께 오는 분, 도움이 필요한 점 등을 자유롭게 적어 주세요."></textarea></div>' +
        '</section>' +
        depositSectionHtml(ev, '4. 참가비 입금 정보') +
        formFootHtml() +
        '</form>';
    } else if (ev.type === 'prayer') {
      html = '<form id="applyForm" novalidate>' +
        '<section class="form-card"><h3 class="form-card__legend">1. 개인정보 수집·이용 동의 <span class="req">필수</span></h3>' + consentBoxHtml('prayer') + '</section>' +
        '<section class="form-card"><h3 class="form-card__legend">2. 신청자 정보</h3>' + applicantFieldsHtml('') + '</section>' +
        '<section class="form-card">' +
          '<h3 class="form-card__legend">3. 명단 입력 (동참 · 영가 · 가족) <span class="req">필수</span></h3>' +
          '<p class="field-hint">명단은 최소 1명, 최대 20명까지 입력할 수 있습니다. 영가는 성함 앞에 "故"를 붙이셔도 됩니다.</p>' +
          '<div id="entryList"></div>' +
          '<div class="add-row"><button type="button" class="btn btn--ghost btn--sm" id="addEntryBtn">명단 추가</button><span class="field-hint" id="entryCountHint">현재 1명 / 최대 20명</span></div>' +
        '</section>' +
        '<section class="form-card"><h3 class="form-card__legend">4. 축원 문구 (선택)</h3>' +
          '<div class="field"><label for="wishInput">축원 문구</label><textarea class="input" id="wishInput" rows="3" maxlength="300" placeholder="예: 가족 모두 건강하고 마음이 편안하기를 빕니다."></textarea><p class="field-hint">기도 때 함께 올릴 축원 문구가 있으면 적어 주세요.</p></div>' +
        '</section>' +
        depositSectionHtml(ev, '5. 참가비 입금 정보') +
        formFootHtml() +
        '</form>';
    } else if (ev.type === 'bus') {
      var places = boardingList(ev);
      var opts = '<option value="">탑승 장소 선택</option>' + places.map(function (p) { return '<option value="' + esc(p) + '">' + esc(p) + '</option>'; }).join('');
      html = '<form id="applyForm" novalidate>' +
        '<section class="form-card"><h3 class="form-card__legend">1. 개인정보 수집·이용 동의 <span class="req">필수</span></h3>' + consentBoxHtml('bus') + '</section>' +
        '<section class="form-card"><h3 class="form-card__legend">2. 신청자 정보</h3>' + applicantFieldsHtml('') + '</section>' +
        '<section class="form-card"><h3 class="form-card__legend">3. 탑승 정보</h3>' +
          '<div class="form-grid">' +
            '<div class="field"><label for="boardingPlace">탑승 장소 <span class="req">필수</span></label><select class="input" id="boardingPlace">' + opts + '</select><p class="field-error"></p></div>' +
            '<div class="field"><label for="companionsInput">동행 인원 (본인 제외)</label><input class="input" id="companionsInput" type="number" min="0" max="10" step="1" value="0" inputmode="numeric"><p class="field-hint">함께 타는 가족·지인 수를 적어 주세요. (최대 10명)</p><p class="field-error"></p></div>' +
            '<div class="field"><label>버스 인원</label><div class="fee-total" style="padding:11px 14px"><strong class="fee-total__value" id="busPeopleValue" style="font-size:20px">1명</strong><span class="fee-total__calc">신청자 1명 + 동행 인원</span></div></div>' +
          '</div>' +
          '<div class="field"><label for="wishInput">요청 사항 (선택)</label><textarea class="input" id="wishInput" rows="2" maxlength="200" placeholder="예: 앉기 편한 자리 부탁드립니다."></textarea></div>' +
        '</section>' +
        depositSectionHtml(ev, '4. 참가비 입금 정보') +
        formFootHtml() +
        '</form>';
    }

    el('applyHost').innerHTML = html;

    // 날짜 기본값 (오늘)
    var dd = el('depositDate');
    if (dd) dd.value = todayStr();

    if (ev.type === 'family_kids') {
      addChildCard();
    }
    if (ev.type === 'prayer') {
      addEntryRow();
    }
    syncFee();
  }

  // ---------------------------------------------------------------------------
  // 자녀 카드 · 명단 행 (추가·삭제)
  // ---------------------------------------------------------------------------

  function childCardHtml(idx) {
    return '<div class="dyn-card" data-child>' +
      '<div class="dyn-card__head"><span class="dyn-card__title">자녀 ' + idx + '</span><button type="button" class="remove-btn" data-remove-child>이 자녀 삭제</button></div>' +
      '<div class="form-grid">' +
        '<div class="field"><label>자녀 성명 <span class="req">필수</span></label><input class="input" data-f="name" maxlength="20" placeholder="자녀 이름" aria-label="자녀 ' + idx + ' 성명"><p class="field-error"></p></div>' +
        '<div class="field"><label>성별 <span class="req">필수</span></label><select class="input" data-f="gender" aria-label="자녀 ' + idx + ' 성별"><option value="">선택</option><option value="여">여</option><option value="남">남</option></select><p class="field-error"></p></div>' +
        '<div class="field"><label>생년월일 <span class="req">필수</span></label><input class="input" type="date" data-f="birth" aria-label="자녀 ' + idx + ' 생년월일"><p class="field-error"></p></div>' +
        '<div class="field"><label>소속 · 학년 (선택)</label><input class="input" data-f="school" maxlength="30" placeholder="예: ○○초등학교 3학년" aria-label="자녀 ' + idx + ' 소속 학년"></div>' +
        '<div class="field"><label>주민등록번호 <span class="req">필수</span> <span class="field-hint">(보험용)</span></label><input class="input js-rrn" data-f="rrn" inputmode="numeric" maxlength="14" placeholder="앞 6자리 - 뒤 7자리" autocomplete="off" aria-label="자녀 ' + idx + ' 주민등록번호"><p class="field-error"></p></div>' +
      '</div>' +
    '</div>';
  }

  function addChildCard() {
    var list = el('childrenList');
    if (!list) return;
    var count = $$('[data-child]', list).length;
    if (count >= MAX_CHILDREN) return;
    list.insertAdjacentHTML('beforeend', childCardHtml(count + 1));
    updateChildControls();
  }

  function updateChildControls() {
    var list = el('childrenList');
    if (!list) return;
    var cards = $$('[data-child]', list);
    cards.forEach(function (card, i) {
      var t = $('.dyn-card__title', card);
      if (t) t.textContent = '자녀 ' + (i + 1);
      var rm = $('[data-remove-child]', card);
      if (rm) rm.hidden = cards.length <= 1;
    });
    var hint = el('childCountHint');
    if (hint) hint.textContent = '현재 ' + cards.length + '명 / 최대 ' + MAX_CHILDREN + '명';
    var add = el('addChildBtn');
    if (add) add.disabled = cards.length >= MAX_CHILDREN;
  }

  function entryRowHtml(idx) {
    return '<div class="dyn-card" data-entry>' +
      '<div class="dyn-card__head"><span class="dyn-card__title">명단 ' + idx + '</span><button type="button" class="remove-btn" data-remove-entry>이 명단 삭제</button></div>' +
      '<div class="form-grid form-grid--3">' +
        '<div class="field"><label>구분 <span class="req">필수</span></label><select class="input" data-f="kind" aria-label="명단 ' + idx + ' 구분"><option value="동참">동참</option><option value="영가">영가</option><option value="가족">가족</option></select><p class="field-error"></p></div>' +
        '<div class="field"><label>성명 <span class="req">필수</span></label><input class="input" data-f="name" maxlength="30" placeholder="성함 (영가는 故를 붙여도 됩니다)" aria-label="명단 ' + idx + ' 성명"><p class="field-error"></p></div>' +
        '<div class="field"><label>관계 · 비고 (선택)</label><input class="input" data-f="relation" maxlength="30" placeholder="예: 본인, 어머니" aria-label="명단 ' + idx + ' 관계"><p class="field-error"></p></div>' +
      '</div>' +
    '</div>';
  }

  function addEntryRow() {
    var list = el('entryList');
    if (!list) return;
    var count = $$('[data-entry]', list).length;
    if (count >= MAX_ENTRIES) return;
    list.insertAdjacentHTML('beforeend', entryRowHtml(count + 1));
    updateEntryControls();
  }

  function updateEntryControls() {
    var list = el('entryList');
    if (!list) return;
    var rows = $$('[data-entry]', list);
    rows.forEach(function (row, i) {
      var t = $('.dyn-card__title', row);
      if (t) t.textContent = '명단 ' + (i + 1);
      var rm = $('[data-remove-entry]', row);
      if (rm) rm.hidden = rows.length <= 1;
    });
    var hint = el('entryCountHint');
    if (hint) hint.textContent = '현재 ' + rows.length + '명 / 최대 ' + MAX_ENTRIES + '명';
    var add = el('addEntryBtn');
    if (add) add.disabled = rows.length >= MAX_ENTRIES;
  }

  // ---------------------------------------------------------------------------
  // 참가비 실시간 계산
  // ---------------------------------------------------------------------------

  function readAmount() {
    var a = el('amountInput');
    if (!a) return 0;
    var n = parseInt(String(a.value).replace(/[^\d]/g, ''), 10);
    return (isNaN(n) || n < 0) ? 0 : n;
  }

  function syncFee() {
    var ev = state.event;
    if (!ev) return;
    var fee = 0, calc = '';

    if (ev.type === 'family_kids') {
      var n = $$('[data-child]').length;
      if (ev.feeType === 'fixed') { fee = (ev.feeAmount || 0) * n; calc = '아동 ' + n + '명 × ' + won(ev.feeAmount); }
      else if (ev.feeType === 'donation') { fee = readAmount(); calc = '자율보시금'; }
      else calc = '참가비가 없는 행사입니다.';
    } else if (ev.type === 'individual') {
      if (ev.feeType === 'fixed') { fee = ev.feeAmount || 0; calc = '1인 × ' + won(ev.feeAmount); }
      else if (ev.feeType === 'donation') { fee = readAmount(); calc = '자율보시금' + (fee > 0 ? ' · 보시 예정 ' + won(fee) : ' · 금액은 입금하실 때 정하셔도 됩니다.'); }
      else calc = '참가비가 없는 행사입니다.';
    } else if (ev.type === 'prayer') {
      var tiers = parseTiers(ev.feeTiers);
      var counts = { '동참': 0, '영가': 0, '가족': 0 };
      $$('[data-entry]').forEach(function (row) {
        var k = $('[data-f="kind"]', row);
        if (k && counts[k.value] !== undefined) counts[k.value] += 1;
      });
      var parts = [];
      ['동참', '영가', '가족'].forEach(function (k) {
        if (counts[k]) {
          var amt = Number(tiers[k]) || 0;
          fee += counts[k] * amt;
          parts.push(k + ' ' + counts[k] + '명 × ' + won(amt));
        }
      });
      calc = parts.length ? parts.join(' · ') : '명단을 입력하면 참가비가 계산됩니다.';
      if (ev.feeType === 'donation') { fee = readAmount(); calc = '자율보시금'; }
      if (ev.feeType === 'free') { fee = 0; calc = '참가비가 없는 행사입니다.'; }
    } else if (ev.type === 'bus') {
      var ci = el('companionsInput');
      var comp = parseInt(ci ? ci.value : '0', 10);
      if (isNaN(comp) || comp < 0) comp = 0;
      if (comp > 10) comp = 10;
      var people = 1 + comp;
      var bp = el('busPeopleValue');
      if (bp) bp.textContent = comma(people) + '명';
      if (ev.feeType === 'fixed') { fee = (ev.feeAmount || 0) * people; calc = '버스 인원 ' + people + '명 × ' + won(ev.feeAmount); }
      else if (ev.feeType === 'donation') { fee = readAmount(); calc = '자율보시금'; }
      else calc = '참가비가 없는 행사입니다.';
    }

    var fv = el('feeValue');
    if (fv) fv.textContent = (ev.feeType === 'donation' && fee <= 0) ? '자율보시금' : won(fee);
    var fc = el('feeCalc');
    if (fc) fc.textContent = calc;
  }

  // ---------------------------------------------------------------------------
  // 입력 검증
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

  function focusFirstBad(bad) {
    if (!bad || !bad.length) return;
    try {
      bad[0].scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (bad[0].focus) bad[0].focus({ preventScroll: true });
    } catch (e) { /* 무시 */ }
  }

  function validateAndBuild() {
    var form = el('applyForm');
    if (!form) return null;
    clearErrors(form);
    var ev = state.event;
    var bad = [];
    function need(cond, input, msg) {
      if (!cond) { markInput(input, msg); bad.push(input); }
      return cond;
    }

    var nameI = el('applicantName');
    var phoneI = el('phoneInput');
    var name = nameI ? nameI.value.trim() : '';
    need(name.length > 0, nameI, '성명을 입력해 주세요.');
    var d8 = onlyDigits(phoneI ? phoneI.value : '');
    need(d8.length === 8, phoneI, '휴대폰 번호 8자리를 입력해 주세요.');
    var phone = '010-' + phone8(phoneI ? phoneI.value : '');
    var a1 = el('agree1');
    need(a1 && a1.checked, a1, '개인정보 수집·이용에 동의해 주세요.');

    var payload = {
      eventId: ev.id, applicantName: name, phone: phone,
      agree1: !!(a1 && a1.checked)
    };

    function addDonationAmount() {
      if (ev.feeType !== 'donation') return;
      var amtI = el('amountInput');
      var n = parseInt(amtI ? amtI.value : '0', 10);
      if (isNaN(n) || n < 0) { markInput(amtI, '0원 이상의 금액을 입력해 주세요.'); bad.push(amtI); n = 0; }
      payload.amount = n;
    }

    if (ev.type === 'family_kids') {
      var a2 = el('agree2');
      need(a2 && a2.checked, a2, '법정대리인(보호자) 확인에 동의해 주세요.');
      payload.agree2 = !!(a2 && a2.checked);
      var cards = $$('[data-child]', form);
      if (!cards.length) { toast('자녀를 1명 이상 입력해 주세요.', true); bad.push(form); }
      var children = [];
      cards.forEach(function (card) {
        var nm = $('[data-f="name"]', card), gd = $('[data-f="gender"]', card), bd = $('[data-f="birth"]', card), sc = $('[data-f="school"]', card), rr = $('[data-f="rrn"]', card);
        need(nm.value.trim().length > 0, nm, '자녀 성명을 입력해 주세요.');
        need(gd.value === '여' || gd.value === '남', gd, '성별을 골라 주세요.');
        need(isValidDateStr(bd.value), bd, '생년월일을 입력해 주세요.');
        need(onlyDigits(rr.value).length === 13, rr, '주민등록번호 13자리를 입력해 주세요.');
        children.push({ name: nm.value.trim(), gender: gd.value, birth: bd.value, school: sc.value.trim(), rrn: rrn13(rr.value) });
      });
      payload.children = children;
      addDonationAmount();

    } else if (ev.type === 'individual') {
      var g = el('genderInput');
      need(g && (g.value === '여' || g.value === '남'), g, '성별을 골라 주세요.');
      var st = el('stayTypeInput');
      need(st && st.value, st, '숙박 여부를 골라 주세요.');
      var b = el('birthInput');
      if (b && b.value && !isValidDateStr(b.value)) { markInput(b, '생년월일을 다시 확인해 주세요.'); bad.push(b); }
      payload.gender = g ? g.value : '';
      payload.dharmaName = val('dharmaNameInput').trim();
      payload.birth = b ? b.value : '';
      payload.stayType = st ? st.value : '';
      payload.hope = ((val('hopeInput').trim() + ' ' + val('hopeMemo').trim()).trim()).slice(0, 400);
      addDonationAmount();

    } else if (ev.type === 'prayer') {
      var rows = $$('[data-entry]', form);
      if (!rows.length) { toast('명단을 1명 이상 입력해 주세요.', true); bad.push(form); }
      var entries = [];
      rows.forEach(function (row) {
        var kind = $('[data-f="kind"]', row), nm = $('[data-f="name"]', row), rel = $('[data-f="relation"]', row);
        need(['동참', '영가', '가족'].indexOf(kind.value) !== -1, kind, '구분을 골라 주세요.');
        need(nm.value.trim().length > 0, nm, '성명을 입력해 주세요.');
        entries.push({ kind: kind.value, name: nm.value.trim(), relation: rel.value.trim() });
      });
      payload.entries = entries;
      payload.wish = val('wishInput').trim();
      addDonationAmount();

    } else if (ev.type === 'bus') {
      var bp = el('boardingPlace');
      need(bp && bp.value, bp, '탑승 장소를 골라 주세요.');
      var cp = el('companionsInput');
      var comp = parseInt(cp ? cp.value : '0', 10);
      if (isNaN(comp) || comp < 0 || comp > 10) { markInput(cp, '동행 인원은 0명에서 10명까지 입력할 수 있습니다.'); bad.push(cp); comp = 0; }
      payload.boardingPlace = bp ? bp.value : '';
      payload.companions = comp;
      payload.wish = val('wishInput').trim();
      addDonationAmount();
    }

    if (ev.feeType !== 'free') {
      var dep = el('depositor');
      need(dep && dep.value.trim().length > 0, dep, '입금자명을 입력해 주세요.');
      var dd = el('depositDate');
      need(dd && isValidDateStr(dd.value), dd, '입금일자를 입력해 주세요.');
      payload.depositor = dep ? dep.value.trim() : '';
      payload.depositDate = dd ? dd.value : '';
    }

    if (bad.length) {
      focusFirstBad(bad);
      return null;
    }
    return payload;
  }

  // ---------------------------------------------------------------------------
  // 제출·접수 완료·대기자
  // ---------------------------------------------------------------------------

  function onSubmitApplication(e) {
    e.preventDefault();
    var btn = el('applySubmitBtn');
    if (btn && btn.disabled) return;
    var payload = validateAndBuild();
    if (!payload) { toast('빠졌거나 고칠 항목이 있습니다. 표시된 칸을 확인해 주세요.', true); return; }
    var oldText = btn.textContent;
    btn.disabled = true;
    btn.textContent = '접수 중...';

    callApi('submitApplication', payload).then(function (res) {
      if (res && res.ok) {
        state.lastSubmit = { name: payload.applicantName, phone8: onlyDigits(payload.phone).slice(3) };
        showReceipt(res, payload);
      } else if (res && res.code === 'FULL') {
        toast(res.message || '정원이 마감되었습니다.', true);
        renderWaitlistForm(res.message || '정원이 마감되었습니다. 대기자로 등록해 주세요.');
        var sec = el('applySection');
        if (sec) sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else {
        btn.disabled = false;
        btn.textContent = oldText;
        var a = el('formAlert');
        if (a) { a.hidden = false; a.textContent = (res && res.message) || '신청을 접수하지 못했습니다.'; }
        toast((res && res.message) || '신청을 접수하지 못했습니다.', true);
      }
    }).catch(function () {
      btn.disabled = false;
      btn.textContent = oldText;
      toast('서버와 통신하지 못했습니다. 잠시 후 다시 시도해 주세요.', true);
    });
  }

  function showReceipt(res, payload) {
    var ev = state.event;
    var host = el('applyHost');
    var summary = res.summary || '';
    var payHtml;
    if (ev.feeType === 'free') {
      payHtml = '<div class="alert alert--green">참가비가 없는 행사입니다. 신청만 하시면 접수가 완료됩니다.</div>';
    } else {
      payHtml = '<div class="alert alert--rose">참가비 <strong>' + won(res.fee) + '</strong>을(를) 아래 계좌로 입금해 주세요.<br>' +
        '<strong>' + esc(ev.bankName || '') + ' ' + esc(ev.accountNumber || '') + '</strong> (예금주 ' + esc(ev.accountHolder || '') + ')<br>' +
        '입금자명은 <strong>' + esc(payload.depositor || '') + '</strong>으로 보내 주시고, 입금 확인 여부는 "내 신청 조회"에서 보실 수 있습니다.</div>';
    }
    host.innerHTML = '<div class="receipt" id="applyReceipt">' +
      '<p class="eyebrow">APPLICATION RECEIVED</p>' +
      '<h2 class="receipt__title">신청이 접수되었습니다</h2>' +
      '<p class="receipt__no">' + esc(res.appNo) + '</p>' +
      '<dl class="info-list">' +
        infoRow('행사', ev.title) +
        infoRow('신청자', payload.applicantName) +
        infoRow('인원', comma(res.headcount) + '명') +
        infoRow('참가비', ev.feeType === 'free' ? '무료' : won(res.fee)) +
        infoRow('접수 내용', summary) +
        infoRow('접수일시', res.createdAt || '') +
      '</dl>' +
      payHtml +
      '<p class="field-hint">접수번호를 잘 기억해 두세요. 입금 확인과 출석(수령) 여부는 "내 신청 조회"에서 확인하실 수 있습니다.</p>' +
      '<div class="receipt__actions"><button type="button" class="btn" id="receiptLookupBtn">내 신청 조회</button><button type="button" class="btn btn--ghost" id="receiptListBtn">다른 행사 보기</button></div>' +
    '</div>';
  }

  function renderWaitlistForm(msg) {
    var host = el('applyHost');
    var desc = el('applyDesc');
    if (desc) desc.textContent = '정원이 마감되어 지금은 대기자 등록만 받습니다.';
    host.innerHTML = '<div class="alert alert--rose" role="status">' + esc(msg) + '</div>' +
      '<form id="waitForm" novalidate>' +
        '<div class="form-card">' +
          '<h3 class="form-card__legend">대기자 등록</h3>' +
          '<p class="field-hint">자리가 생기면 대기 순서대로 연락드립니다. 연락처를 정확히 적어 주세요.</p>' +
          '<div class="form-grid">' +
            '<div class="field"><label for="waitName">성명 <span class="req">필수</span></label><input class="input" id="waitName" maxlength="30" autocomplete="name" placeholder="신청자 이름"><p class="field-error"></p></div>' +
            '<div class="field"><label for="waitPhone">휴대폰 번호 <span class="req">필수</span></label><div class="phone-group"><span class="phone-prefix">010-</span><input class="input js-phone8" id="waitPhone" inputmode="numeric" maxlength="9" placeholder="0000-0000" aria-label="휴대폰 번호 뒤 8자리"></div><p class="field-error"></p></div>' +
            '<div class="field"><label for="waitHead">인원 <span class="req">필수</span></label><input class="input" id="waitHead" type="number" min="1" max="30" step="1" value="1" inputmode="numeric"><p class="field-error"></p></div>' +
            '<div class="field"><label for="waitMemo">메모 (선택)</label><input class="input" id="waitMemo" maxlength="100" placeholder="예: 자녀 2명(7세, 9세)"></div>' +
          '</div>' +
          '<button type="submit" class="btn btn--lg btn--block" id="waitSubmitBtn">대기자 등록</button>' +
        '</div>' +
      '</form>';
  }

  function onSubmitWaitlist(e) {
    e.preventDefault();
    var form = el('waitForm');
    if (!form) return;
    clearErrors(form);
    var nameI = el('waitName'), phoneI = el('waitPhone'), headI = el('waitHead');
    var bad = [];
    if (!nameI.value.trim()) { markInput(nameI, '성명을 입력해 주세요.'); bad.push(nameI); }
    if (onlyDigits(phoneI.value).length !== 8) { markInput(phoneI, '휴대폰 번호 8자리를 입력해 주세요.'); bad.push(phoneI); }
    var head = parseInt(headI.value, 10);
    if (!(head >= 1 && head <= 30)) { markInput(headI, '1명에서 30명 사이로 입력해 주세요.'); bad.push(headI); }
    if (bad.length) { focusFirstBad(bad); return; }

    var btn = el('waitSubmitBtn');
    var name = nameI.value.trim();
    var p8 = onlyDigits(phoneI.value);
    btn.disabled = true;
    btn.textContent = '등록 중...';
    callApi('submitWaitlist', { eventId: state.event.id, name: name, phone: '010-' + phone8(phoneI.value), headcount: head, memo: val('waitMemo').trim() }).then(function (res) {
      if (!res || !res.ok) {
        btn.disabled = false;
        btn.textContent = '대기자 등록';
        toast((res && res.message) || '대기자 등록을 하지 못했습니다.', true);
        return;
      }
      state.lastSubmit = { name: name, phone8: p8.slice(0, 4) + '-' + p8.slice(4, 8) };
      el('applyHost').innerHTML = '<div class="receipt" id="applyReceipt">' +
        '<p class="eyebrow">WAITLIST</p>' +
        '<h2 class="receipt__title">대기자로 등록되었습니다</h2>' +
        '<p class="receipt__no">' + esc(res.waitNo) + '</p>' +
        '<dl class="info-list">' + infoRow('행사', state.event.title) + infoRow('성명', name) + infoRow('인원', comma(head) + '명') + infoRow('등록일시', res.createdAt || '') + '</dl>' +
        '<div class="alert">자리가 생기면 등록하신 연락처로 순서대로 연락드립니다. 대기 상태는 "내 신청 조회"에서 확인하실 수 있습니다.</div>' +
        '<div class="receipt__actions"><button type="button" class="btn" id="receiptLookupBtn">내 신청 조회</button><button type="button" class="btn btn--ghost" id="receiptListBtn">다른 행사 보기</button></div>' +
        '</div>';
    }).catch(function () {
      btn.disabled = false;
      btn.textContent = '대기자 등록';
      toast('서버와 통신하지 못했습니다. 잠시 후 다시 시도해 주세요.', true);
    });
  }

  // ---------------------------------------------------------------------------
  // 상세 화면 이벤트 처리
  // ---------------------------------------------------------------------------

  function onDetailClick(e) {
    var t = e.target;
    var back = t.closest('#backToList');
    if (back) { showList(true); return; }

    var zoom = t.closest('#posterZoomBtn');
    if (zoom) {
      var img = el('posterModalImg');
      var src = safeUrl(state.event && state.event.poster);
      if (img && src) {
        img.src = src;
        img.alt = state.event.title + ' 포스터';
        show(el('posterModal'));
      }
      return;
    }

    var copyBtn = t.closest('#copyAccountBtn');
    if (copyBtn) {
      copyText(state.event.accountNumber).then(function (ok) {
        toast(ok ? '계좌번호를 복사했습니다.' : '복사하지 못했습니다. 계좌번호를 직접 선택해 복사해 주세요.', !ok);
      });
      return;
    }

    if (t.closest('#addChildBtn')) { addChildCard(); syncFee(); return; }
    var rmChild = t.closest('[data-remove-child]');
    if (rmChild) {
      var card = rmChild.closest('[data-child]');
      if (card && $$('[data-child]').length > 1) { card.parentNode.removeChild(card); updateChildControls(); syncFee(); }
      return;
    }
    if (t.closest('#addEntryBtn')) { addEntryRow(); syncFee(); return; }
    var rmEntry = t.closest('[data-remove-entry]');
    if (rmEntry) {
      var row = rmEntry.closest('[data-entry]');
      if (row && $$('[data-entry]').length > 1) { row.parentNode.removeChild(row); updateEntryControls(); syncFee(); }
      return;
    }
    if (t.closest('#receiptLookupBtn')) { openLookup(state.lastSubmit); return; }
    if (t.closest('#receiptListBtn')) { showList(true); return; }
  }

  function onDetailSubmit(e) {
    if (e.target && e.target.id === 'applyForm') onSubmitApplication(e);
    else if (e.target && e.target.id === 'waitForm') onSubmitWaitlist(e);
  }

  // ---------------------------------------------------------------------------
  // 내 신청 조회
  // ---------------------------------------------------------------------------

  function openLookup(prefill) {
    prefill = prefill || {};
    state.lookupResult = '';
    var demo = !hasServer();
    var body = '<p class="modal__lead">신청하거나 대기자로 등록할 때 입력한 <strong>이름</strong>과 <strong>휴대폰 번호</strong>가 모두 같아야 조회됩니다.</p>' +
      '<form id="lookupForm" novalidate>' +
        '<div class="form-grid">' +
          '<div class="field"><label for="lookupName">이름</label><input class="input" id="lookupName" maxlength="30" placeholder="신청자(보호자) 이름" value="' + esc(prefill.name || '') + '"></div>' +
          '<div class="field"><label for="lookupPhone">휴대폰 번호</label><div class="phone-group"><span class="phone-prefix">010-</span><input class="input js-phone8" id="lookupPhone" inputmode="numeric" maxlength="9" placeholder="0000-0000" aria-label="휴대폰 번호 뒤 8자리" value="' + esc(prefill.phone8 || '') + '"></div></div>' +
        '</div>' +
        '<div class="modal__actions"><button type="submit" class="btn" id="lookupSubmitBtn">조회하기</button></div>' +
      '</form>' +
      (demo ? '<div class="alert" style="margin-top:6px">체험 모드에서는 내장 예시 신청자로 조회를 해 볼 수 있습니다. <button type="button" class="btn btn--ghost btn--sm" id="lookupDemoFill">예시 신청자로 채우기</button></div>' : '') +
      '<div class="lookup-result" id="lookupResult" aria-live="polite">' + (state.lookupResult || '') + '</div>';

    openModal({
      title: '내 신청 조회',
      body: body,
      actions: [{ label: '닫기', cls: 'btn--ghost', onClick: closeModal }],
      onClose: function () { setTopNav('list'); },
      onOpen: function (root) {
        setTopNav('lookup');
        var form = $('#lookupForm', root);
        if (form) form.addEventListener('submit', function (e) {
          e.preventDefault();
          var name = $('#lookupName', root).value.trim();
          var p8 = onlyDigits($('#lookupPhone', root).value);
          var resEl = $('#lookupResult', root);
          if (!name) { toast('이름을 입력해 주세요.', true); $('#lookupName', root).focus(); return; }
          if (p8.length !== 8) { toast('휴대폰 번호 8자리를 입력해 주세요.', true); $('#lookupPhone', root).focus(); return; }
          resEl.innerHTML = '<div class="alert">조회 중...</div>';
          callApi('lookupApplications', { name: name, phone: '010-' + phone8($('#lookupPhone', root).value) }).then(function (res) {
            if (!res || !res.ok) {
              resEl.innerHTML = '<div class="alert alert--rose">' + esc((res && res.message) || '조회하지 못했습니다.') + '</div>';
              return;
            }
            state.lookupResult = lookupResultHtml(res);
            resEl.innerHTML = state.lookupResult;
          }).catch(function () {
            resEl.innerHTML = '<div class="alert alert--rose">서버와 통신하지 못했습니다. 잠시 후 다시 시도해 주세요.</div>';
          });
        });
        var fill = $('#lookupDemoFill', root);
        if (fill) fill.addEventListener('click', function () {
          var ex = window.TEH_DEMO && window.TEH_DEMO.exampleLookup ? window.TEH_DEMO.exampleLookup() : null;
          if (!ex) return;
          $('#lookupName', root).value = ex.name;
          $('#lookupPhone', root).value = ex.phone8;
          var btn = $('#lookupSubmitBtn', root);
          if (btn) btn.click();
        });
        var first = $('#lookupName', root);
        if (first) { try { first.focus(); } catch (e) { /* 무시 */ } }
      }
    });
  }

  function lookupResultHtml(res) {
    var apps = res.applications || [], waits = res.waitlists || [];
    if (!apps.length && !waits.length) {
      return '<div class="alert">해당 이름과 휴대폰 번호로 접수된 내역이 없습니다. 이름과 번호를 다시 확인해 주세요.</div>';
    }
    var html = '';
    apps.forEach(function (a) {
      html += '<div class="lookup-card">' +
        '<div class="lookup-card__top"><span class="mark">' + esc(typeLabel(a.type)) + '</span><span class="tog ' + payClass(a.paymentStatus) + '">' + esc(a.paymentStatus) + '</span></div>' +
        '<div class="lookup-card__title">' + esc(a.eventTitle) + '</div>' +
        '<div class="lookup-card__no">접수번호 ' + esc(a.appNo) + '</div>' +
        '<div class="lookup-card__meta">접수일 ' + esc(a.createdAt) + ' · ' + comma(a.headcount) + '명 · ' + won(a.fee) + '</div>' +
        (a.summary ? '<div class="lookup-card__meta">' + esc(a.summary) + '</div>' : '') +
        (a.paymentStatus === '미확인' ? '<div class="lookup-card__meta">아직 입금 확인 전입니다. 입금이 확인되면 초록색 "입금확인"으로 바뀝니다.</div>' : '') +
        (a.paymentStatus === '입금확인' ? '<div class="lookup-card__meta">입금이 확인되었습니다.' + (a.attended === '출석' ? ' 출석(수령)도 확인되었습니다.' : '') + '</div>' : '') +
        '</div>';
    });
    waits.forEach(function (w) {
      html += '<div class="lookup-card">' +
        '<div class="lookup-card__top"><span class="mark mark--quiet">대기자</span><span class="tog ' + (w.status === '연락완료' ? 'tog--green' : 'tog--rose') + '">' + esc(w.status) + '</span></div>' +
        '<div class="lookup-card__title">' + esc(w.eventTitle) + '</div>' +
        '<div class="lookup-card__no">대기번호 ' + esc(w.waitNo) + '</div>' +
        '<div class="lookup-card__meta">등록일 ' + esc(w.createdAt) + ' · ' + comma(w.headcount) + '명</div>' +
        '</div>';
    });
    return html;
  }
})();
