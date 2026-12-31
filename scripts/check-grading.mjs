// node scripts/check-grading.mjs — 줄임말과 풀어 쓴 말이 같은 답으로 채점되는지
import fs from "node:fs";
import assert from "node:assert";
const src = fs.readFileSync(new URL("../public/assets/app.js", import.meta.url), "utf8");
const line = (re) => src.match(re)[0];
const block = (start) => { const i = src.indexOf(start); assert(i >= 0, start); return src.slice(i, src.indexOf("\n}\n", i) + 3); };
const code = [line(/^const norm = .*$/m), line(/^const ONES = .*$/m), line(/^const TENS = .*$/m), block("function numWords("),
  src.slice(src.indexOf("const CONTR = ["), src.indexOf("function editOk(")), block("function editOk("), block("function similarity("),
  block("function wordDiff("), block("function dictDiff(")].join("\n");
const { toks, similarity, wordDiff, dictDiff } = new Function("wrapWords", code + "\nreturn { toks, similarity, wordDiff, dictDiff };")((w) => w);
const SAME = [
  ["We would've missed the ferry if you hadn't driven.", "We would have missed the ferry if you hadn't driven"],
  ["We would have missed the ferry if you had not driven.", "we would've missed the ferry if you hadnt driven"],
  ["I'm sure it's fine.", "I am sure it is fine"], ["She's been here.", "She has been here"],
  ["I'd like a coffee.", "I would like a coffee"], ["I'd gone home.", "I had gone home"],
  ["We can't stay, we won't stay.", "We cannot stay, we will not stay"], ["They're gonna love what we've done.", "They are going to love what we have done"],
  ["The ferry's late.", "The ferry is late"], ["Let's go, you'll see.", "Let us go, you will see"],
  ["Its wheels don't turn.", "It's wheels do not turn"],
];
for (const [a, b] of SAME) {
  assert.equal(similarity(b, a), 100, `similarity: ${a} / ${b} → ${toks(a)} | ${toks(b)}`);
  assert.equal(similarity(a, b), 100, `similarity 반대: ${a}`);
  for (const [t, h] of [[a, b], [b, a]]) { assert.equal(wordDiff(t, h).score, 100, `wordDiff: ${t} / ${h}`); assert.equal(wordDiff(t, h).missed.length, 0, t); assert.equal(dictDiff(t, h).score, 100, `dictDiff: ${t} / ${h}`); }
}
assert(similarity("We would missed the ferry", "We would've missed the ferry") < 95, "have 를 빼면 틀림");
assert.deepEqual(wordDiff("We would've missed it.", "we would missed it").missed, ["would've"]);
assert(similarity("I am going", "I was going") < 95);
console.log("grading ok");
