/* 원어민 학교 데이터 점검: node scripts/check-school.mjs
 *  - 16학년 × 4단원 × 10표현, 예문의 [ ] 1쌍, 표현 중복, 기존 생활 단원과 중복, 대화·문제 형식, 연결한 단원·장면·독백·문법 id 를 확인 */
import fs from "node:fs"; import vm from "node:vm"; import path from "node:path"; import { fileURLToPath } from "node:url";
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public", "data"), ctx = { window: {} };
vm.createContext(ctx);
for (const f of ["school", "curriculum", "scenarios", "monologues", "drills", "tenses"]) vm.runInContext(fs.readFileSync(path.join(root, f + ".js"), "utf8"), ctx);
const { SCHOOL, CURRICULUM, SCENARIOS, MONOLOGUES, VERBS, FORMS, TENSES } = ctx.window, bad = [], say = (m) => bad.push(m);
const norm = (s) => s.toLowerCase().replace(/[^a-z' ]/g, "").replace(/\s+/g, " ").trim();
const want = ["e1", "e2", "e3", "e4", "e5", "e6", "m1", "m2", "m3", "h1", "h2", "h3", "c1", "c2", "c3", "c4"];
if (SCHOOL.map((g) => g.id).join() !== want.join()) say("학년 순서가 다름");
const seen = new Map(), old = new Map(CURRICULUM.flatMap((u) => u.items.map((it) => [norm(it[0]), u.id]))), used = { life: [], sc: [], mo: [], gr: [] };
let n = 0;
for (const g of SCHOOL) {
  if (g.can.length !== 4 || g.units.length !== 4) say(`${g.id}: 할 수 있는 일·단원은 4개`);
  if (!g.t || !g.ai) say(`${g.id}: 제목·AI 상황 없음`);
  for (const k of Object.keys(used)) used[k].push(...g[k]);
  g.units.forEach((u, ui) => {
    if (u.items.length !== 10) say(`${g.id}${"abcd"[ui]}: 표현 ${u.items.length}개`);
    for (const it of u.items) {
      n++;
      const [e, k, x, xk, note, f] = it, w = `${g.id}${"abcd"[ui]} “${e}”`;
      if (it.length !== 6 || !e || !k || !x || !xk || typeof note !== "string") say(`${w}: 칸 수·빈칸`);
      if (![1, 2, 3].includes(f)) say(`${w}: 자주 들리는 정도 1~3`);
      if ((x.match(/\[[^\][]+\]/g) || []).length !== 1 || (x.match(/[[\]]/g) || []).length !== 2) say(`${w}: 예문의 [ ] 는 한 쌍`);
      if (/[가-힣]/.test(x) || !/[가-힣]/.test(xk) || !/[가-힣]/.test(k)) say(`${w}: 영어·한국어 자리`);
      const key = norm(e); if (seen.has(key)) say(`${w}: ${seen.get(key)}와 중복`); seen.set(key, w); if (old.has(key)) say(`${w}: 생활 단원 ${old.get(key)}와 중복`);
    }
  });
  const t = g.talk; if (!t || t.lines.length !== 8 || t.lines.some((l) => l.length !== 3 || !t.who[l[0]])) say(`${g.id}: 대화 8줄`);
  if (!t || t.q.length !== 2 || t.q.some((q) => q.length !== 4 || new Set(q.slice(1)).size !== 3)) say(`${g.id}: 대화 문제 2개(보기 3개, 첫 번째가 정답)`);
}
for (const [k, all] of [["life", CURRICULUM.map((u) => u.id)], ["sc", SCENARIOS.map((s) => s.id)], ["mo", MONOLOGUES.map((m) => m.id)], ["gr", [...VERBS.map((v) => "verb:" + v.v), ...FORMS.map((f) => "form:" + f.n), ...TENSES.map((t) => "tense:" + t.id)]]]) {
  const c = {}; used[k].forEach((x) => (c[x] = (c[x] || 0) + 1));
  for (const x of all) if (c[x] !== 1) say(`${k} ${x}: ${c[x] || 0}번 연결(한 번이어야 함)`);
  for (const x of used[k]) if (!all.includes(x)) say(`${k} ${x}: 없는 id`);
}
if (bad.length) { console.error(bad.join("\n") + `\n문제 ${bad.length}개`); process.exit(1); }
console.log(`학교 데이터 확인: 학년 ${SCHOOL.length} · 표현 ${n} · 대화 ${SCHOOL.length}편, 문제 없음`);
