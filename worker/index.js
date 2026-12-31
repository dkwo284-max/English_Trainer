// English Trainer — Cloudflare Worker
//  - 정적 파일(public/*)은 assets 가 서빙
//  - /api/state : 코드별 학습 이력 (KV, 키는 코드의 SHA-256 해시 — 코드 원문은 저장하지 않음)
//  - /api/ai    : Gemini 호출 (대화 생성·원어민 문장 체크·영작 교정·단어 풀이). 키는 Worker 비밀(GEMINI_API_KEY)
//  - /api/dict  : 무료 영어 사전(dictionaryapi.dev) 프록시 — 미국·영국 발음 음성 링크
//  - /api/stt   : 독백 녹음(WAV) → Workers AI Whisper 받아쓰기 (녹음은 저장하지 않음)

// 빠른 작업(단어·변환·교정)은 Flash-Lite 먼저, 긴 생성(대화·영작 세트)은 Flash 먼저. 생각(thinking) 토큰은 꺼서 지연을 줄임
const FAST = ["gemini-flash-lite-latest", "gemini-flash-latest"];   // 짧은 작업(단어·변환·교정): Flash-Lite 먼저(빠르고 쌈)
const SLOW = ["gemini-4-hydrogen", "gemini-flash-latest", "gemini-flash-lite-latest"];   // 긴 생성·해설(대화·영작·피드백): Gemini 4 Hydrogen 먼저, 막히면 Flash
const FAST_TASKS = new Set(["word", "gloss", "naturalize", "correct", "drill", "review_add", "roleplay", "rp_translate"]);
const AI_PER_CODE_PER_DAY = 80;   // 코드 하나가 하루에 쓸 수 있는 AI 호출
const AI_TOTAL_PER_DAY = 400;     // 앱 전체 하루 상한 (무료 등급 보호)
const MAX_STATE_BYTES = 900_000;

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

const CODE_RE = /^[A-Za-z0-9가-힣_-]{4,24}$/;

async function codeKey(code, env) {
  const salt = env.CODE_SALT || "english-trainer";
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(salt + ":" + code.trim().toLowerCase()));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 40);
}

/** 캐시 이름에 쓰는 해시 */
async function sha(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 40);
}

function nzToday() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Pacific/Auckland" }).format(new Date());
}

async function readCode(request) {
  const url = new URL(request.url);
  const code = (url.searchParams.get("code") || request.headers.get("x-code") || "").trim();
  if (!CODE_RE.test(code)) return null;
  return code;
}

// ── 학습 이력 ──────────────────────────────────────────────
async function handleState(request, env) {
  if (!env.STORE) return json({ error: "KV(STORE)가 연결되지 않았습니다" }, 500);
  const code = await readCode(request);
  if (!code) return json({ error: "코드는 4~24자(영문·숫자·한글·-_)" }, 400);
  const key = "u:" + (await codeKey(code, env));

  if (request.method === "GET") {
    const raw = await env.STORE.get(key);
    return json({ state: raw ? JSON.parse(raw) : null });
  }
  if (request.method === "PUT") {
    const body = await request.text();
    if (body.length > MAX_STATE_BYTES) return json({ error: "저장 용량 초과 — 오래된 기록을 정리해 주세요" }, 413);
    let incoming;
    try { incoming = JSON.parse(body); } catch { return json({ error: "잘못된 데이터" }, 400); }
    if (!incoming || typeof incoming !== "object") return json({ error: "잘못된 데이터" }, 400);
    // 다른 기기에서 더 최근에 저장했으면 덮어쓰지 않고 서버본을 돌려준다
    const raw = await env.STORE.get(key);
    const cur = raw ? JSON.parse(raw) : null;
    if (cur && (cur.rev || 0) > (incoming.baseRev ?? incoming.rev ?? 0)) return json({ conflict: true, state: cur }, 409);
    incoming.rev = (cur?.rev || 0) + 1;
    delete incoming.baseRev;
    incoming.updatedAt = new Date().toISOString();
    await env.STORE.put(key, JSON.stringify(incoming));
    return json({ ok: true, rev: incoming.rev, updatedAt: incoming.updatedAt });
  }
  return json({ error: "method" }, 405);
}

// ── My Hub 용 요약: 오늘 복습할 문장 수 등 숫자만 (학습 내용·문장은 보내지 않음). 허브(github.io)에서만 읽을 수 있게 CORS 제한 ──
const HUB_ORIGIN = "https://dkwo284-max.github.io";
const REVIEW_DAILY_CAP = 20;
async function handleSummary(request, env) {
  const origin = request.headers.get("origin") || "";
  const cors = origin === HUB_ORIGIN ? { "access-control-allow-origin": HUB_ORIGIN, "access-control-allow-headers": "x-code", "access-control-allow-methods": "GET", "vary": "origin" } : {};
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...cors, "access-control-max-age": "86400" } });
  const out = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...cors } });
  if (!env.STORE) return out({ error: "kv" }, 500);
  const code = await readCode(request);
  if (!code) return out({ error: "코드가 필요합니다" }, 400);
  const raw = await env.STORE.get("u:" + (await codeKey(code, env)));
  if (!raw) return out({ error: "이 코드의 기록이 없어요" }, 404);
  const S = JSON.parse(raw), day = nzToday(), h = (S.history || {})[day] || {};
  const act = (S.wrong || []).filter((w) => !w.del && !w.mastered);
  const dueAll = act.filter((w) => (w.due || "") <= day).length, done = h.review || 0;
  const days = Object.keys(S.history || {}).sort().reverse();
  let streak = 0;
  for (let d = new Date(day + "T12:00:00Z"); ; d.setUTCDate(d.getUTCDate() - 1)) {
    const k = d.toISOString().slice(0, 10), x = (S.history || {})[k];
    if (x && Object.values(x).some((v) => v > 0)) streak++; else if (k !== day) break;
    if (streak > 400) break;
  }
  return out({ day, due: Math.min(dueAll, Math.max(0, REVIEW_DAILY_CAP - done)), dueAll, reviewedToday: done, cap: REVIEW_DAILY_CAP,
    speakToday: h.speak || 0, monoToday: h.mono || 0, streak, lastDay: days[0] || null });
}

// ── 다른 개인 앱(같은 github.io 주소)의 진도 동기화: 같은 학습 코드로 기기 간 이어하기. 앱별 키 a:<app>:<코드 해시>, 200KB 이하 ──
const APPSTATE_APPS = new Set(["nzdrive", "fxradar", "dailybrief"]);
// 송금 기록(fxradar)·데일리 브리프 저장 기사(dailybrief, 숫자 4자리 코드)는 코드가 짧아 추측 시도를 막음:
// 같은 IP 에서 1시간에 fxradar 60회 / dailybrief 120회까지 (저장 1번 = 읽기+쓰기 2회, KV 카운터, 대략값)
const APPSTATE_LIMIT = { fxradar: 60, dailybrief: 120 };
async function appRateLimited(app, request, env) {
  const max = APPSTATE_LIMIT[app]; if (!max) return false;
  const ip = request.headers.get("cf-connecting-ip") || "na";
  const k = `rl:${app}:${ip}:${Math.floor(Date.now() / 3600e3)}`;
  const n = +(await env.STORE.get(k)) || 0;
  if (n >= max) return true;
  await env.STORE.put(k, String(n + 1), { expirationTtl: 3700 });
  return false;
}
async function handleAppState(request, env) {
  const origin = request.headers.get("origin") || "";
  const cors = origin === HUB_ORIGIN ? { "access-control-allow-origin": HUB_ORIGIN, "access-control-allow-headers": "x-code, content-type", "access-control-allow-methods": "GET, PUT", "vary": "origin" } : {};
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...cors, "access-control-max-age": "86400" } });
  const out = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...cors } });
  const app = new URL(request.url).searchParams.get("app") || "";
  if (!APPSTATE_APPS.has(app)) return out({ error: "app" }, 400);
  if (!env.STORE) return out({ error: "kv" }, 500);
  if (await appRateLimited(app, request, env)) return out({ error: "잠시 뒤 다시 시도해 주세요" }, 429);
  const code = await readCode(request);
  if (!code) return out({ error: "코드는 4~24자(영문·숫자·한글·-_)" }, 400);
  const key = `a:${app}:` + (await codeKey(code, env));
  if (request.method === "GET") { const raw = await env.STORE.get(key); return out({ state: raw ? JSON.parse(raw) : null }); }
  if (request.method === "PUT") {
    const body = await request.text();
    if (body.length > 200_000) return out({ error: "too large" }, 413);
    let st; try { st = JSON.parse(body); } catch { return out({ error: "json" }, 400); }
    if (!st || typeof st !== "object") return out({ error: "json" }, 400);
    st._saved = new Date().toISOString();
    await env.STORE.put(key, JSON.stringify(st));
    return out({ ok: true, saved: st._saved });
  }
  return out({ error: "method" }, 405);
}

