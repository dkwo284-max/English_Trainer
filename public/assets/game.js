/* 장면 게임 — 홈 동네 지도, 장면 플레이(골라 말하기·조각 맞추기·소리 내어 말하기), 돌발 상황, 레벨·퀘스트·스티커북
 *  그림 scene.js(ETScene), 장면별 소품·보기 data/scenes.js(SCENES·SCENE_EVENTS), 저장·음성·채점 app.js(ETApp)
 *  기록은 S.game { stars, stk, ev, f, d, q, xp, c } — 두 기기에서 써도 큰 값끼리 합쳐지도록 숫자와 날짜만 넣는다 */
window.ETGame = (() => {
"use strict";
const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
const T = window.ETScene, SC = window.SCENES || {}, EV = window.SCENE_EVENTS || [];
let A = null, G = null;   // A: app.js 가 넘겨주는 함수 모음(A.S 는 항상 최신 상태), G: 지금 플레이 중인 장면
const ready = () => !!(A && T && A.S && A.S.game);
const esc = (s) => A.esc(s), GS = () => A.S.game, day = () => A.today();
const rnd = (n) => Math.floor(Math.random() * n), pickOne = (a) => a[rnd(a.length)];
const shuffle = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const starTxt = (n) => "★".repeat(n) + (n < 3 ? `<s>${"★".repeat(3 - n)}</s>` : "");
const josa = (w, a, b) => { const k = String(w).replace(/[^가-힣A-Za-z0-9]+$/, "").slice(-1).charCodeAt(0) - 44032; return w + (k >= 0 && k < 11172 && k % 28 ? a : b); };
const STAGE = [null, ["골라 말하기", "보기 3개"], ["조각 맞추기", "문장 순서"], ["소리 내기", "직접 말하기"]];

// ── 장면 정보 ───────────────────────────────────────────
/** 뉴질랜드 시각과 계절(해 뜨고 지는 시각, 오클랜드 대략)로 지도 밝기를 정함 */
const RISE = [6.2, 6.8, 7.2, 6.7, 7.1, 7.5, 7.5, 7.1, 6.3, 6.4, 5.9, 5.9], SET = [20.7, 20.2, 19.5, 18.1, 17.4, 17.2, 17.4, 17.8, 18.2, 19.5, 20.1, 20.6];
function nzTime(now = new Date()) {
  const p = new Intl.DateTimeFormat("en-NZ", { timeZone: "Pacific/Auckland", hour: "2-digit", minute: "2-digit", month: "numeric", hour12: false }).formatToParts(now), v = (t) => +p.find((x) => x.type === t).value;
  const h = (v("hour") % 24) + v("minute") / 60, m = v("month") - 1;
  return h < RISE[m] - .4 || h >= SET[m] + .6 ? "night" : h < 10.5 ? "morning" : h >= SET[m] - .9 ? "evening" : h >= 15.5 ? "afternoon" : "day";
}
const PLACE_STK = { daycare: "bucket", cafe: "cup", clinic: "steth", street: "lemons", kitchen: "mug", checkout: "avo", bathroom: "wrench", gate: "friends", classroom: "shell", salon: "scissors", bank: "card", lounge: "key", schooloffice: "uniform", pharmacy: "syrup", garage: "wof", library: "book", pool: "goggles", backyard: "snag", homecall: "phone:ring", meeting: "laptop" };
const nameOf = (sc) => String(sc.title || "").split(" — ");
function meta(sc) {
  if (SC[sc.id]) return SC[sc.id];
  const place = T.places.includes(sc.place) ? sc.place : T.guess([sc.title, sc.setting, sc.prompt].join(" "));
  return { place, spot: "hall", short: nameOf(sc)[0], time: "day", st: PLACE_STK[place] || "home", b: {}, alt: {}, custom: true };
}
const essentials = () => (window.SCENARIOS || []).filter((s) => SC[s.id]);
const customs = () => (A.S.scenarios || []).filter((s) => !s.del && s.kind !== "writing" && Array.isArray(s.lines) && s.lines.some((l) => l.sp === "A"));
const findSc = (id) => essentials().find((s) => s.id === id) || customs().find((s) => s.id === id);

/** 직접 만든 상황: 대사에 나온 낱말로 소품·표정을 고름 */
const AUTO = [
  [/\$\s?\d+(?:\.\d\d)?/, (m) => "price:" + m[0].replace(/\s/g, "")], [/\b(?:mon|tues|wednes|thurs|fri|satur|sun)day\b/i, (m) => "cal:" + m[0].slice(0, 3).toUpperCase()],
  [/\b(\d{1,2})(?::(\d\d))?\s?(?:am|pm|o'clock)\b/i, (m) => `clock:${m[1]}:${m[2] || "00"}`], [/\b(coffee|flat white|latte|cappuccino|long black)\b/i, "cup"], [/\b(cuppa|cup of tea)\b/i, "mug"],
  [/\b(rain\w*|pouring|bucketing|umbrella)\b/i, "raincloud"], [/\b(sunny|sunshine|nice day|lovely day)\b/i, "sun"], [/\b(freezing|chilly)\b/i, "thermo:5°"], [/\b(fever|temperature)\b/i, "thermo:38°"], [/\bcough\w*\b/i, "cough"],
  [/\b(barbecue|bbq|barbie|sausages?|snags?)\b/i, "snag"], [/\b(rugby|all blacks|game|match|ball)\b/i, "ball"], [/\b(birthday|cake|party)\b/i, "cake"], [/\bkeys?\b/i, "key"],
  [/\bcourier\b/i, "van"], [/\b(parcel|package|deliver\w*)\b/i, "parcel"], [/\b(letterbox|mailbox)\b/i, "letterbox"], [/\b(email|letter|post|mail)\b/i, "mail"], [/\b(text|message)\b/i, "phone:text"], [/\b(app)\b/i, "phone:app"], [/\b(call|ring|phone)\b/i, "phone:ring"],
  [/\b(eftpos|debit|credit|card)\b/i, "card"], [/\b(cash|money|bucks|dollars)\b/i, "cash"], [/\b(fee|charge|cost|price|quote)\b/i, "fee:$ ?"], [/\b(form|sign|application)\b/i, "form"], [/\bpassport\b/i, "passport"], [/\bvisa\b/i, "doc:VISA"],
  [/\b(bill|invoice|receipt)\b/i, "doc:BILL"], [/\b(contract|agreement|lease|tenancy)\b/i, "doc:TENANCY"], [/\b(dogs?|cats?|puppy|pets?)\b/i, "pets"], [/\b(garden\w*|plants?|flowers?|lawn)\b/i, "garden"], [/\b(boat|sailing|fishing)\b/i, "boat"], [/\b(beach|bach)\b/i, "bach"],
  [/\b(swim\w*|pool|togs)\b/i, "goggles"], [/\b(books|library|reading)\b/i, "book"], [/\b(laptop|computer|slides|presentation|document|files?)\b/i, "laptop"], [/\b(meeting|appointment|reschedule|schedule|booking)\b/i, "cal:?"],
  [/\bsunscreen\b/i, "sunscreen"], [/\bwatermelon\b/i, "melon"], [/\bsalad\b/i, "salad"], [/\bsteaks?\b/i, "steak"], [/\b(dinner|lunch|food|eat\w*|meal|hungry)\b/i, "dinner"], [/\b(drink|water|juice)\b/i, "drink"], [/\b(shopping|groceries)\b/i, "shopping"], [/\bbags?\b/i, "bag"], [/\b(trip|travel\w*|flight|holiday|moving)\b/i, "suitcase"],
  [/\b(tap|leak\w*|drip\w*)\b/i, "tap"], [/\b(fix\w*|repair\w*|plumber|broken)\b/i, "wrench"], [/\b(warrant|wof)\b/i, "wof"], [/\btyres?\b/i, "tyre"], [/\bbrakes?\b/i, "brakes"], [/\bcar\b/i, "car"], [/\b(kids?|children|friends?|playdate)\b/i, "friends"], [/\b(school|uniform)\b/i, "uniform"],
  [/\b(sick|unwell)\b/i, "tissue"], [/\b(medicine|prescription|pills?)\b/i, "syrup"], [/\b(home|house|flat|fence)\b/i, "home"], [/\b(awesome|perfect|brilliant|fantastic|amazing)\b/i, "sparkle"], [/\b(thank\w*|cheers|love|lovely)\b/i, "heart"], [/\b(sure|sorted|no worries|no problem)\b/i, "tick"],
];
function autoBeat(en) {
  const props = []; for (const [re, p] of AUTO) { const m = en.match(re); if (m) { props.push({ id: typeof p === "string" ? p : p(m), label: m[0].toLowerCase() }); break; } }
  const mood = /\b(sorry|unfortunately|afraid|problem|hmm|not sure)\b/i.test(en) ? "puzzled" : /\b(wow|no way|really\?|oh no)\b/i.test(en) ? "wow" : /\b(great|awesome|perfect|lovely|haha?|brilliant|love)\b/i.test(en) ? "joy" : "happy";
  return { props, mood };
}
function beat(sc, m, i) {
  const s = (m.b || {})[i]; if (s == null) return m.custom ? autoBeat(sc.lines[i].en || "") : { props: [], mood: "happy" };
  const [p, mood, wx] = s.split("|");
  return { props: p ? p.split(" + ").map((x) => { const k = x.indexOf("="); return k < 0 ? { id: x, label: T.propLabel(x) } : { id: x.slice(0, k), label: x.slice(k + 1) }; }) : [], mood: mood || "happy", wx };
}
/** 핵심 표현 자리로 문장을 셋으로 나눔 */
function cut(ln) { const en = String(ln.en || ""), k = String(ln.key || ""), i = k ? en.toLowerCase().indexOf(k.toLowerCase()) : -1; return i < 0 ? null : { a: en.slice(0, i), k: en.slice(i, i + k.length), b: en.slice(i + k.length) }; }

// ── 소리: 효과음(WebAudio)·상대 목소리(TTS) ─────────────────
let ctx = null, rainSrc = null;
const soundOn = () => A.S.settings.sfx !== false;
function audio() { if (!soundOn()) return null; const C = window.AudioContext || window.webkitAudioContext; if (!C) return null; try { ctx = ctx || new C(); if (ctx.state === "suspended") ctx.resume().catch(() => {}); return ctx; } catch { return null; } }
function note(f, at = 0, d = .14, o = {}) {
  const c = audio(); if (!c) return;
  const t = c.currentTime + at, os = c.createOscillator(), g = c.createGain();
  os.type = o.w || "sine"; os.frequency.setValueAtTime(f, t); if (o.to) os.frequency.exponentialRampToValueAtTime(o.to, t + d);
  g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(o.v || .11, t + .012); g.gain.exponentialRampToValueAtTime(.0001, t + d);
  os.connect(g); g.connect(c.destination); os.start(t); os.stop(t + d + .03);
}
const SFX = {
  tap: () => note(520, 0, .06, { v: .05 }), pop: () => note(330, 0, .11, { to: 780, v: .06 }), ok: () => { note(659, 0, .12); note(988, .09, .22); },
  no: () => { note(233, 0, .16, { w: "triangle", v: .09 }); note(185, .12, .24, { w: "triangle", v: .09 }); },
  combo: (n) => [523, 659, 784].forEach((f, i) => note(f * Math.pow(1.06, Math.min(n, 9)), i * .07, .14, { w: "triangle", v: .1 })),
  event: () => [0, .16, .32].forEach((t) => note(880, t, .1, { w: "square", v: .03 })), star: (i) => { const f = [784, 988, 1319][i]; note(f, 0, .32); note(f * 2, .03, .36, { v: .04 }); },
  coin: () => { note(988, 0, .08, { w: "square", v: .03 }); note(1319, .07, .3, { w: "square", v: .03 }); }, rumble: () => [0, .2, .4, .6, .8].forEach((t) => note(58 + rnd(16), t, .26, { w: "sawtooth", v: .09 })),
  bell: () => { note(1568, 0, .5, { v: .06 }); note(1245, .15, .65, { v: .05 }); }, ring: () => [0, .55].forEach((t) => times(7, (i) => note(i % 2 ? 480 : 640, t + i * .05, .05, { v: .05 }))),
  beep: () => note(1180, 0, .1, { w: "square", v: .035 }), school: () => [784, 659, 523, 392].forEach((f, i) => note(f, i * .2, .34, { v: .07 })), bird: () => [0, .15, .55, .68].forEach((t) => note(2300, t, .09, { to: 3100, v: .03 })),
  clank: () => [[1980, 0], [1480, .13], [1980, .3]].forEach(([f, t]) => { note(f, t, .1, { w: "triangle", v: .045 }); note(f * 1.51, t, .06, { v: .025 }); }), splash: () => [0, .1, .19].forEach((t, i) => note(420 + i * 160, t, .13, { to: 1100 + i * 300, v: .05 })),
};
const times = (n, f) => Array.from({ length: n }, (_, i) => f(i));
/** 장소에 들어설 때 나는 소리 */
const ENTER = { cafe: "bell", pharmacy: "bell", salon: "bell", bank: "bell", lounge: "bell", library: "bell", clinic: "beep", checkout: "beep", kitchen: "beep", meeting: "beep", bathroom: "ring", homecall: "ring", classroom: "school", schooloffice: "school", daycare: "school", gate: "bird", street: "bird", backyard: "bird", garage: "clank", pool: "splash" };
function rainSound(on) {
  if (rainSrc) { try { rainSrc.stop(); } catch {} rainSrc = null; }
  const c = on && audio(); if (!c) return;
  const b = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = b; s.loop = true; f.type = "lowpass"; f.frequency.value = 1300; g.gain.value = .03;
  s.connect(f); f.connect(g); g.connect(c.destination); s.start(); rainSrc = s;
}
const MALE = new Set(["barista", "dave", "cashier", "teacher", "banker", "librarian", "host", "callagent"]);
const RE_F = /female|samantha|karen|moira|tessa|serena|fiona|kate|hazel|susan|libby|sonia|natasha|molly|catherine|zira|jenny|aria|emma|olivia|martha|isla|matilda|stephanie|allison|ava|victoria|shelley|sandy/i;
const RE_M = /\bmale|daniel|oliver|arthur|gordon|\blee\b|george|ryan|william|mitchell|james|thomas|\bguy\b|david|\bmark\b|aaron|rishi|liam|ethan|alfie|elliot|\balex\b|fred|reed|rocko|eddy/i;
const synth = () => window.speechSynthesis, enVoices = () => (synth() ? synth().getVoices().filter((v) => /^en/i.test(v.lang)) : []);
const hasTts = () => soundOn() && !!synth(), canHear = () => soundOn() && enVoices().length > 0;
/** 상대 목소리: 뉴질랜드 → 호주 → 영국 순서, 인물 성별에 맞는 이름의 음성을 먼저 */
function voiceOf(role) {
  const vs = enVoices(), male = MALE.has(role), want = male ? RE_M : RE_F, rank = (v) => { const l = v.lang.replace("_", "-").toLowerCase(), i = ["en-nz", "en-au", "en-gb", "en-ie", "en-us"].indexOf(l); return (i < 0 ? 5 : i) + (want.test(v.name) ? 0 : (male ? RE_F : RE_M).test(v.name) ? 7 : 3.5); };
  const v = [...vs].sort((a, b) => rank(a) - rank(b))[0], fits = v && want.test(v.name), h = [...String(role)].reduce((a, c) => a + c.charCodeAt(0), 0) % 5;
  return { v, pitch: (fits ? 1 : male ? .78 : 1.14) + (h - 2) * .035 };
}
let sayN = 0;
/** 상대가 말함: 음성이 없거나 꺼져 있으면 입만 움직임. onend 가 안 오는 기기가 있어 시간으로도 끝냄 */
function npcSay(text, o = {}) {
  const el = o.el || (G && npc()), role = o.role || (G && (G.m.npc || T.npcOf(G.m.place))), my = ++sayN;
  return new Promise((res) => {
    let fin = false, tm = 0; const end = () => { if (fin) return; fin = true; clearTimeout(tm); if (my === sayN && el) delete el.dataset.talk; res(); };
    if (el) el.dataset.talk = "1";
    const ms = Math.max(700, text.length * 62);
    if (!hasTts()) { tm = setTimeout(end, Math.min(2600, ms * .7)); return; }
    synth().cancel();
    const u = new SpeechSynthesisUtterance(text), { v, pitch } = voiceOf(role); u.lang = v ? v.lang : "en-NZ"; if (v) u.voice = v; u.pitch = pitch; u.rate = o.rate || A.S.settings.rate || .95;
    u.onend = u.onerror = end; tm = setTimeout(end, ms * 2 / u.rate + 2500); synth().speak(u);
  });
}
const mySay = (text) => { if (hasTts()) A.speak(text); };
/** 아이폰은 손가락으로 누른 순간에 한 번 소리를 내야 그 뒤 자동 재생이 됨 */
function unlock() { audio(); if (hasTts()) { try { const u = new SpeechSynthesisUtterance(" "); u.volume = 0; synth().speak(u); } catch {} } }
document.addEventListener("visibilitychange", () => { if (!G || !ctx) return; if (document.hidden) { hush(); ctx.suspend().catch(() => {}); } else ctx.resume().catch(() => {}); });
const hush = () => { sayN++; synth()?.cancel(); };

// ── 경험치·레벨·퀘스트·스티커 ───────────────────────────────
const TITLES = [[1, "공항에 막 도착"], [2, "동네 산책러"], [3, "플랫화이트 단골"], [4, "이웃과 인사하는 사이"], [5, "스몰토크 입문"], [6, "학교 앞 인사왕"], [7, "BBQ 초대받는 이웃"], [8, "동네 소식통"], [9, "회의도 거뜬"], [10, "Sweet as!"], [12, "전화도 안 무서워"], [15, "키위 영어 고수"], [20, "동네 터줏대감"]];
const needXp = (l) => 50 * l * (l - 1), levelOf = (xp) => Math.floor((1 + Math.sqrt(1 + xp / 12.5)) / 2), titleOf = (l) => TITLES.filter(([n]) => n <= l).pop()[1];
/** 총 경험치 = 지금까지 연습한 문장 수(기존 기록 포함) + 게임 보너스 */
const xpTotal = () => Object.values(A.S.history || {}).reduce((a, h) => a + A.daySent(h), 0) + Object.values(GS().xp).reduce((a, n) => a + (+n || 0), 0);
function lvInfo() { const xp = Math.round(xpTotal()), l = levelOf(xp), a = needXp(l), b = needXp(l + 1); return { xp, l, t: titleOf(l), left: b - xp, pct: Math.round(((xp - a) / (b - a)) * 100) }; }
const addXp = (n) => { if (n > 0) GS().xp[day()] = (GS().xp[day()] || 0) + n; };
function rec() {   // 오늘 게임 기록(3주 지난 날은 지움)
  const g = GS(), old = A.addDays(day(), -21); for (const k of ["d", "q"]) for (const d of Object.keys(g[k])) if (d < old) delete g[k][d];
  return (g.d[day()] = g.d[day()] || {});
}
const dayNo = () => Math.floor(Date.parse(day() + "T12:00:00Z") / 864e5);
const LEARNQ = [
  { id: "shadow", t: "소리 내어 3문장", n: 3, v: (h) => h.shadow, go: "speak", p: "phone:ring" }, { id: "write", t: "영작 5문장", n: 5, v: (h) => h.write, go: "write", p: "laptop" }, { id: "cur", t: "오늘 수업 5개", n: 5, v: (h) => h.cur, go: "cur", p: "book:✓" },
  { id: "review", t: "복습 5문장", n: 5, v: (h) => h.review, go: "vault", p: "stickynote:다시/한번", ok: (h) => A.dueCount() + (h.review || 0) >= 5 }, { id: "mono", t: "독백 1개", n: 1, v: (h) => h.mono, go: "mono", p: "bedtime" }, { id: "dict", t: "받아쓰기 3문장", n: 3, v: (h) => h.dictation, go: "speak", p: "form:WRITE" },
];
const GAMEQ = [
  { id: "combo", t: "5 콤보 만들기", n: 5, v: (d) => d.combo, p: "bolt" }, { id: "ev", t: "돌발 상황 해결", n: 1, v: (d) => d.ev, p: "raincloud" }, { id: "perfect", t: "실수 없이 한 판", n: 1, v: (d) => d.perfect, p: "sparkle" },
  { id: "two", t: "장소 2곳 방문", n: 2, v: (d) => Object.keys(d.sc || {}).length, p: "steps" }, { id: "ear", t: "듣고 뜻 맞히기", n: 1, v: (d) => d.ear, p: "friends", ok: () => !!synth() }, { id: "hard", t: "★★ 이상 한 판", n: 1, v: (d) => d.hard, p: "flag" },
];
function quests() {
  const h = A.S.history[day()] || {}, d = GS().d[day()] || {}, n = dayNo(), from = (L, a) => { for (let i = 0; i < L.length; i++) { const q = L[(n + i) % L.length]; if (!q.ok || q.ok(a)) return q; } return L[0]; };
  const l = from(LEARNQ, h), g = from(GAMEQ, d);
  return [{ id: "play", t: "장면 1판 플레이", n: 1, now: d.plays || 0, go: "play", p: "ball" }, { ...l, id: "l-" + l.id, now: l.v(h) || 0 }, { ...g, id: "g-" + g.id, now: g.v(d) || 0, go: "play" }].map((q) => ({ ...q, now: Math.min(q.n, q.now), done: q.now >= q.n }));
}
/** 끝낸 퀘스트에 보상을 한 번만 줌. 새로 받은 것 목록을 돌려줌 */
function claimQuests() {
  const g = GS(), qs = quests(), got = (g.q[day()] = g.q[day()] || {}), out = [];
  for (const q of qs) if (q.done && !got[q.id]) { got[q.id] = 1; addXp(15); out.push([`퀘스트: ${q.t}`, 15]); }
  if (qs.every((q) => got[q.id]) && !got.all) { got.all = 1; addXp(20); g.c.all = (g.c.all || 0) + 1; out.push(["오늘의 퀘스트 모두 완료", 20]); }
  if (!Object.keys(got).length) delete g.q[day()];
  if (out.length) A.save();
  return out;
}
const BADGES = [
  { id: "b-first", p: "flag", t: "첫 장면", c: "장면 1판 완료", ok: (g) => g.c.plays >= 1 }, { id: "b-combo5", p: "bolt", t: "5 콤보", c: "5번 연속 한 번에", ok: (g) => g.c.combo >= 5 }, { id: "b-combo10", p: "sparkle", t: "10 콤보", c: "10번 연속 한 번에", ok: (g) => g.c.combo >= 10 },
  { id: "b-ev5", p: "raincloud", t: "침착한 이웃", c: "돌발 상황 5가지", ok: (g) => Object.keys(g.ev).length >= 5 }, { id: "b-ev15", p: "snag", t: "눈치 백단", c: "돌발 상황 15가지", ok: (g) => Object.keys(g.ev).length >= 15 }, { id: "b-perf", p: "tick", t: "완벽주의", c: "실수 없이 3판", ok: (g) => g.c.perfect >= 3 },
  { id: "b-ear", p: "phone:ring", t: "귀가 트였다", c: "듣고 뜻 맞히기 10번", ok: (g) => g.c.ear >= 10 }, { id: "b-voice", p: "friends", t: "내 목소리로", c: "★★★ 5곳", ok: (g) => essentials().filter((s) => g.stars[s.id] >= 3).length >= 5 }, { id: "b-week", p: "cal:7/days", t: "일주일 연속", c: "7일 연속 학습", ok: () => A.streak() >= 7 },
  { id: "b-town", p: "zone", t: "동네 한 바퀴", c: "모든 장소 방문", ok: (g) => essentials().every((s) => g.stars[s.id] >= 1) }, { id: "b-quest", p: "stickynote:quest/×5", t: "퀘스트 장인", c: "하루 퀘스트 모두 5번", ok: (g) => g.c.all >= 5 }, { id: "b-gold", p: "heart", t: "동네 인기인", c: "모든 장소 ★★★", ok: (g) => essentials().every((s) => g.stars[s.id] >= 3) },
];
const newBadges = () => BADGES.filter((b) => !GS().stk[b.id] && b.ok(GS())).map((b) => { GS().stk[b.id] = day(); return b; });
const stkPic = (p, s = 1) => `<span class="stk-pic s${s}" style="--rot:${((p.length * 7) % 13) - 6}deg">${T.propIcon(p).replace('class="propicon"', 'class="propicon still"')}</span>`;
function book() {
  const g = GS(), L = lvInfo(), es = essentials(), cs = customs().filter((s) => g.stars[s.id]), got = es.filter((s) => g.stars[s.id]).length, bn = BADGES.filter((b) => g.stk[b.id]).length;
  const scBtn = (s) => { const n = g.stars[s.id] || 0, m = meta(s); return `<button class="stk ${n ? "" : "lock"}" data-stk="${esc(s.id)}">${stkPic(m.st, n || 1)}<b>${esc(m.short)}</b><span class="st">${starTxt(n)}</span></button>`; };
  A.openSheet(`<h2>스티커북</h2><p class="small muted" style="margin:2px 0 6px">Lv.${L.l} ${esc(L.t)} · 총 ${L.xp.toLocaleString()} XP</p>
    <h3>동네 스티커 ${got}/${es.length}</h3><p class="small muted" style="margin:2px 0 0">장면을 끝내면 붙고, ★★★까지 깨면 금색 테두리가 돼요. 스티커를 누르면 그 장면으로 가요.</p>
    <div class="stk-grid">${es.map(scBtn).join("")}</div>${cs.length ? `<h3>내가 만든 상황</h3><div class="stk-grid">${cs.map(scBtn).join("")}</div>` : ""}
    <h3>기념 배지 ${bn}/${BADGES.length}</h3><div class="stk-grid">${BADGES.map((b) => `<div class="stk ${g.stk[b.id] ? "" : "lock"}">${stkPic(b.p, g.stk[b.id] ? 3 : 1)}<b>${b.t}</b><small>${b.c}</small></div>`).join("")}</div>`);
  $("#sheetBody").onclick = (e) => { const b = e.target.closest("[data-stk]"); if (!b) return; $("#sheetBody").onclick = null; const sc = findSc(b.dataset.stk); A.closeSheet(); if (sc) play(sc); };
}

// ── 홈: 동네 지도 ─────────────────────────────────────────
let sel = "", selStage = 0, townKey = "", townSvg = "";
function townHtml() { const t = nzTime(); if (t !== townKey) { townKey = t; townSvg = T.town(t); } return townSvg; }
const recStage = (id) => Math.min((GS().stars[id] || 0) + 1, 3);
function questHtml() {
  const qs = quests(), n = qs.filter((q) => q.done).length;
  return `<div class="hd"><b>오늘의 퀘스트</b><span>${n === 3 ? "모두 완료! 내일 새로 나와요" : `${n}/3 · 하나에 +15 XP`}</span></div><div class="tg-ql">${qs.map((q) => `<button class="tg-q ${q.done ? "done" : ""}" data-q="${q.go}"><span class="ic">${T.propIcon(q.p).replace('class="propicon"', 'class="propicon still"')}</span><span>${q.t}</span><span class="pg">${q.done ? "✓ 완료" : `${q.now}/${q.n}`}</span></button>`).join("")}</div>`;
}
function placeHtml(td) {
  const hall = sel === "hall" || !SC[sel], cs = customs();
  const mine = hall ? `<div class="tg-mine">${cs.map((s) => `<button class="chip ${s.id === sel ? "on" : ""}" data-mine="${esc(s.id)}">${esc(nameOf(s)[0].slice(0, 18))}</button>`).join("")}<button class="chip" data-new>＋ 새 상황 만들기</button></div>` : "";
  const sc = findSc(sel);
  if (!sc) return mine + `<div style="grid-column:1/-1"><h3>내가 만든 상황</h3><p class="small muted" style="margin:4px 0 0">겪을 상황을 한국어로 적으면 AI가 대화를 만들고, 어울리는 배경과 소품이 붙은 장면으로 플레이할 수 있어요.</p></div>`;
  const m = meta(sc), st = GS().stars[sc.id] || 0, f = GS().f[sc.id] || 0, [a, b] = nameOf(sc), s = selStage || recStage(sc.id);
  return mine + `<button class="tg-thumb" data-start aria-label="${esc(a)} 장면 시작">${T.thumb(m.place, { time: m.time, mood: "happy" })}</button>
    <div class="tg-pi"><h3>${esc(a)}${sc.id === td.id ? ' <span class="tag">오늘의 장소</span>' : ""}</h3><p>${esc(b || sc.setting || "")}</p></div>
    <div class="tg-fr"><span>${esc(josa(sc.roles?.B || "상대", "과", "와"))} ${f ? "친한 정도" : "첫 만남"}</span>${f ? `<span class="bar"><i style="width:${f}%"></i></span>` : ""}</div>
    <div class="tg-st" role="group" aria-label="단계 고르기">${[1, 2, 3].map((k) => `<button data-st="${k}" class="${k === s ? "on" : ""} ${st >= k ? "got" : ""}" aria-pressed="${k === s}"><span class="s">${"★".repeat(k)}${st >= k ? " ✓" : ""}</span>${STAGE[k][0]}</button>`).join("")}</div>
    <button class="btn primary big tg-go" data-start>▶ 장면 시작하기</button>`;
}
function home(v) {
  if (!ready() || !essentials().length) return;
  const won = claimQuests(), bd = newBadges(), L = lvInfo(), g = GS(), up = g.lv && L.l > g.lv; if (bd.length || g.lv !== L.l) { g.lv = L.l; A.save(); }
  const msg = [up && `레벨 업! Lv.${L.l} ${L.t}`, bd.length && `기념 배지: ${bd.map((b) => b.t).join(", ")}`, won.length && `${won[won.length - 1][0]} · +${won.reduce((a, x) => a + x[1], 0)} XP`].filter(Boolean); if (msg.length) A.toast(msg.join(" · "), 3200);
  const td = A.todayScenario(), es = essentials(), W = T.TOWN_W, H = T.TOWN_H;
  if (!sel || (sel !== "hall" && !findSc(sel))) { sel = td.id; selStage = 0; } else if (sel === "hall" && customs()[0]) sel = customs()[0].id;
  const spotOf = (id) => { const m = SC[id], k = m ? m.spot : "hall", [x, y, , py] = T.spots[k]; return { x: x + ((m && m.dx) || 0), y, py }; };
  const pin = (id, p, nm, stars) => { const s = spotOf(id), on = id === sel || (id === "hall" && !SC[sel]), t = id === td.id || (id === "hall" && !SC[td.id]);
    return `<button class="tg-pin ${on ? "sel" : ""} ${t ? "today" : ""}" data-pin="${id}" style="left:${(s.x / W) * 100}%;top:${(s.py / H) * 100}%" aria-label="${esc(nm)}${stars == null ? "" : `, 별 ${stars}개`}${t ? ", 오늘의 장소" : ""}"><span class="ic">${T.propIcon(p).replace('class="propicon"', 'class="propicon still"')}</span>${t ? '<span class="td">오늘</span>' : ""}<span class="nm">${esc(nm)}</span>${stars == null ? "" : `<span class="st">${starTxt(stars)}</span>`}</button>`; };
  const unseen = es.filter((s) => !g.stars[s.id]).sort((a, b) => spotOf(a.id).x - spotOf(b.id).x);
  const el = document.createElement("section"); el.className = "tg" + (A.S.settings.mapFold ? " fold" : ""); el.setAttribute("aria-label", "동네 지도 게임");
  el.innerHTML = `<div class="tg-hud"><span class="tg-face">${T.meHead()}</span><div class="tg-lv"><b>Lv.${L.l} ${esc(L.t)}</b><div class="tg-xp"><i style="width:${L.pct}%"></i></div><small>다음 레벨까지 ${L.left} XP</small></div>
      <button class="tg-hb" data-book aria-label="스티커북 열기"><svg viewBox="0 0 32 32" aria-hidden="true"><rect x="5" y="4" width="22" height="24" rx="4" fill="#e2574c"/><rect x="5" y="4" width="6" height="24" rx="3" fill="#b23f36"/><path d="m19 10 1.8 3.7 4 .6-2.9 2.8.7 4L19 19.2l-3.6 1.9.7-4-2.9-2.8 4-.6z" fill="#ffd84a"/></svg>${es.filter((s) => g.stars[s.id]).length + BADGES.filter((b) => g.stk[b.id]).length}/${es.length + BADGES.length}</button></div>
    <div class="tg-map"><div class="tg-scroll" tabindex="0" role="region" aria-label="동네 지도(옆으로 밀어 보기)"><div class="tg-world" style="--w:${W};--h:${H}">${townHtml()}${es.map((s) => pin(s.id, SC[s.id].st, SC[s.id].short, g.stars[s.id] || 0)).join("")}${pin("hall", "stickynote:내/상황", "내 상황", null)}<div class="tg-ava">${T.avatar()}</div></div></div>
      <button class="tg-nav l" data-nav="-1" aria-label="왼쪽으로">‹</button><button class="tg-nav r" data-nav="1" aria-label="오른쪽으로">›</button>${unseen.length && unseen.length < es.length ? `<button class="tg-new" data-unseen>안 가 본 곳 ${unseen.length} ›</button>` : ""}</div>
    <div class="tg-place">${placeHtml(td)}</div><div class="tg-qs">${questHtml()}</div><button class="tg-fold" data-fold>${A.S.settings.mapFold ? "동네 지도 펼치기 ⌄" : "지도 접기 ⌃"}</button>`;
  ($("#homeSlot", v) || v).prepend(el);
  const box = $(".tg-scroll", el), ava = $(".tg-ava", el), place = $(".tg-place", el), mh = () => box.clientHeight || 300;
  const put = (id) => { const s = spotOf(id); ava.style.left = (s.x / W) * 100 + "%"; ava.style.top = ((s.y + (s.y < 300 ? 13 : 8)) / H) * 100 + "%"; };
  const look = (id, smooth) => { const left = (spotOf(id).x / H) * mh() - box.clientWidth / 2; box.scrollTo({ left, behavior: smooth && !matchMedia("(prefers-reduced-motion: reduce)").matches ? "smooth" : "auto" }); };
  const nav = () => { const m = box.scrollWidth - box.clientWidth; $('[data-nav="-1"]', el).disabled = box.scrollLeft < 8; $('[data-nav="1"]', el).disabled = box.scrollLeft > m - 8; };
  put(sel); look(sel); nav(); box.onscroll = nav;
  const redraw = () => { place.innerHTML = placeHtml(td); };
  const choose = (id) => {
    const cs = customs(); sel = id === "hall" ? (cs[0] ? cs[0].id : "hall") : id; selStage = 0; SFX.tap(); $$(".tg-pin", el).forEach((x) => x.classList.toggle("sel", x.dataset.pin === id));
    ava.classList.add("walk"); clearTimeout(ava._t); ava._t = setTimeout(() => ava.classList.remove("walk"), 900); put(sel); look(sel, true); redraw();
  };
  el.onclick = (e) => {
    const b = e.target.closest("button"); if (!b || !el.contains(b)) return; const d = b.dataset;
    if (d.pin) choose(d.pin); else if ("unseen" in d) { const x = spotOf(sel).x; choose((unseen.find((s) => spotOf(s.id).x > x) || unseen[0]).id); }
    else if (d.mine) { sel = d.mine; selStage = 0; redraw(); } else if ("new" in d) A.newScenarioSheet();
    else if (d.st) { selStage = +d.st; redraw(); } else if ("start" in d) { const sc = findSc(sel); if (sc) play(sc, selStage); }
    else if (d.nav) box.scrollBy({ left: +d.nav * box.clientWidth * .7, behavior: "smooth" }); else if ("book" in d) book();
    else if ("fold" in d) { A.S.settings.mapFold = !A.S.settings.mapFold; A.save(); el.classList.toggle("fold", A.S.settings.mapFold); b.textContent = A.S.settings.mapFold ? "동네 지도 펼치기 ⌄" : "지도 접기 ⌃"; if (!A.S.settings.mapFold) { look(sel); nav(); } }
    else if (d.q) { if (d.q === "play") { const sc = findSc(sel) || td; play(sc, selStage); } else if (d.q === "cur") A.curSession(); else A.go(d.q); }
  };
}

// ── 장면 플레이: 화면 ─────────────────────────────────────
const IC = {
  x: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>', on: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11"/></svg>', off: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM16 9.5l5 5M21 9.5l-5 5"/></svg>',
  ko: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="M7 14.5h6M16 14.5h1M7 10.5h3M13 10.5h4"/></svg>', mic: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>',
  star: '<path d="M27 5l6.7 13.9 15.2 2.1-11.1 10.6 2.7 15.1L27 39.5l-13.5 7.2 2.7-15.1L5.1 21l15.2-2.1z" stroke-width="3" stroke-linejoin="round"/>',
};
const npc = () => $(".npc[data-role]", G.el), scene = () => $(".gm-scene", G.el), panel = (h) => { const p = $(".gm-panel", G.el); p.className = "gm-panel"; p.innerHTML = h; p.scrollTop = 0; return p; }, answered = () => $(".gm-panel", G.el).classList.add("done");
const mood = (m) => { const n = npc(); if (n) n.dataset.mood = m || "n"; };
const wave = (on) => { const n = npc(); if (n) on ? (n.dataset.wave = "1") : delete n.dataset.wave; };
const subOn = () => A.S.settings.gmSub !== false;
function sub(ko) { G.ko = ko || ""; $(".gm-sub", G.el).textContent = subOn() ? G.ko : ""; }
function bubble(ln, mine) {
  $(".gm-say", G.el)?.remove(); G.said = ln && { en: ln.en, mine: !!mine }; if (!ln) return;
  const b = document.createElement("div"); b.className = "gm-say" + (mine ? " mine" : "");
  b.innerHTML = `<div class="en" lang="en">${A.tappable(ln.en, ln.key, ln.ko)}</div><div class="gm-say-b"><button data-gsay>🔊 듣기</button><button data-gsay="slow" aria-label="느리게 듣기">🐢</button>${A.rvBtn(ln.en, ln.ko)}</div>`;
  $$(".w", b).forEach((w, i) => w.style.setProperty("--i", i)); scene().append(b); fit();
}
/** 긴 말풍선과 소품이 겹치지 않게 소품을 그만큼 줄인다(애니메이션과 상관없는 배치 크기로 잰다) */
function fit() {
  const say = $(".gm-say", G.el), box = $(".gm-props", G.el); if (!box) return; box.style.removeProperty("--less"); box.classList.remove("tight", "gone"); if (!say || !box.children.length) return;
  const btns = $(".gm-say-b", say), low = Math.max(say.offsetHeight, btns ? btns.offsetTop + btns.offsetHeight : 0) + say.offsetTop + 5, w = () => box.firstElementChild.offsetWidth;
  for (let n = 0, less = 0; n < 6; n++) {
    const over = low - box.offsetTop; if (over <= 0) return;
    if (w() <= 56 && !box.classList.contains("tight")) box.classList.add("tight"); else box.style.setProperty("--less", (less += Math.ceil(over)) + "px");   // 더 줄일 수 없으면 이름을 뺀다
  }
  if (low - 12 > box.offsetTop) box.classList.add("gone");
}
function ears() { $(".gm-say", G.el)?.remove(); const b = document.createElement("div"); b.className = "gm-say"; b.innerHTML = '<span class="gm-ears"><i></i><i></i><i></i> 잘 들어 보세요</span>'; scene().append(b); G.said = null; }
function props(ps, quiet) {
  const box = $(".gm-props", G.el); ps = (ps || []).slice(0, 3); box.className = "gm-props" + ["", "", " two", " two three"][ps.length];
  box.innerHTML = ps.map((p) => `<button class="gm-prop" ${p.label ? `data-gprop="${esc(p.label)}" aria-label="${esc(p.label)} 듣기"` : 'tabindex="-1"'}><span class="pic">${T.propIcon(p.id)}</span>${p.label ? `<span class="lb" lang="en">${esc(p.label)}</span>` : ""}</button>`).join("");
  fit(); if (ps.length && !quiet) SFX.pop();
}
function setWx(w) { if (!w || w === G.wx) return; G.wx = w; $(".scn-svg", G.el).dataset.wx = w; rainSound(w === "rain"); }
function floatTxt(t, bad) { const f = document.createElement("div"); f.className = "gm-float" + (bad ? " bad" : ""); f.textContent = t; scene().append(f); setTimeout(() => f.remove(), 1150); }
function prog() { $(".gm-prog", G.el).innerHTML = G.mine.map((i) => `<i class="${G.mark[i] || ""} ${G.now === i ? "now" : ""}"></i>`).join(""); const c = $(".gm-combo", G.el); c.textContent = `🔥 ${G.combo}`; c.classList.toggle("hot", G.combo > 1); }
function love(n) { G.love = Math.max(5, Math.min(100, G.love + n)); $(".gm-name .bar i", G.el).style.width = G.love + "%"; }
const noteBox = (h, k = "") => { const f = $("#gmFb", G.el); if (!f) return; f.innerHTML = `<div class="gm-note ${k}">${h}</div>`; if (k === "no") f.scrollIntoView({ block: "nearest" }); };
function nextBtn(label = "다음 ›", fn = next) {
  const f = $("#gmFb", G.el) || $(".gm-panel", G.el); $("#gmNext", G.el)?.remove();
  f.insertAdjacentHTML("beforeend", `<button class="gm-next" id="gmNext">${label}</button>`); const b = $("#gmNext", G.el); let used = false;
  b.onclick = () => { if (used) return; used = true; SFX.tap(); fn(); }; b.focus({ preventScroll: true }); b.scrollIntoView({ block: "nearest" });
}

const hist = () => (history.state && history.state.gm) || 0;
function guard() { try { for (let n = hist() + 1; n <= 2; n++) history.pushState({ gm: n }, ""); } catch {} }
/** 장면 시작. stage 0 이면 다음에 깰 단계 */
function play(sc, stage = 0) {
  if (!ready() || G || !sc) return;
  const m = meta(sc), mine = sc.lines.map((l, i) => (l.sp === "A" ? i : -1)).filter((i) => i >= 0); if (!mine.length) return;
  G = { sc, m, mine, stage: stage || recStage(sc.id), mark: {}, missed: new Map(), combo: 0, best: 0, love: GS().f[sc.id] || 10, i: -1, now: -1, wx: "none", ev: 0, ear: 0, solved: null, said: null, ko: "" };
  G.steps = buildSteps(); G.gain = Math.max(.8, ([0, 50, 80, 100][G.stage] - G.love) / G.steps.filter((s) => s.t !== "npc" || s.ear).length);
  const el = (G.el = document.createElement("div")); el.className = "gm"; el.id = "gm"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", "장면 게임: " + sc.title);
  const who = sc.roles?.B || "상대", me = String(sc.roles?.A || "").replace(/\s*\(나\)$/, ""), [a, b] = nameOf(sc);
  el.innerHTML = `<div class="gm-top"><button class="gm-ib" data-gx aria-label="그만하기">${IC.x}</button><div class="gm-prog" aria-hidden="true"></div><span class="gm-combo" aria-label="연속 정답"></span>
      <button class="gm-ib" data-gko aria-label="한국어 자막" aria-pressed="${subOn()}">${IC.ko}</button><button class="gm-ib" data-gsnd aria-label="소리" aria-pressed="${soundOn()}">${soundOn() ? IC.on : IC.off}</button></div>
    <div class="gm-body"><div class="gm-scene">${T.stage(m.place, { time: m.time, npc: m.npc, mood: "happy", callName: m.custom ? who.slice(0, 14) : "", label: `${a} 장면 — ${who}` })}
      <div class="gm-props"></div><div class="gm-name"><span>${esc(who)}</span><span class="bar" title="친한 정도"><i style="width:${G.love}%"></i></span></div><div class="gm-sub" aria-live="polite"></div></div><div class="gm-panel" tabindex="-1" aria-live="polite"></div></div>`;
  document.body.append(el); document.documentElement.classList.add("gm-on"); const app = $("#app"); if (app) app.inert = true;
  guard(); prog(); el.onclick = onClick; el.tabIndex = -1; el.focus({ preventScroll: true });
  unlock(); SFX[ENTER[m.place] || "bell"](); wave(true); mood("happy");
  const n = (t) => G.steps.filter((s) => (t === "ear" ? s.ear : s.t === t)).length;
  panel(`<div class="gm-end gm-intro"><h2>${esc(a)}</h2>${b ? `<p>${esc(b)}</p>` : ""}<p class="muted">${esc(sc.setting || "")}</p>
      <ul class="gm-gain">${me && me !== "나" ? `<li>나 <b>${esc(me)}</b></li>` : ""}<li>상대 <b>${esc(who)}</b></li></ul>
      <div class="gm-how"><b>${"★".repeat(G.stage)} ${STAGE[G.stage][0]}</b><span>${["", "상황에 맞는 표현을 골라 대답해요", "조각을 눌러 내 대답을 완성해요", "한국어 뜻을 보고 영어로 말해요"][G.stage]}</span><small>${[`내 대사 ${mine.length}개`, n("ear") && `듣기 ${n("ear")}개`, n("ev") && "돌발 상황 1번"].filter(Boolean).join(" · ")}</small></div></div><div class="gm-fb" id="gmFb"></div>`);
  nextBtn("시작하기 ›", () => { wave(false); next(); });
}
function buildSteps() {
  const { sc, m, mine, stage } = G, L = sc.lines, steps = [];
  // 듣고 뜻 맞히기: 상대 대사 가운데 1~2개(첫 대사 제외). 영어 음성이 있을 때만
  const bs = L.map((l, i) => (l.sp === "B" && l.ko && i > 0 && i < L.length - 1 ? i : -1)).filter((i) => i >= 0), ear = new Set(canHear() && bs.length >= 3 ? shuffle(bs).slice(0, stage === 2 ? 2 : 1) : []);
  // 돌발 상황: 이 장소에서 날 수 있는 일 중 덜 겪은 것
  const seen = GS().ev, pool = EV.filter((e) => (!e.at || e.at.includes(m.place)) && !(T.isCall(m.place) && !(e.at || []).includes(m.place))).map((e) => ({ e, k: (seen[e.id] || 0) + Math.random() * .9 })).sort((a, b) => a.k - b.k);
  const evAt = pool.length && mine.length > 2 ? mine[1 + rnd(mine.length - 2)] : -1;
  L.forEach((l, i) => { steps.push({ t: l.sp === "A" ? "me" : "npc", i, ear: ear.has(i) }); if (i === evAt) steps.push({ t: "ev", e: pool[0].e }); });
  return steps;
}
function next() {
  if (!G || G.over) return; $$(".gm-float", G.el).forEach((x) => x.remove());
  const s = G.steps[++G.i];
  if (s) return ({ npc: stepNpc, me: stepMe, ev: stepEv, again: stepAgain })[s.t](s);
  const left = [...G.missed.entries()].filter(([, x]) => !x.fixed && !x.asked).map(([i]) => i);
  if (left.length) { left.forEach((i) => (G.missed.get(i).asked = true)); G.steps.push({ t: "again", n: left.length }, ...left.map((i) => ({ t: "me", i, again: true }))); return next(); }
  finish();
}
function stepNpc(s) {
  const ln = G.sc.lines[s.i], b = beat(G.sc, G.m, s.i), nx = G.steps[G.i + 1]; setWx(b.wx);
  if (s.ear) return askEar(s, ln, b);
  mood(b.mood); bubble(ln); props(b.props); sub(ln.ko); npcSay(ln.en);
  if (nx && nx.t === "me") { G.i++; stepMe(nx, true); } else { panel('<div class="gm-fb" id="gmFb"></div>'); nextBtn(); }
}
function stepMe(s, keep) {
  const ln = G.sc.lines[s.i], pv = G.sc.lines[s.i - 1]; G.now = s.i; prog();
  if (!keep) {   // 내가 먼저 말하는 차례이거나 '다시 한번': 바로 앞 상대 말을 다시 보여 줌
    const said = pv && pv.sp === "B" ? pv : null; bubble(said); props(said ? beat(G.sc, G.m, s.i - 1).props : [], true); sub(said ? said.ko : ""); mood("happy");
    if (said && s.again) npcSay(said.en);
  }
  (G.stage === 3 ? askSpeak : G.stage === 2 ? askTiles : askPick)(s, ln);
}
function askHead(s, ln, how) {
  const p = beat(G.sc, G.m, s.i).props[0];
  return `<div class="gm-ask"><span class="gm-tag ${s.again ? "again" : ""}">${s.again ? "다시 한번" : "내 차례"}</span><span class="small muted">${s.i || s.again ? how : "먼저 말을 걸어 보세요"}</span></div><div class="gm-askrow">${p ? `<span class="gm-pi">${T.propIcon(p.id)}</span>` : ""}<div class="gm-ko">${esc(ln.ko || "")}</div></div>`;
}

// ── 맞음·틀림 ───────────────────────────────────────────
const PRAISE = ["좋아요!", "딱이에요!", "자연스러워요!", "Sweet as!", "Nice one!", "Spot on!"], HUH = ["Sorry?", "Hmm?", "Come again?", "Sorry, what was that?"];
function hit(first) {
  if (first) { G.combo++; G.best = Math.max(G.best, G.combo); } love(first ? G.gain : G.gain / 2);
  const c = $(".gm-combo", G.el); c.classList.remove("bump"); void c.offsetWidth; if (first) c.classList.add("bump");
  if (first && G.combo >= 3) { SFX.combo(G.combo); floatTxt(`${G.combo} 콤보!`); } else { SFX.ok(); floatTxt(pickOne(PRAISE)); }
  prog();
}
function huh() {
  G.combo = 0; love(-2); SFX.no(); prog(); mood("puzzled"); const w = pickOne(HUH); floatTxt(w, true); npcSay(w); clearTimeout(G.huhT); const g = G;
  G.huhT = setTimeout(() => { if (G === g && npc()?.dataset.mood === "puzzled") mood("happy"); }, 2200);
}
function missLine(s, mine, why) { if (s.miss) return; s.miss = true; if (!s.again && !G.missed.has(s.i)) { G.missed.set(s.i, { mine: mine || "", why: why || "" }); G.mark[s.i] = "miss"; } prog(); }
/** 내 대사가 통하면: 내 말풍선 + 대사 소품 + 상대 반응 */
function right(s, ln, o = {}) {
  const b = beat(G.sc, G.m, s.i), first = !s.miss && !o.helped; clearTimeout(G.huhT);
  if (!s.miss && !G.missed.has(s.i)) G.mark[s.i] = "ok"; if (s.again && !s.skip) { G.missed.get(s.i).fixed = true; G.mark[s.i] = "ok"; }
  hush(); answered(); bubble(ln, true); sub(ln.ko); setWx(b.wx); props(b.props, true); mood(b.mood === "puzzled" ? "happy" : b.mood); hit(first); if (!o.spoken) setTimeout(() => G && G.said && G.said.en === ln.en && mySay(ln.en), 260);
  noteBox(`${ln.key ? `<b lang="en">${esc(ln.key)}</b> — ${esc(ln.keyKo || "")}` : esc(ln.ko || "")}${ln.tip ? `<div class="small" style="margin-top:3px">${esc(ln.tip)}</div>` : ""}`, "ok"); nextBtn();
}

// ── ★ 골라 말하기 ───────────────────────────────────────
function choices(ln, i) {
  const c = cut(ln), alt = (G.m.alt || {})[i], norm = A.norm;
  if (c && alt) return { full: false, o: shuffle([{ t: c.k, ok: 1 }, { t: alt[0], why: alt[2] }, { t: alt[1], why: alt[2] }]) };
  const words = (t) => String(t).split(/\s+/).length;
  if (c && ln.keyKo) {   // 직접 만든 상황: 뜻이 다른 핵심 표현을 오답으로 쓰고 그 뜻을 알려 줌
    const seen = new Set([norm(c.k)]), pool = []; for (const l of [...shuffle(G.sc.lines), ...shuffle(essentials()).flatMap((s) => s.lines)]) { if (l === ln || !l.key || !l.keyKo || seen.has(norm(l.key)) || Math.abs(words(l.key) - words(c.k)) > 2) continue; seen.add(norm(l.key)); pool.push(l); if (pool.length === 2) break; }
    if (pool.length === 2) return { full: false, o: shuffle([{ t: c.k, ok: 1 }, ...pool.map((l) => ({ t: l.key, why: `‘${l.key}’는 “${l.keyKo}”라는 뜻이라 여기에는 안 맞아요.` }))]) };
  }
  const other = shuffle(G.sc.lines.filter((l) => l !== ln && l.sp === "A" && l.en !== ln.en)).slice(0, 2);
  return { full: true, o: shuffle([{ t: ln.en, ok: 1 }, ...other.map((l) => ({ t: l.en, why: `이 말은 “${l.ko}”라는 뜻이에요.` }))]) };
}
const optHtml = (o) => `<div class="gm-opts">${o.map((x, k) => `<button class="gm-opt" data-k="${k}"><span class="n">${k + 1}</span><span ${/[가-힣]/.test(x.t) ? "" : 'lang="en"'}>${esc(x.t)}</span></button>`).join("")}</div>`;
/** 보기 버튼 공통: 틀리면 이유를 보여 주고 그 보기만 끔 */
function bindOpts(o, onOk, onNo) {
  $(".gm-opts", G.el).onclick = (e) => {
    const b = e.target.closest(".gm-opt"); if (!b || b.disabled) return; const x = o[+b.dataset.k];
    if (x.ok) { b.classList.add("ok"); $$(".gm-opt", G.el).forEach((q) => { q.disabled = true; if (q !== b) q.classList.add("dim"); }); onOk(x); }
    else { b.disabled = true; b.classList.add("no"); onNo(x); if (x.why) b.insertAdjacentHTML("beforeend", `<small class="why">${esc(x.why)}</small>`); b.scrollIntoView({ block: "nearest" }); }
  };
}
function askPick(s, ln) {
  const c = cut(ln), q = choices(ln, s.i);
  panel(askHead(s, ln, q.full ? "알맞은 말을 고르세요" : "빈칸에 들어갈 말을 고르세요") + (q.full ? "" : `<div class="gm-line" lang="en" data-en="${esc(ln.en)}" data-ko="${esc(ln.ko || "")}" data-mask="${c.a.length},${c.k.length}">${A.wrapWords(c.a)}<span class="gm-blank">&nbsp;</span>${A.wrapWords(c.b)}</div>`) + optHtml(q.o) + '<div class="gm-fb" id="gmFb"></div>');
  bindOpts(q.o, () => { const bl = $(".gm-blank", G.el); if (bl) bl.textContent = c.k; right(s, ln); }, (x) => { missLine(s, q.full ? x.t : c.a + x.t + c.b); huh(); });
}

// ── ★★ 조각 맞추기 ──────────────────────────────────────
/** 문장을 8조각 안팎으로. 핵심 표현은 잘게, 나머지는 묶어서 */
function chunks(ln) {
  const ws = String(ln.en).split(/\s+/).filter(Boolean), c = cut(ln), from = c ? c.a.split(/\s+/).filter(Boolean).length : -1, to = c ? from + c.k.split(/\s+/).filter(Boolean).length - 1 : -2, kw = to - from + 1;
  const make = (g, kg, punct) => { const out = []; let cur = [], inKey = false; const flush = () => { if (cur.length) out.push(cur.join(" ")); cur = []; };
    ws.forEach((w, i) => { const k = i >= from && i <= to; if (k !== inKey) { flush(); inKey = k; } cur.push(w); if (cur.length >= (k ? kg : g) || (punct && /[.!?,]$/.test(w))) flush(); }); flush(); return out; };
  for (let g = 1; g <= 8; g++) { const t = make(g, kw > 4 ? 2 : 1, g < 5); if (t.length <= 8) return t; }
  return make(5, 3, false);
}
function askTiles(s, ln) {
  const ans = chunks(ln), tiles = ans.map((t, i) => ({ t, i })); let mix = shuffle(tiles); for (let k = 0; k < 6 && mix.length > 2 && mix.every((x, i) => x.t === ans[i]); k++) mix = shuffle(tiles);
  const put = []; let fails = 0, lock = false;
  panel(askHead(s, ln, "조각을 눌러 문장을 완성하세요") + '<div class="gm-build" id="gmBuild"></div><div class="gm-tiles" id="gmTiles"></div><div class="gm-fb" id="gmFb"></div>');
  const B = $("#gmBuild", G.el), R = $("#gmTiles", G.el), tile = (x, cls = "") => `<button class="gm-tile ${cls}" data-t="${x.i}" lang="en">${esc(x.t)}</button>`;
  const draw = (bad = -1) => {
    R.hidden = put.length === ans.length;
    B.innerHTML = put.length ? put.map((x, i) => tile(x, bad >= 0 && i === bad ? "bad" : "")).join("") : '<span class="ph">여기에 순서대로 놓여요</span>';
    const want = fails > 1 && put.every((x, i) => x.t === ans[i]) ? ans[put.length] : null; let lit = false;
    R.innerHTML = mix.map((x) => (put.includes(x) ? tile(x, "gap") : tile(x, want === x.t && !lit ? ((lit = true), "glow") : ""))).join("");
  };
  const check = () => {
    const bad = put.findIndex((x, i) => x.t !== ans[i]), all = put.map((x) => x.t).join(" ");   // all: 순서를 바꿔 놓았어도 맞는 문장이면 통과
    if (bad < 0 || A.orders(ln.en).some((t) => A.similarity(t, all) === 100)) { lock = true; B.classList.add("ok"); R.hidden = true; right(s, ln); return; }
    lock = true; fails++; missLine(s, put.map((x) => x.t).join(" ")); huh(); draw(bad); const g = G;
    noteBox(`${bad ? `앞에서 <b lang="en">${esc(put.slice(0, bad).map((x) => x.t).join(" "))}</b>까지 맞아요. ` : ""}빨간 조각부터 다시 놓아 보세요.${fails > 1 ? " 노란 조각이 힌트예요." : ""}`, "no");
    setTimeout(() => { if (G !== g || !B.isConnected) return; put.length = bad; lock = false; draw(); }, 1000);
  };
  B.onclick = R.onclick = (e) => {
    const b = e.target.closest(".gm-tile"); if (!b || lock) return; const x = tiles[+b.dataset.t], at = put.indexOf(x); SFX.tap();
    if (at >= 0) put.splice(at, 1); else put.push(x); draw(); if (put.length === ans.length) check();
  };
  draw();
}

// ── ★★★ 소리 내어 말하기 ─────────────────────────────────
function askSpeak(s, ln) {
  let fails = 0, helped = false, hint = 0, busy = false, turn = 0; const g = G;
  panel(askHead(s, ln, "영어로 말해 보세요") + `<div class="gm-hintline" id="gmHint" lang="en" hidden></div><div class="gm-mic"><button id="gmMic" aria-label="눌러서 말하기">${IC.mic}</button><span class="small muted">누르고 말하기</span></div><div class="gm-out" id="gmOut"></div>
    <div class="gm-row"><button class="btn" id="gmHintB">💡 힌트</button><button class="btn" id="gmModel">🔊 정답 듣기</button><button class="btn" id="gmTypeB">⌨️ 타자로</button><button class="btn" id="gmSkip" hidden>넘어가기</button></div>
    <div class="gm-type" id="gmType" hidden><textarea rows="2" id="gmIn" aria-label="영어로 쓰기" placeholder="영어로 써 보세요" autocomplete="off" spellcheck="false"></textarea><button class="btn primary" id="gmTypeGo">확인</button></div><div class="gm-fb" id="gmFb"></div>`);
  const q = (id) => $("#" + id, g.el), out = q("gmOut"), alive = () => G === g && out.isConnected;
  const judge = (r, typed) => {
    if (!typed) A.recordSpeak(g.sc, s.i, r.score);
    if (!typed) A.shadowResult(ln, r, "장면 게임 · " + nameOf(g.sc)[0]);
    out.innerHTML = `<span class="tag ${r.score >= 80 ? "good" : "bad"}">${r.score}%</span>${A.hearHtml(r)}`;
    if (r.score >= 80) {
      if (!typed) A.log("shadow"); if (ln.key) A.exprMark(ln.key, ln.keyKo, typed ? "used" : "spoken");
      ["gmMic", "gmHintB", "gmModel", "gmTypeB", "gmSkip"].forEach((k) => (q(k).disabled = true)); q("gmType").hidden = true; $(".gm-mic", g.el).hidden = true; $(".gm-row", g.el).hidden = true; q("gmHint").hidden = true;
      right(s, ln, { helped, spoken: !typed });
    } else { fails++; q("gmSkip").hidden = false; missLine(s, r.text, r.missed.length ? `놓친 단어: ${r.missed.slice(0, 5).join(", ")}` : ""); huh(); noteBox(fails > 1 ? "‘정답 듣기’로 들어 본 뒤 천천히 따라 해 보세요. 어려우면 넘어가도 괜찮아요." : "빨간 낱말을 넣어 한 번 더 말해 볼까요?", "no"); }
  };
  q("gmMic").onclick = async () => {
    if (busy) return; busy = true; hush(); rainSound(false); const b = q("gmMic"), my = ++turn, mine = () => alive() && my === turn; b.disabled = true; b.classList.add("on");
    const free = () => { busy = false; rainSound(G.wx === "rain"); b.classList.remove("on"); if (!$("#gmNext", g.el)) b.disabled = false; }, other = (t) => { out.textContent = t; q("gmType").hidden = false; q("gmSkip").hidden = false; };
    const slow = setTimeout(() => { if (mine()) { turn++; other("마이크 응답이 없어요. 다시 누르거나 타자로 써 보세요."); free(); } }, 24000);
    try { const r = await A.hearSentence(ln.en, out); if (mine()) { if (r) judge(r); else q("gmSkip").hidden = false; } }
    catch (e) { if (mine()) other(e.message || "마이크를 쓸 수 없어요"); }
    finally { clearTimeout(slow); if (mine()) free(); }
  };
  q("gmHintB").onclick = () => { hint++; const h = q("gmHint"); h.hidden = false; h.textContent = hint > 1 && ln.key ? ln.key : A.hintText(ln.en); };
  q("gmModel").onclick = () => { helped = true; mySay(ln.en); const h = q("gmHint"); h.hidden = false; h.textContent = ln.en; };
  q("gmTypeB").onclick = () => { const t = q("gmType"); t.hidden = !t.hidden; if (!t.hidden) q("gmIn").focus(); };
  const typed = () => { const v = q("gmIn").value.trim(); if (v) judge({ ...A.wordDiff(ln.en, v, true), text: v, via: "타이핑" }, true); };
  q("gmTypeGo").onclick = typed; q("gmIn").onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); typed(); } };
  q("gmSkip").onclick = () => { missLine(s, ""); s.skip = true; hush(); bubble(ln, true); sub(ln.ko); props(beat(g.sc, g.m, s.i).props, true); mood("happy"); mySay(ln.en); panel('<div class="gm-fb" id="gmFb"></div>'); noteBox(`<b lang="en">${esc(ln.en)}</b><div>${esc(ln.ko || "")}</div>${s.again ? "" : '<div class="small" style="margin-top:3px">마지막에 한 번 더 나와요.</div>'}`); nextBtn(); };
}

// ── 듣고 뜻 맞히기 · 돌발 상황 ─────────────────────────────
function askEar(s, ln, b) {
  const oth = shuffle(G.sc.lines.filter((l) => l !== ln && l.sp === "B" && l.ko && l.ko !== ln.ko)).slice(0, 2), o = shuffle([{ t: ln.ko, ok: 1 }, ...oth.map((l) => ({ t: l.ko }))]); let miss = false; G.now = -1; prog();
  mood("happy"); ears(); props([]); sub(""); npcSay(ln.en);
  panel(`<div class="gm-ask"><span class="gm-tag">👂 듣기</span></div><div class="gm-ko" style="margin-bottom:10px">${esc(josa(G.sc.roles?.B || "상대", "이", "가"))} 뭐라고 했을까요?</div>${optHtml(o)}<div class="gm-row" style="margin-top:10px"><button class="btn" data-gre>🔊 다시 듣기</button><button class="btn" data-gre="slow">🐢 느리게</button></div><div class="gm-fb" id="gmFb"></div>`);
  $$("[data-gre]", G.el).forEach((x) => (x.onclick = () => npcSay(ln.en, { rate: x.dataset.gre ? .68 : undefined })));
  bindOpts(o, () => { if (!miss) G.ear++; hush(); answered(); mood(b.mood); bubble(ln); props(b.props); sub(ln.ko); hit(!miss); $(".gm-row", G.el)?.remove(); noteBox(`${ln.key ? `<b lang="en">${esc(ln.key)}</b> — ${esc(ln.keyKo || "")}` : "잘 들었어요!"}`, "ok"); nextBtn(); },
    () => { miss = G.slip = true; G.combo = 0; love(-2); SFX.no(); prog(); noteBox("조금 달라요. 천천히 다시 들려줄게요.", "no"); npcSay(ln.en, { rate: .68 }); });
}
function stepEv(s) {
  const e = s.e, o = shuffle(e.o.map(([t, why], i) => ({ t, why, ok: i === 0 }))), wx0 = G.wx; let miss = false; G.now = -1; prog();
  SFX.event(); if (e.shake) { SFX.rumble(); scene().classList.add("shake"); setTimeout(() => G && scene()?.classList.remove("shake"), 1500); }
  const al = document.createElement("div"); al.className = "gm-alert"; al.textContent = "돌발 상황!"; scene().prepend(al); $(".scn-svg", G.el).before(al);
  setWx(e.wx); mood(e.m); bubble(e.say ? { en: e.say } : null); props(e.p ? [{ id: e.p, label: "" }] : [], true); sub(e.mean ? "" : e.ko); if (e.say) npcSay(e.say);
  panel(`<div class="gm-ask"><span class="gm-tag ev">⚡ 돌발 상황</span></div><div class="gm-ko">${esc(e.sit)}</div><p class="muted" style="margin:2px 0 10px">${esc(e.q)}</p>${optHtml(o)}<div class="gm-fb" id="gmFb"></div>`);
  bindOpts(o, (x) => {
    G.ev = 1; G.solved = e.id; al.remove(); fit(); hush(); answered(); hit(!miss); mood("joy");
    if (e.mean) sub(x.t); else { bubble({ en: x.t }, true); sub(""); mySay(x.t); }
    noteBox(esc(e.tip), "ok"); nextBtn("이어서 대화하기 ›", () => { if (e.wx && G.wx !== wx0) setWx(wx0); next(); });
  }, () => { miss = G.slip = true; huh(); });
}
function stepAgain(s) {
  G.now = -1; prog(); bubble(null); props([]); sub(""); mood("happy"); wave(true);
  panel(`<div class="gm-end"><h2>다시 한번!</h2><p class="muted" style="margin:6px 0">놓친 대사 ${s.n}개만 다시 해 볼게요. 맞히면 별을 받을 수 있어요.</p></div><div class="gm-fb" id="gmFb"></div>`); nextBtn("좋아요 ›", () => { wave(false); next(); });
}

// ── 결과 ────────────────────────────────────────────────
const BYE = [["See ya! Have a good one!", "또 봐요! 좋은 하루 보내요!"], ["Catch you later!", "다음에 또 봐요!"], ["Lovely chatting with you!", "얘기 즐거웠어요!"]];
const FRIEND = (n) => (n >= 90 ? "이제 단골 말동무예요" : n >= 70 ? "꽤 편한 사이가 됐어요" : n >= 45 ? "얼굴을 기억해 줘요" : "조금씩 알아 가는 중이에요");
function finish() {
  const g = G, S = A.S, sc = g.sc, d = rec(), c = GS().c, n = g.mine.length, miss = g.missed.size, fixed = [...g.missed.values()].filter((x) => x.fixed).length, first = n - miss, pass = (first + fixed) / n >= .8, perfect = !miss && !g.slip;
  g.over = true; const L0 = lvInfo(), st0 = GS().stars[sc.id] || 0, dk = `speak:${day()}:${sc.id}`, gains = [];
  // 학습 기록: 그날 처음 끝낸 장면은 스피킹 탭의 '완료 기록'과 같게, 다시 하면 내 대사 수만큼
  if (!S.done[dk]) { const k = Math.min(12, sc.lines.length); S.done[dk] = 1; S.done["speak:done:" + sc.id] = day(); A.log("speak", k); gains.push(["장면 완료", k]); } else { A.log("scene", n); gains.push(["다시 플레이", n]); }
  const bonus = [[perfect, "실수 없이", 10], [g.ev, "돌발 상황 해결", 5], [g.best >= 5, `${g.best} 콤보`, 5], [pass && g.stage > 1, "★".repeat(g.stage) + " 도전", g.stage === 3 ? 10 : 5]].filter((x) => x[0]); bonus.forEach(([, t, x]) => gains.push([t, x])); addXp(bonus.reduce((a, x) => a + x[2], 0));
  d.plays = (d.plays || 0) + 1; d.sc = d.sc || {}; d.sc[sc.id] = 1; d.combo = Math.max(d.combo || 0, g.best); d.ev = (d.ev || 0) + g.ev; d.ear = (d.ear || 0) + g.ear; if (perfect) d.perfect = (d.perfect || 0) + 1; if (g.stage > 1 && pass) d.hard = (d.hard || 0) + 1;
  c.plays = (c.plays || 0) + 1; c.combo = Math.max(c.combo || 0, g.best); if (perfect) c.perfect = (c.perfect || 0) + 1; c.ear = (c.ear || 0) + g.ear; if (g.solved) GS().ev[g.solved] = (GS().ev[g.solved] || 0) + 1;
  const st = pass ? Math.max(st0, g.stage) : st0; if (st) GS().stars[sc.id] = st; if (st && !GS().stk[sc.id]) GS().stk[sc.id] = day(); GS().f[sc.id] = Math.max(GS().f[sc.id] || 0, Math.round(g.love));
  // 놓친 대사는 다시 맞혔어도 복습함에(내일부터 나옴)
  for (const [i, x] of g.missed) { const ln = sc.lines[i], alt = (g.m.alt || {})[i]; A.addWrong({ ko: ln.ko, en: ln.en, src: "장면 게임 · " + nameOf(sc)[0] }, x.mine, { why: x.why ? x.why : alt && g.stage < 3 ? alt[2] : ln.key ? `${ln.key} — ${ln.keyKo || ""}` : "", types: [] }); }
  const qs = claimQuests(), bad = newBadges(); qs.forEach((q) => gains.push(q));
  const L1 = lvInfo(), up = L1.l > L0.l; GS().lv = L1.l; A.save();
  const bye = pickOne(BYE), next2 = pass && st < 3 ? st + 1 : 0, short = g.m.short;
  g.now = -1; prog(); $(".gm-alert", g.el)?.remove(); props([]); mood("joy"); wave(true); bubble({ en: bye[0] }); sub(bye[1]); npcSay(bye[0]); setWx("none");
  const rw = (pic, t, s) => `<div>${pic}<b>${t}</b><small>${s}</small></div>`, got = [up && rw(`<span class="tg-face">${T.meHead()}</span>`, `Lv.${L1.l} ${esc(L1.t)}`, "레벨 업!"), st > st0 && rw(stkPic(g.m.st, st), esc(short), st0 ? (st === 3 ? "금색 스티커" : "스티커 ★★") : "새 스티커"), ...bad.map((b) => rw(stkPic(b.p, 3), b.t, "기념 배지"))].filter(Boolean);
  panel(`<div class="gm-end"><div class="gm-stars" role="img" aria-label="별 ${pass ? g.stage : 0}개">${[1, 2, 3].map((k) => `<svg viewBox="0 0 54 54" class="${pass && k <= g.stage ? "on" : "off"}" style="animation-delay:${k * .28}s">${IC.star}</svg>`).join("")}</div>${pass ? `<div class="small muted">${"★".repeat(g.stage)} ${STAGE[g.stage][0]} 통과</div>` : ""}
      <h2>${perfect ? "완벽해요! 전부 한 번에 통했어요" : pass ? `한 번에 통한 대사 ${first}/${n}` : "거의 다 왔어요!"}</h2><p class="muted" style="margin:3px 0 0">${pass ? `${esc(sc.roles?.B || "상대")}: ${FRIEND(g.love)}` : "대사의 80%를 맞히면 별을 받아요. 한 번 더 해 볼까요?"}</p>
      ${got.length ? `<div class="gm-got">${got.join("")}</div>` : ""}<ul class="gm-gain">${gains.map(([t, x]) => `<li>${esc(t)} <b>+${x}</b></li>`).join("")}</ul><div class="gm-lvbar"><b>Lv.${L1.l}</b><div class="tg-xp"><i style="width:${up ? 0 : L0.pct}%"></i></div><span class="muted">+${L1.xp - L0.xp} XP</span></div></div>
    ${miss ? `<div class="gm-lines"><h3>복습함에 넣은 대사 ${miss}</h3>${[...g.missed.keys()].map((i) => { const ln = sc.lines[i]; return `<div class="r"><div lang="en">${A.tappable(ln.en, ln.key, ln.ko)} <button class="act" data-say="${esc(ln.en)}">🔊</button></div><div class="ko">${esc(ln.ko || "")}</div></div>`; }).join("")}</div>` : ""}
    <div class="gm-btns"><button class="gm-next sub" data-grp>🎭 대본 없이 AI와 이어서 대화하기</button>${next2 || !pass ? '<button class="gm-next sub" data-gend>동네로 돌아가기</button>' : ""}</div>
    <div class="gm-main">${next2 ? `<button class="gm-next" data-gagain="${next2}">${"★".repeat(next2)} ${STAGE[next2][0]} 도전 ›</button>` : pass ? '<button class="gm-next" data-gend>동네로 돌아가기</button>' : `<button class="gm-next" data-gagain="${g.stage}">한 번 더 하기 ›</button>`}</div>`).classList.add("fin");
  $(".gm-panel", g.el).focus({ preventScroll: true });
  if (pass) { for (let k = 0; k < g.stage; k++) setTimeout(() => G === g && SFX.star(k), 280 * (k + 1)); if (perfect || st > st0 || up) confetti(); }
  setTimeout(() => { if (G !== g) return; SFX.coin(); const b = $(".gm-lvbar i", g.el); if (b) b.style.width = L1.pct + "%"; }, 1200);
}
function confetti() { const c = document.createElement("div"); c.className = "gm-confetti"; c.innerHTML = times(34, (i) => `<i style="left:${(i * 37) % 100}%;background:${["#f2b33d", "#e2574c", "#4d9de0", "#57a56c", "#8a62a8", "#fff"][i % 6]};animation-delay:${(i % 9) * .09}s"></i>`).join(""); scene().append(c); setTimeout(() => c.remove(), 3200); }

// ── 조작·나가기 ─────────────────────────────────────────
function onClick(e) {
  if (!G) return; const b = e.target.closest("button"); if (!b) return; const d = b.dataset;
  if ("gx" in d) return askExit();
  if ("gsnd" in d) { A.S.settings.sfx = !soundOn(); A.save(); b.innerHTML = soundOn() ? IC.on : IC.off; b.setAttribute("aria-pressed", soundOn()); if (soundOn()) SFX.ok(); else { hush(); rainSound(false); } return; }
  if ("gko" in d) { A.S.settings.gmSub = !subOn(); A.save(); b.setAttribute("aria-pressed", subOn()); sub(G.ko); return; }
  if ("gsay" in d && G.said) return G.said.mine ? A.speak(G.said.en, undefined, d.gsay ? .7 : undefined) : void npcSay(G.said.en, { rate: d.gsay ? .68 : undefined });
  if (d.gprop) return A.speak(d.gprop);
  if (d.gagain) { const { sc } = G; close(true); return play(sc, +d.gagain); }
  if ("gend" in d) return close(); if ("grp" in d) { const { sc } = G; close(); return A.startRoleplay(sc); }
  if ("gstay" in d) return stay(); if ("gquit" in d) return close();
}
const early = () => G.over || (G.i < 2 && !G.missed.size);
function stay() { $(".gm-exit", G.el)?.remove(); guard(); }
function askExit() {
  if (!G) return; if (early()) return close(); if ($(".gm-exit", G.el)) return stay();
  const x = document.createElement("div"); x.className = "gm-exit"; x.innerHTML = '<div role="alertdialog" aria-label="그만할까요?"><h3>여기서 그만할까요?</h3><p>끝까지 가야 별과 경험치를 받아요.</p><div class="gm-btns"><button class="gm-next" data-gstay>계속하기</button><button class="gm-next sub" data-gquit>그만하기</button></div></div>'; G.el.append(x); $("[data-gstay]", x).focus();
}
function close(again) {
  if (!G) return; const g = G; clearTimeout(g.huhT); hush(); rainSound(false); G = null; g.el.remove(); document.documentElement.classList.remove("gm-on"); const app = $("#app"); if (app) app.inert = false;
  if (again) return;   // 이어서 다른 단계를 열 때는 뒤로 가기 칸을 그대로 씀
  const n = hist(); if (n) history.go(-n);
  selStage = 0; A.render(); $(".tg-go, [data-scene]")?.focus({ preventScroll: true });
}
// 휴대폰 '뒤로': 플레이 중이면 확인창을 먼저, 확인창이 떠 있을 때 또 누르면 나감
addEventListener("popstate", () => { if (!G) return; const n = hist(); if (n === 2) return stay(); if (!n || early()) return close(); if (!$(".gm-exit", G.el)) askExit(); });
addEventListener("keydown", (e) => {
  if (!G || !$("#sheet").hidden) return; if (e.key === "Escape") { e.preventDefault(); return askExit(); }
  if (/^(TEXTAREA|INPUT)$/.test(document.activeElement?.tagName || "") || $(".gm-exit", G.el)) return;
  if (/^[1-3]$/.test(e.key)) { const b = $$(".gm-opt", G.el)[+e.key - 1]; if (b && !b.disabled) b.click(); } else if (e.key === "Enter" && document.activeElement?.tagName !== "BUTTON") { const b = $("#gmNext", G.el) ; if (b) { e.preventDefault(); b.click(); } }
});

// ── 스피킹 탭 · AI 역할극 ──────────────────────────────────
function speakView(v, sc) {
  if (!ready() || !sc || !sc.lines?.some((l) => l.sp === "A")) return;
  const head = $(".scn-head", v), m = meta(sc), st = GS().stars[sc.id] || 0, k = recStage(sc.id); if (!head) return;
  head.insertAdjacentHTML("beforebegin", `<button class="sp-scene" data-scene><span style="position:absolute;inset:0">${T.stage(m.place, { time: m.time, mood: "happy", wide: 1 })}</span><span class="in"><span><b>장면으로 겪어 보기</b><small>${st >= 3 ? '<span class="st">★★★</span> 모두 깼어요' : `${st ? `<span class="st">${"★".repeat(st)}</span> 다음은 ` : ""}${"★".repeat(k)} ${STAGE[k][0]}`}</small></span><span class="pl">▶ 플레이</span></span></button>`);
  $("[data-scene]", v).onclick = () => play(sc);
  if (SC[sc.id]) $$("#dlg .line", v).forEach((el) => { const p = beat(sc, m, +el.dataset.i).props[0], b = $(".bubble", el); if (p && b && !$(".hidden-en", b)) b.insertAdjacentHTML("afterbegin", `<span class="ln-prop">${T.propIcon(p.id).replace('class="propicon"', 'class="propicon still"')}</span>`); });
}
/** AI 역할극 위에 붙는 장면: talk(말하기)·mood(표정)·bye(손 흔들기) */
function rpScene(el, sc, text) {
  if (!ready() || !el) return null; const m = text ? { place: T.guess(text), time: "day" } : meta(sc), who = text ? "상대" : sc.roles?.B || "상대"; el.hidden = false;
  el.innerHTML = T.stage(m.place, { time: m.time, npc: m.npc, mood: "happy", wide: 1 }) + `<div class="gm-name"><span>${esc(who)}</span></div>`; const n = $(".npc[data-role]", el);
  let tm = 0; const mouth = (on) => { on ? (n.dataset.talk = "1") : delete n.dataset.talk; };   // 음성이 끝났다는 신호가 안 오는 기기가 있어 글자 수만큼만 말하게 함
  return { mood: (x) => (n.dataset.mood = ["joy", "puzzled", "wow"].includes(x) ? x : "happy"), talk: (text) => { clearTimeout(tm); mouth(!!text); if (text) tm = setTimeout(() => mouth(false), 800 + text.length * 75); }, bye: () => { n.dataset.wave = "1"; n.dataset.mood = "joy"; } };
}

return { autoBeat, init: (app) => { A = app; }, home, play, speakView, rpScene, book, lvInfo, nzTime, chunks, get on() { return !!G; }, _g: () => G };
})();
