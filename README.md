# 책가방 (Starbook)

**Version 34.0.0** · AI 기반 독서 및 등장인물 토의 서비스

책가방은 책을 읽으며 등장인물과 대화하고 자신의 생각을 정리하는 웹·Android 독서 서비스입니다. 6권 27장의 콘텐츠를 제공하며 책장, 독서 위치, 책갈피, 형광펜·메모, 단어 주석, 장별 질문과 토의 기능을 지원합니다.

## 기술 스택

| 영역 | 기술 |
| --- | --- |
| 프런트엔드 | HTML, CSS, JavaScript |
| 백엔드 | Python, FastAPI, Uvicorn |
| AI 및 검색 | LangGraph, Gemini / OpenAI, SQLite 기반 BM25 검색 |
| 데이터 | JSON 도서 콘텐츠, SQLite 계정·독서 기록 |
| 모바일 | Capacitor 7, Android (Java / Gradle) |
| 배포 | Docker, Railway |

## 프로젝트 구조

```text
starbook/
├── android/            # Android 네이티브 프로젝트와 Gradle Wrapper
├── data/               # 도서 JSON 및 원문 자료
├── downloads/          # 선택적 APK 제공용 (APK 바이너리는 제외)
├── examples/           # 도서 데이터 예시
├── scripts/            # 도서 데이터 생성 및 AI 설정 검사
├── server/             # FastAPI 서버, 계정, 토의, 검색, 진도 저장
├── tests/              # Python / JavaScript 테스트
├── web/                # 웹 화면 및 폰트·삽화 등 정적 자산
├── .env.example        # 데모 서버 설정 예시
├── .env.gemini.example # Gemini 연동 설정 예시
├── Dockerfile
├── package.json
└── requirements-lock.txt
```

## 로컬 실행

Python 3.11 이상(3.12 권장)이 필요합니다. Android 작업 및 JavaScript 테스트에는 Node.js도 필요합니다.

### Windows (PowerShell)

프로젝트 루트에서 실행합니다.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-lock.txt
Copy-Item .env.example .env  # .env가 이미 있으면 생략
.\.venv\Scripts\python.exe -m uvicorn server.app:app --host 127.0.0.1 --port 8000
```

### macOS / Linux

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements-lock.txt
cp -n .env.example .env
python -m uvicorn server.app:app --host 127.0.0.1 --port 8000
```

- 웹: <http://localhost:8000>
- 서버 상태: <http://localhost:8000/api/health>
- API 문서: <http://localhost:8000/docs>

기본 예제 설정은 `AI_MODE=demo`이므로 유료 AI 호출 없이 계정을 생성하고 읽기 및 대화 흐름을 확인할 수 있습니다. Windows에서 `start-server.bat` 또는 로컬 테스트용 `start-test.bat`도 사용할 수 있습니다. `start-demo.bat`는 프런트엔드만 실행합니다.

### 실제 Gemini 연동

`.env.gemini.example`을 `.env`로 복사한 후 자신의 API 키와 접근 가능한 모델 ID를 설정합니다.

```dotenv
AI_MODE=live
AI_PROVIDER=gemini
GEMINI_API_KEY=
GEMINI_MODEL=gemini-3.5-flash-lite
ENABLE_TEST_ACCOUNTS=0
```

실제 키는 서버의 `.env`에만 입력하세요. 모델 ID가 계정에서 사용 가능한지 확인해야 합니다. Windows의 `start-gemini.bat`는 로컬 테스트 계정을 활성화하므로 운영 서버에서는 직접 Uvicorn 또는 Docker로 실행합니다.

## Android 빌드

Android Studio, SDK 및 JDK 21 환경에서 프로젝트 루트 기준:

```bash
npm ci
npm run android:sync
npm run android:open
```

Android Studio에서 Gradle 동기화와 빌드를 진행합니다. Android 프로젝트가 이미 포함되어 있으므로 `npm run android:add`를 다시 실행하지 않습니다. `android:sync`는 복제된 웹 자산, Capacitor 설정 및 Cordova 호환 플러그인 파일을 생성합니다.

Android 앱은 Python 서버를 내장하지 않습니다. 자신의 HTTPS 백엔드 URL이 필요하다면 `web/config.js`에서 변경 후 다시 동기화하세요. 기존 기본 서버 주소는 원본 그대로입니다.

## 테스트

```bash
npm run check
npm test
python -m pytest
```

Python 테스트는 가상환경에 의존성을 설치한 후 실행합니다. Node 테스트는 Node.js 환경에서 실행합니다.

## 배포 및 데이터 보호

`Dockerfile`과 `railway.json`을 포함합니다. 운영 환경에서는 HTTPS, 안전한 쿠키(`COOKIE_SECURE=1`), `ENABLE_TEST_ACCOUNTS=0`, `PUBLIC_DEPLOYMENT=1`, 적절한 `ALLOWED_ORIGINS` 및 AI 호출 한도를 설정하고 `/data` 영구 볼륨을 연결하세요. 기존 테스트 계정이 있는 운영 DB는 별도로 점검해야 합니다. 실제 서버 비밀값은 호스팅 서비스 환경변수에 저장합니다.

기본 설정은 대화 기록을 수집하므로 공개 서비스라면 개인정보 처리 방식, 동의, 기록 보관 및 삭제 정책을 별도로 검토하세요. 기록 수집이 필요 없다면 `CONVERSATION_LOG_ENABLED=0`을 설정할 수 있습니다.

## 문서

- [누적 수정사항](수정사항.txt)

## 공개 및 라이선스

프로젝트의 별도 라이선스는 아직 지정되지 않았습니다. 도서 원문, 번역·각색 내용, 삽화, 폰트 등 제3자 콘텐츠의 공개 재배포 권한을 확인하기 전에는 비공개 저장소 사용을 권장합니다. 폰트에 포함된 기존 라이선스 문서는 그대로 보존합니다. 소스에 포함된 테스트용 계정·비밀번호는 운영용 비밀값이 아니며 로컬 시험 전용입니다.

### 주석 글꼴 출처 및 유지보수 정보

Original: NanumSquareRoundR.ttf, NAVER Corporation, designed by Sandoll Communications Inc.
Official download: https://hangeul.naver.com/hangeul_static/webfont/zips/nanum-all_new.zip
Official font page: https://hangeul.naver.com/font
License: https://help.naver.com/service/30016/contents/18088?osType=PC&lang=ko
SIL Open Font License1.1; full license and copyright are in OFL.txt.

This app uses a subset of all short-caption characters from web/glossary.js. Its font-family and PostScript names are changed to Starbook Round Gloss / StarbookRoundGloss, respecting the reserved name. Font is bundled locally and works offline. This replaces the draft handwritten font at the user's request.

To regenerate: obtain the official NanumSquareRoundR.ttf; install fonttools; subset to the union of entry.short in web/glossary.js (including spaces); preserve copyright/name/license tables; rename name IDs1,3,4,6,16,18 to the above names; save WOFF to this folder. Retain OFL.txt and this source notice. Check every caption after changes. No account or runtime data is used.

V30 (2026-11-23): regenerated the subset to include all short captions for the four supplied books, including47 new dog-poop entries. The original font source, family rename and OFL remain unchanged.

V32 (2026-12-01): regenerated the WOFF subset for six books (328 characters used in short captions).
