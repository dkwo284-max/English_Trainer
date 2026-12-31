// node scripts/check-marks.mjs — 틀린 말 색 표시, 단어 복습의 빈칸·판정, 복습 예보 계산이 맞는지
import fs from "node:fs";
import assert from "node:assert";
const src = fs.readFileSync(new URL("../public/assets/app.js", import.meta.url), "utf8");
const line = (re) => src.match(re)[0];
const block = (start) => { const i = src.indexOf(start); assert(i >= 0, start); return src.slice(i, src.indexOf("\n}\n", i) + 3); };
const cut = (a, b) => { const i = src.indexOf(a); assert(i >= 0, a); return src.slice(i, src.indexOf(b, i)); };
const code = [line(/^const esc = .*$/m), line(/^const norm = .*$/m), line(/^const ONES = .*$/m), line(/^const TENS = .*$/m), block("function numWords("), cut("const CONTR = [", "function editOk("), block("function similarity("),
  line(/^const WORD_RE = .*$/m), block("function wrapWords("), block("function fixMarks("), block("function bases("), block("function wordHits("), block("function wordAsk("), block("function oneOff("), block("function wordCheck("),
  line(/^const REVIEW_DAILY_CAP = .*$/m), line(/^const hasKo = .*$/m), block("function rvForecast(")].join("\n");
const make = (S = { wrong: [] }, now = "2027-01-01", left = 20) => new Function("S", "today", "addDays", "reviewLeftToday", code + "\nreturn { fixMarks, wordAsk, wordCheck, rvForecast };")(S, () => now,
  (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10), () => left);
const { fixMarks, wordAsk, wordCheck } = make();

// ── 틀린 말 [-…-], 고친 말 {+…+}, 빠진 자리 __ ──
const show = (h) => h.replace(/<span class="w"[^>]*>([^<]*)<\/span>/g, "$1").replace(/<del class="dw-miss">(.*?)<\/del>/g, "[-$1-]").replace(/<ins class="dw-miss">(.*?)<\/ins>/g, "{+$1+}").replace(/<span class="dw-gap"[^>]*><\/span>/g, "__").replace(/&#39;/g, "'");
for (const [mine, fixed, old, fix] of [
  ["I goed to dairy yesterday.", "I went to the dairy yesterday.", "I [-goed-] to __ dairy yesterday.", "I {+went+} to {+the+} dairy yesterday."],
  ["I am agree with you.", "I agree with you.", "I [-am-] agree with you.", "I agree with you."],
  ["I go there if I have time.", "I'd go there if I had time.", "[-I-] go there if I [-have-] time.", "{+I'd+} go there if I {+had+} time."],
  ["I would have told you.", "I would've told you.", "I would have told you.", "I would've told you."],          // 줄임말은 틀린 것이 아님
  ["my favourite colour is gray", "My favorite color is grey.", "my favourite colour is gray", "My favorite color is grey."],   // 대소문자·마침표·철자 방식도
  ["I very like it", "I really like it.", "I [-very-] like it", "I {+really+} like it."],
]) { const r = fixMarks(mine, fixed); assert.deepEqual([show(r.old), show(r.fix)], [old, fix], mine); }
const far = fixMarks("I want to change my seat to the window seat.", "Any chance of swapping for one beside the glass?");
assert(far.much && !/dw-miss/.test(far.old + far.fix), "거의 새로 쓴 문장은 색을 칠하지 않음");
assert.deepEqual(fixMarks("He need  pen.", "He needs a pen.").edits, [["need", "needs a"]], "실수 노트의 '자주 고친 말'");
assert(!/<script/.test(fixMarks("<script>x</script> it", "I like it").old), "쓴 글은 글자로만");

// ── 단어 복습: 예문에서 찾은 자리와 판정 ──
const W = (w, ex, o = {}) => wordAsk({ id: "w", w, ko: "뜻", ex, ...o });
for (const [w, ex, ans] of [["pop into", "I popped into the dairy.", "pop into"], ["reckon", "She reckons it will rain.", "reckons"], ["hassle", "It's not worth the hassle.", "hassle"], ["i'd", "I'd go there.", "I'd"], ["go", "They went, then we go.", "go"]]) assert.equal(W(w, ex).ans, ans, w);
assert.equal(W("pop into", "I popped into the dairy.", { f: ["popped into"] }).ans, "popped into");
for (const [w, ex] of [["really", "It is really, really good."], ["heaps", ""], ["art", "We start at nine."], ["hill", "An uphill battle."]]) assert.equal(W(w, ex).en, "", `${w}: 문장에 없거나 두 번 나오면 뜻만 보고 씀`);
assert(!/reckon/i.test(W("reckon", "I reckon so.", { ko: "생각하다(reckon은 구어)" }).ko), "뜻에 적힌 답은 가림");
const q = W("pop into", "I popped into the dairy.", { f: ["popped into"] }), h = W("hassle", "It's not worth the hassle."), c = W("i'd", "I'd go there.");
for (const [ask, got, want] of [[q, "Popped into", "ok"], [q, "pop into", "form"], [q, "popping into", "form"], [q, "dropped into", ""], [h, "hassle.", "ok"], [h, "hasle", "typo"], [h, "hasslee", "typo"], [h, "hustle", ""], [h, "castle", ""], [h, "", ""], [c, "Id", "typo"], [c, "I would", "ok"], [W("go", "We go."), "do", ""], [W("reckon", "She reckons it will rain."), "reckoned", "form"]])
  assert.equal(wordCheck(ask, got), want, `${ask.ans} ← ${got}`);

// ── 복습 예보: 하루 20문장까지만 하고 남은 것은 다음 날로 ──
const wrong = [...Array(50)].map((_, i) => ({ ko: "뜻", due: "2026-12-30", id: i })).concat([{ ko: "뜻", due: "2027-01-03" }, { ko: "", due: "2027-01-01" }, { ko: "뜻", due: "2027-01-01", del: 1 }, { ko: "뜻", due: "9999-12-31", mastered: true }]);
const f = make({ wrong }, "2027-01-01", 17).rvForecast(5);
assert.deepEqual(f.map((x) => [x.act, x.left]), [[17, 33], [20, 13], [14, 0], [0, 0], [0, 0]]);
console.log("marks ok");
