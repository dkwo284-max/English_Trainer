// node scripts/check-grading.mjs — 줄임말과 풀어 쓴 말이 같은 답으로 채점되는지
import fs from "node:fs";
import assert from "node:assert";
const src = fs.readFileSync(new URL("../public/assets/app.js", import.meta.url), "utf8");
const line = (re) => src.match(re)[0];
const block = (start) => { const i = src.indexOf(start); assert(i >= 0, start); return src.slice(i, src.indexOf("\n}\n", i) + 3); };
const code = [line(/^const norm = .*$/m), line(/^const ONES = .*$/m), line(/^const TENS = .*$/m), block("function numWords("),
  src.slice(src.indexOf("const CONTR = ["), src.indexOf("function editOk(")), block("function editOk("), block("function similarity("),
  block("function wordDiff("), block("function dictDiff(")].join("\n");
const { toks, similarity, wordDiff, dictDiff, editOk } = new Function("wrapWords", code + "\nreturn { toks, similarity, wordDiff, dictDiff, editOk };")((w) => w);
const SAME = [
  ["We would've missed the ferry if you hadn't driven.", "We would have missed the ferry if you hadn't driven"],
  ["We would have missed the ferry if you had not driven.", "we would've missed the ferry if you hadnt driven"],
  ["I'm sure it's fine.", "I am sure it is fine"], ["She's been here.", "She has been here"],
  ["I'd like a coffee.", "I would like a coffee"], ["I'd gone home.", "I had gone home"],
  ["We can't stay, we won't stay.", "We cannot stay, we will not stay"], ["They're gonna love what we've done.", "They are going to love what we have done"],
  ["The ferry's late.", "The ferry is late"], ["Let's go, you'll see.", "Let us go, you will see"],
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
  ["It's raining again over the whole of the city.", "Its raining again over the whole of the city"]];
for (const [t, h] of WRONG) for (const typed of [true, false]) {
  if (!typed && t.startsWith("It's")) continue;   // 말하기에서는 소리가 같음
  assert(wordDiff(t, h, typed).score < 80, `통과되면 안 됨(${typed ? "타이핑" : "말하기"}): ${h}`); assert(dictDiff(t, h).score < 90, "받아쓰기: " + h); assert(similarity(h, t) < 100, h);
}
for (const [a, b] of [["likes", "liked"], ["moved", "moves"], ["drive", "drove"], ["where", "were"], ["think", "thing"]]) assert(!editOk(a, b), `${a} ≠ ${b}`);
const t = "Can you keep an eye on the kids for me?";
assert(wordDiff(t, "can you keep an eye on kids for me", true).score < 80, "타이핑은 한 단어만 빠져도 다시");
assert(wordDiff(t, "can you keep an eye on kids for me").score >= 80, "말하기에서 관사 하나는 통과");
console.log("grading ok");
