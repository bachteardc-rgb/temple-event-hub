# 사찰 행사 신청·관리 (범용판) — temple-event-hub

사찰의 각종 행사(여름·겨울 불교학교, 템플스테이, 백중·연등 기도 접수, 성지순례 버스)를
**한곳에서 안내·신청·관리**하는 웹앱입니다.
화면은 **GitHub 저장소 + Vercel 정적 배포**, 자료 저장과 권한 관리는 **Supabase(서울 리전 PostgreSQL · 무료 플랜)**가 맡습니다.
예전 Google Sheets + Apps Script 백엔드(`gas/`)는 백업용으로 그대로 남겨 두었습니다.

- 신청 페이지(공개)와 관리 페이지(직원·관리자)의 **주소를 완전히 분리**했습니다. (`/` ↔ `/admin`)
- `config.js`의 `window.TEH_SUPABASE_URL` · `window.TEH_SUPABASE_ANON_KEY`가 채워져 있으면 **Supabase 연동**으로 동작합니다.
  (둘 다 비어 있고 `window.TEH_GAS_URL`이 있으면 Apps Script, 모두 비어 있으면 **체험 모드**)
- 체험 모드에서는 내장 예시 행사 4종·신청 20건으로 신청서 4종, 내 신청 조회, 관리자 기능 전체를 브라우저에서 그대로 체험할 수 있습니다.

## 디자인 — 「화엄세계」 계승

- 배경 단색 2단계(`#FCF5F6`, `#FAF0F2`), 카드 `#FFFCFD`, 먹색·딥로즈(`#1F1A1B` · `#8F4A54` · `#6E3540`)
- 얇은 선(`rgba(31,26,27,.12)`), 넉넉한 여백, 작은 영문 eyebrow 라벨, 제목 강조 `<em>` 세리프체
- **배경 그라데이션 없음 · 이모지 0개**
- 상태 색상은 한눈에 구분되도록 명확하게 유지
  - `미확인` / `미출석`: 연한 로즈(`#FCE8EB` · `#7A2430` · `#C98A95`)
  - `입금확인` / `출석(수령)`: 연한 초록(`#E4F4EA` · `#1F5E38` · `#79B691`)
  - `취소·환불`: 차분한 회색(`#F2EFEF` · `#5A5153` · `#C9C0C2`)

## 구조

| 부분 | 파일 | 하는 일 |
| --- | --- | --- |
| 신청 페이지 `/` | `index.html` · `apply.js` | 보호자·신도 전용. 행사 목록 / `/?event=행사ID` 상세·신청서 4종 / 공지사항 배너 / 포스터 확대 / 대기자 등록 / 내 신청 조회. **관리자 로그인 버튼·문구 없음** |
| 관리 페이지 `/admin` | `admin.html` · `admin.js` | 관리자·직원 로그인, 행사 선택 드롭다운, 통계, 전체 명단, 입금내역서, 대기자 명단, 보고서(PDF·HTML·CSV·인쇄·구글 시트 열기), 행사 관리(관리자), 개인정보·보관(관리자), 계정 관리(관리자), 설정(관리자) |
| 공통 | `common.css` · `common.js` · `config.js` | 화엄세계 스타일, 공통 도우미, 서버 호출 어댑터(Supabase → Apps Script → 체험 자동 선택) |
| 체험 모드 | `demo-store.js` | 연동 주소가 비어 있을 때 쓰는 내장 예시 자료·모의 서버(브라우저 저장소 사용) |
| 서버(현재) | `supabase/schema.sql` | Supabase PostgreSQL 스키마 + `public.teh_api(text, jsonb)` RPC(24개 액션) + 초기 시드. RLS 잠금, 계정별 소금값 SHA-256, 직원 응답 주민등록번호 제외 |
| 서버(백업) | `gas/Code.gs` | 예전 Apps Script 웹 앱. 손대지 않고 백업용으로 보관 |
| 배포 설정 | `vercel.json` | `cleanUrls: true`, `trailingSlash: false` → `/admin`이 `admin.html`로 연결 |
| 안내 | `gas/배포_안내.md` | Apps Script 배포·연동 순서와 운영 점검표 |

