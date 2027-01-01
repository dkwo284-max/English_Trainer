// node scripts/check-blank.mjs — 학교 표현의 빈칸 문제: 빈칸에 들어갈 말만 채점하는지 (school.js 의 judge·filled)
import fs from "node:fs"; import assert from "node:assert";
const read = (f) => fs.readFileSync(new URL("../public/" + f, import.meta.url), "utf8"), src = read("assets/app.js");
const line = (re) => src.match(re)[0], cut = (a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); assert(i >= 0 && j > i, a); return src.slice(i, j); }, fn = (a) => cut(a, "\n}\n") + "\n}\n";
const A = new Function([line(/^const esc = .*$/m), line(/^const norm = .*$/m), line(/^const ONES = .*$/m), line(/^const TENS = .*$/m), fn("function numWords("), cut("const CONTR = [", "function editOk("), fn("function editOk("),
  line(/^const WORD_RE = .*$/m), fn("function wrapWords("), fn("function oneOff("), fn("function similarity("), cut("const orders = (() => {", "\n})();\n") + "\n})();\n", line(/^const justMoved = .*$/m), fn("function wordDiff("), fn("function diffWith(")].join("\n") + "\nreturn { esc, norm, toks, wordToks, editOk, slip, wrapWords, oneOff, orders, justMoved, wordDiff };")();
const w = {}; new Function("window", read("data/school.js"))(w); new Function("window", "document", "addEventListener", read("assets/school.js"))(w, {}, () => {});
const X = w.ETSchool; X.init({ ...A, S: { cur: { items: {} }, school: {} } });
const by = (id) => X.items.find((x) => x.id === id), of = (raw) => { const x = X.items.find((y) => y.raw === raw); assert(x, "없는 예문: " + raw); return x; };

// 1) 모든 표현: 빈칸만·문장 전체·한쪽만 같이 써도 100%, 적혀 있는 말은 색을 칠하지 않음. 빈칸 말을 하나 빼거나 엉뚱한 말을 더 쓰면 틀림
let moved = 0;
for (const x of X.items) {
  const [a, b] = x.raw.split(/\[[^\]]*\]/), k = x.key, ks = k.split(/\s+/);
  for (const t of [k, a + k + b, k + b, a + k, A.toks(a + k + b).join(" ")]) for (const typed of [true, false]) {   // 마지막은 줄임말을 모두 풀어 쓴 문장
    const j = X.judge(x, t, typed); assert(j.ok && j.score === 100 && !j.missed.length && !j.note, `맞는 답인데 틀림(${typed ? "타이핑" : "말하기"}): ${x.raw} ← ${t}`);
    assert(!j.html.includes("dw-miss"), x.raw);
  }
  if (/[A-Za-z]/.test(a + b)) assert(X.judge(x, k, true).html.includes("dw-q"), "적혀 있는 말의 색: " + x.raw);
  for (const t of A.orders(x.x)) { const j = X.judge(x, t, true); assert(j.ok && j.score === 100 && !j.html.includes("dw-miss"), `순서만 바꿔 문장을 통째로 쓴 것: ${x.raw} ← ${t}`); moved++; }
  for (const t of [...(ks.length > 1 ? [ks.slice(1).join(" "), ks.slice(0, -1).join(" ")] : []), k + " banana", "banana " + k, `${ks[0]} banana ${ks.slice(1).join(" ")}`, /[A-Za-z]/.test(a) ? a : "banana"]) assert(!X.judge(x, t, true).ok, `틀린 답인데 통과: ${x.raw} ← ${t}`);
}

