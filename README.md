# English Trainer

NZ 생활 구어체 스피킹·영작 훈련 대시보드. 코드(예: `kiwi-2468`)를 입력하면 어느 기기에서든 그 코드의 학습 이력이 이어집니다.

## 기능
- **장면 게임(홈)**: 동네 지도에서 장소를 골라 상황 속 인물과 대화. ★ 골라 말하기 → ★★ 조각 맞추기 → ★★★ 소리 내기 3단계, 듣고 뜻 맞히기, 돌발 상황 26가지, 다시 한번(놓친 대사만), 콤보·친밀도·레벨·오늘의 퀘스트·스티커북. 배경·인물 표정·소품·날씨는 모두 앱 안에서 그린 SVG라 AI나 인터넷 이미지 없이 동작
- **오늘의 스피킹**: 12문장 대화(A·B 각 6문장), 핵심 표현 형광펜, 미국·영국 발음 듣기, 따라 말하기(음성 인식 점수), 가리고 말하기, 역할 연습, 문장·시나리오 저장
- **내 시나리오**: 상황을 직접 입력하면 AI가 12문장 대화를 만들어 보관. 어울리는 장소가 자동으로 붙어 장면 게임으로도 플레이
- **영작 10문장**: 대화 흐름이 이어지는 영작, AI 코치 교정. 틀린 문장은 복습함에 자동 저장
- **기본동사(12개)·5형식**: 예문, 문장 성분 표시, 영작 퀴즈, AI 새 문장
- **복습**: 틀린 문장을 1·3·7·14·30·60일 간격으로 반복 복습
- **도구**: 단어 검색(뜻·IPA·미국/영국 원어민 음성·예문·말하기 연습), 한국어 → 원어민 말투 변환

## 구조
- `public/`: 화면(정적 파일). 필수 콘텐츠는 `public/data/*.js`
  - `assets/app.js` 학습 화면·기록, `assets/game.js` 장면 게임·지도·퀘스트, `assets/scene.js` 그림(장소 20·인물·소품), `assets/game.css` 게임 화면, `data/scenes.js` 상황별 장소·소품·오답과 돌발 상황
  - 게임 파일이 없거나 오류가 나도 학습 화면은 그대로 동작(`app.js`의 `game()`이 감쌈)
  - 게임 기록은 학습 이력 안의 `game`에 저장: `stars` 별, `stk` 스티커 날짜, `ev` 겪은 돌발 상황, `f` 친밀도, `d` 하루 기록, `q` 받은 퀘스트, `xp` 추가 경험치, `c` 누적, `lv` 본 레벨. 두 기기에서 겹치면 큰 값·합집합으로 합침(`mergeGame`)
- `worker/index.js`: Cloudflare Worker API
  - `/api/state`: 코드별 학습 이력을 KV(`STORE`)에 저장. 키는 코드의 SHA-256 해시라 코드 원문은 저장하지 않음
  - `/api/ai`: Gemini 호출. 코드당 하루 80회, 앱 전체 하루 400회 제한
  - `/api/dict`: 무료 사전(dictionaryapi.dev) 원어민 발음 음성

## 처음 설정 (Cloudflare, 1회)
1. Cloudflare 대시보드 → Workers & Pages → Create → GitHub 저장소 `English_Trainer` 연결(Workers Builds)
2. KV: `wrangler.jsonc`의 `kv_namespaces`에 id가 없으면 첫 배포 때 자동으로 생성됩니다. 실패하면 Storage & Databases → KV에서 `english-trainer`를 만들고 그 ID를 `"id"`로 넣어 주세요.
3. Worker → Settings → Variables and Secrets에 **Secret** `GEMINI_API_KEY`(이 앱 전용 Gemini 키)를 추가합니다. 선택 사항으로 `CODE_SALT`(아무 긴 문자열)를 넣을 수 있는데, 나중에 바꾸면 기존 이력과 연결이 끊어지므로 처음에만 정하세요.
4. `main`에 push하면 자동 배포됩니다.

## 로컬 실행
`npx --yes wrangler@4 dev --port 8790` → http://127.0.0.1:8790 (로컬 KV 사용, AI는 `.dev.vars`에 `GEMINI_API_KEY=...`를 넣을 때만 동작. `.dev.vars`는 커밋 금지)

## 장면·소품·돌발 상황 추가
- 새 상황: `data/`의 시나리오에 대화를 넣고 `data/scenes.js`의 `SCENES[id]`에 장소(`place`), 지도 위치(`spot`), 스티커(`st`), 대사별 소품·표정(`b`), 헷갈리는 오답(`alt`)을 추가. `b`와 `alt`의 숫자는 대사 순서(0부터)
- 새 돌발 상황: `SCENE_EVENTS`에 추가(보기 3개 중 첫 번째가 정답)
- 새 소품·장소: `assets/scene.js`의 `PROPS`, `PLACES`에 추가
- 고친 뒤 `node scripts/check-scenes.mjs`로 대사 번호·소품·장소가 맞는지 확인

## 주의
- 코드가 짧으면 남이 짐작할 수 있습니다. 4자리보다 긴 코드를 권장합니다.
- AI가 없거나 바쁠 때도 필수 콘텐츠·듣기·저장·복습은 동작합니다. 영작은 단어 일치율로 판단하고 직접 '맞은 걸로'를 고를 수 있습니다.