// ── AI ─────────────────────────────────────────────────────
const SYS = `You are a friendly English speaking coach for a Korean adult living in Auckland, New Zealand.
Write natural, spoken, everyday English that any native speaker (NZ, US, UK, AU) understands instantly.
Reflect Kiwi everyday life and culture (e.g. "heaps", "keen", "sweet as", "no worries", "togs", "jandals", "dairy", "tea" for dinner, "bach", "kia ora", school pick-up, rugby, BBQs, weather small talk) but keep slang light and always explain it in Korean.
Korean explanations must be short, plain Korean (존댓말 아님, 해설체) written ONLY in Hangul, English and digits. NEVER use Chinese characters (漢字/한자/汉字), Japanese kana/kanji or any other script anywhere, even in parentheses. Output strict JSON only, no markdown.`;

// 5형식 생성 규칙과 검증 (AI 가 다른 형식 문장을 섞어 내는 문제 방지)
const FORM_SPEC = {
  1: "S + V only (intransitive verb, no object/complement; optional adverbial phrases). e.g. The baby finally slept. / We arrived just in time.",
  2: "S + V + C (linking verb be/look/sound/feel/seem/get/become + complement describing the subject). e.g. You look exhausted.",
  3: "S + V + O (transitive verb with exactly one direct object, no indirect object, no object complement). e.g. I need a coffee.",
  4: "S + V + IO + DO (give/send/show/tell/buy/lend/make/get + person + thing, NOT using to/for). e.g. Can you send me the link?",
  5: "S + V + O + OC (make/keep/let/have/get/find/call/want/leave/see/hear + object + object complement: adjective, noun, bare infinitive, to-infinitive, -ing or past participle describing the OBJECT). e.g. The news made me so happy. / Please keep the door closed. / I want you to be honest.",
};
const FORM_TAGS = { 1: ["S", "V"], 2: ["S", "V", "C"], 3: ["S", "V", "O"], 4: ["S", "V", "IO", "DO"], 5: ["S", "V", "O", "OC"] };
function partTags(parts) {
  return String(parts || "").split("|").map((x) => (x.match(/\(([^)]*)\)\s*$/) || [])[1] || "").map((t) => t.trim().toUpperCase()).filter((t) => /^(S|V|O|C|IO|DO|OC)$/.test(t));
}
function formOk(it, n) {
  const want = FORM_TAGS[n]; if (!want || !it || !it.en || !it.ko) return false;
  const tags = partTags(it.parts);
  if (tags.join(",") !== want.join(",")) return false;
  // 라벨 붙인 덩어리가 실제 문장 안에 있어야 함 (가짜 라벨 방지)
  const en = it.en.toLowerCase().replace(/[’]/g, "'");
  return String(it.parts).split("|").every((x) => { const w = x.replace(/\([^)]*\)\s*$/, "").replace(/[()]/g, "").trim().toLowerCase().replace(/[’]/g, "'"); return !w || en.includes(w); });
}

/** 문장 체크의 입력: 한 줄에 한 문장, 5줄까지. 한국어인지 영어인지는 화면(app.js 의 isKo)과 같은 기준 */
const sayRows = (text) => String(text || "").split(/\n+/).map((t) => t.trim().slice(0, 300)).filter((t) => /[A-Za-z가-힣]/.test(t)).slice(0, 5)
  .map((t) => { const h = (t.match(/[가-힣ㄱ-ㅎ]/g) || []).length, e = (t.match(/[A-Za-z]/g) || []).length; return { t, ko: h >= 2 || (h >= 1 && h >= e) }; });