// 2) 낱낱의 경우. [표현 id, 쓴 말, 맞나, 타이핑인가, 문장 전체 훈련인가]
const CASES = [
  ["h2a-01", "take her for granted", 1], ["h2a-01", "Don't take her for granted.", 1], ["h2a-01", "Dont take her for granted", 1],                       // Don't 는 써도 안 써도 됨
  ["h2a-01", "take him for granted", 1], ["h2a-01", "take them for granted", 1], ["m2b-02", "ask them out", 1], ["w4a-04", "set him up for success", 1],   // '걔'는 him·her·them
  ["c4a-07", "give him credit", 0],                                                                                                                      // 뒷문장이 She 라서 her 만
  ["h2a-01", "do not take her for granted", 1], ["h2a-01", "DO NOT TAKE HER FOR GRANTED", 1], ["h2a-01", "not take her for granted", 0], ["h2a-01", "We don't take her for granted", 0],   // 적혀 있는 말을 풀어 쓴 것
  ["h2a-01", "take her granted", 0], ["h2a-01", "took her for granted", 0], ["h2a-01", "take he for granted", 0], ["h2a-01", "Don't", 0], ["h2a-01", "", 0],
  ["h2a-01", "Do take her for granted", 0], ["h2a-01", "I take her for granted", 0], ["h2a-01", "take her for granted it", 0],                              // 뜻이 달라지는 말을 더 씀
  ["h2a-01", "take her for granted", 1, false], ["h2a-01", "down take her for granted", 1, false], ["h2a-01", "don't took her for granted", 0, false],      // 말하기: 잘못 들은 말은 봐주고 시제는 봄
  ["h2a-01", "take her for granted", 1, true, true], ["h2a-01", "Don't take her for granted", 1, true, true], ["h2a-01", "Do take her for granted", 0, true, true], ["h2a-01", "Don't take her granted", 0, true, true],
];
for (const [id, t, ok, typed = true, whole = false] of CASES) assert.equal(X.judge(by(id), t, typed, whole).ok, !!ok, `${typed ? "타이핑" : "말하기"}${whole ? "(훈련)" : ""}: ${by(id).raw} ← “${t}”`);
for (const [raw, t] of [["[Can I have some]? It looks yummy.", "Can I have some it"], ["[Don't touch that]! It's hot.", "Don't touch that it"], ["[Can I have some]? It looks yummy.", "Can I have some looks"]]) assert(!X.judge(of(raw), t, true).ok, `옆 문장의 말과 우연히 겹침: ${raw} ← ${t}`);
{ const j = X.judge(by("h2a-01"), "overlook her", true); assert.deepEqual(j.missed, ["take", "for", "granted"]); assert(!/dw-miss[^<]*<[^>]*>Don/.test(j.html) && j.note.includes("빈칸"), "적혀 있는 말은 틀린 말로 세지 않음"); }
assert(X.judge(by("h2a-01"), "Do take her for granted", true).note.includes("더 쓴 말을 빼"));

// 3) AI 로 확인할 때는 빈칸에 끼운 문장 전체를 보냄
for (const [raw, t, full] of [["Don't [take her for granted].", "overlook her", "Don't overlook her."], ["Don't [take her for granted].", "Don't overlook her", "Don't overlook her."], ["I can't [put up with] the noise.", "can't bear the noise", "I can't bear the noise."],
  ["You have to [give her credit]. She never gave up.", "praise her", "You have to praise her. She never gave up."], ["[Can I have some]? It looks yummy.", "Could I try it?", "Could I try it? It looks yummy."], ["[When it comes to] cooking, he's the expert.", "He's the expert as far as cooking goes", "He's the expert as far as cooking goes"]]) assert.equal(X.filled({ raw }, t), full);
// 4) 빈칸 안에서 낱말의 자리만 바꿔도 맞는 말, 낱말은 다 맞고 순서가 틀린 말
for (const [raw, t, ok] of [["[Put your hand up] if you know the answer.", "Put up your hand", 1], ["[Put your hand up] if you know the answer.", "Put hand your up", 0]]) { const j = X.judge(of(raw), t, true); assert.equal(j.ok, !!ok, `${raw} ← ${t}`); assert.equal(j.ok ? j.swap : j.moved, true, t); }
console.log(`blank ok (표현 ${X.items.length}, 순서를 바꾼 문장 ${moved})`);