## 화면 구성

### 1) 신청 페이지 `/`

- **행사 목록 모드**: 접수중·예정·마감 행사 카드(포스터 썸네일, 상태·유형 태그, 일정, 장소, 남은 자리, 참가비, 신청하기) + 상태 필터(전체/접수중/예정/마감)
- **행사 상세·신청 모드** `/?event=<행사ID>`
  - 공지사항 배너, 큰 포스터(누르면 원본 확대), 일시·장소·정원 진행률·참가비·입금 계좌·준비물·문의처·상세 안내
  - 유형별 맞춤 신청서 **4종**
    1. `family_kids` 가족·아동형 — 보호자 + 자녀 최대 6명, 생년월일, 보험용 주민등록번호(자동 하이픈), 법정대리인 동의 두 가지
    2. `individual` 개인·성인형 — 본인 정보, 성별, 법명, 숙박 선택(1박 2일/당일), 희망·요청 사항
    3. `prayer` 기도·접수형 — 동참/영가/가족 명단 다중 입력(최대 20명), 축원 문구, 차등 참가비 자동 계산
    4. `bus` 이동·좌석형 — 탑승 장소 선택, 동행 인원, 버스 인원 자동 계산
  - 참가비 유형: 무료 / 정액 / 차등(구분별 금액) / 자율보시금(금액 입력)
  - 정원 마감 시 자동 차단 + **대기자 등록** 전환(남은 자리보다 인원이 많을 때도 전환)
  - **내 신청 조회**: 이름 + 휴대폰 번호가 모두 맞아야 조회. 접수번호·입금 확인·출석(수령)·대기 상태 표시

### 2) 관리 페이지 `/admin`

- 초기 계정(체험·설치 시): `admin` / `temple1234`, `직원1`~`직원10` / `temple1234`
- **상단 공통**: 행사 선택 드롭다운, 새로고침, 비밀번호 변경, 로그아웃
- **통계**: 신청 건수/인원, 정원 진행 막대, **입금 확인액(초록 카드 → 확인 명단 이동)**, **미확인액(로즈 카드 → 미확인 명단 이동)**, 출석/미출석, 대기자, 최근 신청
- **전체 명단**: 칼럼 제목 클릭 정렬(▲/▼), 실시간 검색(이름·연락처·법명·탑승지·아동 이름·접수번호), 입금/출석 필터, `미확인`↔`입금확인` 색상 토글, `미출석`↔`출석(수령)` 색상 토글, `취소·환불`·`취소 해제`, 관리자 전용 주민등록번호 가리기/보기
- **입금내역서**: 날짜별 합계표 + 건별 확인표, 실시간 검색(보호자·신청자·아동·입금자명), 색상 토글 버튼
- **대기자 명단**: 대기 순번, `대기`↔`연락완료` 전환
- **보고서**: `미리보기 · PDF`, `HTML 저장`, `구글시트·엑셀(CSV) 저장`, `바로 인쇄`, `구글 시트 열기`, 주민등록번호 포함 여부(관리자만)
- **행사 관리** (관리자): 새 행사 만들기/수정, 상태 전환(접수중/마감/예정/종료·보관), 행사별 신청 링크 복사, 포스터 이미지 **파일 업로드(드라이브 자동 저장) 또는 URL 입력**
- **개인정보·보관** (관리자): `종료 행사 보관 이동`(`보관_YYYY` 시트로 이동), `보험용 주민등록번호 일괄 파기`(2중 확인 모달), 보관 현황
- **계정 관리** (관리자): 계정 추가, 이름·역할 수정, 비밀번호 초기화, 사용 중지/사용
- **설정** (관리자): 사찰명, 기본 문의처, 행사 목록 소개문, 연결 상태, (체험 모드) 자료 되돌리기

### 권한 분리

| 역할 | 볼 수 있는 것 |
| --- | --- |
| 보호자·신도(로그인 없음) | 행사 목록·상세, 신청서 제출, 대기자 등록, 내 신청 조회 |
| 직원 (`직원1`~`직원10`) | 통계·전체 명단·입금내역서·대기자·보고서. **주민등록번호는 서버 응답에서 필드 자체가 빠집니다.** 행사 관리·개인정보·계정·설정 탭 없음 |
| 관리자 (`admin`) | 직원 기능 전체 + 행사 관리, 개인정보·보관(주민번호 보기·파기·보관 이동), 계정 관리, 설정 |

