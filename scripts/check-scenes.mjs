// 장면 데이터 점검: node scripts/check-scenes.mjs
// 시나리오 대사 번호·핵심 표현, scenes.js 의 장소·소품·오답, 돌발 상황 보기가 서로 맞는지 확인한다
import { readFileSync, readdirSync } from "node:fs";
import vm from "node:vm";

const root = new URL("../public/", import.meta.url), ctx = vm.createContext({ console });
ctx.window = ctx;
for (const f of [...readdirSync(new URL("data/", root)).filter((x) => x.endsWith(".js")).map((x) => "data/" + x), "assets/scene.js"]) vm.runInContext(readFileSync(new URL(f, root), "utf8"), ctx, { filename: f });

const { SCENARIOS, SCENES, SCENE_EVENTS, ETScene } = ctx, bad = [], places = new Set(ETScene.places), props = new Set(ETScene.props);
const prop = (at, p) => { const id = String(p).split(/[:|]/)[0]; if (!props.has(id)) bad.push(`${at}: 없는 소품 ${id}`); };
for (const s of SCENARIOS) {
  s.lines.forEach((l, i) => { if (l.key && !l.en.toLowerCase().includes(l.key.toLowerCase())) bad.push(`${s.id} ${i}번 대사: 핵심 표현이 문장에 없음 (${l.key})`); });
  const m = SCENES[s.id]; if (!m) { bad.push(`${s.id}: scenes.js 에 장면이 없음`); continue; }
  if (!places.has(m.place)) bad.push(`${s.id}: 없는 장소 ${m.place}`);
  if (!ETScene.spots[m.spot]) bad.push(`${s.id}: 없는 지도 위치 ${m.spot}`);
  prop(s.id + " 스티커", m.st);
  for (const [i, b] of Object.entries(m.b || {})) {   // "소품=이름 + 소품=이름|표정|날씨"
    const at = `${s.id} ${i}번 대사`, [p, mood, wx] = b.split("|"); if (!s.lines[i]) { bad.push(`${at}가 없음`); continue; }
    for (const x of p ? p.split(" + ") : []) prop(at, x.split("=")[0]);
    if (mood && !["n", "happy", "joy", "puzzled", "wow"].includes(mood)) bad.push(`${at}: 없는 표정 ${mood}`);
    if (wx && !["rain", "frost", "none"].includes(wx)) bad.push(`${at}: 없는 날씨 ${wx}`);
  }
  for (const [i, a] of Object.entries(m.alt || {})) { if (!s.lines[i] || s.lines[i].sp !== "A") bad.push(`${s.id}: 오답 ${i}번이 내 대사가 아님`); else if (a.length !== 3 || a.slice(0, 2).some((x) => x.toLowerCase() === s.lines[i].key.toLowerCase())) bad.push(`${s.id}: 오답 ${i}번은 [오답, 오답, 설명]이고 정답과 달라야 함`); }
}
for (const e of SCENE_EVENTS) {
  if (e.p) prop("돌발 " + e.id, e.p);
  if (e.m && !["n", "happy", "joy", "puzzled", "wow"].includes(e.m)) bad.push(`돌발 ${e.id}: 없는 표정 ${e.m}`);
  for (const a of e.at || []) if (!places.has(a)) bad.push(`돌발 ${e.id}: 없는 장소 ${a}`);
  if (e.o.length !== 3 || new Set(e.o.map((x) => x[0])).size !== 3 || !e.tip) bad.push(`돌발 ${e.id}: 보기 3개와 설명이 필요함`);
}
console.log(bad.length ? bad.join("\n") : `이상 없음: 상황 ${SCENARIOS.length}개, 돌발 상황 ${SCENE_EVENTS.length}개, 소품 ${props.size}개, 장소 ${places.size}개`);
process.exitCode = bad.length ? 1 : 0;
