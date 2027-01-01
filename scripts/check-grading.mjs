// node scripts/check-grading.mjs — 줄임말을 풀어 쓴 말, 순서만 바꾼 문장이 같은 답으로 채점되는지. 시제·낱말이 다르면 틀리는지
import fs from "node:fs";
import assert from "node:assert";
const src = fs.readFileSync(new URL("../public/assets/app.js", import.meta.url), "utf8");
const line = (re) => src.match(re)[0];
const block = (start) => { const i = src.indexOf(start); assert(i >= 0, start); return src.slice(i, src.indexOf("\n}\n", i) + 3); };
const code = [line(/^const norm = .*$/m), line(/^const ONES = .*$/m), line(/^const TENS = .*$/m), block("function numWords("),
  src.slice(src.indexOf("const CONTR = ["), src.indexOf("function editOk(")), block("function editOk("), block("function similarity("),
  src.slice(src.indexOf("const orders = (() => {"), src.indexOf("\n})();\n", src.indexOf("const orders = (() => {")) + 7), line(/^const justMoved = .*$/m),
  block("function wordDiff("), block("function diffWith("), block("function dictDiff(")].join("\n");
const { toks, similarity, wordDiff, dictDiff, editOk, orders } = new Function("wrapWords", code + "\nreturn { toks, similarity, wordDiff, dictDiff, editOk, orders };")((w) => w);
const SAME = [
  ["We would've missed the ferry if you hadn't driven.", "We would have missed the ferry if you hadn't driven"],
  ["We would have missed the ferry if you had not driven.", "we would've missed the ferry if you hadnt driven"],
  ["I'm sure it's fine.", "I am sure it is fine"], ["She's been here.", "She has been here"],
  ["I'd like a coffee.", "I would like a coffee"], ["I'd gone home.", "I had gone home"],
  ["We can't stay, we won't stay.", "We cannot stay, we will not stay"], ["They're gonna love what we've done.", "They are going to love what we have done"],
  ["The ferry's late.", "The ferry is late"], ["Let's go, you'll see.", "Let us go, you will see"],
  ["I'd never seen snow before.", "I had never seen snow before"], ["I'd never do that.", "I would never do that"], ["If I'd bought that house, I'd be rich now.", "If I had bought that house, I would be rich now"], ["She'd left her phone at home.", "She had left her phone at home"],   // 사이에 부사가 있거나 과거형과 같은 과거분사
  ["She's just left.", "She has just left"], ["He's really come out of his shell.", "He has really come out of his shell"], ["It's sold out.", "It is sold out"],
  ["The colour of the centre is grey.", "The color of the center is gray"], ["He's been there, she'd gone.", "He has been there, she had gone"],
];
for (const [a, b] of SAME) {
  assert.equal(similarity(b, a), 100, `similarity: ${a} / ${b} → ${toks(a)} | ${toks(b)}`);
  assert.equal(similarity(a, b), 100, `similarity 반대: ${a}`);
  for (const [t, h] of [[a, b], [b, a]]) { assert.equal(wordDiff(t, h).score, 100, `wordDiff: ${t} / ${h}`); assert.equal(wordDiff(t, h).missed.length, 0, t); assert.equal(dictDiff(t, h).score, 100, `dictDiff: ${t} / ${h}`); }
}
assert(similarity("We would missed the ferry", "We would've missed the ferry") < 95, "have 를 빼면 틀림");
assert.deepEqual(wordDiff("We would've missed it.", "we would missed it").missed, ["would've"]);
assert(similarity("I am going", "I was going") < 95);
// 시제·동사 형태가 다르면 틀림 (타이핑·말하기·받아쓰기 모두)
const WRONG = [["She likes the old house on the hill very much.", "She liked the old house on the hill very much"], ["I drive to work every single day of the week.", "I drove to work every single day of the week"],
  ["We would have missed the ferry without you there.", "We would missed the ferry without you there"], ["He walked home after the long meeting last night.", "He walks home after the long meeting last night"],
  ["I'd gone home before the rain started to fall.", "I would gone home before the rain started to fall"], ["He's happy with the new plan for the garden.", "He has happy with the new plan for the garden"],
  ["It's raining again over the whole of the city.", "Its raining again over the whole of the city"], ["I'd never seen snow before I came to live here.", "I would never seen snow before I came to live here"], ["He's having a sick day at home with the kids.", "He has having a sick day at home with the kids"]];
for (const [t, h] of WRONG) for (const typed of [true, false]) {
  if (!typed && t.startsWith("It's")) continue;   // 말하기에서는 소리가 같음
  assert(wordDiff(t, h, typed).score < 80, `통과되면 안 됨(${typed ? "타이핑" : "말하기"}): ${h}`); assert(dictDiff(t, h).score < 90, "받아쓰기: " + h); assert(similarity(h, t) < 100, h);
}
for (const [a, b] of [["likes", "liked"], ["moved", "moves"], ["drive", "drove"], ["where", "were"], ["think", "thing"]]) assert(!editOk(a, b), `${a} ≠ ${b}`);
const t = "Can you keep an eye on the kids for me?";
assert(wordDiff(t, "can you keep an eye on kids for me", true).score < 80, "타이핑은 한 단어만 빠져도 다시");
assert(wordDiff(t, "can you keep an eye on kids for me").score >= 80, "말하기에서 관사 하나는 통과");

