# English_Trainer 작업 규칙

## 브랜치
- 모든 작업은 `main`에서 직접 하고 커밋도 `main`에 합니다.
- `main`에 push하면 Cloudflare에 자동 배포됨. 사용자가 "물어보지 말고 수정한 건 푸시해"라고 해서(2026-11-19) 이 저장소는 수정·커밋 후 확인 없이 바로 push합니다.

## 로컬 실행
- `npx --yes wrangler@4 dev --port 8790` → http://127.0.0.1:8790

## 데이터
- 학습 이력은 KV `STORE`에 `u:<코드 해시>` 키로 저장. 코드 원문·개인 정보는 저장소에 커밋하지 않음.
- Gemini 키는 Cloudflare Secret `GEMINI_API_KEY`에만 둠.
- 필수 콘텐츠(`public/data/*.js`)를 고칠 때 `key`는 `en` 문장 안에 그대로 들어 있어야 형광펜이 표시됨.
- 필수 시나리오의 대사 순서를 바꾸거나 새로 넣으면 `public/data/scenes.js`의 같은 번호(`b`, `alt`)도 고치고 `node scripts/check-scenes.mjs`로 확인.

## 원어민 학교
- `public/data/school.js`를 고치면 `node scripts/check-school.mjs`로 확인. 표현의 순서가 id라서 기존 줄의 자리를 바꾸거나 중간에 끼워 넣지 않음.
- 빈도 점(●●●)은 실제로 센 값이라 짐작으로 고치지 않음. 새 표현을 넣으려면 같은 방식으로 세어 보고, 못 셌으면 넣지 않음.
- `app.js`에서 표현 객체의 `x.g`는 '문법 문장', `x.sch`는 '학교 표현' 표시. 학교 표현의 학년은 `x.gd`.
- `school.js`가 없거나 망가져도 예전 '오늘 수업' 카드로 돌아가야 하므로 `app.js`에서는 `school()`로만 부름.
- 표현 그림은 `public/data/schoolpics.js`. 칸 순서가 `school.js`의 표현 순서와 같아야 하므로 표현을 바꾸면 같은 자리의 그림도 고치고 `check-school.mjs`로 확인. 그림 파일이 하나라도 없으면 그림 없는 학교 화면으로 열려야 함(`school.js`의 `PIC`).
- 수업·시험 화면은 폰 한 화면에 맞춘 것이라, 문제 카드에 글을 더 넣으면 360×640에서 '다음' 버튼이 가려지지 않는지 확인.
- "원어민과 같은 수준"이라고 쓰지 않음. 졸업의 뜻은 화면의 설명('어떻게 나눴나요')과 같게 유지.

## 장면 게임
- 그림은 전부 직접 그린 SVG(`public/assets/scene.js`, 학교는 `campus.js`·`campusprops.js`). 외부 이미지·캐릭터를 가져오지 않음.
- AI·음성·마이크가 없어도 끝까지 플레이할 수 있어야 함(`game.js`). 게임이 망가져도 학습 화면은 떠야 하므로 `app.js`에서는 `game()`으로만 부름.
- `public/`에 파일을 추가하면 `public/sw.js`의 `CORE`에 넣고 캐시 이름(`et-v…`)을 올림.

## 문장 속 단어·복습 담기
- 영어 문장은 `tappable(en, key, ko)`로 그려야 단어를 눌러 담을 수 있음. 답하기 전 문장은 가릴 자리를 `data-mask`("시작,길이")로, 문장 뜻을 숨길 때는 `data-ask`로 표시(정답이 새지 않게).
- 앱에 들어 있는 문장의 뜻만 KV에 공용으로 저장(`gl2:`, Gemini가 답한 것만. 작은 모델은 엉뚱한 뜻을 줘서 쓰지 않음). 사용자가 말하거나 쓴 문장은 저장하지 않음.
