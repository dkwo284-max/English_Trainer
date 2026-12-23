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

## 장면 게임
- 그림은 전부 직접 그린 SVG(`public/assets/scene.js`). 외부 이미지·캐릭터를 가져오지 않음.
- AI·음성·마이크가 없어도 끝까지 플레이할 수 있어야 함(`game.js`). 게임이 망가져도 학습 화면은 떠야 하므로 `app.js`에서는 `game()`으로만 부름.
- `public/`에 파일을 추가하면 `public/sw.js`의 `CORE`에 넣고 캐시 이름(`et-v…`)을 올림.