// 순서만 바꾼 문장도 맞음 (타이핑·말하기)
const MOVED = [
  ["If I'd known, I would have come earlier.", "I would have come earlier if I had known"], ["We would've missed the ferry if you hadn't driven.", "If you hadn't driven, we would have missed the ferry"], ["If I were you, I'd take the job.", "I would take the job if I were you"],
  ["Switch off the heater before you leave.", "Before you leave, switch the heater off"], ["By the time I woke up, everyone had gone.", "Everyone had gone by the time I woke up"], ["Let me know if you need anything.", "If you need anything, let me know"],   // 절
  ["We went to Piha last weekend.", "Last weekend we went to Piha"], ["The bus leaves at 7:40 tomorrow.", "The bus leaves tomorrow at 7:40"], ["I'm meeting Sarah for lunch tomorrow.", "I'm meeting Sarah tomorrow for lunch"],   // 때
  ["Can we get the bill, please?", "Can we please get the bill"], ["Put your toys away, please.", "Please put away your toys"], ["Actually, I changed my mind. I'll have the pie.", "I actually changed my mind. I'll have the pie"], ["Mum, I'm hungry. What's for dinner?", "I'm hungry, Mum. What's for dinner?"],   // 곁들인 말
  ["Can you turn on the light? It's dark in here.", "Can you turn the light on? It's dark in here"], ["I usually drop the kids off at eight.", "I usually drop off the kids at eight"], ["I usually wake up around six.", "Usually I wake up around six"], ["She's grown out of her shoes already.", "She has already grown out of her shoes"],   // 구동사·부사
];
for (const [t, h] of MOVED) { for (const typed of [true, false]) { const d = wordDiff(t, h, typed); assert(d.score === 100 && d.swap && !d.missed.length && !d.note, `순서만 바꾼 문장: ${t} ← ${h} (${d.score})`); } assert(dictDiff(t, h).score < 90, "받아쓰기는 들은 순서대로: " + h); }
// 순서를 바꿔 썼어도 시제·낱말이 틀리면 틀림. 뜻이 달라지거나 틀린 순서도 틀림
for (const [t, h] of [["If I'd known, I would have come earlier.", "I would have came earlier if I had known"], ["If I'd known, I would have come earlier.", "I would come earlier if I knew"], ["If I'd known, I would have come earlier.", "If I would have come earlier, I had known"], ["If I'd known, I would have come earlier.", "I would have come earlier"],
  ["Switch off the heater before you leave.", "Before you leave, switch the heater of"], ["How was your day?", "How your day was?"], ["I usually drop the kids off at eight.", "I drop usually the kids off at eight"], ["Turn it off before you go to bed.", "Turn off it before you go to bed"], ["You need to take turns on the swing.", "You need to take turns the swing on"],
  ["I'll only step in if you need me.", "If you need me, I'll only step in"], ["I don't know when he arrives.", "When he arrives, I don't know"], ["Don't take it personally.", "Personally, don't take it"]]) { const d = wordDiff(t, h, true); assert(d.score < 80 && d.note, `통과되면 안 됨: ${t} ← ${h} (${d.score})`); }
assert.deepEqual(wordDiff("If I'd known, I would have come earlier.", "I would have came earlier if I had known", true).missed, ["come"], "바꿔 쓴 순서에서 틀린 말만 표시");
assert(wordDiff("How was your day?", "How your day was?", true).moved && !wordDiff("How was your day?", "How is your day?", true).moved, "낱말은 다 맞고 순서만 다름");
// AI로 확인: 맞다고 했고 낱말을 고치지 않았을 때만 통과(순서만 다듬어 적은 것은 통과)
{ let said; const aiAccept = new Function("ai", "sleep", "looksBroken", "wrapWords", code + "\n" + block("async function aiAccept(") + "\nreturn aiAccept;")(async () => said, () => new Promise(() => {}), () => false, (w) => w);
  for (const [ok, mine, corrected, want] of [[true, "We need milk also", "We need milk also.", true], [true, "We need milk also", "We also need milk.", true], [true, "I would, if I had known, have come earlier", "I would have come earlier if I'd known.", true], [true, "I go there yesterday", "I went there yesterday.", false], [true, "I bought new phone", "I bought a new phone.", false], [false, "I don't know what is it", "I don't know what it is.", false], [false, "We need milk also", "", false]]) { said = { ok, corrected, why: "" }; for (const auto of [true, false]) assert.equal((await aiAccept("", "", mine, "", auto)).ok, want, `AI 확인: ${mine} → ${corrected}`); } }
// 만들어 낸 문장은 모범 답안과 낱말이 모두 같아야 함
{ const w = {}, all = new Set(), walk = (v) => { if (typeof v === "string") { if (/^["“]?[A-Z].*[a-z].*[.!?]["”]?$/.test(v) && !/[가-힣]/.test(v)) all.add(v.replace(/\s*\/\s*/g, " ").replace(/[[\]]/g, "")); } else if (v && typeof v === "object") Object.values(v).forEach(walk); };
  for (const f of ["school", "curriculum", "scenarios", "monologues", "drills", "tenses"]) new Function("window", fs.readFileSync(new URL(`../public/data/${f}.js`, import.meta.url), "utf8"))(w);
  walk(w); let n = 0; const bag = (t) => t.toLowerCase().replace(/[^a-z0-9ā-ū'’ ]/g, " ").split(/\s+/).filter(Boolean).sort().join(" ");
  for (const t of all) for (const o of orders(t)) { n++; assert.equal(bag(o), bag(t), `낱말이 달라짐: ${t} → ${o}`); assert(/^["“]?[A-Z]/.test(o) && !/\bi\b|  | [,.!?]|,,/.test(o), `모양: ${o}`); }
  assert(all.size > 1500 && n > 400, `${all.size} ${n}`); console.log(`grading ok (문장 ${all.size}, 순서를 바꾼 문장 ${n})`); }