const TASKS = {
  dialogue: ({ scenario, level }) => `Create a 12-line spoken dialogue for this situation: "${scenario}".
Speakers alternate A, B, A, B ... (A has 6 lines, B has 6 lines). A is the learner's role (a Korean parent/resident in Auckland) unless the situation says otherwise.
Level: ${level || "intermediate"}. Each line 6-18 words, natural tiki-taka with reactions, small talk, a light NZ touch.
"place": the ONE id where this scene is set (used to draw the background): cafe, clinic (GP/hospital/dentist), pharmacy, checkout (any shop), bank (bank/post office/council), salon, garage (car/WoF), library, pool (sports/swimming), daycare, gate (school gate, other parents), classroom (teacher), schooloffice, lounge (home viewing, agent visiting), bathroom (phone call about a home repair), homecall (any other phone call), street (neighbour outside), backyard (BBQ/party/visit), kitchen (work kitchen small talk), meeting (work meeting/interview).
JSON: {"title":"short Korean title","setting":"one-line Korean description","place":"cafe","roles":{"A":"Korean role name","B":"Korean role name"},
"lines":[{"sp":"A","en":"...","ko":"natural Korean translation","key":"the most useful phrase copied exactly from en","keyKo":"Korean meaning/usage of the key phrase","tip":"optional short Korean note on culture or nuance, or empty"}]}`,

  naturalize: ({ text }) => `The learner wrote this (Korean or awkward English): "${text}".
Give how a native speaker would naturally SAY it in conversation.
JSON: {"best":"most natural spoken version","casual":"more casual/Kiwi version","polite":"more polite version","ko":"Korean meaning","notes":["short Korean notes on key choices (max 3)"],"key":"most useful phrase from best","keyKo":"its Korean meaning"}`,

  // 문장 체크(askNative 전용). "read"로 뜻을 먼저 적게 해야 '내일 회의를 미루다'를 '내일로 미루다'로 읽는 일이 줄어듦
  native: ({ text }) => { const rows = sayRows(text); return `A Korean adult learner typed the numbered sentence(s) below and wants to know how a native speaker would say each one. Your answer is saved as a flashcard and learned by heart, so it must be right.
${rows.map((r, i) => `${i + 1}. [${r.ko ? "Korean" : "English"}] ${r.t}`).join("\n")}

Write these fields for every sentence, in this order.
- "read": in plain literal English, exactly what the learner means: who does what to whom, when, how sure, how polite. Attach each time word to the right thing ("다음 주 약속을 당길 수 있을까요?" = can the appointment that is next week be moved to an earlier time).
- "fixed":
  [English] the learner's sentence with ONLY real mistakes corrected (verb tense or form, article, preposition, agreement, word order, missing word, misspelling, a word that does not mean what they intend). Check every clause one by one; do not excuse any real mistake. Look out for slips that Korean speakers often miss: "I've been there last year", "died for two years", "too" used for "so/very", "a promise" for plans, "reservation" for a doctor's appointment, "until" for "by", "boring" for "bored", "if you didn't" about the past, "discuss about", "most of people". Keep every other word as the learner wrote it: style, tone and word choices that are already correct must stay. If there is no real mistake, copy the sentence exactly, adding only capital letters and punctuation. A contraction and its full form are equally correct, and so are British, American, Australian and New Zealand spelling, vocabulary and usage: never change one into the other. Everyday spoken grammar that natives use is not a mistake.
  [Korean] a plain, correct everyday English sentence that says "read" and nothing else. If a set Korean phrase has no English equivalent (수고하세요, 잘 부탁드려요), what a native says at that moment.
- "errors": [English] one entry for each change you made in "fixed": {"wrong":"the learner's words, copied exactly","right":"the corrected words","note":"이유 한 문장, 해요체","type":"관사|시제|전치사|어순|어휘 선택|수 일치|구어체 표현|기타 중 하나"}. [] if you changed nothing. [Korean] always [].
- "score": 1-10, how natural "fixed" sounds when said out loud (10 = exactly what a native would say, 8 = a native could say it, 5 = correct but nobody puts it that way). Be honest: a sentence translated word for word is 6 or less.
- "en": what a native speaker would say out loud. If the score is 8 or more, "en" MUST be identical to "fixed". Otherwise reword it, as little as needed, into easy everyday words with the same politeness. It must still say exactly "read": never add a detail, a name or a reason, never drop one, never move a time word to another part. No slang and no Kiwi-only word unless the learner used it.
  The right distance from Korean: "창가 자리로 바꿔도 될까요?" = "Could I switch to a window seat?"; "아까 메일 보냈던 사람인데요" = "Hi, I emailed you earlier."; "손톱 좀 짧게 깎아 주세요" = "Could you cut my nails a bit shorter, please?"
- "ko": what "en" means, as one complete, natural Korean sentence in 해요체 (e.g. 갔어요, 있을까요?, 해 주세요), never 반말, even if the learner used it. If the learner wrote Korean, stay close to their wording but correct any mistake.
- "why": 1-2 short Korean sentences in 해요체 about the wording worth remembering in "en" (why a native says it this way, or when to use it). Keep English words in English letters. Explain the English only: no praise and no remarks about how Korean works.
- "alts": up to 2 other sentences a native would really say for "read", grammatical, with exactly the same meaning and tense but clearly different in tone. [] if there is no good one. "when": a very short Korean label, e.g. 친한 사이, 정중하게, 뉴질랜드식.
- "key": the most useful phrase of "en", 2-5 words copied exactly from it. "keyKo": its short Korean meaning.
Return one JSON object: {"items":[{"n":1,"read":"...","fixed":"...","errors":[{"wrong":"...","right":"...","note":"...","type":"..."}],"score":9,"en":"...","ko":"...","why":"...","alts":[{"en":"...","ko":"...","when":"..."}],"key":"...","keyKo":"..."}]} — exactly ${rows.length} item${rows.length > 1 ? "s" : ""}, "n" is the sentence number.`; },

  correct: ({ ko, answer, mine, context, target, strict }) => `Korean prompt: "${ko}"
${strict ? "STRICT CHECK: the learner claims this typed sentence is also correct although it differs from the reference. Judge it exactly as typed: any misspelling, wrong word, wrong preposition or ungrammatical phrase, a different meaning, or avoiding the grammar structure being practised means ok=false and score below 80.\n" : ""}${target ? "The learner is practising: " + target + ". The \"natural\" version MUST keep this same structure/tense (do not rephrase into a different sentence pattern or tense).\n" : ""}${context ? "Dialogue so far:\n" + context + "\n" : ""}${answer ? 'Reference answer: "' + answer + '"\n' : ""}Learner's English: "${mine}"
Judge whether the learner's sentence is correct, natural spoken English that conveys the Korean meaning (other natural wordings are fine). A contraction and its full form (would've / would have, hadn't / had not, I'm / I am) are always equally correct: never lower the score, correct or comment on that difference. A wrong verb tense or verb form (likes / liked, drive / drove, a missing have / had / will) is always a real error: ok=false and score below 80.
JSON: {"score":0-100,"ok":true if score>=80,"corrected":"minimal correction of the learner's sentence (same if fine)","natural":"how a native would say it","why":"Korean explanation of the main problems or praise (1-3 sentences)","points":["short Korean grammar/expression points (max 3)"],"types":[up to 3 of exactly these labels for the learner's mistakes, empty array if none: "관사","시제","전치사","어순","어휘 선택","수 일치","구어체 표현","기타"]}`,

  roleplay: ({ scenario, roles, history, mine, targets }) => `Live spoken role-play for a Korean adult learner living in Auckland. Situation: "${scenario}". Roles: ${roles}. YOU play B; the learner plays A.
${targets ? `Practice targets (everyday expressions the learner is studying): ${targets}. Steer the conversation so A gets natural reasons to use them — at most one new opportunity per turn, adapted to the situation, never forced and never mention that this is practice. When the "model" answer can naturally contain one of them, use it.\n` : ""}
${history ? "Conversation so far:\n" + history + "\n" : "The conversation has not started: B speaks first.\n"}${mine ? 'The learner (A) just said (speech-to-text, may lack punctuation): "' + mine + '"\n' : ""}
Rules: B's reply is ONE natural spoken turn (1-2 short sentences, 6-25 words) that reacts to what A said and moves the situation forward, light Kiwi flavour, ends with something A can answer. If the situation has naturally finished (about 6-8 exchanges), wrap up politely and set "done": true.
"model": ONE model answer the learner (A) could say right after B's reply: natural spoken English, easy words, 5-16 words, a real answer that moves the situation forward (not a question back unless natural), in the learner's role. "modelKo": its natural Korean meaning (구어 해요체). If "done" is true, set both to "".
"mood": B's face while saying the reply — one of "happy", "joy", "puzzled", "wow".
JSON: {"reply":"B's next line","ko":"natural Korean meaning of reply","mood":"happy","hint":"a short English phrase A could start their answer with","model":"A's model answer","modelKo":"Korean meaning of the model answer","done":false}`,

  rp_check: ({ scenario, history, mine }) => `You are a strict but kind English teacher checking ONE spoken line from a Korean adult learner living in Auckland. Situation: "${scenario}".
${history ? "Conversation so far:\n" + history + "\n" : ""}The learner said (typed or speech-to-text): "${mine}"
Check EVERY clause one by one for: verb tense and tense consistency (e.g. "We went to the park and enjoy the air" is WRONG: should be "enjoyed"), subject-verb agreement, articles (a/an/the/none), prepositions, plural/countable nouns, word order, missing/extra words, word choice, and whether a native speaker would actually say it.
Do NOT excuse tense, agreement, article or preposition mistakes as speech-to-text slips. Only ignore capitalisation, punctuation and obvious homophone mis-hearings. If there is any real error, "grammar" must be false and "errors" must list each one. Do not invent errors in a correct sentence.
"errors": each {"wrong":"the exact wrong words from the learner's line","right":"the corrected words","note":"Korean, one short sentence why"}; [] if none.
"better": the learner's line corrected with MINIMAL changes (keep their words and meaning; add punctuation); identical to the input apart from punctuation/capitalisation if there are no errors. "betterKo": natural Korean meaning of better (구어 해요체). "natural": how a native would most naturally say the same thing in this situation (may differ more from the original; same as better if already natural). "score": 1-10 how natural it sounds spoken. "why": 1-2 short Korean sentences: the main problem, or praise if fine. "types": up to 3 of exactly these labels for the learner's mistakes, [] if none: "관사","시제","전치사","어순","어휘 선택","수 일치","구어체 표현","기타".
JSON: {"grammar":true,"errors":[{"wrong":"...","right":"...","note":"..."}],"better":"...","betterKo":"...","natural":"...","score":8,"why":"...","types":[]}`,

  rp_translate: ({ scenario, roles, history, ko }) => `A Korean adult learner living in Auckland is in a live spoken role-play and cannot say their answer in English. Situation: "${scenario}". Roles: ${roles}. The learner plays A.
${history ? "Conversation so far:\n" + history + "\n" : ""}The learner wants to say this in Korean (it may be rough, partial or spoken-style): "${ko}"
Turn it into what A would REALLY say out loud in this exact moment: natural spoken English that fits the conversation, keeps the learner's meaning and intent (do not add new information, do not make it more polite or longer than needed), easy words, contractions, 4-22 words (two short sentences at most), light Kiwi flavour only if it fits.
"back": the natural Korean meaning of your English (구어 해요체) so the learner can check it matches what they meant. It is also shown later as a quiz question, so write it freshly as one complete, correct Korean sentence; the learner's text may contain speech-recognition errors, so never copy its wording or mistakes. "alt": ONE other natural way to say it (more casual or more polite), or "" if no good alternative. "why": ONE short Korean sentence naming the key expression worth remembering (e.g. "'I was wondering if…' = 정중하게 부탁할 때").
JSON: {"en":"A's English line","back":"Korean meaning of en","alt":"alternative or empty","why":"short Korean note"}`,

  weak_drill: ({ type, examples }) => `A Korean adult learner in Auckland keeps making "${type}" mistakes in spoken English (Korean label: 관사=articles, 시제=tense, 전치사=prepositions, 어순=word order, 어휘 선택=word choice, 수 일치=agreement, 구어체 표현=natural spoken phrasing).
Their recent mistakes (learner → correct):
${examples || "(none recorded)"}
Make 5 NEW everyday Auckland-life sentences that specifically practise the "${type}" point the learner gets wrong (different situations from the examples; 7-16 words; natural spoken English).
JSON: {"items":[{"ko":"natural Korean sentence the learner must say in English","en":"the natural English answer","note":"short Korean tip pointing at the ${type} point in this sentence"}]}`,

  ko_fix: ({ items }) => `These are flashcards of a Korean adult learner: the learner sees the Korean ("ko") and has to say the English ("en"). Some Korean lines are broken: speech-recognition errors, half sentences, wrong particles, translation-ese, or a meaning that does not match the English.
${JSON.stringify(items)}
For EVERY item return the Korean line to show on the card:
- It must be one complete, correct, natural spoken Korean sentence (구어 해요체 unless the English clearly needs another level) with the same meaning as "en": nothing added, nothing missing.
- If the current "ko" already satisfies this, return it EXACTLY unchanged. Do not rewrite just for style.
JSON: {"items":[{"n":1,"ko":"..."}]}`,

  review_add: ({ text, ctx, hint }) => `A Korean adult learner living in Auckland wants to add these English sentences (one per line) to their spaced-repetition review list:
${text}
${ctx === "news" ? `These come from New Zealand NEWS HEADLINES${hint ? ` (Korean gist: "${hint}")` : ""}. Headline style (dropped articles/verbs, present tense for past events) is NOT a grammar error here: judge "grammar" leniently for headline style. "natural" must be ONE natural spoken sentence the learner could actually SAY to a friend about this news, keeping the key expression from the headline (e.g. headline "Petrol prices hit record high" → "Petrol prices have hit a record high."). "why" should explain the headline → spoken difference and the useful expression.
` : ""}For EACH non-empty line, in the same order, check it like a careful native-speaker English teacher:
- "grammar": true only if the sentence is grammatically correct as written (ignore missing final punctuation and capitalisation).
- "score": 1-10, how natural it sounds to a native speaker in everyday speech (10 = exactly what a native would say).
- "natural": how a native speaker would naturally say the SAME meaning (keep it close to the learner's wording; identical to the input if it is already natural, only fixing punctuation).
- "ko": natural, fluent Korean meaning of the sentence (구어 해요체), not translation-ese.
JSON: {"items":[{"en":"the learner's sentence exactly as given","ko":"...","grammar":true,"grammarNote":"Korean: the grammar problem in one sentence, empty if correct","score":8,"natural":"...","naturalKo":"Korean meaning of natural if it differs in nuance, else empty","why":"1-2 short Korean sentences on what makes it (un)natural or what changed","types":[up to 3 of exactly these labels for the learner's mistakes, empty array if none: "관사","시제","전치사","어순","어휘 선택","수 일치","구어체 표현","기타"]}]}`,

  gloss: ({ word, sent }) => `A Korean adult learner tapped the word "${word}" in this English sentence:
"${sent}"
- "ko": what "${word}" means IN THIS SENTENCE, as a short natural Korean dictionary-style meaning (1-12 characters if possible, no explanation, no English). For a verb use the dictionary form ending in 다.
- "lemma": the dictionary form of "${word}" itself, lower case ("reckons" → "reckon", "went" → "go", "kids" → "kid", "better" → "better"). If it is already the base form, a contraction, or a name, return it unchanged.
- "base": if "${word}" is part of a phrasal verb, idiom or set phrase in this sentence, that phrase in dictionary form (e.g. "look after", "under the weather"); otherwise "".
- "baseKo": short Korean meaning of "base", or "".
- "sentKo": natural, fluent Korean meaning of the whole sentence (구어 해요체).
Before answering, put your "ko" back into the sentence and check that it really makes sense there; never give a meaning the word does not have.
Examples: "turning" in "He's turning five next month." → {"ko":"(몇 살이) 되다","lemma":"turn","base":"","baseKo":"","sentKo":"다음 달에 다섯 살이 돼요."}
"grab" in "Could I grab a large flat white?" → {"ko":"(간단히) 사다, 주문하다","lemma":"grab","base":"","baseKo":"","sentKo":"플랫화이트 큰 걸로 한 잔 주시겠어요?"}
"running" in "We're running out of milk." → {"ko":"(다) 떨어져 가다","lemma":"run","base":"run out of","baseKo":"다 떨어지다","sentKo":"우유가 다 떨어져 가요."}
JSON: {"ko":"...","lemma":"...","base":"...","baseKo":"...","sentKo":"..."}`,

  word: ({ word }) => `Explain the English word or phrase "${word}" for a Korean adult learner living in Auckland.
Rules:
- "ko": 1-3 Korean meanings, MOST COMMON sense first, natural everyday Korean (no literal/translation-ese). If the word has clearly different senses, separate with " / " and add a tiny hint in parentheses, e.g. "가정하다(동사) / 가면 (명사)".
- "register": one of "slang", "informal", "neutral", "formal". "region": "NZ", "UK", "US", "AU" or "all" (where it is mainly used; say "NZ/AU" if shared).
- "nuance": 2-3 short Korean sentences: the real feeling/connotation, how Kiwis actually use it, when NOT to use it. For slang/idioms, give the literal vs actual meaning.
- "similar": 2-3 similar words/phrases with a very short Korean difference each.
- Examples: natural spoken lines a native would really say (not textbook), one set in New Zealand daily life. Include the exact word in each.
Example of the quality expected for "chuffed":
{"word":"chuffed","ipaUS":"/tʃʌft/","ipaUK":"/tʃʌft/","pos":"adjective","ko":"뿌듯한, 기쁘고 흡족한","register":"informal","region":"NZ/UK","nuance":"좋은 일이 생겨서 뿌듯하고 기분이 좋을 때 쓰는 구어체예요. 'happy'보다 자랑스러운 기쁨이 담겨 있어요. 격식 있는 글에서는 쓰지 않아요.","similar":[{"w":"stoked","d":"더 들뜨고 신남 (NZ·호주 슬랭)"},{"w":"pleased","d":"무난하고 점잖은 기쁨"}],"examples":[{"en":"I'm so chuffed with how the kitchen turned out.","ko":"부엌이 이렇게 나와서 너무 뿌듯해."}],"collocations":["chuffed to bits","chuffed with"],"drill":[{"ko":"시험에 붙어서 너무 뿌듯해.","en":"I'm so chuffed I passed my test."}]}
JSON only, same fields: {"word":"${word}","ipaUS":"/.../","ipaUK":"/.../","pos":"...","ko":"...","register":"...","region":"...","nuance":"...","similar":[{"w":"...","d":"..."}],"examples":[{"en":"...","ko":"..."}] (3 items),"collocations":["..."] (max 4),"drill":[{"ko":"...","en":"..."}] (2 items)}`,

  monologue: ({ text }) => `The learner (a Korean adult living in Auckland) wants to TALK ALONE about this, in first person: "${text}".
Turn it into a natural spoken MONOLOGUE (one person talking to a friend, not a dialogue) for read-aloud practice.
Rules: 6-8 sentences, 30-60 seconds total, each sentence 8-22 words. Real spoken English: contractions (I'm, it's, we've), light fillers where natural (you know, honestly, so, like, to be fair), easy NZ flavour, past tense for past events.
Every sentence must be grammatically correct, complete (ending with . ! or ?) and something a native speaker would really say (e.g. "doing really well", never "doing heaps well").
Mark natural breath/chunk breaks with " / " inside each English sentence ONLY (2-4 chunks per sentence), e.g. "So last weekend / we drove out to Piha, / which is about an hour away."
"ko": one natural, fluent Korean sentence (구어체 해요체), NO slashes. "tip": ONE short Korean note that really helps speaking — either how it sounds when spoken fast (e.g. "want to → 워너", "a bit of a → 어비러버") or what a natural phrase means (e.g. "grab = 사 오다, 먹으러 가다 (구어)"); never translate single easy words; use "" if nothing useful.
Example line: {"en":"After the meeting / we grabbed an ice cream / on the way home.","ko":"상담 끝나고 집에 오는 길에 아이스크림을 하나 사 먹었어요.","tip":"grab = (음식을) 간단히 사 먹다 (구어)"}
JSON: {"title":"short Korean title","cue":"Korean outline of the story in 4-6 short keywords separated by ' · '","lines":[{"en":"...","ko":"...","tip":"..."}]}`,

  writing: ({ topic }) => `Create a 10-line spoken dialogue (A/B alternating, A first, 5 lines each) about: "${topic}", set in everyday Auckland life.
This is for English composition practice: the learner sees the Korean and must say it in English.
JSON: {"title":"short Korean title","lines":[{"sp":"A","ko":"natural Korean","en":"natural spoken English model answer","hint":"key words or pattern hint in English (2-4 words)"}]}`,

  drill: ({ kind, item }) => {
    if (kind === "form") {
      const n = parseInt(String(item).match(/\d/)?.[0] || "0", 10);
      const spec = FORM_SPEC[n] || "";
      return `Make 8 NEW everyday spoken English sentences for Korean learners that are ALL strictly English sentence pattern ${n} (5형식 분류 기준 ${n}형식): ${spec}
Every sentence MUST follow exactly this structure — do NOT write sentences of other patterns (no "go to ... to buy ..." style 1형식 sentences when asked for 5형식, etc.).
NZ daily-life flavour. Label every part in "parts" using exactly the tags of this pattern, written as "words (TAG)" separated by " | ", in sentence order, covering the whole core of the sentence (adverbs/time phrases may be added as "words (부사구)").
Example for 5형식: "The news (S) | made (V) | me (O) | so happy (OC)". Example for 4형식: "She (S) | sent (V) | me (IO) | the link (DO)".
JSON: {"items":[{"en":"...","ko":"natural Korean","note":"Korean: why this is ${n}형식 (one short line)","parts":"..."}]}`;
    }
    return `Make 6 new practice sentences for Korean learners for ${kind === "verb" ? `the basic verb "${item}" (varied core meanings and phrasal uses; every sentence must use "${item}")` : `the English tense/mood "${item}" (natural situations where a native would really use it; every sentence must use exactly this tense/mood)`}.
Spoken, everyday, NZ life flavour.
JSON: {"items":[{"en":"...","ko":"...","note":"Korean: which meaning/structure is used","parts":"","hl":"${kind === "tense" ? "the exact verb phrase copied from en that forms the tense (e.g. \\\"I've lived\\\")" : ""}"}]}`;
  },
};

