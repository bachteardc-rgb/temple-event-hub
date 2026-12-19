// 사찰 행사 신청·관리 (범용판) — Supabase 연동 설정
//
// window.TEH_SUPABASE_URL 과 window.TEH_SUPABASE_ANON_KEY 가 채워져 있으면
// 모든 요청이 Supabase RPC(public.teh_api) 한 곳으로 나갑니다. (서울 리전 · 무료 플랜)
//   - ANON KEY(publishable key)는 브라우저에 공개해도 되는 공개 키입니다.
//     모든 표는 RLS로 잠겨 있고 teh_api RPC를 통해서만 동작합니다.
//   - DB 비밀번호·service_role 키 같은 비밀 값은 절대 여기에 적지 마세요.
//
// 비워 두고 TEH_GAS_URL도 비어 있으면 '체험 모드'로 동작합니다.
//   - 내장된 예시 행사 4종과 신청 자료 20건이 브라우저에 저장되며
//     신청·내 신청 조회·관리자 기능을 실제처럼 모두 체험할 수 있습니다.

window.TEH_SUPABASE_URL = 'https://pjdkywfchwyxtsdepglb.supabase.co';
window.TEH_SUPABASE_ANON_KEY = 'sb_publishable_6TDIhK6-3NI0ITlTb5aJUg_Fo3TxFgA';

// (예전) Google Sheets(Apps Script) 연동 주소 — Supabase 설정이 비어 있을 때만 사용합니다.
// window.TEH_GAS_URL = 'https://script.google.com/macros/s/AKfycbx-vTtpPZN6kl8xYXIoV6SttkoKCH-ELFCvUTi4iNEahydMqOuWhgGR9FnOYV0COvgJ/exec';
window.TEH_GAS_URL = '';
