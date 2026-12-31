// node scripts/check-native.mjs — 원어민 문장 체크: 문장 나누기, 맞음·틀림 판정, 서버의 답 정리와 예비 모델 순서
import fs from "node:fs";
import assert from "node:assert";
const read = (f) => fs.readFileSync(new URL("../" + f, import.meta.url), "utf8");
const app = read("public/assets/app.js"), wk = read("worker/index.js");
const line = (s, re) => { const m = s.match(re); assert(m, String(re)); return m[0]; };
const block = (s, start) => { const i = s.indexOf(start); assert(i >= 0, start); return s.slice(i, s.indexOf("\n}\n", i) + 3); };
const cut = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i); assert(i >= 0 && j > i, a); return s.slice(i, j); };

// ── 화면(app.js) ──
const code = [line(app, /^const norm = .*$/m), line(app, /^const ONES = .*$/m), line(app, /^const TENS = .*$/m), block(app, "function numWords("), cut(app, "const CONTR = [", "function editOk("),
  block(app, "function similarity("), line(app, /^const isKo = .*$/m), line(app, /^const SAY_ABBR = .*$/m), line(app, /^const ncFine = .*$/m), line(app, /^const looksBroken = .*$/m), block(app, "function splitSay("), block(app, "function nativeVerdict(")].join("\n");
const { splitSay, nativeVerdict, isKo } = new Function(code + "\nreturn { splitSay, nativeVerdict, isKo };")();

const SPLIT = [
  ["창가 자리로 바꿔도 될까요?", ["창가 자리로 바꿔도 될까요?"]],
  ["오늘 애가 아파서 못 가요. 내일은 갈 수 있을 것 같아요.", ["오늘 애가 아파서 못 가요.", "내일은 갈 수 있을 것 같아요."]],
  ["I went there yesterday. it was so good. We'll go again!", ["I went there yesterday.", "it was so good.", "We'll go again!"]],
  ["I saw Dr. Lee at 7 p.m. yesterday near Queen St. in town.", ["I saw Dr. Lee at 7 p.m. yesterday near Queen St. in town."]],
  ["It opens at 7a.m. every single day.", ["It opens at 7a.m. every single day."]],
  ["It costs 3.5 dollars, e.g. for milk.", ["It costs 3.5 dollars, e.g. for milk."]],
  ["Hi. How are you doing today?", ["Hi. How are you doing today?"]],
  ["I'm really full now. Thank you.", ["I'm really full now. Thank you."]],
  ["네. 알겠어요.", ["네. 알겠어요."]],
  ["I was like... um... not sure about it.", ["I was like... um... not sure about it."]],
  ["She asked \"why?\" and left the room.", ["She asked \"why?\" and left the room."]],
  ["She said \"I'm done.\" Then she left the room.", ["She said \"I'm done.\"", "Then she left the room."]],
  ["1. 우유를 사야 해요\n- I need to buy milk\n\n   \n123", ["우유를 사야 해요", "I need to buy milk"]],
  ["Yes\nNo", ["Yes", "No"]], ["Neither do I. I think we should wait.", ["Neither do I.", "I think we should wait."]],
];
for (const [t, want] of SPLIT) assert.deepEqual(splitSay(t), want, t);
assert.deepEqual(splitSay(""), []); assert.deepEqual(splitSay("... !!"), []);

// 한국어·영어 구분이 서버와 같은지, 나눈 문장 수가 서버가 세는 수와 같은지
const sayRows = new Function(cut(wk, "const sayRows", "const TASKS") + "\nreturn sayRows;")();
for (const t of ["내일 meeting 좀 미룰 수 있을까요?", "I like 김치 very much.", "김치 stew", "ok ㅇㅋ", "BBQ 해요", "Hello", "카톡 me", "나 is", ...SPLIT.map(([t]) => t)])
  for (const r of splitSay(t)) { const [w] = sayRows(r); assert.equal(isKo(r), w.ko, r); assert.equal(sayRows(r).length, 1, r); }