/** 모델이 {"items":[…]} 대신 […] 만 보내는 일이 잦아서(특히 Flash-Lite) 모양을 맞춤 */
const LIST_TASKS = new Set(["native", "review_add", "ko_fix", "drill", "weak_drill"]);
const shape = (task, out) => (Array.isArray(out) && LIST_TASKS.has(task) ? { items: out } : out);

/** opt(문장 체크만 씀): models 부를 모델, think 생각하고 답하기, timeout, sys 시스템 문장 */
async function callGemini(env, prompt, task, opt = {}) {
  let lastErr = "";
  const trace = [], t0 = Date.now(), mark = (model, why) => trace.push(`${model.replace("gemini-", "")} ${why} ${Math.round((Date.now() - t0) / 1000)}s`);   // 다듬기: 어느 모델에서 막혔는지
  const fast = FAST_TASKS.has(task) && task !== "best";
  // 한국어 다듬기는 Flash-Lite 먼저: Flash 는 자주 과부하(503), Hydrogen 은 30초를 넘겨 끊김(2026-12-28 확인)
  const order = opt.models || (task === "ko_fix" ? ["gemini-flash-lite-latest", "gemini-flash-latest", "gemini-4-hydrogen"] : fast ? FAST : SLOW);
  for (const model of order) {
    let noThink = !opt.think && !model.startsWith("gemini-4") && !model.includes("lite");   // 생각 끄기(Flash-Lite 는 이 설정을 400 으로 거절). 거절하면 설정 없이 한 번 더
    for (let attempt = 0; attempt < 2; attempt++) {
      let r;
      try {
        r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
          method: "POST",
          signal: AbortSignal.timeout(opt.timeout || (fast ? 12000 : 30000)),
          headers: { "content-type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: opt.sys || SYS }] },
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            generationConfig: { temperature: task === "gloss" || task === "ko_fix" || task === "native" ? 0.2 : 0.7, responseMimeType: "application/json", ...(noThink ? { thinkingConfig: { thinkingBudget: 0 } } : {}), maxOutputTokens: fast ? 1800 : 4000 },   // Gemini 4 는 thinkingBudget 대신 자체 기본값
          }),
        });
      } catch { lastErr = "시간 초과"; mark(model, lastErr); break; }   // 느린 모델은 기다리지 않고 바로 다음 모델로
      if (r.ok) {
        const d = await r.json();
        const text = d?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
        try { const out = shape(task, JSON.parse(text.replace(/^```json\s*|\s*```$/g, ""))); mark(model, "ok"); if (task === "ko_fix" && out && !Array.isArray(out)) out._trace = trace.join(", "); return out; }
        catch { lastErr = "AI 응답 형식 오류"; mark(model, lastErr); continue; }
      }
      lastErr = `Gemini ${r.status}`; mark(model, lastErr + (task === "ko_fix" && r.status === 400 ? ` (${String((await r.json().catch(() => null))?.error?.message || "").slice(0, 120)})` : ""));
      if (r.status === 400 && noThink) { noThink = false; continue; }
      if (r.status === 429 && opt.models) break;   // 하루 한도면 다시 불러도 같으니 바로 다음 모델로
      if (r.status === 429 || r.status >= 500) { await new Promise((res) => setTimeout(res, 500)); continue; }
      break;
    }
  }
  throw new Error((task === "ko_fix" ? trace.join(", ") : lastErr) || "AI 실패");
}

