/* 사찰 행사 신청·관리 (범용판) — 체험 모드(미연동) 내장 저장소·모의 서버
   config.js의 window.TEH_GAS_URL이 비어 있을 때 실제 서버 대신 브라우저에서 동작합니다.
   실제 배포 후 /exec 주소를 넣으면 이 파일은 쓰이지 않고 구글 시트(Apps Script)가 응답합니다. */
(function () {
  'use strict';

  var STORE_KEY = 'teh_demo_v1';
  var VERSION = 1;
  var SESSION_HOURS = 6;

  // ---------------------------------------------------------------------------
  // 작은 도우미
  // ---------------------------------------------------------------------------

  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function fail(message, code) { var e = new Error(message); e.code = code || 'ERR'; throw e; }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function pad3(n) { var s = String(n); return s.length >= 3 ? s : ('000' + s).slice(-3); }
  function nowStamp(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function isValidDate(str) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(str || ''));
    if (!m) return false;
    var y = parseInt(m[1], 10), mo = parseInt(m[2], 10), d = parseInt(m[3], 10);
    if (mo < 1 || mo > 12 || d < 1) return false;
    return d <= new Date(y, mo, 0).getDate();
  }
  function onlyDigits(v) { return String(v === null || v === undefined ? '' : v).replace(/\D/g, ''); }
  function cleanStr(v, max) { return String(v === null || v === undefined ? '' : v).trim().slice(0, max || 200); }
  function asInt(v) { var n = parseInt(String(v), 10); return isNaN(n) ? 0 : n; }
  function isValidPhone(v) { return /^01[016789]-\d{3,4}-\d{4}$/.test(String(v || '').trim()); }
  function isValidRrn(v) { return /^\d{6}-\d{7}$/.test(String(v || '').trim()); }
  function safeUrl(u) {
    var s = String(u || '').trim();
    if (/^https?:\/\//i.test(s)) return s;
    if (/^data:image\/(png|jpe?g|gif|webp|svg\+xml);/i.test(s)) return s;
    return '';
  }
  function parseTiers(text) {
    var map = {};
    String(text || '').split(/\n|,/).forEach(function (line) {
      var m = /^\s*([^:：]+?)\s*[:：]\s*([0-9,]+)\s*$/.exec(line);
      if (m) map[m[1].trim()] = parseInt(m[2].replace(/,/g, ''), 10) || 0;
    });
    return map;
  }
  function boardingList(ev) {
    var raw = String((ev && ev.boardingPlaces) || '').trim();
    if (!raw) return ['사찰 정문', '시내 중심가'];
    return raw.split(/[\n,]/).map(function (s) { return s.trim(); }).filter(Boolean);
  }

  // 체험용 전화번호·주민등록번호 (실제 사람과 무관한 자리표시자)
  function demoPhone(seq) {
    var tail = ('000' + seq).slice(-4);
    return ['010', '0000', tail].join('-');
  }
  function demoRrn(seq) {
    return '000000-' + String(1000000 + seq);
  }

  // ---------------------------------------------------------------------------
  // 알림 문구
  // ---------------------------------------------------------------------------

  var S = 'family_kids', I = 'individual', P = 'prayer', B = 'bus';

  function posterUri(lines) {
    var svg = lines.join('\n');
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

  var POSTER_SUMMER = posterUri([
    "<svg xmlns='http://www.w3.org/2000/svg' width='800' height='1000' viewBox='0 0 800 1000'>",
    "<rect width='800' height='1000' fill='#FAF0F2'/>",
    "<rect x='36' y='36' width='728' height='928' fill='none' stroke='#8F4A54' stroke-opacity='0.35' stroke-width='1.5'/>",
    "<text x='400' y='112' text-anchor='middle' font-family='Noto Sans KR, sans-serif' font-size='18' letter-spacing='7' fill='#8F4A54'>SUMMER DHARMA SCHOOL</text>",
    "<line x1='338' y1='140' x2='462' y2='140' stroke='#8F4A54' stroke-opacity='0.4' stroke-width='1.5'/>",
    "<text x='400' y='264' text-anchor='middle' font-family='Noto Serif KR, Noto Serif CJK KR, serif' font-size='104' letter-spacing='-4' fill='#1F1A1B'>여름</text>",
    "<text x='400' y='372' text-anchor='middle' font-family='Noto Serif KR, Noto Serif CJK KR, serif' font-size='104' letter-spacing='-4' fill='#1F1A1B'>불교학교</text>",
    "<circle cx='400' cy='556' r='128' fill='none' stroke='#8F4A54' stroke-opacity='0.45' stroke-width='1.5'/>",
    "<circle cx='400' cy='556' r='96' fill='none' stroke='#8F4A54' stroke-opacity='0.2' stroke-width='1.5'/>",
    "<g fill='none' stroke='#8F4A54' stroke-opacity='0.62' stroke-width='2' stroke-linejoin='round'>",
    "<path d='M400 628 C 373 598 373 544 400 508 C 427 544 427 598 400 628 Z'/>",
    "<path d='M400 628 C 354 612 327 572 327 530 C 367 539 392 580 400 628 Z'/>",
    "<path d='M400 628 C 446 612 473 572 473 530 C 433 539 408 580 400 628 Z'/>",
    "<path d='M400 630 C 362 628 323 604 303 574 C 338 571 381 592 400 630 Z'/>",
    "<path d='M400 630 C 438 628 477 604 497 574 C 462 571 419 592 400 630 Z'/>",
    "</g>",
    "<text x='400' y='752' text-anchor='middle' font-family='Noto Serif KR, Noto Serif CJK KR, serif' font-size='40' letter-spacing='1' fill='#6E3540'>2027. 7. 24 — 7. 26</text>",
    "<text x='400' y='806' text-anchor='middle' font-family='Noto Sans KR, sans-serif' font-size='21' letter-spacing='2' fill='#4A4143'>○○사찰 교육관 · 대웅전</text>",
    "<line x1='290' y1='844' x2='510' y2='844' stroke='#1F1A1B' stroke-opacity='0.16' stroke-width='1'/>",
    "<text x='400' y='884' text-anchor='middle' font-family='Noto Sans KR, sans-serif' font-size='17' letter-spacing='3' fill='#7C6F72'>어린이 · 가족과 함께하는 이틀</text>",
    "<text x='400' y='930' text-anchor='middle' font-family='Noto Sans KR, sans-serif' font-size='12.5' letter-spacing='5' fill='#8F4A54'>APPLICATION OPEN</text>",
    "</svg>"
  ]);

  var POSTER_TEMPLE = posterUri([
    "<svg xmlns='http://www.w3.org/2000/svg' width='800' height='1000' viewBox='0 0 800 1000'>",
    "<rect width='800' height='1000' fill='#FCF5F6'/>",
    "<rect x='36' y='36' width='728' height='928' fill='none' stroke='#8F4A54' stroke-opacity='0.35' stroke-width='1.5'/>",
    "<text x='400' y='112' text-anchor='middle' font-family='Noto Sans KR, sans-serif' font-size='18' letter-spacing='7' fill='#8F4A54'>SPRING TEMPLE STAY</text>",
    "<line x1='338' y1='140' x2='462' y2='140' stroke='#8F4A54' stroke-opacity='0.4' stroke-width='1.5'/>",
    "<text x='400' y='262' text-anchor='middle' font-family='Noto Serif KR, Noto Serif CJK KR, serif' font-size='96' letter-spacing='-3' fill='#1F1A1B'>봄, 잠시</text>",
    "<text x='400' y='368' text-anchor='middle' font-family='Noto Serif KR, Noto Serif CJK KR, serif' font-size='96' letter-spacing='-3' fill='#1F1A1B'>머무는 마음</text>",
    "<circle cx='400' cy='562' r='126' fill='none' stroke='#8F4A54' stroke-opacity='0.45' stroke-width='1.5'/>",
    "<circle cx='400' cy='562' r='94' fill='none' stroke='#8F4A54' stroke-opacity='0.2' stroke-width='1.5'/>",
    "<g fill='none' stroke='#8F4A54' stroke-opacity='0.62' stroke-width='2' stroke-linejoin='round'>",
    "<path d='M316 636 L372 548 L414 606 L456 532 L496 636 Z'/>",
    "<circle cx='466' cy='486' r='15'/>",
    "<line x1='330' y1='648' x2='470' y2='648'/>",
    "</g>",
    "<text x='400' y='756' text-anchor='middle' font-family='Noto Serif KR, Noto Serif CJK KR, serif' font-size='40' letter-spacing='1' fill='#6E3540'>2027. 4. 17 — 4. 18</text>",
    "<text x='400' y='808' text-anchor='middle' font-family='Noto Sans KR, sans-serif' font-size='21' letter-spacing='2' fill='#4A4143'>○○사찰 수련원 · 대웅전</text>",
    "<line x1='290' y1='846' x2='510' y2='846' stroke='#1F1A1B' stroke-opacity='0.16' stroke-width='1'/>",
    "<text x='400' y='886' text-anchor='middle' font-family='Noto Sans KR, sans-serif' font-size='17' letter-spacing='3' fill='#7C6F72'>하루의 고요, 하룻밤의 쉼</text>",
    "<text x='400' y='930' text-anchor='middle' font-family='Noto Sans KR, sans-serif' font-size='12.5' letter-spacing='5' fill='#8F4A54'>APPLICATION OPEN</text>",
    "</svg>"
  ]);

  var POSTER_PRAYER = posterUri([
    "<svg xmlns='http://www.w3.org/2000/svg' width='800' height='1000' viewBox='0 0 800 1000'>",
    "<rect width='800' height='1000' fill='#FAF0F2'/>",
    "<rect x='36' y='36' width='728' height='928' fill='none' stroke='#8F4A54' stroke-opacity='0.35' stroke-width='1.5'/>",
    "<text x='400' y='112' text-anchor='middle' font-family='Noto Sans KR, sans-serif' font-size='18' letter-spacing='6' fill='#8F4A54'>BAEKJUNG PRAYER · LANTERN</text>",
    "<line x1='338' y1='140' x2='462' y2='140' stroke='#8F4A54' stroke-opacity='0.4' stroke-width='1.5'/>",
    "<text x='400' y='262' text-anchor='middle' font-family='Noto Serif KR, Noto Serif CJK KR, serif' font-size='100' letter-spacing='-3' fill='#1F1A1B'>백중 기도</text>",
    "<text x='400' y='370' text-anchor='middle' font-family='Noto Serif KR, Noto Serif CJK KR, serif' font-size='100' letter-spacing='-3' fill='#1F1A1B'>연등 접수</text>",
    "<g fill='none' stroke='#8F4A54' stroke-width='1.6' stroke-opacity='0.62'>",
    "<line x1='236' y1='430' x2='564' y2='430' stroke-opacity='0.3'/>",
    "<line x1='400' y1='430' x2='400' y2='470'/>",
    "<rect x='356' y='470' width='88' height='118' rx='42'/>",
    "<line x1='400' y1='588' x2='400' y2='632'/>",
    "<line x1='384' y1='632' x2='416' y2='632'/>",
    "<line x1='296' y1='430' x2='296' y2='454'/>",
    "<rect x='264' y='454' width='64' height='88' rx='30'/>",
    "<line x1='296' y1='542' x2='296' y2='576'/>",
    "<line x1='504' y1='430' x2='504' y2='454'/>",
    "<rect x='472' y='454' width='64' height='88' rx='30'/>",
    "<line x1='504' y1='542' x2='504' y2='576'/>",
    "</g>",
    "<text x='400' y='752' text-anchor='middle' font-family='Noto Serif KR, Noto Serif CJK KR, serif' font-size='40' letter-spacing='1' fill='#6E3540'>2027. 8. 1 — 8. 29</text>",
    "<text x='400' y='806' text-anchor='middle' font-family='Noto Sans KR, sans-serif' font-size='21' letter-spacing='2' fill='#4A4143'>○○사찰 대웅전 · 매주 일요일</text>",
    "<line x1='290' y1='844' x2='510' y2='844' stroke='#1F1A1B' stroke-opacity='0.16' stroke-width='1'/>",
    "<text x='400' y='884' text-anchor='middle' font-family='Noto Sans KR, sans-serif' font-size='17' letter-spacing='3' fill='#7C6F72'>동참 · 영가 · 가족 명단을 받습니다</text>",
    "<text x='400' y='930' text-anchor='middle' font-family='Noto Sans KR, sans-serif' font-size='12.5' letter-spacing='5' fill='#8F4A54'>APPLICATION OPEN</text>",
    "</svg>"
  ]);

  var POSTER_BUS = posterUri([
    "<svg xmlns='http://www.w3.org/2000/svg' width='800' height='1000' viewBox='0 0 800 1000'>",
    "<rect width='800' height='1000' fill='#FCF5F6'/>",
    "<rect x='36' y='36' width='728' height='928' fill='none' stroke='#8F4A54' stroke-opacity='0.35' stroke-width='1.5'/>",
    "<text x='400' y='112' text-anchor='middle' font-family='Noto Sans KR, sans-serif' font-size='18' letter-spacing='7' fill='#8F4A54'>AUTUMN PILGRIMAGE</text>",
    "<line x1='338' y1='140' x2='462' y2='140' stroke='#8F4A54' stroke-opacity='0.4' stroke-width='1.5'/>",
    "<text x='400' y='262' text-anchor='middle' font-family='Noto Serif KR, Noto Serif CJK KR, serif' font-size='104' letter-spacing='-4' fill='#1F1A1B'>가을</text>",
    "<text x='400' y='374' text-anchor='middle' font-family='Noto Serif KR, Noto Serif CJK KR, serif' font-size='104' letter-spacing='-4' fill='#1F1A1B'>성지순례</text>",
    "<circle cx='400' cy='566' r='124' fill='none' stroke='#8F4A54' stroke-opacity='0.45' stroke-width='1.5'/>",
    "<circle cx='400' cy='566' r='92' fill='none' stroke='#8F4A54' stroke-opacity='0.2' stroke-width='1.5'/>",
    "<g fill='none' stroke='#8F4A54' stroke-opacity='0.62' stroke-width='2' stroke-linejoin='round'>",
    "<line x1='312' y1='624' x2='488' y2='624' stroke-dasharray='2 9'/>",
    "<circle cx='312' cy='624' r='9' fill='#8F4A54' stroke='none'/>",
    "<circle cx='488' cy='624' r='9'/>",
    "<rect x='360' y='538' width='80' height='44' rx='9'/>",
    "<line x1='360' y1='560' x2='440' y2='560'/>",
    "<circle cx='378' cy='586' r='8'/>",
    "<circle cx='422' cy='586' r='8'/>",
    "</g>",
    "<text x='400' y='756' text-anchor='middle' font-family='Noto Serif KR, Noto Serif CJK KR, serif' font-size='36' letter-spacing='0.5' fill='#6E3540'>2027. 10. 16 (토) 06:30</text>",
    "<text x='400' y='808' text-anchor='middle' font-family='Noto Sans KR, sans-serif' font-size='21' letter-spacing='2' fill='#4A4143'>○○사찰 출발 · 당일 순례</text>",
    "<line x1='290' y1='846' x2='510' y2='846' stroke='#1F1A1B' stroke-opacity='0.16' stroke-width='1'/>",
    "<text x='400' y='886' text-anchor='middle' font-family='Noto Sans KR, sans-serif' font-size='17' letter-spacing='3' fill='#7C6F72'>성지순례 · 방생 버스</text>",
    "<text x='400' y='930' text-anchor='middle' font-family='Noto Sans KR, sans-serif' font-size='12.5' letter-spacing='5' fill='#8F4A54'>APPLICATION OPEN</text>",
    "</svg>"
  ]);

  // ---------------------------------------------------------------------------
  // 예시 자료 (행사 4종 · 신청 20건 · 대기자 1건 · 계정 11개)
  // ---------------------------------------------------------------------------

  function hashPw(salt, pw) {
    var str = salt + '|' + pw;
    var h = 2166136261 >>> 0;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return ('00000000' + h.toString(16)).slice(-8) + ':' + str.length;
  }

  function makeAccount(id, name, role, pw) {
    var salt = 'demo-' + id;
    return { id: id, name: name, role: role, salt: salt, hash: hashPw(salt, pw), active: true, createdAt: '2026-12-10 08:30', lastLogin: '' };
  }

  function buildSeed() {
    var db = {
      v: VERSION,
      settings: {
        templeName: '○○사찰',
        defaultContact: '사무실 02 000 0000',
        listIntro: '사찰에서 마련한 법회와 불교학교, 템플스테이, 성지순례 일정을 한곳에서 확인하고 신청하실 수 있습니다. 행사를 누르면 자세한 안내와 신청서가 열립니다.'
      },
      events: [], applications: [], details: [], waitlist: [], accounts: [], sessions: {}, archives: []
    };

    db.events = [
      {
        id: 'summer2027', title: '여름불교학교', type: S,
        schedule: '2027. 7. 24(토) ~ 7. 26(월) · 2박 3일', place: '○○사찰 교육관 · 대웅전',
        capacity: 12, feeType: 'fixed', feeAmount: 20000, feeNote: '아동 1인당 20,000원 (보호자 동반 무료)', feeTiers: '',
        bankName: '국민은행', accountNumber: '000 0000 0000 00', accountHolder: '○○사찰',
        notice: '여름불교학교 신청을 받습니다. 정원은 12명(아동 기준)이며, 정원이 차면 대기자로 접수해 주세요. 입금 후 꼭 신청서를 제출해 주세요.',
        detail: '아이들이 부처님 이야기와 예절, 명상 놀이를 통해 마음 챙김을 배우는 2박 3일 여름불교학교입니다.\n\n- 대상: 초등학생 1~6학년\n- 일정: 2027년 7월 24일(토) 오전 9시 30분 ~ 7월 26일(월) 오후 2시\n- 장소: ○○사찰 교육관 · 대웅전\n- 준비물: 편한 복장, 여분 옷 2벌, 세면도구, 물병, 개인 상비약\n- 참가비: 아동 1인 20,000원 (보호자 동반 무료)\n\n문의는 사무실로 연락해 주세요.',
        supplies: '편한 복장, 여분 옷 2벌, 세면도구, 물병, 개인 상비약',
        contact: '사무실 02 000 0000', boardingPlaces: '', poster: POSTER_SUMMER, status: 'open',
        rrnPurgedAt: '', createdAt: '2026-12-10 09:00', updatedAt: '2026-12-10 09:00'
      },
      {
        id: 'temple2027', title: '봄 템플스테이', type: I,
        schedule: '2027. 4. 17(토) ~ 4. 18(일) · 1박 2일', place: '○○사찰 수련원 · 대웅전',
        capacity: 20, feeType: 'donation', feeAmount: 0, feeNote: '자율보시금 (형편에 따라 보시해 주세요. 30,000원 이상 권장)', feeTiers: '',
        bankName: '국민은행', accountNumber: '000 0000 0000 00', accountHolder: '○○사찰',
        notice: '봄 템플스테이 참가자를 받습니다. 숙박은 1박 2일 또는 당일 참석 중에 고르실 수 있습니다. 당일 참석은 오전 9시 30분까지 오시면 됩니다.',
        detail: '도심을 잠시 벗어나 절에서 하루를 머무는 봄 템플스테이입니다.\n\n- 일정: 2027년 4월 17일(토) 오전 10시 ~ 4월 18일(일) 오전 11시\n- 장소: ○○사찰 수련원\n- 프로그램: 108배, 참선, 사찰 예절, 스님과의 차담\n- 준비물: 편한 복장, 세면도구\n- 참가비: 자율보시금 (정해진 금액은 없습니다. 형편에 따라 보시해 주세요.)',
        supplies: '편한 복장, 세면도구, 개인 상비약',
        contact: '사무실 02 000 0000', boardingPlaces: '', poster: POSTER_TEMPLE, status: 'open',
        rrnPurgedAt: '', createdAt: '2026-12-10 09:10', updatedAt: '2026-12-10 09:10'
      },
      {
        id: 'prayer2027', title: '백중 기도 · 연등 접수', type: P,
        schedule: '2027. 8. 1(일) ~ 8. 29(일) · 매주 일요일', place: '○○사찰 대웅전',
        capacity: 200, feeType: 'tiered', feeAmount: 0, feeNote: '동참 1인 30,000원 · 영가 1위 50,000원 · 가족 1인 10,000원', feeTiers: '동참:30000\n영가:50000\n가족:10000',
        bankName: '국민은행', accountNumber: '000 0000 0000 00', accountHolder: '○○사찰',
        notice: '백중 기도와 연등 접수를 함께 받습니다. 명단에 올릴 이름(동참·영가·가족)을 정확히 적어 주세요. 접수 마감은 8월 29일입니다.',
        detail: '백중(음력 7월 15일)을 맞아 조상 영가를 천도하고 가족의 안녕을 비는 기도를 올립니다.\n\n- 기간: 2027년 8월 1일 ~ 8월 29일 매주 일요일 오전 10시\n- 장소: ○○사찰 대웅전\n- 참가비: 동참 1인 30,000원 / 영가 1위 50,000원 / 가족 1인 10,000원\n- 명단은 접수 후 수정이 어려우니 성함을 바르게 적어 주세요. 영가는 성함 앞에 "故"를 붙이셔도 됩니다.',
        supplies: '',
        contact: '사무실 02 000 0000', boardingPlaces: '', poster: POSTER_PRAYER, status: 'open',
        rrnPurgedAt: '', createdAt: '2026-12-10 09:20', updatedAt: '2026-12-10 09:20'
      },
      {
        id: 'bus2027', title: '가을 성지순례 버스', type: B,
        schedule: '2027. 10. 16(토) 06:30 출발 · 당일', place: '○○사찰 출발 · 성지 일대',
        capacity: 40, feeType: 'fixed', feeAmount: 15000, feeNote: '1인 15,000원 (차량비 · 중식 포함)', feeTiers: '',
        bankName: '국민은행', accountNumber: '000 0000 0000 00', accountHolder: '○○사찰',
        notice: '가을 성지순례 버스 탑승자를 받습니다. 탑승 장소를 꼭 골라 주세요. 출발 10분 전까지 도착해 주시기 바랍니다.',
        detail: '가을 날씨에 오래된 사찰과 성지를 하루 동안 둘러보는 버스 순례입니다.\n\n- 일정: 2027년 10월 16일(토) 오전 6시 30분 사찰 정문 출발 ~ 오후 6시경 도착\n- 탑승 장소: 사찰 정문 / 잠실역 8번 출구 / 광화문역 5번 출구\n- 참가비: 1인 15,000원 (차량비 · 중식 포함)\n- 준비물: 편한 신발, 물, 우산, 상비약',
        supplies: '편한 신발, 물, 우산, 상비약',
        contact: '사무실 02 000 0000', boardingPlaces: '사찰 정문, 잠실역 8번 출구, 광화문역 5번 출구',
        poster: POSTER_BUS, status: 'open',
        rrnPurgedAt: '', createdAt: '2026-12-10 09:30', updatedAt: '2026-12-10 09:30'
      }
    ];

    var phoneSeq = 0;
    var rrnSeq = 0;
    function nextPhone() { phoneSeq += 1; return demoPhone(phoneSeq); }
    function nextRrn() { rrnSeq += 1; return demoRrn(rrnSeq); }

    function addApp(o) {
      db.applications.push(o);
    }
    function addDetail(appNo, eventId, o) {
      db.details.push({
        appNo: appNo, eventId: eventId, eventTitle: db.events.filter(function (e) { return e.id === eventId; })[0].title,
        role: o.role || '', name: o.name || '', gender: o.gender || '', birth: o.birth || '', school: o.school || '',
        rrn: o.rrn || '', phone: o.phone || '', extra: o.extra || '', note: o.note || ''
      });
    }

    // ----- 1. 여름불교학교 (5건) -----
    var summerTitle = '여름불교학교';
    var summerSpecs = [
      {
        name: '김보리', children: [
          { name: '김하늘', gender: '여', birth: '2018-05-03', school: '○○초등학교 3학년' },
          { name: '김바다', gender: '남', birth: '2020-01-12', school: '○○초등학교 1학년' }
        ],
        depositor: '김보리', depositDate: '2026-12-15', payment: '입금확인', attended: '출석',
        created: '2026-12-15 10:12', checkedAt: '2026-12-15 11:02', attAt: '2026-12-17 09:10'
      },
      {
        name: '박정순', children: [
          { name: '박서준', gender: '남', birth: '2016-09-21', school: '△△초등학교 5학년' },
          { name: '박서연', gender: '여', birth: '2019-03-08', school: '△△초등학교 2학년' }
        ],
        depositor: '박정순', depositDate: '2026-12-16', payment: '입금확인', attended: '미출석',
        created: '2026-12-16 09:30', checkedAt: '2026-12-16 10:05', attAt: ''
      },
      {
        name: '정미경', children: [
          { name: '정도윤', gender: '남', birth: '2017-11-02', school: '□□초등학교 4학년' }
        ],
        depositor: '정미경', depositDate: '2026-12-17', payment: '입금확인', attended: '출석',
        created: '2026-12-17 13:40', checkedAt: '2026-12-17 14:20', attAt: '2026-12-17 09:15'
      },
      {
        name: '최은영', children: [
          { name: '최지우', gender: '여', birth: '2015-06-15', school: '□□초등학교 6학년' },
          { name: '최시우', gender: '남', birth: '2018-08-27', school: '□□초등학교 3학년' },
          { name: '최하윤', gender: '여', birth: '2021-02-19', school: '□□초등학교 1학년' }
        ],
        depositor: '최은영', depositDate: '2026-12-18', payment: '입금확인', attended: '미출석',
        created: '2026-12-18 08:55', checkedAt: '2026-12-18 09:40', attAt: ''
      },
      {
        name: '한소망', children: [
          { name: '한가온', gender: '남', birth: '2019-07-07', school: '○○초등학교 2학년' }
        ],
        depositor: '한소망', depositDate: '2026-12-19', payment: '미확인', attended: '미출석',
        created: '2026-12-19 09:10', checkedAt: '', attAt: ''
      }
    ];
    summerSpecs.forEach(function (sp, i) {
      var appNo = 'SUMMER2027-' + pad3(i + 1);
      var phone = nextPhone();
      var kids = sp.children.map(function (c) {
        return { name: c.name, gender: c.gender, birth: c.birth, school: c.school, rrn: nextRrn() };
      });
      var fee = 20000 * kids.length;
      addApp({
        appNo: appNo, eventId: 'summer2027', eventTitle: summerTitle, type: S,
        applicantName: sp.name, phone: phone, depositor: sp.depositor, depositDate: sp.depositDate,
        headcount: kids.length, fee: fee, paymentStatus: sp.payment, attended: sp.attended,
        summary: '자녀 ' + kids[0].name + (kids.length > 1 ? ' 외 ' + (kids.length - 1) + '명' : ''),
        wish: '', data: { children: kids.map(function (k) { return { name: k.name, gender: k.gender, birth: k.birth, school: k.school }; }) },
        createdAt: sp.created, updatedAt: sp.created,
        checkedBy: sp.checkedAt ? '관리자' : '', checkedAt: sp.checkedAt,
        attendedBy: sp.attAt ? '관리자' : '', attendedAt: sp.attAt
      });
      kids.forEach(function (k) {
        addDetail(appNo, 'summer2027', { role: '아동', name: k.name, gender: k.gender, birth: k.birth, school: k.school, rrn: k.rrn, extra: '보호자 ' + sp.name });
      });
    });

    // ----- 2. 봄 템플스테이 (5건) -----
    var templeTitle = '봄 템플스테이';
    var templeSpecs = [
      { name: '윤서진', gender: '여', dharma: '정안', birth: '1978-04-12', stay: '1박 2일', hope: '처음 참여합니다. 차담 시간을 기대합니다.', amount: 50000, depositor: '윤서진', depositDate: '2026-12-12', payment: '입금확인', attended: '출석', created: '2026-12-12 11:20', checkedAt: '2026-12-12 13:10', attAt: '2026-12-17 09:20' },
      { name: '강도현', gender: '남', dharma: '보현', birth: '1969-11-30', stay: '당일 참석', hope: '오전 참선만 참여하고 점심 후 귀가하겠습니다.', amount: 30000, depositor: '강도현', depositDate: '2026-12-14', payment: '입금확인', attended: '미출석', created: '2026-12-14 15:02', checkedAt: '2026-12-14 16:00', attAt: '' },
      { name: '임하늘', gender: '여', dharma: '묘연', birth: '1985-08-05', stay: '1박 2일', hope: '조용한 방을 원합니다.', amount: 100000, depositor: '임하늘', depositDate: '2026-12-15', payment: '입금확인', attended: '미출석', created: '2026-12-15 10:05', checkedAt: '2026-12-15 11:30', attAt: '' },
      { name: '오승민', gender: '남', dharma: '자현', birth: '1992-02-17', stay: '1박 2일', hope: '일정이 생겨 취소합니다. 다음에 참여하겠습니다.', amount: 50000, depositor: '오승민', depositDate: '2026-12-17', payment: '취소·환불', attended: '미출석', created: '2026-12-17 10:45', checkedAt: '', attAt: '' },
      { name: '서유진', gender: '여', dharma: '혜원', birth: '1988-06-28', stay: '당일 참석', hope: '', amount: 20000, depositor: '서유진', depositDate: '2026-12-19', payment: '미확인', attended: '미출석', created: '2026-12-19 08:20', checkedAt: '', attAt: '' }
    ];
    templeSpecs.forEach(function (sp, i) {
      var appNo = 'TEMPLE2027-' + pad3(i + 1);
      var phone = nextPhone();
      addApp({
        appNo: appNo, eventId: 'temple2027', eventTitle: templeTitle, type: I,
        applicantName: sp.name, phone: phone, depositor: sp.depositor, depositDate: sp.depositDate,
        headcount: 1, fee: sp.amount, paymentStatus: sp.payment, attended: sp.attended,
        summary: '법명 ' + sp.dharma + ' · ' + sp.stay, wish: sp.hope,
        data: { gender: sp.gender, dharmaName: sp.dharma, birth: sp.birth, stayType: sp.stay, hope: sp.hope },
        createdAt: sp.created, updatedAt: sp.created,
        checkedBy: sp.checkedAt ? '관리자' : '', checkedAt: sp.checkedAt,
        attendedBy: sp.attAt ? '관리자' : '', attendedAt: sp.attAt
      });
      addDetail(appNo, 'temple2027', { role: '신청자', name: sp.name, gender: sp.gender, birth: sp.birth, extra: '법명 ' + sp.dharma + ' · ' + sp.stay, phone: phone, note: sp.hope });
    });

    // ----- 3. 백중 기도 · 연등 접수 (5건) -----
    var prayerTitle = '백중 기도 · 연등 접수';
    var prayerSpecs = [
      {
        name: '이길순', entries: [
          { kind: '동참', name: '이길순', relation: '본인' },
          { kind: '영가', name: '故 이만복', relation: '아버지' },
          { kind: '가족', name: '이수진', relation: '딸' }
        ], wish: '선친의 극락왕생과 가족의 건강을 빕니다.', depositor: '이길순', depositDate: '2026-12-13', payment: '입금확인', attended: '출석', created: '2026-12-13 09:40', checkedAt: '2026-12-13 10:30', attAt: '2026-12-19 09:05'
      },
      {
        name: '조명자', entries: [
          { kind: '영가', name: '故 조성구', relation: '남편' }
        ], wish: '남편의 명복을 빕니다.', depositor: '조명자', depositDate: '2026-12-15', payment: '입금확인', attended: '출석', created: '2026-12-15 14:10', checkedAt: '2026-12-15 15:00', attAt: '2026-12-19 09:06'
      },
      {
        name: '신옥분', entries: [
          { kind: '동참', name: '신옥분', relation: '본인' },
          { kind: '동참', name: '신명희', relation: '딸' },
          { kind: '영가', name: '故 신판석', relation: '아버지' }
        ], wish: '온 가족이 두루 평안하기를 빕니다.', depositor: '신옥분', depositDate: '2026-12-16', payment: '입금확인', attended: '미출석', created: '2026-12-16 16:25', checkedAt: '2026-12-16 17:10', attAt: ''
      },
      {
        name: '권말순', entries: [
          { kind: '가족', name: '권말순', relation: '본인' },
          { kind: '가족', name: '권도영', relation: '아들' },
          { kind: '가족', name: '권도윤', relation: '손자' }
        ], wish: '', depositor: '권말순', depositDate: '2026-12-18', payment: '입금확인', attended: '미출석', created: '2026-12-18 10:05', checkedAt: '2026-12-18 11:00', attAt: ''
      },
      {
        name: '배정희', entries: [
          { kind: '영가', name: '故 배성호', relation: '아버지' },
          { kind: '영가', name: '故 김순덕', relation: '어머니' }
        ], wish: '두 분의 극락왕생을 빕니다.', depositor: '배정희', depositDate: '2026-12-19', payment: '미확인', attended: '미출석', created: '2026-12-19 11:30', checkedAt: '', attAt: ''
      }
    ];
    var tierMap = { '동참': 30000, '영가': 50000, '가족': 10000 };
    prayerSpecs.forEach(function (sp, i) {
      var appNo = 'PRAYER2027-' + pad3(i + 1);
      var phone = nextPhone();
      var counts = { '동참': 0, '영가': 0, '가족': 0 };
      var fee = 0;
      sp.entries.forEach(function (en) { counts[en.kind] += 1; fee += tierMap[en.kind] || 0; });
      var parts = [];
      ['동참', '영가', '가족'].forEach(function (k) { if (counts[k]) parts.push(k + ' ' + counts[k]); });
      addApp({
        appNo: appNo, eventId: 'prayer2027', eventTitle: prayerTitle, type: P,
        applicantName: sp.name, phone: phone, depositor: sp.depositor, depositDate: sp.depositDate,
        headcount: sp.entries.length, fee: fee, paymentStatus: sp.payment, attended: sp.attended,
        summary: parts.join(' · '), wish: sp.wish, data: { entries: sp.entries },
        createdAt: sp.created, updatedAt: sp.created,
        checkedBy: sp.checkedAt ? '관리자' : '', checkedAt: sp.checkedAt,
        attendedBy: sp.attAt ? '관리자' : '', attendedAt: sp.attAt
      });
      sp.entries.forEach(function (en) {
        addDetail(appNo, 'prayer2027', { role: en.kind, name: en.name, extra: en.relation, phone: '' });
      });
    });

    // ----- 4. 가을 성지순례 버스 (5건) -----
    var busTitle = '가을 성지순례 버스';
    var busSpecs = [
      { name: '황인수', place: '사찰 정문', comp: 1, depositor: '황인수', depositDate: '2026-12-14', payment: '입금확인', attended: '미출석', created: '2026-12-14 08:30', checkedAt: '2026-12-14 09:10', attAt: '' },
      { name: '문선영', place: '잠실역 8번 출구', comp: 0, depositor: '문선영', depositDate: '2026-12-16', payment: '입금확인', attended: '미출석', created: '2026-12-16 12:15', checkedAt: '2026-12-16 13:00', attAt: '' },
      { name: '유재호', place: '광화문역 5번 출구', comp: 2, depositor: '유재호', depositDate: '2026-12-17', payment: '입금확인', attended: '미출석', created: '2026-12-17 09:50', checkedAt: '2026-12-17 10:35', attAt: '' },
      { name: '남기순', place: '사찰 정문', comp: 1, depositor: '남기순', depositDate: '2026-12-18', payment: '미확인', attended: '미출석', created: '2026-12-18 15:20', checkedAt: '', attAt: '' },
      { name: '백미숙', place: '잠실역 8번 출구', comp: 0, depositor: '백미숙', depositDate: '2026-12-19', payment: '미확인', attended: '미출석', created: '2026-12-19 13:05', checkedAt: '', attAt: '' }
    ];
    busSpecs.forEach(function (sp, i) {
      var appNo = 'BUS2027-' + pad3(i + 1);
      var phone = nextPhone();
      var people = 1 + sp.comp;
      var fee = 15000 * people;
      addApp({
        appNo: appNo, eventId: 'bus2027', eventTitle: busTitle, type: B,
        applicantName: sp.name, phone: phone, depositor: sp.depositor, depositDate: sp.depositDate,
        headcount: people, fee: fee, paymentStatus: sp.payment, attended: sp.attended,
        summary: sp.place + ' · 동행 ' + sp.comp + '명', wish: '',
        data: { boardingPlace: sp.place, companions: sp.comp, busPeople: people },
        createdAt: sp.created, updatedAt: sp.created,
        checkedBy: sp.checkedAt ? '관리자' : '', checkedAt: sp.checkedAt,
        attendedBy: sp.attAt ? '관리자' : '', attendedAt: sp.attAt
      });
      addDetail(appNo, 'bus2027', { role: '신청자', name: sp.name, phone: phone, extra: '탑승지 ' + sp.place + ' · 동행 ' + sp.comp + '명 · 버스 인원 ' + people + '명' });
    });

    // ----- 대기자 1건 (여름불교학교) -----
    var waitPhone = nextPhone();
    db.waitlist.push({
      waitNo: 'SUMMER2027-W01', eventId: 'summer2027', eventTitle: summerTitle,
      name: '노유진', phone: waitPhone, headcount: 2,
      memo: '자녀 2명(7세, 9세) · 자리가 나면 연락 부탁드립니다.', status: '대기',
      createdAt: '2026-12-18 17:20', handledBy: '', handledAt: ''
    });

    // ----- 계정 11개 (admin, 직원1~직원10 / 초기 비밀번호 temple1234) -----
    db.accounts.push(makeAccount('admin', '관리자', '관리자', 'temple1234'));
    for (var n = 1; n <= 10; n++) {
      db.accounts.push(makeAccount('직원' + n, '직원' + n, '직원', 'temple1234'));
    }

    return db;
  }

  // ---------------------------------------------------------------------------
  // 저장소
  // ---------------------------------------------------------------------------

  var memoryFallback = null;

  function load() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (raw) {
        var db = JSON.parse(raw);
        if (db && db.v === VERSION && Array.isArray(db.events)) return db;
      }
    } catch (e) { /* 아래에서 새로 만든다 */ }
    if (memoryFallback) return clone(memoryFallback);
    var fresh = buildSeed();
    persist(fresh);
    return fresh;
  }

  function persist(db) {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(db));
      memoryFallback = null;
    } catch (e) {
      memoryFallback = clone(db);
      fail('브라우저 저장 공간이 부족합니다. 포스터 이미지를 줄이거나 저장된 자료를 정리해 주세요.', 'QUOTA');
    }
  }

  // ---------------------------------------------------------------------------
  // 권한·집계 도우미
  // ---------------------------------------------------------------------------

  function findAccount(db, id) {
    for (var i = 0; i < db.accounts.length; i++) if (db.accounts[i].id === id) return db.accounts[i];
    return null;
  }

  function authorize(db, token) {
    var s = (db.sessions && token) ? db.sessions[token] : null;
    if (!s || s.exp < Date.now()) fail('로그인이 만료되었습니다. 다시 로그인해 주세요.', 'AUTH');
    var acc = findAccount(db, s.id);
    if (!acc || !acc.active) fail('사용할 수 없는 계정입니다. 다시 로그인해 주세요.', 'AUTH');
    return acc;
  }
  function requireAdmin(db, token) {
    var acc = authorize(db, token);
    if (acc.role !== '관리자') fail('관리자만 할 수 있는 기능입니다.', 'FORBIDDEN');
    return acc;
  }
  function pubAccount(a) {
    return { id: a.id, name: a.name, role: a.role, active: !!a.active, createdAt: a.createdAt, lastLogin: a.lastLogin || '' };
  }
  function eventWithCounts(db, ev) {
    var e = clone(ev);
    var apps = db.applications.filter(function (a) { return a.eventId === ev.id; });
    var active = apps.filter(function (a) { return a.paymentStatus !== '취소·환불'; });
    var head = active.reduce(function (s, a) { return s + (Number(a.headcount) || 0); }, 0);
    e.appliedCount = active.length;
    e.appliedHeadcount = head;
    e.capacity = Number(e.capacity) || 0;
    e.remaining = Math.max(0, e.capacity - head);
    e.isFull = e.remaining <= 0;
    e.waitCount = db.waitlist.filter(function (w) { return w.eventId === ev.id && w.status === '대기'; }).length;
    return e;
  }

  function nextAppNo(db, eventId) {
    var prefix = eventId.toUpperCase();
    var max = 0;
    db.applications.forEach(function (a) {
      if (a.eventId !== eventId) return;
      var m = /-(\d+)$/.exec(a.appNo);
      if (m) max = Math.max(max, parseInt(m[1], 10));
    });
    (db.archives || []).forEach(function (ar) {
      (ar.applications || []).forEach(function (a) {
        if (a.eventId !== eventId) return;
        var m = /-(\d+)$/.exec(a.appNo);
        if (m) max = Math.max(max, parseInt(m[1], 10));
      });
    });
    return prefix + '-' + pad3(max + 1);
  }

  function nextWaitNo(db, eventId) {
    var prefix = eventId.toUpperCase();
    var max = 0;
    db.waitlist.forEach(function (w) {
      if (w.eventId !== eventId) return;
      var m = /-W(\d+)$/.exec(w.waitNo);
      if (m) max = Math.max(max, parseInt(m[1], 10));
    });
    return prefix + '-W' + pad2(max + 1);
  }

  function clampAmount(v) {
    var n = asInt(v);
    if (n < 0) n = 0;
    if (n > 10000000) n = 10000000;
    return n;
  }

  /* 유형별 인원·참가비·요약·세부명단 계산 (서버와 같은 규칙) */
  function computeForType(ev, p) {
    var out = { headcount: 0, fee: 0, summary: '', data: {}, details: [], wish: cleanStr(p.wish, 500) };

    if (ev.type === 'family_kids') {
      var children = Array.isArray(p.children) ? p.children : [];
      if (children.length < 1 || children.length > 6) fail('자녀는 1명 이상 6명까지 입력할 수 있습니다.', 'VALID');
      var clean = [];
      children.forEach(function (ch, i) {
        var nm = cleanStr(ch && ch.name, 20);
        if (!nm) fail('자녀 ' + (i + 1) + '의 성명을 입력해 주세요.', 'VALID');
        var g = cleanStr(ch.gender, 2);
        if (g !== '여' && g !== '남') fail('자녀 ' + (i + 1) + '의 성별을 골라 주세요.', 'VALID');
        var b = cleanStr(ch.birth, 10);
        if (!isValidDate(b)) fail('자녀 ' + (i + 1) + '의 생년월일을 입력해 주세요.', 'VALID');
        var rrn = String(ch.rrn || '').trim();
        if (!isValidRrn(rrn)) fail('자녀 ' + (i + 1) + '의 주민등록번호 13자리를 입력해 주세요.', 'VALID');
        clean.push({ name: nm, gender: g, birth: b, school: cleanStr(ch.school, 40), rrn: rrn });
      });
      out.headcount = clean.length;
      if (ev.feeType === 'fixed') out.fee = (Number(ev.feeAmount) || 0) * clean.length;
      else if (ev.feeType === 'donation') out.fee = clampAmount(p.amount);
      out.summary = '자녀 ' + clean[0].name + (clean.length > 1 ? ' 외 ' + (clean.length - 1) + '명' : '');
      out.data = { children: clean.map(function (c) { return { name: c.name, gender: c.gender, birth: c.birth, school: c.school }; }) };
      out.details = clean.map(function (c) {
        return { role: '아동', name: c.name, gender: c.gender, birth: c.birth, school: c.school, rrn: c.rrn, phone: '', extra: '보호자 ' + cleanStr(p.applicantName, 30), note: '' };
      });

    } else if (ev.type === 'individual') {
      var gender = cleanStr(p.gender, 2);
      if (gender !== '여' && gender !== '남') fail('성별을 골라 주세요.', 'VALID');
      var stay = cleanStr(p.stayType, 20);
      if (!stay) fail('숙박 여부를 골라 주세요.', 'VALID');
      var birth = cleanStr(p.birth, 10);
      if (birth && !isValidDate(birth)) fail('생년월일을 다시 확인해 주세요.', 'VALID');
      var dharma = cleanStr(p.dharmaName, 20);
      var hope = cleanStr(p.hope || p.wish, 500);
      out.headcount = 1;
      if (ev.feeType === 'fixed') out.fee = Number(ev.feeAmount) || 0;
      else if (ev.feeType === 'donation') out.fee = clampAmount(p.amount);
      out.summary = (dharma ? '법명 ' + dharma + ' · ' : '') + stay;
      out.wish = hope;
      out.data = { gender: gender, dharmaName: dharma, birth: birth, stayType: stay, hope: hope };
      out.details = [{ role: '신청자', name: cleanStr(p.applicantName, 30), gender: gender, birth: birth, school: '', rrn: '', phone: cleanStr(p.phone, 20), extra: (dharma ? '법명 ' + dharma + ' · ' : '') + stay, note: hope }];

    } else if (ev.type === 'prayer') {
      var entries = Array.isArray(p.entries) ? p.entries : [];
      if (entries.length < 1 || entries.length > 20) fail('명단은 1명 이상 20명까지 입력할 수 있습니다.', 'VALID');
      var cleanE = [];
      entries.forEach(function (en, i) {
        var kind = cleanStr(en && en.kind, 6);
        if (['동참', '영가', '가족'].indexOf(kind) === -1) fail('명단 ' + (i + 1) + '의 구분을 골라 주세요.', 'VALID');
        var nm = cleanStr(en.name, 30);
        if (!nm) fail('명단 ' + (i + 1) + '의 성명을 입력해 주세요.', 'VALID');
        cleanE.push({ kind: kind, name: nm, relation: cleanStr(en.relation, 30) });
      });
      var tiers = parseTiers(ev.feeTiers);
      var counts = { '동참': 0, '영가': 0, '가족': 0 };
      var fee = 0;
      cleanE.forEach(function (en) { counts[en.kind] += 1; fee += Number(tiers[en.kind]) || 0; });
      out.headcount = cleanE.length;
      if (ev.feeType === 'tiered') out.fee = fee;
      else if (ev.feeType === 'fixed') out.fee = (Number(ev.feeAmount) || 0) * cleanE.length;
      else if (ev.feeType === 'donation') out.fee = clampAmount(p.amount);
      var parts = [];
      ['동참', '영가', '가족'].forEach(function (k) { if (counts[k]) parts.push(k + ' ' + counts[k]); });
      out.summary = parts.join(' · ');
      out.data = { entries: cleanE };
      out.details = cleanE.map(function (en) {
        return { role: en.kind, name: en.name, gender: '', birth: '', school: '', rrn: '', phone: '', extra: en.relation, note: '' };
      });

    } else if (ev.type === 'bus') {
      var places = boardingList(ev);
      var place = cleanStr(p.boardingPlace, 40);
      if (!place) fail('탑승 장소를 골라 주세요.', 'VALID');
      if (places.length && places.indexOf(place) === -1) fail('탑승 장소를 목록에서 골라 주세요.', 'VALID');
      var comp = asInt(p.companions);
      if (comp < 0) comp = 0;
      if (comp > 10) fail('동행 인원은 0명에서 10명까지 입력할 수 있습니다.', 'VALID');
      var people = 1 + comp;
      out.headcount = people;
      if (ev.feeType === 'fixed') out.fee = (Number(ev.feeAmount) || 0) * people;
      else if (ev.feeType === 'donation') out.fee = clampAmount(p.amount);
      out.summary = place + ' · 동행 ' + comp + '명';
      out.data = { boardingPlace: place, companions: comp, busPeople: people };
      out.details = [{ role: '신청자', name: cleanStr(p.applicantName, 30), gender: '', birth: '', school: '', rrn: '', phone: cleanStr(p.phone, 20), extra: '탑승지 ' + place + ' · 동행 ' + comp + '명 · 버스 인원 ' + people + '명', note: out.wish }];

    } else {
      fail('지원하지 않는 행사 유형입니다.', 'VALID');
    }
    return out;
  }

  function sanitizeEvent(db, raw, existing) {
    var ev = {};
    var isNew = !existing;
    if (isNew) {
      ev.id = cleanStr(raw.id, 30).toLowerCase();
      if (!/^[a-z][a-z0-9_-]{1,29}$/.test(ev.id)) fail('행사ID는 영문 소문자로 시작하는 2~30자의 영문·숫자·밑줄·붙임표로 지어 주세요.', 'VALID');
      if (db.events.some(function (e) { return e.id === ev.id; })) fail('이미 쓰고 있는 행사ID입니다.', 'VALID');
    } else {
      ev.id = existing.id;
    }
    ev.title = cleanStr(raw.title, 60);
    if (!ev.title) fail('행사명을 입력해 주세요.', 'VALID');
    if (['family_kids', 'individual', 'prayer', 'bus'].indexOf(raw.type) === -1) fail('행사 유형을 골라 주세요.', 'VALID');
    ev.type = raw.type;
    ev.schedule = cleanStr(raw.schedule, 100);
    if (!ev.schedule) fail('일시를 입력해 주세요.', 'VALID');
    ev.place = cleanStr(raw.place, 100);
    var cap = parseInt(raw.capacity, 10);
    if (!(cap >= 1 && cap <= 10000)) fail('정원은 1명에서 10,000명 사이로 입력해 주세요.', 'VALID');
    ev.capacity = cap;
    if (['free', 'fixed', 'tiered', 'donation'].indexOf(raw.feeType) === -1) fail('참가비 유형을 골라 주세요.', 'VALID');
    ev.feeType = raw.feeType;
    var amt = parseInt(raw.feeAmount, 10);
    ev.feeAmount = isNaN(amt) ? 0 : Math.max(0, Math.min(100000000, amt));
    if (ev.feeType === 'fixed' && !(ev.feeAmount >= 1)) fail('정액 참가비 금액을 입력해 주세요.', 'VALID');
    ev.feeNote = cleanStr(raw.feeNote, 300);
    ev.feeTiers = cleanStr(raw.feeTiers, 500);
    if (ev.feeType === 'tiered' && Object.keys(parseTiers(ev.feeTiers)).length === 0) fail('차등 기준을 "동참:30000" 같은 줄 형식으로 입력해 주세요.', 'VALID');
    ev.bankName = cleanStr(raw.bankName, 40);
    ev.accountNumber = cleanStr(raw.accountNumber, 60);
    ev.accountHolder = cleanStr(raw.accountHolder, 40);
    ev.notice = cleanStr(raw.notice, 1000);
    ev.detail = cleanStr(raw.detail, 5000);
    ev.supplies = cleanStr(raw.supplies, 500);
    ev.contact = cleanStr(raw.contact, 100);
    ev.boardingPlaces = cleanStr(raw.boardingPlaces, 300);
    var poster = String(raw.poster || '').trim();
    if (poster && !safeUrl(poster)) fail('포스터 주소는 http(s) 주소나 이미지 파일이어야 합니다.', 'VALID');
    if (poster.length > 2500000) fail('포스터 이미지가 너무 큽니다. 더 작은 이미지를 써 주세요.', 'VALID');
    ev.poster = poster;
    if (['open', 'closed', 'upcoming', 'archived'].indexOf(raw.status) === -1) fail('행사 상태를 골라 주세요.', 'VALID');
    ev.status = raw.status;
    return ev;
  }

  // ---------------------------------------------------------------------------
  // 동작 처리
  // ---------------------------------------------------------------------------

  var handlers = {

    // ===== 공개 (신청 페이지) =====

    bootstrap: function (db) {
      var events = db.events.map(function (e) { return eventWithCounts(db, e); });
      return { events: events, settings: clone(db.settings), initialized: true };
    },

    getEvent: function (db, p) {
      var ev = db.events.filter(function (e) { return e.id === p.eventId; })[0];
      if (!ev) fail('행사를 찾을 수 없습니다.', 'NOT_FOUND');
      return { event: eventWithCounts(db, ev) };
    },

    submitApplication: function (db, p) {
      var ev = db.events.filter(function (e) { return e.id === p.eventId; })[0];
      if (!ev) fail('행사를 찾을 수 없습니다.', 'NOT_FOUND');
      if (ev.status === 'closed') fail('지금은 신청을 받지 않습니다. (마감)', 'CLOSED');
      if (ev.status === 'upcoming') fail('아직 접수 기간이 아닙니다.', 'CLOSED');
      if (ev.status === 'archived') fail('종료된 행사입니다.', 'CLOSED');

      var name = cleanStr(p.applicantName, 30);
      if (!name) fail('신청자 성명을 입력해 주세요.', 'VALID');
      var phone = cleanStr(p.phone, 20);
      if (!isValidPhone(phone)) fail('휴대폰 번호를 확인해 주세요.', 'VALID');
      if (p.agree1 !== true) fail('개인정보 수집·이용에 동의해 주세요.', 'VALID');
      if (ev.type === 'family_kids' && p.agree2 !== true) fail('법정대리인 확인에 동의해 주세요.', 'VALID');

      var calc = computeForType(ev, { applicantName: name, phone: phone, children: p.children, gender: p.gender, dharmaName: p.dharmaName, birth: p.birth, stayType: p.stayType, hope: p.hope, entries: p.entries, wish: p.wish, boardingPlace: p.boardingPlace, companions: p.companions, amount: p.amount });

      var depositor = '', depositDate = '';
      if (ev.feeType !== 'free') {
        depositor = cleanStr(p.depositor, 30);
        if (!depositor) fail('입금자명을 입력해 주세요.', 'VALID');
        depositDate = cleanStr(p.depositDate, 10);
        if (!isValidDate(depositDate)) fail('입금일자를 입력해 주세요.', 'VALID');
      }

      var cur = db.applications.filter(function (a) { return a.eventId === ev.id && a.paymentStatus !== '취소·환불'; })
        .reduce(function (s, a) { return s + (Number(a.headcount) || 0); }, 0);
      var cap = Number(ev.capacity) || 0;
      if (cur + calc.headcount > cap) {
        var rem = Math.max(0, cap - cur);
        fail(rem > 0 ? ('남은 자리가 ' + rem + '명이라 이번 신청(' + calc.headcount + '명)을 받을 수 없습니다. 대기자로 등록해 주세요.') : '정원이 마감되었습니다. 대기자로 등록해 주세요.', 'FULL');
      }

      var now = nowStamp();
      var appNo = nextAppNo(db, ev.id);
      var app = {
        appNo: appNo, eventId: ev.id, eventTitle: ev.title, type: ev.type,
        applicantName: name, phone: phone, depositor: depositor, depositDate: depositDate,
        headcount: calc.headcount, fee: calc.fee, paymentStatus: '미확인', attended: '미출석',
        summary: calc.summary, wish: calc.wish || '', data: calc.data,
        createdAt: now, updatedAt: now, checkedBy: '', checkedAt: '', attendedBy: '', attendedAt: ''
      };
      db.applications.push(app);
      (calc.details || []).forEach(function (d) {
        db.details.push({
          appNo: appNo, eventId: ev.id, eventTitle: ev.title,
          role: d.role || '', name: d.name || '', gender: d.gender || '', birth: d.birth || '', school: d.school || '',
          rrn: d.rrn || '', phone: d.phone || '', extra: d.extra || '', note: d.note || ''
        });
      });
      persist(db);
      return { appNo: appNo, eventTitle: ev.title, fee: app.fee, headcount: app.headcount, summary: app.summary, createdAt: now, paymentStatus: '미확인', phone: phone };
    },

    submitWaitlist: function (db, p) {
      var ev = db.events.filter(function (e) { return e.id === p.eventId; })[0];
      if (!ev) fail('행사를 찾을 수 없습니다.', 'NOT_FOUND');
      if (ev.status === 'upcoming') fail('아직 접수 기간이 아닙니다.', 'CLOSED');
      if (ev.status === 'archived') fail('종료된 행사입니다.', 'CLOSED');
      if (ev.status === 'closed') fail('접수가 마감되어 대기자 등록을 받지 않습니다.', 'CLOSED');
      var name = cleanStr(p.name, 30);
      if (!name) fail('성명을 입력해 주세요.', 'VALID');
      var phone = cleanStr(p.phone, 20);
      if (!isValidPhone(phone)) fail('휴대폰 번호를 확인해 주세요.', 'VALID');
      var head = asInt(p.headcount) || 1;
      if (head < 1 || head > 30) fail('인원은 1명에서 30명까지 입력할 수 있습니다.', 'VALID');
      var now = nowStamp();
      var waitNo = nextWaitNo(db, ev.id);
      db.waitlist.push({
        waitNo: waitNo, eventId: ev.id, eventTitle: ev.title, name: name, phone: phone,
        headcount: head, memo: cleanStr(p.memo, 200), status: '대기', createdAt: now, handledBy: '', handledAt: ''
      });
      persist(db);
      return { waitNo: waitNo, eventTitle: ev.title, createdAt: now, headcount: head, name: name, phone: phone };
    },

    lookupApplications: function (db, p) {
      var name = cleanStr(p.name, 30);
      var digits = onlyDigits(p.phone);
      if (!name) fail('이름을 입력해 주세요.', 'VALID');
      if (digits.length < 10) fail('휴대폰 번호를 입력해 주세요.', 'VALID');
      var apps = db.applications.filter(function (a) {
        return a.applicantName === name && onlyDigits(a.phone) === digits;
      }).map(function (a) {
        return { appNo: a.appNo, eventId: a.eventId, eventTitle: a.eventTitle, type: a.type, headcount: a.headcount, fee: a.fee, paymentStatus: a.paymentStatus, attended: a.attended, summary: a.summary, createdAt: a.createdAt, depositDate: a.depositDate };
      }).sort(function (a, b) { return String(b.createdAt).localeCompare(String(a.createdAt)); });
      var waits = db.waitlist.filter(function (w) {
        return w.name === name && onlyDigits(w.phone) === digits;
      }).map(function (w) {
        return { waitNo: w.waitNo, eventId: w.eventId, eventTitle: w.eventTitle, headcount: w.headcount, memo: w.memo, status: w.status, createdAt: w.createdAt };
      }).sort(function (a, b) { return String(b.createdAt).localeCompare(String(a.createdAt)); });
      return { applications: apps, waitlists: waits };
    },

    // ===== 로그인 =====

    login: function (db, p) {
      var id = cleanStr(p.id, 30);
      var pw = String(p.password || '');
      var acc = findAccount(db, id);
      if (!acc || !acc.active || acc.hash !== hashPw(acc.salt, pw)) fail('아이디 또는 비밀번호가 맞지 않습니다.', 'LOGIN');
      var token = 't' + Math.random().toString(36).slice(2) + Date.now().toString(36);
      db.sessions[token] = { id: acc.id, exp: Date.now() + SESSION_HOURS * 3600 * 1000 };
      acc.lastLogin = nowStamp();
      // 오래된 세션 정리
      Object.keys(db.sessions).forEach(function (k) { if (db.sessions[k].exp < Date.now()) delete db.sessions[k]; });
      persist(db);
      return { token: token, user: { id: acc.id, name: acc.name, role: acc.role } };
    },

    logout: function (db, p) {
      if (p.token && db.sessions[p.token]) { delete db.sessions[p.token]; persist(db); }
      return {};
    },

    // ===== 관리자·직원 =====

    getAdminData: function (db, p) {
      var acc = authorize(db, p.token);
      var events = db.events.map(function (e) { return eventWithCounts(db, e); });
      events.sort(function (a, b) {
        var order = { open: 0, upcoming: 1, closed: 2, archived: 3 };
        var d = (order[a.status] || 9) - (order[b.status] || 9);
        if (d !== 0) return d;
        return String(a.createdAt).localeCompare(String(b.createdAt));
      });
      var archives = (db.archives || []).map(function (ar) {
        return { sheetName: ar.sheetName, at: ar.at, eventId: ar.eventId, eventTitle: ar.eventTitle, applications: (ar.applications || []).length, details: (ar.details || []).length, waitlist: (ar.waitlist || []).length };
      });
      return {
        user: { id: acc.id, name: acc.name, role: acc.role },
        events: events,
        settings: clone(db.settings),
        archives: archives,
        sheetUrl: '',
        mode: 'demo'
      };
    },

    getEventData: function (db, p) {
      var acc = authorize(db, p.token);
      var ev = db.events.filter(function (e) { return e.id === p.eventId; })[0];
      if (!ev) fail('행사를 찾을 수 없습니다.', 'NOT_FOUND');
      var isAdmin = acc.role === '관리자';
      var apps = db.applications.filter(function (a) { return a.eventId === ev.id; }).map(clone);
      var dets = db.details.filter(function (d) { return d.eventId === ev.id; }).map(function (d) {
        var o = clone(d);
        if (!isAdmin) delete o.rrn;
        return o;
      });
      var waits = db.waitlist.filter(function (w) { return w.eventId === ev.id; }).map(clone);
      return { event: eventWithCounts(db, ev), applications: apps, details: dets, waitlist: waits, archived: ev.status === 'archived' };
    },

    setPaymentStatus: function (db, p) {
      var acc = authorize(db, p.token);
      var st = String(p.status || '');
      if (['미확인', '입금확인', '취소·환불'].indexOf(st) === -1) fail('바꿀 수 없는 입금 상태입니다.', 'VALID');
      var app = db.applications.filter(function (a) { return a.appNo === p.appNo && a.eventId === p.eventId; })[0];
      if (!app) fail('신청 내역을 찾을 수 없습니다.', 'NOT_FOUND');
      var now = nowStamp();
      app.paymentStatus = st;
      if (st === '입금확인') { app.checkedBy = acc.name; app.checkedAt = now; }
      else { app.checkedBy = ''; app.checkedAt = ''; }
      app.updatedAt = now;
      persist(db);
      return { application: app };
    },

    togglePayment: function (db, p) {
      var acc = authorize(db, p.token);
      var app = db.applications.filter(function (a) { return a.appNo === p.appNo && a.eventId === p.eventId; })[0];
      if (!app) fail('신청 내역을 찾을 수 없습니다.', 'NOT_FOUND');
      if (app.paymentStatus === '취소·환불') fail('취소·환불된 신청입니다. 먼저 취소를 해제해 주세요.', 'VALID');
      var st = p.checked ? '입금확인' : '미확인';
      var now = nowStamp();
      app.paymentStatus = st;
      if (st === '입금확인') { app.checkedBy = acc.name; app.checkedAt = now; } else { app.checkedBy = ''; app.checkedAt = ''; }
      app.updatedAt = now;
      persist(db);
      return { application: app };
    },

    toggleAttend: function (db, p) {
      var acc = authorize(db, p.token);
      var app = db.applications.filter(function (a) { return a.appNo === p.appNo && a.eventId === p.eventId; })[0];
      if (!app) fail('신청 내역을 찾을 수 없습니다.', 'NOT_FOUND');
      var att = p.attended === '출석' ? '출석' : '미출석';
      var now = nowStamp();
      app.attended = att;
      if (att === '출석') { app.attendedBy = acc.name; app.attendedAt = now; } else { app.attendedBy = ''; app.attendedAt = ''; }
      app.updatedAt = now;
      persist(db);
      return { application: app };
    },

    setWaitStatus: function (db, p) {
      var acc = authorize(db, p.token);
      var st = String(p.status || '');
      if (['대기', '연락완료'].indexOf(st) === -1) fail('바꿀 수 없는 대기 상태입니다.', 'VALID');
      var w = db.waitlist.filter(function (x) { return x.waitNo === p.waitNo && x.eventId === p.eventId; })[0];
      if (!w) fail('대기자 내역을 찾을 수 없습니다.', 'NOT_FOUND');
      w.status = st;
      if (st === '연락완료') { w.handledBy = acc.name; w.handledAt = nowStamp(); } else { w.handledBy = ''; w.handledAt = ''; }
      persist(db);
      return { wait: w };
    },

    saveEvent: function (db, p) {
      requireAdmin(db, p.token);
      var raw = p.event || {};
      var existing = p.eventId ? db.events.filter(function (e) { return e.id === p.eventId; })[0] : (raw.id ? db.events.filter(function (e) { return e.id === raw.id; })[0] : null);
      var ev = sanitizeEvent(db, raw, existing);
      var now = nowStamp();
      if (existing) {
        ev.createdAt = existing.createdAt;
        ev.rrnPurgedAt = existing.rrnPurgedAt || '';
        ev.updatedAt = now;
        db.events = db.events.map(function (e) { return e.id === existing.id ? ev : e; });
      } else {
        ev.createdAt = now;
        ev.updatedAt = now;
        ev.rrnPurgedAt = '';
        db.events.push(ev);
      }
      persist(db);
      return { event: eventWithCounts(db, ev) };
    },

    saveSettings: function (db, p) {
      requireAdmin(db, p.token);
      var s = p.settings || {};
      var temple = cleanStr(s.templeName, 40);
      if (!temple) fail('사찰명(기관명)을 입력해 주세요.', 'VALID');
      db.settings.templeName = temple;
      db.settings.defaultContact = cleanStr(s.defaultContact, 60);
      db.settings.listIntro = cleanStr(s.listIntro, 400);
      persist(db);
      return { settings: clone(db.settings) };
    },

    uploadPoster: function (db, p) {
      requireAdmin(db, p.token);
      var du = String(p.dataUrl || '');
      if (!/^data:image\/(png|jpe?g|gif|webp|svg\+xml)[;,]/.test(du)) fail('이미지 파일만 올릴 수 있습니다.', 'VALID');
      if (du.length > 2800000) fail('이미지가 너무 큽니다. 2MB 이하로 줄여 주세요.', 'VALID');
      return { url: du, fileName: cleanStr(p.fileName, 100), mode: 'demo' };
    },

    listAccounts: function (db, p) {
      requireAdmin(db, p.token);
      var order = { '관리자': 0, '직원': 1 };
      var list = db.accounts.map(pubAccount).sort(function (a, b) {
        var d = (order[a.role] || 9) - (order[b.role] || 9);
        if (d !== 0) return d;
        return String(a.id).localeCompare(String(b.id), 'ko');
      });
      return { accounts: list };
    },

    createAccount: function (db, p) {
      requireAdmin(db, p.token);
      var id = cleanStr(p.id, 20);
      if (!/^[A-Za-z0-9가-힣_-]{2,20}$/.test(id)) fail('아이디는 2~20자의 영문·숫자·한글·밑줄·붙임표로 지어 주세요.', 'VALID');
      if (findAccount(db, id)) fail('이미 있는 아이디입니다.', 'VALID');
      var name = cleanStr(p.name, 30);
      if (!name) fail('이름을 입력해 주세요.', 'VALID');
      var role = p.role === '관리자' ? '관리자' : '직원';
      var pw = String(p.password || '');
      if (pw.length < 6) fail('비밀번호는 6자 이상으로 정해 주세요.', 'VALID');
      var salt = 'ds' + Math.random().toString(36).slice(2) + Date.now().toString(36);
      var acc = { id: id, name: name, role: role, salt: salt, hash: hashPw(salt, pw), active: true, createdAt: nowStamp(), lastLogin: '' };
      db.accounts.push(acc);
      persist(db);
      return { account: pubAccount(acc) };
    },

    updateAccount: function (db, p) {
      var me = requireAdmin(db, p.token);
      var acc = findAccount(db, cleanStr(p.id, 20));
      if (!acc) fail('계정을 찾을 수 없습니다.', 'NOT_FOUND');
      var name = cleanStr(p.name, 30);
      if (!name) fail('이름을 입력해 주세요.', 'VALID');
      var role = p.role === '관리자' ? '관리자' : '직원';
      var activeAdmins = db.accounts.filter(function (a) { return a.role === '관리자' && a.active; });
      if (acc.role === '관리자' && acc.active && role !== '관리자' && activeAdmins.length <= 1) fail('마지막 관리자 계정은 역할을 바꿀 수 없습니다.', 'VALID');
      acc.name = name;
      acc.role = role;
      persist(db);
      return { account: pubAccount(acc) };
    },

    resetPassword: function (db, p) {
      requireAdmin(db, p.token);
      var acc = findAccount(db, cleanStr(p.id, 20));
      if (!acc) fail('계정을 찾을 수 없습니다.', 'NOT_FOUND');
      var pw = String(p.newPassword || '');
      if (pw.length < 6) fail('비밀번호는 6자 이상으로 정해 주세요.', 'VALID');
      acc.salt = 'ds' + Math.random().toString(36).slice(2) + Date.now().toString(36);
      acc.hash = hashPw(acc.salt, pw);
      persist(db);
      return {};
    },

    toggleAccount: function (db, p) {
      var me = requireAdmin(db, p.token);
      var acc = findAccount(db, cleanStr(p.id, 20));
      if (!acc) fail('계정을 찾을 수 없습니다.', 'NOT_FOUND');
      var active = !!p.active;
      if (acc.id === me.id && !active) fail('본인 계정은 사용 중지할 수 없습니다.', 'VALID');
      var activeAdmins = db.accounts.filter(function (a) { return a.role === '관리자' && a.active; });
      if (acc.role === '관리자' && acc.active && !active && activeAdmins.length <= 1) fail('마지막 관리자 계정은 사용 중지할 수 없습니다.', 'VALID');
      acc.active = active;
      persist(db);
      return { account: pubAccount(acc) };
    },

    changePassword: function (db, p) {
      var acc = authorize(db, p.token);
      if (acc.hash !== hashPw(acc.salt, String(p.currentPassword || ''))) fail('현재 비밀번호가 맞지 않습니다.', 'VALID');
      var pw = String(p.newPassword || '');
      if (pw.length < 6) fail('새 비밀번호는 6자 이상으로 정해 주세요.', 'VALID');
      acc.salt = 'ds' + Math.random().toString(36).slice(2) + Date.now().toString(36);
      acc.hash = hashPw(acc.salt, pw);
      persist(db);
      return {};
    },

    archiveEvent: function (db, p) {
      requireAdmin(db, p.token);
      var ev = db.events.filter(function (e) { return e.id === p.eventId; })[0];
      if (!ev) fail('행사를 찾을 수 없습니다.', 'NOT_FOUND');
      var apps = db.applications.filter(function (a) { return a.eventId === ev.id; });
      var dets = db.details.filter(function (d) { return d.eventId === ev.id; });
      var waits = db.waitlist.filter(function (w) { return w.eventId === ev.id; });
      if (!apps.length && !dets.length && !waits.length) fail('보관할 자료가 없습니다.', 'VALID');
      var at = nowStamp();
      var year = at.slice(0, 4);
      db.archives = db.archives || [];
      db.archives.push({
        year: year, sheetName: '보관_' + year, at: at, eventId: ev.id, eventTitle: ev.title,
        applications: clone(apps), details: clone(dets), waitlist: clone(waits)
      });
      db.applications = db.applications.filter(function (a) { return a.eventId !== ev.id; });
      db.details = db.details.filter(function (d) { return d.eventId !== ev.id; });
      db.waitlist = db.waitlist.filter(function (w) { return w.eventId !== ev.id; });
      ev.status = 'archived';
      ev.updatedAt = at;
      persist(db);
      return { sheetName: '보관_' + year, year: year, applications: apps.length, details: dets.length, waitlist: waits.length };
    },

    purgeRrn: function (db, p) {
      requireAdmin(db, p.token);
      var ev = db.events.filter(function (e) { return e.id === p.eventId; })[0];
      if (!ev) fail('행사를 찾을 수 없습니다.', 'NOT_FOUND');
      var cleared = 0;
      db.details.forEach(function (d) {
        if (d.eventId === ev.id && d.rrn) { d.rrn = ''; cleared += 1; }
      });
      if (!cleared) fail('파기할 주민등록번호가 없습니다.', 'VALID');
      var at = nowStamp();
      ev.rrnPurgedAt = at;
      ev.updatedAt = at;
      persist(db);
      return { cleared: cleared, purgedAt: at };
    }
  };

  function api(action, payload) {
    try {
      var fn = handlers[action];
      if (!fn) return { ok: false, code: 'ACTION', message: '알 수 없는 요청입니다. (' + action + ')' };
      var db = load();
      var res = fn(db, payload || {});
      var out = { ok: true };
      if (res && typeof res === 'object') Object.keys(res).forEach(function (k) { out[k] = res[k]; });
      return out;
    } catch (e) {
      return { ok: false, code: (e && e.code) || 'ERR', message: (e && e.message) || '처리하지 못했습니다.' };
    }
  }

  function exampleLookup() {
    try {
      var db = load();
      var a = db.applications[0];
      if (!a) return null;
      var d = onlyDigits(a.phone);
      return { name: a.applicantName, phone8: d.length === 11 ? (d.slice(3, 7) + '-' + d.slice(7, 11)) : '' };
    } catch (e) { return null; }
  }

  function reset() {
    try { localStorage.removeItem(STORE_KEY); } catch (e) { /* 무시 */ }
    memoryFallback = null;
    return true;
  }

  window.TEH_DEMO = { api: api, reset: reset, exampleLookup: exampleLookup, STORE_KEY: STORE_KEY };
})();