## Supabase 연동 (현재 운영 구조)

- 프로젝트: `temple-event-hub` · 리전 **Northeast Asia (Seoul) `ap-northeast-2`** · Free Plan($0)
- 프로젝트 주소: `https://pjdkywfchwyxtsdepglb.supabase.co`
- `config.js`에는 공개해도 되는 **publishable(anon) 키**만 들어 있습니다. DB 비밀번호·secret(service_role) 키는 저장소·화면 어디에도 적지 않습니다.
- 모든 표(`teh_events`, `teh_apps`, `teh_details`, `teh_waitlist`, `teh_accounts`, `teh_settings`, `teh_sessions`, `teh_archives`)는 **RLS 켜짐 + 외부 정책 없음 + anon/authenticated 권한 회수** 상태라 REST로 직접 읽고 쓸 수 없습니다.
- 외부에 열린 것은 **`public.teh_api(p_action, p_payload)` 단일 RPC(SECURITY DEFINER)** 하나뿐이며, 24개 액션 화이트리스트 밖이면 `{ ok:false, code:'ACTION', ... }`로 답합니다.
- 비밀번호는 계정별 소금값 + SHA-256(`sha256(salt + ':' + password)`) 해시로 저장합니다.
- 주민등록번호(`rrn`)는 **직원 권한 응답에서 필드 자체가 빠지고**(`delete o.rrn`과 같은 결과), 관리자만 `getEventData` 등에서 볼 수 있습니다. 파기(`purgeRrn`)·보관(`archiveEvent`)은 관리자 전용입니다.
- 포스터는 압축된 Data URL 이미지로 행사 자료(`poster`)에 저장합니다. (외부 업로드 통로 없음)
- `login`을 `includeAll: true`로 부르면 `token` · `user` · `adminData` · `eventData`를 **RPC 1회 응답**으로 한 번에 받습니다.
- 초기 시드: 행사 4종(`summer2027`·`temple2027`·`prayer2027`·`bus2027`), 신청 20건, 세부명단 31행, 대기자 1건, 계정 11개(`admin`, `직원1`~`직원10` / 초기 비밀번호 `temple1234`), 설정 3건.

### 스키마 적용 순서

1. Supabase 대시보드 → **SQL Editor**에 [`supabase/schema.sql`](supabase/schema.sql) 전체를 붙여 넣고 **Run** 합니다.
2. 끝나면 `teh_events` 4 · `teh_apps` 20 · `teh_accounts` 11건이 만들어집니다. (다시 실행하면 초기 예시 상태로 되돌아갑니다)
3. `config.js`의 `window.TEH_SUPABASE_URL` · `window.TEH_SUPABASE_ANON_KEY`를 채우고 GitHub → Vercel로 올리면 끝입니다.
4. `admin`으로 로그인해 초기 비밀번호를 바꾸고, `행사 관리`·`설정` 탭에서 실제 사찰 정보로 고칩니다.

### 서버 통신 규격 (Supabase)

    POST {TEH_SUPABASE_URL}/rest/v1/rpc/teh_api
    apikey: {TEH_SUPABASE_ANON_KEY}
    { "p_action": "bootstrap", "p_payload": {} }

응답은 `{ "ok": true, ...필드 }` 또는 `{ "ok": false, "code": "...", "message": "..." }` 평면 JSON입니다.
(Apps Script 때의 `{ ok, data:{...} }` 감싸기는 `common.js`가 똑같이 풀어 줍니다.)

## 구글 시트 연동 순서(요약 · 백업용)

자세한 내용은 [`gas/배포_안내.md`](gas/배포_안내.md)를 보세요.