// ── Cloudflare Workers AI (같은 계정·키 불필요·빠름) ───────────
// 작은 모델(Llama 8B)은 한국어가 자모·같은 글자 반복으로 깨지는 일이 있어 제외하고 70B 를 예비로 씀
const CF_MODELS = ["@cf/google/gemma-3-12b-it", "@cf/meta/llama-3.3-70b-instruct-fp8-fast"];
const CF_BEST = ["@cf/meta/llama-3.3-70b-instruct-fp8-fast"];
function parseJsonLoose(text) {
  const t = String(text || "").replace(/^```(?:json)?\s*|\s*```$/g, "").trim();
  try { return JSON.parse(t); } catch {}
  const i = t.indexOf("{"), j = t.lastIndexOf("}");
  if (i >= 0 && j > i) { try { return JSON.parse(t.slice(i, j + 1)); } catch {} }
  throw new Error("형식 오류");
}
// 한자·가나가 섞여 나오는 문제 방지 (일부 모델이 한국어 풀이에 漢字를 섞음): 감지되면 다른 모델로 넘기고, 끝내 남으면 제거
const HAN = /[\u2E80-\u2FDF\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\uFF66-\uFF9F]/;
const hasHan = (r) => HAN.test(JSON.stringify(r));
// 깨진 출력 감지: 낱자모(ㄹㄴㅇ…) 나열, 같은 글자 묶음의 긴 반복, 0/1 나열 — 모델이 반복 루프에 빠진 흔적
const JAMO = /[\u3131-\u318E\u1100-\u11FF]/g;
function badStr(t) {
  if (typeof t !== "string" || !t) return false;
  const j = (t.match(JAMO) || []).length;
  return j >= 4 || /(.{1,6}?)\1{6,}/u.test(t) || /[01]{8,}/.test(t) || /[\uFFFD\u25A1\u25A0]/.test(t);
}
function hasBad(v) { if (typeof v === "string") return badStr(v); if (Array.isArray(v)) return v.some(hasBad); if (v && typeof v === "object") return Object.values(v).some(hasBad); return false; }
function dropBad(v) {
  if (typeof v === "string") return badStr(v) ? "" : v;
  if (Array.isArray(v)) return v.map(dropBad).filter((x) => x !== "");
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, dropBad(x)]));
  return v;
}