const V = (src, x) => nativeVerdict({ src, isKo: false, ko: "뜻이에요.", errors: [], ...x });
const same = (src, en = src, errors = []) => V(src, { en, fixed: en, errors });
assert.equal(same("I went home.").v, "same");
assert.equal(same("i went home", "I went home.").v, "same", "대문자·마침표만 다름");
assert.equal(same("I would have told you.", "I would've told you.").v, "same", "줄임말만 다름");
assert.equal(same("My favourite colour is grey.", "My favorite color is gray.").v, "same", "철자 방식만 다름");
let r = same("Im going home.", "I'm going home.", [{ wrong: "Im", right: "I'm", note: "", type: "기타" }]);
assert.equal(r.v, "same", "줄임말 부호는 틀린 것이 아님"); assert.equal(r.errors.length, 0);
r = V("I goed home.", { fixed: "I went home.", en: "I went home.", errors: [{ wrong: "goed", right: "went", type: "시제" }] });
assert.equal(r.v, "fix"); assert.equal(r.en, "I went home.");
r = V("I want to change my seat.", { fixed: "I want to change my seat.", en: "Could I switch seats?" }); assert.equal(r.v, "nat");
r = V("I want change my seat.", { fixed: "I want to change my seat.", en: "Could I switch seats?", errors: [{ wrong: "want change", right: "want to change" }] }); assert.equal(r.v, "fix"); assert.equal(r.en, "Could I switch seats?");
r = V("I very like it.", { fixed: "I really like it.", en: "I really like it." }); assert.equal(r.v, "soft", "고칠 곳을 안 적고 문장만 바꾸면 맞다고도 틀렸다고도 하지 않음");
// 고칠 곳만 적고 문장은 그대로 둔 답: 고쳐 넣어 틀린 문장이 복습에 들어가지 않게
r = V("I goed home.", { fixed: "I goed home.", en: "I goed home.", errors: [{ wrong: "goed", right: "went" }] }); assert.deepEqual([r.v, r.en, r.fixed], ["fix", "I went home.", "I went home."]);
r = V("I goed home.", { fixed: "I went home.", en: "I goed home.", errors: [{ wrong: "goed", right: "went" }] }); assert.equal(r.en, "I went home.");
r = V("She is a engineer at a bank.", { fixed: "She is a engineer at a bank.", en: "She is a engineer at a bank.", errors: [{ wrong: "a engineer", right: "an engineer" }] }); assert.equal(r.en, "She is an engineer at a bank.");
r = V("The cat sat.", { fixed: "The cat sat.", en: "The cat sat.", errors: [{ wrong: "at", right: "on" }] }); assert.equal(r.v, "same", "문장에 없는 말을 틀렸다고 하면 버림(cat 안의 at 도 아님)");
r = V("We discussed about it.", { fixed: "We discussed about it.", en: "We discussed about it.", errors: [{ wrong: "about", right: "" }] }); assert.equal(r.en, "We discussed it.", "빼야 할 말");
assert.equal(V("Its raining.", { fixed: "It's raining.", en: "It's raining.", errors: [{ wrong: "Its", right: "It's" }] }).v, "fix", "its 와 it's 는 다른 말");
assert.equal(V("He likes it.", { fixed: "He liked it.", en: "He liked it.", errors: [{ wrong: "likes", right: "liked", type: "시제" }] }).v, "fix", "시제가 다르면 틀린 것");
// 고칠 말이 줄여져 있으면("...") 문장에 끼워 넣지 않음
const gap = [{ wrong: "I very enjoyed", right: "I enjoyed... very much", type: "어순" }], bad = "I very enjoyed the concert.";
assert.equal(V(bad, { fixed: bad, en: bad, errors: gap }), null, "고친 문장이 없으면 깨진 답");
r = V(bad, { fixed: bad, en: "I really enjoyed the concert.", errors: gap }); assert.deepEqual([r.v, r.en, r.fixed], ["fix", "I really enjoyed the concert.", "I really enjoyed the concert."]);
r = V(bad, { fixed: "I enjoyed the concert very much.", en: "I really enjoyed the concert.", errors: gap }); assert.deepEqual([r.v, r.fixed], ["fix", "I enjoyed the concert very much."]);
for (const x of [undefined, {}, { en: "Hi there." }, { en: "안녕", ko: "안녕" }]) assert.equal(nativeVerdict({ ...x, src: "Hi.", isKo: false }), null);
r = nativeVerdict({ src: "집에 갔어요", isKo: true, ko: "집에 갔어요.", en: "I went home.", fixed: "x", errors: [{ wrong: "a", right: "b" }] }); assert.deepEqual([r.v, r.errors.length, r.fixed], ["ko", 0, ""]);

// ── 서버(worker/index.js) ──
const { relay, fixNative } = new Function([cut(wk, "const HAN = ", "const VALID"), cut(wk, "function relay(", "async function askNative")].join("\n") + "\nreturn { relay, fixNative };")();
const W = (ms, v, bad) => () => new Promise((a, b) => setTimeout(() => (bad ? b(new Error(v)) : a(v)), ms));
let started = 0; const cnt = (f) => () => { started++; return f(); };
assert.equal(await relay([[W(10, "a"), 60], [cnt(W(5, "b")), 0]]), "a"); assert.equal(started, 0, "첫 답이 빠르면 예비는 부르지 않음");
assert.equal(await relay([[W(5, "x", 1), 5000], [W(10, "b"), 0]]), "b", "실패하면 바로 예비");
assert.equal(await relay([[W(400, "a"), 40], [W(20, "b"), 0]]), "b", "느리면 예비가 먼저");
assert.equal(await relay([[W(90, "a"), 30], [W(500, "b"), 0]]), "a", "느려도 첫 답이 먼저 오면 첫 답");
await assert.rejects(relay([[W(5, "e1", 1), 40], [W(5, "e2", 1), 0]]), /e1 \/ e2/);
const rows = sayRows("내일 봐요\nI goed home.");
const good = [{ n: 1, fixed: "See you tomorrow.", en: "See you tomorrow.", ko: "내일 봐요.", errors: [{ wrong: "내일", right: "tomorrow" }], key: "see you", keyKo: "봐요", alts: [{ en: "See you tomorrow!", ko: "내일 봐요!" }, { en: "Catch you tomorrow.", ko: "내일 봐요.", when: "친한 사이" }], score: 10 },
  { n: 2, fixed: "I went home.", en: "I went home.", ko: "집에 갔어요요.", errors: [{ wrong: "goed", right: "went", note: "과거형은 went예요.", type: "시제" }, { wrong: "a", right: "a" }], score: "9" }];
const f = fixNative({ items: good }, rows);
assert.equal(f[0].errors.length, 0, "한국어 줄에는 고칠 곳이 없음"); assert.equal(f[0].alts.length, 1, "같은 문장인 다른 표현은 버림"); assert.equal(f[1].ko, "집에 갔어요."); assert.equal(f[1].errors.length, 1);
assert.equal(fixNative(good, rows).length, 2, "목록만 와도 읽음"); assert.equal(fixNative(good.slice(0, 1), rows), null, "한 문장이라도 빠지면 다음 모델로");
assert.equal(fixNative([{ n: 1, en: "내일 see", ko: "봐요" }], rows.slice(0, 1)), null, "영어 칸에 한국어가 섞이면 버림");
for (const x of [null, "x", { items: [null, 3] }, {}]) assert.equal(fixNative(x, rows), null);
console.log("native ok");
