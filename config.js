// 사찰 행사 신청·관리 (범용판) — 구글 시트(Apps Script) 연동 주소 설정
//
// 비워 두면 '체험 모드'로 동작합니다.
//   - 내장된 예시 행사 4종과 신청 자료 20건이 브라우저에 저장되며
//     신청·내 신청 조회·관리자 기능을 실제처럼 모두 체험할 수 있습니다.
//
// 실제로 운영할 때는 아래 순서로 주소를 넣습니다.
//   1. Apps Script 프로젝트를 웹 앱으로 배포합니다. (실행 계정: 나, 액세스 권한: 모든 사용자)
//   2. 배포 후 나온 웹 앱 주소(https://script.google.com/macros/s/...../exec)를
//      아래 따옴표 안에 붙여 넣고 저장합니다.
//   3. 주소를 넣으면 신청·입금 확인·통계·계정 관리가 구글 시트와 바로 연동됩니다.

window.TEH_GAS_URL = 'https://script.google.com/macros/s/AKfycbx-vTtpPZN6kl8xYXIoV6SttkoKCH-ELFCvUTi4iNEahydMqOuWhgGR9FnOYV0COvgJ/exec';