function stripHan(v) {
  if (typeof v === "string") return v.replace(new RegExp(HAN.source, "g"), "").replace(/\(\s*\)/g, "").replace(/\s+([,.!?])/g, "$1").replace(/,\s*,/g, ",").replace(/^[,\s]+|[,\s]+$/g, "").replace(/\s{2,}/g, " ");
  if (Array.isArray(v)) return v.map(stripHan);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, stripHan(x)]));
  return v;
}
const VALID = {
  word: (r) => r && typeof r.ko === "string" && r.ko,
  gloss: (r) => r && typeof r.ko === "string" && /[가-힣]/.test(r.ko) && r.ko.length < 80,
  naturalize: (r) => r && typeof r.best === "string" && r.best,
  correct: (r) => r && typeof r.score === "number",
  roleplay: (r) => r && typeof r.reply === "string" && r.reply.trim(),
  rp_check: (r) => r && typeof r.grammar === "boolean" && typeof r.better === "string" && r.better.trim() && Array.isArray(r.errors),
  rp_translate: (r) => r && typeof r.en === "string" && /[A-Za-z]/.test(r.en) && !/[가-힣]/.test(r.en),
  weak_drill: (r) => r && Array.isArray(r.items) && r.items.filter((i) => i && i.ko && i.en).length >= 4,
  ko_fix: (r) => r && Array.isArray(r.items) && r.items.length && r.items.every((i) => i && i.n && /[가-힣]/.test(i.ko)),
  review_add: (r) => r && Array.isArray(r.items) && r.items.length && r.items.every((i) => i && i.en && i.ko && i.natural),
  drill: (r) => r && Array.isArray(r.items) && r.items.length,
  dialogue: (r) => r && Array.isArray(r.lines) && r.lines.filter((l) => l && l.en).length >= 6,
  writing: (r) => r && Array.isArray(r.lines) && r.lines.filter((l) => l && l.en && l.ko).length >= 5,
  monologue: (r) => r && Array.isArray(r.lines) && r.lines.filter((l) => l && l.en && l.ko).length >= 5,
};
async function callCF(env, prompt, task, models = CF_MODELS, opt = {}) {
  if (!env.AI) throw new Error("no-ai-binding");
  let lastErr, hanRes;
  for (const model of models) {
    try {
      const out = await Promise.race([
        env.AI.run(model, model.includes("gpt-oss")
          ? { instructions: opt.sys || SYS, input: prompt + "\nReturn ONLY the JSON object.", reasoning: { effort: "low" } }
          : {
            messages: [{ role: "system", content: opt.sys || SYS }, { role: "user", content: prompt + "\nReturn ONLY the JSON object." }],
            max_tokens: opt.maxTokens || 1600, temperature: opt.temp ?? 0.5, ...(opt.noThink ? { chat_template_kwargs: { enable_thinking: false } } : {}),
          }),
        new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), opt.timeout || 10000)),
      ]);
      const text = typeof out === "string" ? out : out?.response ?? out?.choices?.[0]?.message?.content ?? (out?.output || []).filter((x) => x.type === "message").flatMap((x) => x.content || []).map((x) => x.text || "").join("");
      const res = shape(task, typeof text === "object" ? text : parseJsonLoose(text));
      if (hasBad(res)) { lastErr = new Error("깨진 출력"); continue; }   // 다른 모델로 다시 시도
      if (hasHan(res)) { hanRes = res; lastErr = new Error("한자 혼입"); continue; }   // 다른 모델로 다시 시도
      if (!VALID[task] || VALID[task](res)) return res;
      lastErr = new Error("내용 부족");
    } catch (e) { lastErr = e; }
  }
  if (hanRes && (!VALID[task] || VALID[task](hanRes))) return hanRes;   // 모든 모델이 한자를 섞으면 마지막 결과의 한자를 제거해서 사용
  throw lastErr || new Error("workers-ai 실패");
}

// 빠른 작업은 Workers AI 와 Gemini 를 동시에 호출해 먼저 온 유효한 답을 쓴다
async function callAI(env, prompt, task, engine) {
  const r = await callAI0(env, prompt, task, engine);
  const r2 = hasBad(r) ? dropBad(r) : r;   // 깨진 문장은 빈칸으로
  return hasHan(r2) ? stripHan(r2) : r2;   // 모든 경로가 한자를 못 거르면 마지막으로 제거
}
async function callAI0(env, prompt, task, engine) {
  const t0 = Date.now();
  const tag = (via) => (r) => { if (r && typeof r === "object") { r._via = via; r._ms = Date.now() - t0; } return r; };
  if (engine === "best") {   // 정밀 풀이: 큰 모델 우선 (Gemini Flash → Llama 70B), 느려도 되는 두 번째 요청용
    const runs = [];
    if (env.GEMINI_API_KEY) runs.push(callGemini(env, prompt, "best").then((r) => { if ((VALID[task] && !VALID[task](r)) || hasBad(r)) throw new Error("내용 부족·깨짐"); return tag("gemini-best")(r); }));
    if (env.AI) runs.push(callCF(env, prompt, task, CF_BEST).then(tag("llama70b")));
    if (!runs.length) throw new Error("AI 설정 없음");
    try { return await Promise.any(runs); } catch (e) { throw new Error((e.errors || []).map((x) => x.message).join(" / ") || "AI 실패"); }
  }
  if (task === "gloss") {   // 문장 속 뜻: 단어장에 남는 것이라 빠른 것보다 맞는 것이 먼저. Gemini 를 기다리고, 4초 안에 답이 없거나 실패하면 Llama 70B 도 부른다(작은 모델은 엉뚱한 뜻을 줘서 쓰지 않음)
    const gem = env.GEMINI_API_KEY
      ? callGemini(env, prompt, task).then((r) => { if (!VALID.gloss(r) || hasBad(r)) throw new Error("내용 부족·깨짐"); return tag("gemini")(r); })
      : Promise.reject(new Error("Gemini 키 없음"));
    if (!env.AI) return await gem;
    let timer; const wait = new Promise((res) => { timer = setTimeout(res, 4000); });
    const backup = Promise.race([wait, gem.then(() => new Promise(() => {}), () => {})]).then(() => callCF(env, prompt, task, CF_BEST).then(tag("llama70b")));
    try { return await Promise.any([gem, backup]); } catch (e) { throw new Error((e.errors || [e]).map((x) => x.message).join(" / ") || "AI 실패"); } finally { clearTimeout(timer); }
  }
  if (task === "ko_fix") {   // 복습 문제의 한국어: 저장되는 것이라 Gemini 만 씀(실패하면 다음에 다시)
    if (!env.GEMINI_API_KEY) throw new Error("Gemini 키 없음");
    const r = await callGemini(env, prompt, task);
    // 한 줄이 이상해도 묶음 전체를 버리지 않고 멀쩡한 줄만 돌려줌(안 돌아온 문장은 다음에 다시)
    r.items = (Array.isArray(r?.items) ? r.items : []).filter((i) => i && i.n && /[가-힣]/.test(i.ko) && !hasBad(i));
    if (!VALID.ko_fix(r)) throw new Error("내용 부족·깨짐");
    return tag("gemini")(r);
  }
  if (!FAST_TASKS.has(task)) {
    // 긴 생성(대화·영작 세트): Gemini 가 주 경로. Gemini 가 실패하거나 12초 안에 답이 없으면 Cloudflare(Llama 70B)로 백업을 시작해 먼저 온 유효한 답을 쓴다.
    const long = { maxTokens: 4000, timeout: 40000 };
    const gem = env.GEMINI_API_KEY
      ? callGemini(env, prompt, task).then((r) => { if ((VALID[task] && !VALID[task](r)) || hasBad(r)) throw new Error("내용 부족·깨짐"); return tag("gemini")(r); })
      : Promise.reject(new Error("Gemini 키 없음"));
    if (!env.AI) return await gem;
    const backup = () => callCF(env, prompt, task, CF_BEST, long).then(tag("cloudflare-backup"));
    const hedged = new Promise((resolve, reject) => {
      let started = false, gemErr;
      const start = () => { if (started) return; started = true; backup().then(resolve, (e) => reject(new AggregateError([gemErr, e].filter(Boolean)))); };
      const timer = setTimeout(start, 12000);
      gem.then((r) => { clearTimeout(timer); resolve(r); }, (e) => { gemErr = e; clearTimeout(timer); start(); });
    });
    try { return await hedged; } catch (e) { throw new Error((e.errors || [e]).map((x) => x.message).join(" / ") || "AI 실패"); }
  }
  const runs = [];
  if (env.AI) runs.push(callCF(env, prompt, task).then(tag("workers-ai")));
  if (env.GEMINI_API_KEY) runs.push(callGemini(env, prompt, task).then((r) => { if ((VALID[task] && !VALID[task](r)) || hasBad(r)) throw new Error("내용 부족·깨짐"); return tag("gemini")(r); }));
  if (!runs.length) throw new Error("AI 설정 없음");
  try { return await Promise.any(runs); }
  catch (e) { throw new Error((e.errors || []).map((x) => x.message).join(" / ") || "AI 실패"); }
}