1. 구글 스프레드시트를 만들고 `확장 프로그램 > Apps Script`에 `gas/Code.gs`를 붙여넣습니다.
2. 편집기에서 `setupAll()`을 한 번 실행합니다. 시트 6종(`행사목록`, `신청접수`, `세부명단`, `대기자명단`, `계정관리`, `설정`)과 예시 행사 4종·신청 20건·계정 11개가 만들어집니다.
3. `배포 > 새 배포 > 웹 앱` — 실행 계정 `나`, 액세스 권한 `모든 사용자`로 배포하고 `/exec` 주소를 복사합니다.
4. `config.js`의 `window.TEH_GAS_URL`에 그 주소를 붙여넣고 저장합니다. (저장소를 GitHub → Vercel로 올리면 끝)
5. `admin`으로 로그인해 초기 비밀번호를 바꾸고, `행사 관리`·`설정` 탭에서 실제 사찰 정보로 고칩니다.

> `gas/Code.gs`의 `SpreadsheetApp.getActiveSpreadsheet()`는 `getSS_()` 함수 안 **한 곳에만** 있습니다.
> 독립 스크립트 프로젝트로 옮길 때는 그 한 줄을 `SpreadsheetApp.openById('시트ID')`로 바꾸면 됩니다.

## 서버 통신 규격 (Apps Script 백업)

화면은 `/exec` 주소로 아래 모양의 JSON을 `text/plain;charset=utf-8` POST로 보냅니다.

    { "action": "api", "args": ["bootstrap", {}] }

서버는 `{ "ok": true, "data": { ... } }` 또는 `{ "ok": false, "code": "...", "message": "..." }`로 답합니다.
`doPost`는 `api` 하나만 열어 두고, `apiInternal_`의 화이트리스트(`bootstrap`, `getEvent`, `submitApplication`, `submitWaitlist`, `lookupApplications`, `login`, `logout`, `getAdminData`, `getEventData`, `setPaymentStatus`, `togglePayment`, `toggleAttend`, `setWaitStatus`, `saveEvent`, `saveSettings`, `uploadPoster`, `listAccounts`, `createAccount`, `updateAccount`, `resetPassword`, `toggleAccount`, `changePassword`, `archiveEvent`, `purgeRrn`)만 실행합니다.
`setupAll`, `clearApplications`는 편집기에서만 실행하는 함수라 `doPost`로 부를 수 없습니다.

## 파일 목록

| 파일 | 설명 |
| --- | --- |
| `index.html` | 신청 페이지 (`/`) |
| `apply.js` | 목록·상세·신청서 4종·대기자·내 신청 조회 |
| `admin.html` | 관리 페이지 (`/admin`) |
| `admin.js` | 로그인·탭 9개·보고서 다운로드/인쇄·포스터 업로드 |
| `common.css` | 화엄세계 스타일 (이모지·그라데이션 없음) |
| `common.js` | 공통 도우미·모달·서버 어댑터 |
| `demo-store.js` | 체험 모드(미연동) 내장 자료와 모의 서버 |
| `config.js` | `window.TEH_SUPABASE_URL` · `window.TEH_SUPABASE_ANON_KEY` 연동 설정 |
| `supabase/schema.sql` | Supabase 스키마·`teh_api` RPC·초기 시드 |
| `vercel.json` | `cleanUrls: true` |
| `gas/Code.gs` | Apps Script 서버 코드 (백업용 · 수정하지 않음) |
| `gas/appsscript.json` | Apps Script 매니페스트 |
| `gas/배포_안내.md` | 배포·운영 안내 |

## 체험 모드에서 해 보기

- `config.js`가 비어 있으면 신청 페이지와 관리 페이지 모두 **체험 모드**로 동작합니다(자료는 이 브라우저의 저장소에만 저장).
- 예시 신청자: `김보리` / 휴대폰 뒤 8자리 `0000-0001` (내 신청 조회의 "예시 신청자로 채우기" 버튼으로도 채울 수 있습니다.)
- 관리자: `admin` / `temple1234`, 직원: `직원1`~`직원10` / `temple1234`
- `설정` 탭의 "체험 자료 처음 상태로 되돌리기"로 언제든 예시 상태로 돌아갈 수 있습니다.
- 체험 모드의 주민등록번호·전화번호·계좌번호는 모두 실제 사람·계좌와 무관한 자리표시자입니다.
