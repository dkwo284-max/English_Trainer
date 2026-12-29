/* 원어민 학교 데이터 점검: node scripts/check-school.mjs
 *  - 24단계(초등 6·중등 3·고등 3·대학 4·대학원 4·직장 4) × 4단원 × 10표현, 예문의 [ ] 1쌍, 표현 중복, 기존 생활 단원과 중복, 대화·문제 형식, 연결한 단원·장면·독백·문법 id 를 확인
 *  - 그림(schoolpics.js): 단원마다 장소와 그림 10칸, 없는 소품·장소·표정·사람, 한 단원에서 같은 그림이 두 번 나오는지 */
import fs from "node:fs"; import vm from "node:vm"; import path from "node:path"; import { fileURLToPath } from "node:url";
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public"), ctx = vm.createContext({ console }); ctx.window = ctx;
for (const f of ["data/school", "data/curriculum", "data/scenarios", "data/monologues", "data/drills", "data/tenses", "data/schoolpics", "assets/scene", "assets/campusprops", "assets/campus"]) vm.runInContext(fs.readFileSync(path.join(root, f + ".js"), "utf8"), ctx, { filename: f + ".js" });
const { SCHOOL, CURRICULUM, SCENARIOS, MONOLOGUES, VERBS, FORMS, TENSES, SCHOOLPICS, ETScene, ETCampus } = ctx.window, bad = [], say = (m) => bad.push(m);
const norm = (s) => s.toLowerCase().replace(/[^a-z' ]/g, "").replace(/\s+/g, " ").trim();
const want = ["e1", "e2", "e3", "e4", "e5", "e6", "m1", "m2", "m3", "h1", "h2", "h3", "c1", "c2", "c3", "c4", "p1", "p2", "p3", "p4", "w1", "w2", "w3", "w4"];
if (SCHOOL.map((g) => g.id).join() !== want.join()) say("학년 순서가 다름");
const seen = new Map(), old = new Map(CURRICULUM.flatMap((u) => u.items.map((it) => [norm(it[0]), u.id]))), used = { life: [], sc: [], mo: [], gr: [] };
let n = 0;
for (const g of SCHOOL) {
  if (g.can.length !== 4 || g.units.length !== 4) say(`${g.id}: 할 수 있는 일·단원은 4개`);
  if (!g.t || !g.ai) say(`${g.id}: 제목·AI 상황 없음`);
  if (Array.isArray(g.ai) ? g.ai.length !== 3 || g.ai.some((a) => !a.t || !a.s) : g.sch === "p") say(`${g.id}: 고르는 AI 상황은 3개(제목 t·상황 s)`);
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
// 그림: "소품[:글자][ + 소품]|표정[|말하는 사람]"
const props = new Set(ETScene.props), places = new Set(ETScene.places), moods = ["n", "happy", "joy", "puzzled", "wow", "mad", "sad"], person = (k) => !!ETScene.person(k); let pics = 0;
for (const g of SCHOOL) {
  const m = SCHOOLPICS[g.id]; if (!m) { say(`${g.id}: 그림이 없음`); continue; }
  if (!places.has(m.talk)) say(`${g.id}: 대화 장소 ${m.talk}`);
  if (Array.isArray(g.ai)) for (const a of g.ai) if (a.at && !places.has(a.at)) say(`${g.id}: AI 상황 “${a.t}”의 없는 장소 ${a.at}`);
  for (const k of [...ETCampus.friends(g.id), ...ETCampus.talkers(g.id)]) if (!person(k)) say(`${g.id}: 없는 사람 ${k}`);
  g.units.forEach((u, ui) => {
    const at = `${g.id}${"abcd"[ui]}`, [place, list = []] = m["abcd"[ui]] || [], same = new Set();
    if (!places.has(place)) say(`${at}: 없는 장소 ${place}`); if (list.length !== u.items.length) say(`${at}: 그림 ${list.length}칸(표현 ${u.items.length}개)`);
    list.forEach((c, i) => {
      const [p, mood, who] = c.split("|"), w = `${at} ${i + 1}번 그림 “${c}”`; pics++;
      for (const x of p.split(" + ")) { const id = x.split(":")[0]; if (!props.has(id)) say(`${w}: 없는 소품 ${id}`); else if (!ETScene.propIcon(x).includes("<svg") || /NaN|undefined/.test(ETScene.propIcon(x))) say(`${w}: 그림이 안 그려짐`); }
      if (!moods.includes(mood)) say(`${w}: 없는 표정 ${mood}`); if (who && !person(who)) say(`${w}: 없는 사람 ${who}`);
      if (same.has(p)) say(`${w}: 같은 단원에 같은 그림`); same.add(p);
    });
  });
}
if (bad.length) { console.error(bad.join("\n") + `\n문제 ${bad.length}개`); process.exit(1); }
console.log(`학교 데이터 확인: 학년 ${SCHOOL.length} · 표현 ${n} · 대화 ${SCHOOL.length}편 · 그림 ${pics}칸, 문제 없음`);