// ── 문장 체크 ─────────────────────────────────────────────────
// 복습 카드로 남아 외우는 답이라 정확한 모델만 씀. 2026-12-31 에 어려운 문장 50여 개로 비교한 결과:
//  · Flash-Lite 는 "내일 회의를 미루다"를 "내일로 미루다"로 읽고 payed 같은 철자도 냄, Llama 70B 는 "I've been to … last year"를 맞다고 함 → 둘 다 쓰지 않음
//  · Gemini 3 Flash 는 정확하고 6초 안팎(무료 한도는 모델마다 따로), Workers AI 의 Gemma 4(생각 끄기)는 정확하지만 5~20초 → 예비
const NATIVE_SYS = `You are a native English speaker who teaches Korean adults and reads Korean perfectly. The learner memorises your sentences, so accuracy comes first.
Write natural, spoken, everyday English that any native speaker (NZ, US, UK, AU) understands at once.
Write Korean only in Hangul, English letters and digits, never Chinese characters or Japanese. Output strict JSON only, no markdown.`;

/** 앞 모델이 실패하거나 정한 시간 안에 답이 없으면 다음 모델도 부르고, 먼저 온 맞는 답을 씀. runs = [부르는 함수, 다음까지 기다릴 ms][] */
function relay(runs) {
  return new Promise((resolve, reject) => {
    let i = 0, left = runs.length, over = false, timer; const errs = [];
    const next = () => {
      clearTimeout(timer);
      if (over || i >= runs.length) return;
      const [run, wait] = runs[i++];
      run().then((r) => { over = true; clearTimeout(timer); resolve(r); }, (e) => { errs.push(e.message); if (--left) next(); else reject(new Error(errs.join(" / "))); });
      if (i < runs.length) timer = setTimeout(next, wait);
    };
    next();
  });
}

/** 모델마다 조금씩 다른 답을 같은 모양으로 맞춤. 한 문장이라도 빠지거나 깨졌으면 null(다음 모델로 넘김) */
function fixNative(r, rows) {
  const got = Array.isArray(r) ? r : Array.isArray(r?.items) ? r.items : r?.en ? [r] : [];
  const str = (v, n = 400) => (typeof v === "string" && !badStr(v) ? stripHan(v).replace(/\s+/g, " ").trim().slice(0, n) : "");
  const eng = (v) => { const t = str(v); return /[A-Za-z]/.test(t) && !/[가-힣]/.test(t) ? t : ""; };
  const kor = (v) => { const t = str(v).replace(/요요(?=[.?!~]*$)/, "요"); return /[가-힣]/.test(t) ? t : ""; };
  const same = (a, b) => a.toLowerCase().replace(/[^a-z0-9]/g, "") === b.toLowerCase().replace(/[^a-z0-9]/g, "");
  const items = rows.map((row, i) => {
    const x = got.find((g) => Number(g?.n) === i + 1) || (got.length === rows.length ? got[i] : null);
    const fixed = eng(x?.fixed), en = eng(x?.en) || fixed, ko = kor(x?.ko);
    if (!en || !ko) return null;
    const key = eng(x.key), has = key && en.toLowerCase().includes(key.toLowerCase());
    return {
      n: i + 1, src: row.t, isKo: row.ko, en, ko, why: kor(x.why), key: has ? key : "", keyKo: has ? str(x.keyKo, 80) : "",
      fixed: row.ko ? "" : fixed || en, score: Math.max(0, Math.min(10, Number(x.score) || 0)),
      errors: row.ko ? [] : (Array.isArray(x.errors) ? x.errors : []).map((e) => ({ wrong: str(e?.wrong, 200), right: str(e?.right, 200), note: kor(e?.note), type: str(e?.type, 20) })).filter((e) => (e.wrong || e.right) && e.wrong !== e.right).slice(0, 8),
      alts: (Array.isArray(x.alts) ? x.alts : []).map((a) => ({ en: eng(a?.en), ko: kor(a?.ko), when: str(a?.when, 24) })).filter((a, k, all) => a.en && a.ko && !same(a.en, en) && all.findIndex((b) => same(b.en, a.en)) === k).slice(0, 2),
    };
  });
  return items.length && items.every(Boolean) ? items : null;
}

async function askNative(env, body, engine) {
  const rows = sayRows(body.text), prompt = TASKS.native(body), t0 = Date.now();
  const done = (via) => (r) => { const items = fixNative(r, rows); if (!items) throw new Error("내용 부족·깨짐"); return { items, _via: via, _ms: Date.now() - t0 }; };
  const gem = (model, think) => () => (env.GEMINI_API_KEY ? callGemini(env, prompt, "native", { models: [model], sys: NATIVE_SYS, think, timeout: think ? 30000 : 20000 }) : Promise.reject(new Error("Gemini 키 없음"))).then(done(model));
  const cf = (model) => () => callCF(env, prompt, "native", [model], { sys: NATIVE_SYS, noThink: true, temp: 0.2, maxTokens: 4000, timeout: 35000 }).then(done(model.split("/").pop()));
  // "다시 확인"은 첫 답과 다른 모델이 생각하고 답하게 해서 두 번째 의견이 되게 함
  return relay(engine === "best"
    ? [[gem("gemini-flash-latest", true), 12000], [gem("gemini-3-flash-preview", true), 8000], [cf("@cf/openai/gpt-oss-120b"), 0]]
    : [[gem("gemini-3-flash-preview"), 7000], [cf("@cf/google/gemma-4-26b-a4b-it"), 20000], [cf("@cf/openai/gpt-oss-120b"), 0]]);
}

async function bump(env, key, limit) {
  const n = parseInt((await env.STORE.get(key)) || "0", 10);
  if (n >= limit) return false;
  await env.STORE.put(key, String(n + 1), { expirationTtl: 60 * 60 * 48 });
  return true;
}

async function handleAI(request, env) {
  if (request.method !== "POST") return json({ error: "method" }, 405);
  if (!env.GEMINI_API_KEY && !env.AI) return json({ error: "AI 설정이 없습니다 (Cloudflare 비밀 GEMINI_API_KEY 또는 Workers AI 바인딩)" }, 503);
  const code = await readCode(request);
  if (!code) return json({ error: "코드가 필요합니다" }, 400);
  let body;
  try { body = await request.json(); } catch { return json({ error: "잘못된 요청" }, 400); }
  const make = TASKS[body.task];
  if (!make) return json({ error: "알 수 없는 작업" }, 400);
  // 입력 길이 제한
  for (const [k, v] of Object.entries(body)) if (typeof v === "string" && v.length > 1500) body[k] = v.slice(0, 1500);

  if (body.task === "ko_fix") {   // 복습 문장 한 묶음(10개까지)
    body.items = (Array.isArray(body.items) ? body.items : []).slice(0, 10).map((x, i) => ({ n: i + 1, en: String(x?.en || "").slice(0, 300), ko: String(x?.ko || "").slice(0, 300) })).filter((x) => /[A-Za-z]/.test(x.en));
    if (!body.items.length) return json({ error: "문장이 필요합니다" }, 400);
  }
  if (body.task === "native" && !sayRows(body.text).length) return json({ error: "문장이 필요합니다" }, 400);
  if (body.task === "gloss") {   // 단어 하나와 그 단어가 든 문장
    body.word = String(body.word || "").trim().slice(0, 60); body.sent = String(body.sent || "").trim().slice(0, 400);
    if (!/[A-Za-z]/.test(body.word) || !/[A-Za-z]/.test(body.sent)) return json({ error: "단어와 문장이 필요합니다" }, 400);
  }

  // 단어 풀이는 모든 사용자가 공유하는 캐시(개인정보 없음). 정밀 풀이(best)가 있으면 그걸 우선, 같은 단어는 즉시 응답하고 AI 한도도 쓰지 않음
  const engine = body.engine === "best" ? "best" : "fast";
  const wbase = body.task === "word" ? String(body.word || "").toLowerCase().trim().slice(0, 60) : "";
  // 문장 속 뜻(gloss)은 앱에 들어 있는 문장(pub)일 때만 문장의 해시로 저장. 사용자가 말하거나 쓴 문장은 저장하지 않음
  const gkey = body.task === "gloss" && body.pub === true ? "gl2:" + (await sha(`${String(body.word || "").toLowerCase().trim()}|${body.sent || ""}`)) : "";
  const wkey = wbase ? `wc2:${engine}:${wbase}` : gkey;
  if (wbase && env.STORE) {
    const hit = (await env.STORE.get(`wc2:best:${wbase}`)) || (engine === "fast" ? await env.STORE.get(`wc2:fast:${wbase}`) : null);
    if (hit) { const r = JSON.parse(hit); if (!hasHan(r)) return json({ result: r, cached: true, best: !!r._best }); }
  }
  if (gkey && env.STORE) { const hit = await env.STORE.get(gkey); if (hit) return json({ result: JSON.parse(hit), cached: true }); }
  const day = nzToday();
  if (env.STORE) {
    const ck = await codeKey(code, env);
    if (!(await bump(env, `ai:${day}:total`, AI_TOTAL_PER_DAY))) return json({ error: "오늘 앱 전체 AI 한도를 다 썼습니다. 내일 다시 시도해 주세요" }, 429);
    if (!(await bump(env, `ai:${day}:${ck}`, AI_PER_CODE_PER_DAY))) return json({ error: `오늘 AI 사용 한도(${AI_PER_CODE_PER_DAY}회)를 다 썼습니다` }, 429);
  }
  try {
    let result = body.task === "native" ? await askNative(env, body, engine) : await callAI(env, make(body), body.task, engine);
    if (body.task === "drill" && body.kind === "form") {
      const n = parseInt(String(body.item).match(/\d/)?.[0] || "0", 10);
      let good = (result.items || []).filter((it) => formOk(it, n));
      if (good.length < 3) {   // 형식이 안 맞는 문장이 많으면 한 번 더 (Gemini 우선)
        try { const r2 = await callAI(env, make(body) + "\nIMPORTANT: Previous answer had sentences of the wrong pattern. Every sentence must be exactly " + FORM_TAGS[n].join(" + ") + ".", "drill", "best"); good = good.concat((r2.items || []).filter((it) => formOk(it, n))); } catch {}
      }
      if (!good.length) throw new Error(`${n}형식에 맞는 문장을 만들지 못했어요`);
      result = { ...result, items: good.slice(0, 6) };
    }
    if (body.task === "monologue") result = { ...result, lines: (result.lines || []).filter((l) => l && l.en && l.ko).slice(0, 8).map((l) => {
      let en = String(l.en).replace(/\s*\/\s*/g, " / ").replace(/^[\s/]+|[\s/]+$/g, "").trim();
      if (!/[.!?]["']?$/.test(en)) en += ".";
      const tip = String(l.tip || "").trim();
      return { en, ko: String(l.ko).replace(/\s*\/\s*/g, " ").replace(/\s{2,}/g, " ").trim(), tip: /→\s*$|^[^가-힣]*$/.test(tip) ? "" : tip };
    }) };
    if (body.task === "drill" && body.kind === "tense") result = { ...result, items: (result.items || []).filter((it) => it.en && it.ko && (!it.hl || it.en.toLowerCase().includes(String(it.hl).toLowerCase()))) };
    if (engine === "best" && result) result._best = true;
    if (wkey && env.STORE && result && result.ko) await env.STORE.put(wkey, JSON.stringify(result), { expirationTtl: 60 * 60 * 24 * (gkey && result._via !== "gemini" ? 2 : 90) });   // 예비 모델이 준 문장 속 뜻은 이틀만
    return json({ result });
  } catch (e) {
    return json({ error: `AI가 잠시 바쁩니다 (${e.message}). 잠시 후 다시 시도해 주세요` }, 502);
  }
}

// ── 받아쓰기(STT): 독백 녹음을 Whisper 로 글자로 ─────────────
// 원문을 힌트로 주지 않는다(들은 그대로 적어야 채점이 정직함). 녹음 파일은 저장하지 않음.
const STT_MAX_BYTES = 6_000_000;   // 16kHz 모노 WAV 약 3분
const SHADOW_MAX_BYTES = 700_000;  // 약 20초
const SHADOW_PER_CODE_PER_DAY = 150, SHADOW_TOTAL_PER_DAY = 800;
function b64(buf) {
  const u = new Uint8Array(buf); let s = "";
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(s);
}
async function handleSTT(request, env) {
  if (request.method !== "POST") return json({ error: "method" }, 405);
  if (!env.AI) return json({ error: "Workers AI 가 연결되지 않았습니다" }, 503);
  const code = await readCode(request);
  if (!code) return json({ error: "코드가 필요합니다" }, 400);
  const buf = await request.arrayBuffer();
  if (buf.byteLength < 1000) return json({ error: "녹음이 너무 짧아요" }, 400);
  if (buf.byteLength > STT_MAX_BYTES) return json({ error: "녹음이 너무 길어요 (3분 이내)" }, 413);
  // 따라 말하기(한 문장, 20초 이내)는 자주 쓰므로 AI 한도와 따로 센다
  const short = request.headers.get("x-kind") === "shadow";
  if (short && buf.byteLength > SHADOW_MAX_BYTES) return json({ error: "한 문장은 20초 이내로 말해 주세요" }, 413);
  if (env.STORE && short) {
    const day = nzToday(), ck = await codeKey(code, env);
    if (!(await bump(env, `stt:${day}:total`, SHADOW_TOTAL_PER_DAY))) return json({ error: "오늘 앱 전체 따라 말하기 채점 한도를 다 썼습니다" }, 429);
    if (!(await bump(env, `stt:${day}:${ck}`, SHADOW_PER_CODE_PER_DAY))) return json({ error: `오늘 AI 따라 말하기 채점 한도(${SHADOW_PER_CODE_PER_DAY}회)를 다 썼습니다` }, 429);
  } else if (env.STORE) {
    const day = nzToday(), ck = await codeKey(code, env);
    if (!(await bump(env, `ai:${day}:total`, AI_TOTAL_PER_DAY))) return json({ error: "오늘 앱 전체 AI 한도를 다 썼습니다" }, 429);
    if (!(await bump(env, `ai:${day}:${ck}`, AI_PER_CODE_PER_DAY))) return json({ error: `오늘 AI 사용 한도(${AI_PER_CODE_PER_DAY}회)를 다 썼습니다` }, 429);
  }
  let lastErr = "";
  try {
    const r = await env.AI.run("@cf/openai/whisper-large-v3-turbo", { audio: b64(buf), language: "en", task: "transcribe" });
    const words = (r.segments || []).flatMap((sg) => sg.words || []).map((w) => ({ w: String(w.word || "").trim(), s: w.start, e: w.end }));
    if (r && typeof r.text === "string") return json({ text: r.text.trim(), words, via: "whisper-turbo" });
  } catch (e) { lastErr = e.message; }
  try {
    const r = await env.AI.run("@cf/openai/whisper", { audio: [...new Uint8Array(buf)] });
    if (r && typeof r.text === "string") return json({ text: r.text.trim(), words: (r.words || []).map((w) => ({ w: String(w.word || "").trim(), s: w.start, e: w.end })), via: "whisper" });
  } catch (e) { lastErr = e.message; }
  return json({ error: "받아쓰기에 실패했어요 (" + lastErr + ")" }, 502);
}

// ── 사전 ───────────────────────────────────────────────────
async function handleDict(request) {
  const w = (new URL(request.url).searchParams.get("w") || "").trim().toLowerCase();
  if (!/^[a-z' -]{1,40}$/.test(w)) return json({ error: "word" }, 400);
  const r = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(w)}`, {
    headers: { "user-agent": "english-trainer (personal study app)" },
    cf: { cacheTtl: 86400, cacheEverything: true },
  });
  if (!r.ok) return json({ entries: [] });
  const d = await r.json();
  const audio = { us: "", uk: "", au: "" };
  const phon = { us: "", uk: "" };
  for (const e of d) for (const p of e.phonetics || []) {
    const a = p.audio || "";
    for (const reg of ["us", "uk", "au"]) if (a.includes(`-${reg}.mp3`) && !audio[reg]) { audio[reg] = a; if (p.text && phon[reg] === "") phon[reg] = p.text; }
  }
  const defs = [];
  for (const e of d) for (const m of e.meanings || []) for (const df of (m.definitions || []).slice(0, 2)) defs.push({ pos: m.partOfSpeech, def: df.definition, ex: df.example || "" });
  return json({ word: w, audio, phon, defs: defs.slice(0, 6) });
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    try {
      if (pathname === "/api/state") return await handleState(request, env);
      if (pathname === "/api/ai") return await handleAI(request, env);
      if (pathname === "/api/dict") return await handleDict(request);
      if (pathname === "/api/stt") return await handleSTT(request, env);
      if (pathname === "/api/summary") return await handleSummary(request, env);
      if (pathname === "/api/appstate") return await handleAppState(request, env);
      if (pathname === "/api/health") return json({ ok: true, kv: !!env.STORE, ai: !!env.GEMINI_API_KEY, wai: !!env.AI });
    } catch (e) {
      return json({ error: "서버 오류: " + e.message }, 500);
    }
    return env.ASSETS.fetch(request);
  },
};
