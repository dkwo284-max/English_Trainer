/* 🏫 원어민 학교 — 초등 1학년부터 대학 4학년까지 16개 학년, 대학원 4학기, 직장 4단계(신입·실무자·선임·팀장)
 *  자료 data/school.js(SCHOOL), 저장·음성·복습 엔진은 app.js(A). 진도는 커리큘럼과 같은 S.cur.items 에 id(학년+단원+번호, 예: e1a-01)로 저장
 *  대학원(sch p)과 직장(sch w)도 똑같이 학년 하나로 다룸. 화면의 말만 다름: 학년→학기·단계, 학년말 시험→학기말·승진 시험, 졸업장→학위증·수료증(아래 TERM)
 *  S.school { cur 지금 학년, at 바꾼 때, placed 배치 결과, ex[학년]·dip[학교] = { b 최고 점수, n 횟수, p 통과한 날 }, talk[학년] 대화 문제 점수 }
 *  '내 말' = 다른 날 두 번 이어서 바로 말한 표현(o ≥ 2). 학년 마스터 = 학년말 시험 통과 + '내 말' 36개 이상
 *  게임처럼 덤이라, 이 파일이 없거나 오류가 나도 학습 화면은 그대로 떠야 함(app.js 의 school() 이 감쌈) */
window.ETSchool = (() => {
"use strict";
if (!window.SCHOOL?.length) return null;   // 학년 자료를 못 받았으면 학교를 열지 않음(예전 '오늘 수업' 카드로)
const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
const D = window.SCHOOL, SCHS = ["e", "m", "h", "c", "p", "w"], NEED = 36, EXAM = [20, 17], GRAD = [30, 27], GAPS = [1, 3, 7, 14, 30];
const SCH = { e: { t: "초등학교", s: "초등", d: "필요한 말부터 겪은 일 이야기까지", a: "만 6~12살" }, m: { t: "중학교", s: "중등", d: "또래 수다, 감정, 내 입장", a: "만 12~15살" }, h: { t: "고등학교", s: "고등", d: "의견 조절, 관계와 돈, 큰 결정", a: "만 15~18살" }, c: { t: "대학교", s: "대학", d: "토론, 분석, 회의, 세련된 말", a: "만 18살부터" }, p: { t: "대학원", s: "대학원", k: "석", d: "지도교수와 함께 끝내는 AI 경영학 논문 한 편", a: "석사 과정" }, w: { t: "직장", s: "직장", d: "첫 출근부터 회의, 협상, 팀 이끌기까지", a: "신입부터 팀장까지" } };
const F = { 3: ["아주 자주", "원어민 대화 100만 단어에 20번 이상"], 2: ["자주", "100만 단어에 5~20번"], 1: ["가끔", "100만 단어에 5번 미만"] };
let A = null, V = { g: "", run: null, open: {} };   // V: 화면 상태(보는 학년, 진행 중인 수업·시험)
const esc = (s) => A.esc(s), ST = () => A.S.school, itemSt = (x) => A.S.cur.items[x.id];
const rnd = (n) => Math.floor(Math.random() * n), shuffle = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ROLE = ["신입", "실무자", "선임", "팀장"], lname = (g) => (g.sch === "w" ? ROLE[g.g - 1] : `${g.g}${g.sch === "p" ? "학기" : "학년"}`), gname = (g) => `${SCH[g.sch].s} ${lname(g)}`;
/** 받침에 맞는 조사: to 으로/로, be 이/가, eul 을/를 */
const bat = (s) => { const c = s.charCodeAt(s.length - 1) - 0xac00; return c >= 0 && c < 11172 ? c % 28 : 0; }, to = (s) => `${s}${bat(s) % 8 ? "으로" : "로"}`, be = (s) => `${s}${bat(s) ? "이" : "가"}`, eul = (s) => `${s}${bat(s) ? "을" : "를"}`;
/** 학교·대학원·직장에서 다르게 부르는 말. all: 네 단계를 한꺼번에 부르는 말, in: 지도 안쪽 이름 */
const TERM = {
  p: { yr: "학기", room: "연구실", exam: "학기말 시험", grad: "논문 심사", dip: "학위증", full: "대학원", done: "졸업", mate: "교수", talk: "교수와의 대화", all: "대학원 네 학기", in: "대학원 안", span: "주제 정하기부터 논문 심사까지 4학기" },
  w: { yr: "단계", room: "사무실", exam: "승진 시험", grad: "수료 시험", dip: "수료증", full: "직장 과정", done: "수료", mate: "동료", talk: "직장의 대화", all: "직장 네 단계", in: "회사 안", span: "신입부터 팀장까지 4단계" },
};
const U = (s) => TERM[s] || { yr: "학년", room: "교실", exam: "학년말 시험", grad: "졸업 시험", dip: "졸업장", full: SCH[s].t, done: "졸업", mate: "또래", talk: "또래의 대화", all: "이 학교의 학년", in: "교내", span: `${D.filter((g) => g.sch === s).length}개 학년` };
const upTo = (g) => `${to(gname(g))} ${g.g === 1 && TERM[g.sch] ? "들어가기" : "올라가기"}`;
const PEER = {
  p: ["지도교수를 처음 만나 주제를 정할 때 하는 말", "연구를 설계하고 교수의 지적을 받을 때 하는 말", "자료를 분석하고 막혔을 때 하는 말", "논문을 쓰고 심사를 받을 때 하는 말"].map((s) => s + ". 이야기 속 연구와 숫자는 지어낸 예시예요"),
  w: ["막 들어온 사람이 자주 하는 말", "혼자 일을 맡은 사람이 자주 하는 말", "고객을 만나고 후배를 챙기는 사람이 자주 하는 말", "팀을 이끄는 사람이 자주 하는 말"],
};
/** 또래 나이와 뉴질랜드 학년(만 5살에 Year 1). 생일에 따라 한 학년쯤 다를 수 있음 */
const peer = (g) => { const i = D.indexOf(g); return PEER[g.sch] ? PEER[g.sch][g.g - 1] : i < 12 ? `또래는 만 ${i + 6}~${i + 7}살, 뉴질랜드 Year ${i + 2}쯤` : `또래는 만 ${i + 6}~${i + 7}살, 대학생`; };

// ── 표현 목록 (gd: 학년. app.js 에서 x.g 는 '문법 문장'이라는 표시라 쓰지 않음) ──
const items = D.flatMap((g, gi) => g.units.flatMap((u, un) => u.items.map(([e, k, x, xk, n, f], i) => ({
  id: `${g.id}${"abcd"[un]}-${String(i + 1).padStart(2, "0")}`, sch: true, gd: g, gi, un, i, unit: { t: `${gname(g)} · ${u.t}` }, e, k, x: x.replace(/[[\]]/g, ""), raw: x, key: x.slice(x.indexOf("[") + 1, x.indexOf("]")), xk, n, f }))));
const BY = Object.fromEntries(D.map((g) => [g.id, items.filter((x) => x.gd === g)]));
const grade = (id) => D.find((g) => g.id === id);
const cur = () => grade(ST().cur) || grade(ST().placed?.g) || D[0];   // 고른 학년 → 배치 결과 → 초등 1학년
const isMine = (c) => !!c && (c.o || 0) >= 2;
/** 학년 진도: own 내 말, seen 한 번이라도 배운 것 */
function stat(g) {
  let own = 0, seen = 0; for (const x of BY[g.id]) { const c = itemSt(x); if (!c) continue; seen++; if (isMine(c)) own++; }
  const ex = ST().ex[g.id] || {}, pass = !!ex.p; return { own, seen, n: BY[g.id].length, ex, pass, master: pass && own >= NEED };
}
/** 복습 간격(app.js curMark 가 부름). 처음 바로 말함 → 3일 뒤 한 번 더 → 통과. 한 번이라도 틀렸으면 1·3·7·14·30일 */
function mark(c, ok, taught) {
  const d = A.today();
  if (taught && (ok || !c.st)) { if (!c.st) { c.st = "train"; c.box = 0; c.o = 0; c.due = A.addDays(d, 1); if (!ok) c.w = 1; } return; }   // 수업에서 방금 배운 것: 내일부터 진짜로 물어봄
  if (!ok) { c.st = "train"; c.box = 0; c.o = 0; c.od = ""; c.w = 1; c.due = A.addDays(d, 1); return; }
  if (c.od === d) return;   // 같은 날 또 맞힌 것은 한 번으로 침
  c.o = Math.min(9, (c.o || 0) + 1); c.od = d;
  if (!c.st) { c.st = "train"; c.box = 1; c.due = A.addDays(d, GAPS[1]); }
  else if (c.st === "train") {
    if (c.o >= 2 && !c.w) { c.st = "pass"; c.due = ""; return; }
    c.box = (c.box || 0) + 1; if (c.box >= GAPS.length) { c.st = "learned"; c.due = ""; } else c.due = A.addDays(d, GAPS[c.box]);
  }
}
/** 오늘 물어보면 '내 말' 셈에 들어가는 표현인가(mark 와 같은 기준): 배웠고, 오늘 맞힌 적이 없고, 오늘 처음 배우거나 틀린 것이 아님 */
const canAsk = (c) => !!c && !isMine(c) && c.od !== A.today() && ((c.o || 0) > 0 || (c.due || "") <= A.today());
/** '내 말로 만들기'에서 물어볼 표현: 한 번만 더 맞히면 되는 것 먼저, 그다음 복습 날이 이른 순서 */
const askable = (g, un) => BY[g.id].filter((x) => (un === undefined || x.un === un) && canAsk(itemSt(x))).sort((a, b) => { const p = itemSt(a), q = itemSt(b); return (q.o || 0) - (p.o || 0) || (p.due || "").localeCompare(q.due || "") || b.f - a.f || a.i - b.i; });
/** 배우는 순서: 지금 학년부터 끝까지, 그다음 건너뛴 앞 학년 */
const ring = () => { const i = D.indexOf(cur()); return [...D.slice(i), ...D.slice(0, i)]; };
/** 새로 배울 표현 n개. 또래 표현 3 : 생활 표현 2 로 섞고, 한 단원 안에서는 자주 쓰는 것부터 */
function next(n, life) {
  const P = ring().flatMap((g) => [...BY[g.id]].sort((a, b) => a.un - b.un || b.f - a.f || a.i - b.i)).filter((x) => !itemSt(x)), by = {};
  for (const x of life) (by[x.unit.id] = by[x.unit.id] || []).push(x);
  const L = ring().flatMap((g) => g.life.flatMap((u) => by[u] || [])).filter((x) => !itemSt(x)), out = [];
  for (let i = 0; out.length < n && (P.length || L.length); i++) { const a = i % 5 % 2 === 0 ? P : L, x = (a.length ? a : a === P ? L : P).shift(); if (x) out.push(x); }
  return out;
}
const gramOrder = () => ring().flatMap((g) => g.gr), gramGrade = (key) => { const g = D.find((y) => y.gr.includes(key)); return g ? gname(g) : ""; };

// ── 채점: 빈칸에 들어갈 말만 봄. 이미 적혀 있는 말은 써도 되고 안 써도 됨. 줄임말·미국 영국 철자·발음이 같은 말은 같은 것으로 봄 ──────
const SAME = [[/\bokay\b/g, "ok"], [/\bmom\b/g, "mum"], [/\balright\b/g, "all right"], [/(^| )'?(cause|cos|coz)\b/g, " because"]];   // 줄임말은 app.js 의 toks 가 맞춤
const HOMO = Object.fromEntries([["to", "too", "two"], ["for", "four"], ["by", "buy", "bye"], ["there", "their"], ["here", "hear"], ["no", "know"], ["right", "write"], ["one", "won"], ["its", "it"], ["hole", "whole"], ["wait", "weight"], ["brake", "break"], ["way", "weigh"], ["our", "are"], ["then", "than"], ["your", "you"]].flatMap((g) => g.map((w) => [w, g[0]])));
const same_ = (s) => SAME.reduce((t, [a, b]) => t.replace(a, b), A.norm(s)), toks = (s) => A.toks(same_(s));
const eq = (a, b) => A.editOk(a, b) || (HOMO[a] || a) === (HOMO[b] || b);   // 발음이 같은 말은 말하기에서만 봐줌
/** '걔'처럼 한국어가 성별을 말하지 않아 him·her·them 이 다 맞는 문장 */
const ANYONE = new Set(["m2b-02", "h2a-01", "w4a-04"]), WHO = new Set(["him", "her", "them"]);
/** 정답(ref)마다 답(hyp)의 몇 번째와 짝인지. 없으면 -1. fit(정답, 답) = 짝의 무게(0 은 다른 말) */
function align(ref, hyp, fit) {
  const R = ref.length, H = hyp.length, m = Array.from({ length: R + 1 }, () => new Array(H + 1).fill(0)), to = new Array(R).fill(-1);
  for (let i = 1; i <= R; i++) for (let j = 1; j <= H; j++) { const f = fit(ref[i - 1], hyp[j - 1]); m[i][j] = Math.max(m[i - 1][j], m[i][j - 1], f ? m[i - 1][j - 1] + f : 0); }
  for (let i = R, j = H; i && j;) { const f = fit(ref[i - 1], hyp[j - 1]); if (f && m[i][j] === m[i - 1][j - 1] + f) to[--i] = --j; else if (m[i - 1][j] >= m[i][j - 1]) i--; else j--; }
  return to;
}
const bare = (w) => A.norm(w).replace(/'/g, ""), same1 = (g, w) => bare(g) === bare(w) || A.editOk(g, w), near1 = (g, w) => same1(g, w) || (bare(g).length > 2 && A.oneOff(bare(g), bare(w)));   // 적혀 있는 말은 한 글자 틀리게 옮겨 써도 봐줌
const isWord = (w) => /[A-Za-z0-9]/.test(w), ends = (w) => /[.!?…]["”’)]*$/.test(w), article = (w) => /^(a|an|the)$/.test(w);
/** 빈칸 옆에 같이 쓴 말(W) 가운데 적혀 있는 말(G)로 볼 수 없는 것. 둘 다 줄임말을 푼 말이고 빈칸에 가까운 것부터
 *  v 무게(한 낱말이 1) · top 낱말이 시작되는 자리 · cut 그 낱말과 빈칸 사이에서 문장이 끊김
 *  바로 옆 낱말을 이어서 썼거나, 문장 끝까지의 60% 넘게(관사는 빼고) 썼으면 적혀 있는 말을 쓴 것. 우연히 한두 낱말이 겹친 것은 빈칸에 더 쓴 말
 *  voice: 잘못 들은 것일 수 있어 겹친 낱말은 넘어감. 이때 lost(빈칸의 이쪽 끝 낱말이 빠짐)면 그 자리에 나온 말은 돌려줌(gave me ← give me) */
function strays(W, G, voice, lost) {
  const ts = W.map((w) => w.t), sum = (l) => l.reduce((n, x) => n + x.v, 0);
  if (!W.length || (W.length <= G.length && (G[W.length]?.top ?? true) && ts.every((t, i) => !G[i].cut && same1(G[i].t, t)))) return [];
  let r = 0, to; for (let n = 1; n <= G.length; n++) if (n === G.length || G[n].cut) {
    const gs = G.slice(0, n), t = align(gs, W, (g, w) => near1(g.t, w.t)), m = sum(gs.filter((_, i) => t[i] >= 0));
    const q = m / (m + Math.max(sum(gs.filter((g, i) => t[i] < 0 && !article(g.t))), sum(W.filter((w, k) => !t.includes(k) && !article(w.t))))); if (q > r) { r = q; to = t; }
  }
  if (r < .6) return voice ? ts.filter((_, k) => !to?.includes(k)) : ts;
  const g = to.findIndex((k) => k >= 0); return ts.slice(0, voice ? (lost ? to[g] : 0) : Math.max(0, to[g] - g));   // 빈칸과 맞닿은 자리에 낱말이 더 있으면 그것만
}
const list = (ts) => ts.slice(0, 4).map((t) => (t === "i" ? "I" : t)).join(", ");
/** 빈칸에 쓴 말만 견줌 → { miss: 빠진 말, extra: 더 들어간 말 }. words 문장의 낱말, keys[i] 그 낱말이 빈칸인가, said 쓴 낱말 */
function inBlank({ words, keys, ref, to, said, hyp, fit, typed }) {
  const k0 = keys.indexOf(true), k1 = keys.lastIndexOf(true) + 1, weigh = (l) => l.map((r) => ({ ...r, v: 1 / l.filter((q) => q.wi === r.wi).length }));
  const given = (back) => { const g = weigh(ref.filter((r) => (back ? r.wi < k0 : r.wi >= k1))); if (back) g.reverse(); return g.map((r, i) => { const top = g[i - 1]?.wi !== r.wi; return { ...r, top, cut: top && ends(words[back ? r.wi : r.wi - 1]) }; }); };
  const P = given(true), Q = given(false);   // 빈칸 앞과 뒤에 적혀 있는 말
  const wrote = (f, l, G) => weigh(said.slice(f, l).flatMap((w, i) => { const g = G.find((r) => bare(words[r.wi]) === bare(w)); return (g ? ref.filter((r) => r.wi === g.wi) : hyp.filter((h) => h.wi === f + i)).map((r) => ({ t: r.t, wi: f + i })); }));   // Its 처럼 아포스트로피만 빠뜨린 것은 적혀 있는 대로 봄
  // said 의 f~l 번째가 빈칸에 쓴 말일 때 그 앞뒤에 남는 말
  const around = (f, l, lostF, lostL) => [strays(wrote(0, f, P).reverse(), P, !typed, lostF).reverse(), strays(wrote(l, said.length, Q), Q, !typed, lostL)];
  const at = ref.flatMap((r, i) => (r.k ? [i] : [])), n = at.length, same = [];
  for (let j = 0; j + n <= hyp.length; j++)   // 빈칸 말을 그대로 이어서 쓴 자리
    if (at.every((r, i) => fit(ref[r], hyp[j + i])) && hyp[j - 1]?.wi !== hyp[j].wi && hyp[j + n]?.wi !== hyp[j + n - 1].wi) same.push(around(hyp[j].wi, hyp[j + n - 1].wi + 1).flat());
  if (same.length) return { miss: [], extra: same.sort((p, q) => p.length - q.length)[0] };
  const js = at.map((r) => to[r]), got = js.filter((j) => j >= 0), f = got[0], l = got[got.length - 1], miss = at.filter((r) => to[r] < 0).map((r) => ref[r].t);
  if (!got.length) return { miss, extra: around(said.length, said.length).flat() };
  const [p, q] = around(hyp[f].wi, hyp[l].wi + 1, js[0] < 0, js[n - 1] < 0); return { miss, extra: [...p, ...hyp.filter((_, j) => j > f && j < l && !got.includes(j)).map((h) => h.t), ...q] };
}
/** typed: 타이핑(빈칸은 한 단어도 틀리지 않아야 함) / 말하기(잘못 들은 말은 조금 봐주고, 시제·동사 형태는 맞아야 함)
 *  whole: 문장을 통째로 따라 하는 훈련. 적혀 있는 말을 하나라도 썼으면 문장 전체를 채점 */
function judge(x, text, typed, whole) {
  const j = judgeIn(x, text, typed, whole); if (j.ok) return j;
  const d = A.wordDiff(x.x, filled(x, text), typed), h = toks(text);   // 문장 전체로 보아 순서만 바꿔 쓴 것(turn off the light ↔ turn the light off)이면 맞음
  return d.swap && d.score >= 80 && toks(x.key).every((t) => h.some((y) => eq(t, y))) ? { ...j, ok: true, score: d.score, target: d.target, html: d.html, missed: d.missed, note: "", swap: true, moved: false } : j;
}
function judgeIn(x, text, typed, whole) {
  const a = x.raw.indexOf("["), b = x.raw.indexOf("]") - 1, words = [], keys = []; let at = 0;
  for (const w of x.x.split(/(\s+)/)) { if (/\S/.test(w)) { words.push(w); keys.push(at < b && at + w.length > a); } at += w.length; }
  const ref = A.wordToks(words.map(same_)).map((r) => ({ ...r, k: keys[r.wi] })), said = String(text).split(/\s+/).filter(isWord), hyp = A.wordToks(said.map(same_)), who = ANYONE.has(x.id);
  const fit = (r, h) => ((typed ? A.editOk : eq)(r.t, h.t) || (who && r.k && WHO.has(r.t) && WHO.has(h.t)) ? (r.k ? 1 + 1 / 64 : 1) : 0), to = align(ref, hyp, fit);   // 짝의 수가 같으면 빈칸 말을 먼저
  const K = ref.filter((r) => r.k).length, got = to.filter((j) => j >= 0).length, gotK = to.filter((j, i) => j >= 0 && ref[i].k).length, all = got / Math.max(ref.length, hyp.length, 1);
  const full = whole && got > gotK && (typed || gotK / Math.max(K, hyp.length) < .8), N = full ? ref.length : K;   // N: 채점하는 말의 수
  const { miss, extra } = full ? { miss: ref.filter((_, i) => to[i] < 0).map((r) => r.t), extra: hyp.filter((_, j) => !to.includes(j)).map((h) => h.t) } : inBlank({ words, keys, ref, to, said, hyp, fit, typed });
  const gone = (i) => miss.length > 0 && to[i] < 0, hit = 1 - ref.filter((r, i) => r.k && gone(i)).length / K, slip = !typed && A.slip(miss, extra);
  let score = Math.round(((N - miss.length) / (N + Math.max(0, extra.length - miss.length))) * 100);
  const ok = typed ? !miss.length && !extra.length : hit >= .8 && (all >= .6 || score >= 80) && !slip; score = !ok ? Math.min(score, 79) : typed ? 100 : Math.max(score, Math.round(all * 100));
  const cls = words.map((_, wi) => (!full && !keys[wi] ? "dw-q" : ref.some((r, i) => r.wi === wi && gone(i)) ? "dw-miss" : "dw-ok"));   // 채점하지 않는 말은 칠하지 않음
  const moved = !ok && A.justMoved(miss, extra);   // 낱말은 다 맞고 순서만 다름
  return { ok, score, moved, swap: false, target: x.x, text, html: words.map((w, wi) => `<span class="${cls[wi]}">${A.wrapWords(w)}</span>`).join(" "),
    missed: words.filter((_, wi) => cls[wi] === "dw-miss").map((w) => w.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9'’]+$/g, "")),
    note: ok ? "" : moved && (typed || slip) ? "낱말은 다 맞았는데 순서가 달라요" : !typed ? (slip ? "시제나 동사 형태가 달라서 통과가 아니에요" : "") : !full && !miss.length ? `빈칸에 들어갈 말은 다 맞았어요. 더 쓴 말을 빼 보세요: ${list(extra)}` : `${full ? "모든 단어가" : "빈칸에 들어갈 말이 모두"} 맞아야 통과예요${extra.length ? ` · 더 들어가거나 다른 말: ${list(extra)}` : ""}` };
}
/** 쓴 말을 빈칸에 끼운 문장 전체. AI 로 확인할 때는 문장이 통째로 있어야 뜻을 알 수 있음 */
function filled(x, text) {
  let [a, b] = x.raw.split(/\[[^\]]*\]/), i = 0; const ws = String(text).trim().split(/\s+/), n = ws.length, K = /\[([^\]]*)\]/.exec(x.raw)[1].split(/\s+/), A1 = a.split(/\s+/).filter(isWord), B1 = b.split(/\s+/).filter(isWord); let j = n, p = 0, q = 0;   // p·q: 겹친 낱말 수
  const same = (gs, vs) => { const g = toks(gs.join(" ")), v = toks(vs.map((w) => gs.find((y) => bare(y) === bare(w)) || w).join(" ")); return g.length === v.length && g.every((t, k) => near1(t, v[k])); };
  // 앞뒤에 적혀 있는 말까지 썼으면 겹치는 만큼 떼어 냄(일부만 썼을 때는 빈칸과 같은 문장 안에서만)
  for (let k = A1.length; k > 0 && !i; k--) if (k === A1.length || !A1.slice(-k).some(ends)) for (let m = 1; m < n && !i; m++) if (same(A1.slice(-k), ws.slice(0, m))) { i = m; p = k; }
  for (let k = B1.length; k > 0 && j === n; k--) if (k === B1.length || (!/^["”’)]*[.!?…]/.test(b) && !B1.slice(0, k - 1).some(ends))) for (let m = n - 1; m > i && j === n; m--) if (same(B1.slice(0, k), ws.slice(m))) { j = m; q = k; }
  // 겹치지 않은 나머지 적혀 있는 말도 썼으면 문장을 통째로(순서를 바꿔) 쓴 것이라 그쪽은 더 붙이지 않음
  const mine = ws.slice(i, j), has = (side) => { const g = side.filter((w) => !article(A.norm(w))); return g.length > 0 && g.filter((w) => mine.some((v) => same1(w, v)) && !K.some((k) => same1(w, k))).length >= g.length * .6; }, own1 = has(A1.slice(0, A1.length - p)), own2 = has(B1.slice(q));
  if (own1) { a = ""; i = 0; } if (own2) { b = ""; j = n; }
  // 겹치지 않아도 첫(끝) 낱말이 문장과 같고 빈칸과는 다르면 거기까지 스스로 쓴 것
  const own = (g, k, w) => !!g && same1(g, w) && !same1(k, w); if (a && !i && own(A1[0], K[0], ws[0])) a = ""; if (b && j === n && own(B1[B1.length - 1], K[K.length - 1], ws[n - 1])) b = "";
  const mid = ws.slice(i, j).join(" "); return a + (b ? mid.replace(/[.,!?]+$/, "") : mid) + b;
}
/** 빈칸 문제의 안내 글. how: 문제 위 한 줄, PH: 입력칸 안 */
const how = (typing) => `빈칸에 들어갈 말만 ${typing ? "써도" : "말해도"} 돼요`, PH = "빈칸에 들어갈 영어";
/** 빈칸이 뚫린 영어 문장. 빈칸 앞뒤 단어도 눌러서 뜻을 볼 수 있고, 그때 빈칸은 가려 둠(data-mask) */
const gapHtml = (x) => { const [a, b] = x.raw.split(/\[[^\]]*\]/); return `<span data-en="${esc(x.x)}" data-ko="${esc(x.xk)}" data-mask="${a.length},${x.key.length}">${A.wrapWords(a)}<span class="sc-gap" style="width:${Math.min(9, Math.max(3.2, x.key.length * .5)).toFixed(1)}em" role="img" aria-label="빈칸"></span>${A.wrapWords(b)}</span>`; };
/** 답하기 전에 글로 보여 주는 문장: 단어는 눌러 볼 수 있지만 문장 뜻은 답한 뒤에(data-ask) */
const askLine = (x) => `<span data-en="${esc(x.x)}" data-ask="1">${A.wrapWords(x.x)}</span>`;
const freq = (x, long) => `<span class="sc-f f${x.f}" title="${F[x.f][1]}" aria-label="원어민이 ${F[x.f][0]} 쓰는 말"><i></i><i></i><i></i>${long ? ` ${F[x.f][0]}` : ""}</span>`;
const nz = (x) => (/NZ|뉴질랜드/.test(x.n) ? '<span class="sc-nz">NZ</span>' : "");
/** 정답 보여 주기. inBubble 이면 문장은 장면의 말풍선에 이미 있음 */
const reveal = (x, inBubble) => `<div class="sc-e"><b>${esc(x.e)}</b> ${freq(x, 1)}${nz(x)}${A.wdBtn(x.e, x.k, x.x, x.xk)}</div><div class="small muted">${esc(x.k)}</div>${inBubble === true ? "" : `<div class="en" style="margin-top:6px">${A.tappable(x.x, x.key, x.xk)}</div>`}<div class="ko">${esc(x.xk)}</div><div class="acts">${A.sayBtns(x.x)}${A.rvBtn(x.x, x.xk, `${x.e} = ${x.k}`)}</div>${A.tapTip()}${x.n ? `<div class="small muted sc-n">💡 ${esc(x.n)}</div>` : ""}`;
const ask = (x) => `<b>${esc(x.xk)}</b><div class="sc-line">${gapHtml(x)}</div><div class="small muted">빈칸 뜻: ${esc(x.k)}</div>`;

// ── 문제 만들기 ─────────────────────────────────────────
const tail = (s) => (/\?["”’]?$/.test(s) ? "?" : /!["”’]?$/.test(s) ? "!" : "."), kwords = (x) => x.k.replace(/\([^)]*\)/g, "").match(/[가-힣]{2,}/g) || [];
const alike = (a, b) => kwords(a).some((w) => kwords(b).includes(w)) || a.xk === b.xk || a.key.toLowerCase() === b.key.toLowerCase();   // 뜻이 겹치는 표현은 헷갈리는 보기에서 뺌
const atStart = (x) => { const p = x.raw.slice(0, x.raw.indexOf("[")).trim(); return !p || /[.!?“"]$/.test(p); }, solo = (x) => atStart(x) && /^[\s.!?”",]*$/.test(x.raw.slice(x.raw.indexOf("]") + 1));
const form = (x) => (/ing\b/.test(x.key) ? "i" : /ed\b/.test(x.key) ? "d" : "b"), nw = (s) => s.split(/\s+/).length;
const capFit = (y, x) => (atStart(x) ? y.key[0].toUpperCase() + y.key.slice(1) : /^(I\b|I['’]|[A-Z]{2})/.test(y.key) ? y.key : y.key[0].toLowerCase() + y.key.slice(1));
const near = (pool, cost, n) => shuffle(pool.map((y) => [cost(y) + Math.random() * 2, y]).sort((a, b) => a[0] - b[0]).slice(0, Math.max(n + 3, 7))).slice(0, n).map((p) => p[1]);
function choices(ty, x, n) {
  const same = BY[x.gd.id].filter((y) => y !== x && !alike(x, y));
  if (ty === "ear") return shuffle([{ h: x.xk, ok: 1 }, ...near(same, (y) => Math.abs(y.xk.length - x.xk.length) / 3 + (tail(y.x) !== tail(x.x) ? 5 : 0), n - 1).map((y) => ({ h: y.xk }))]);
  const pool = same.filter((y) => y.un !== x.un), seen = new Set([capFit(x, x).toLowerCase()]);
  const pick = near(pool, (y) => Math.abs(nw(y.key) - nw(x.key)) * 1.5 + (solo(y) !== solo(x) ? 6 : 0) + (atStart(y) !== atStart(x) ? 2 : 0) + (form(y) !== form(x) ? 2 : 0), n + 2).map((y) => capFit(y, x)).filter((k) => !seen.has(k.toLowerCase()) && seen.add(k.toLowerCase())).slice(0, n - 1);
  return shuffle([{ h: capFit(x, x), ok: 1 }, ...pick.map((h) => ({ h }))]);
}
const mk = (ty, x, n = 4) => ({ ty, x, o: ty === "say" ? null : choices(ty, x, n) });
const talkQs = (g) => g.talk.q.map(([q, ...o]) => ({ ty: "talk", g, q, o: shuffle(o.map((h, i) => ({ h, ok: !i }))) }));
/** 네 단원에서 고르게 n개 */
const spread = (xs, n) => { const by = [0, 1, 2, 3].map((u) => shuffle(xs.filter((x) => x.un === u))), out = []; for (let i = 0; out.length < n && by.some((b) => b.length); i++) { const b = by[i % 4]; if (b.length) out.push(b.pop()); } return out; };
const examQs = (g) => { const xs = spread(BY[g.id], 18), t = (a, b, ty) => xs.slice(a, b).map((x) => mk(ty, x)); return [...t(0, 6, "ear"), ...talkQs(g), ...t(6, 12, "fill"), ...t(12, 18, "say")]; };
function gradQs(s) {
  const gs = D.filter((g) => g.sch === s), per = gs.map((g) => spread(BY[g.id], Math.ceil(GRAD[0] / gs.length))), xs = [];
  for (let i = 0; xs.length < GRAD[0]; i++) { const p = per[i % gs.length]; if (p.length) xs.push(p.pop()); else if (per.every((q) => !q.length)) break; }
  const n3 = Math.ceil(gs.length / 3) * 3, ty = (i) => ["ear", "fill", "say"][(i + Math.floor(i / n3)) % 3], qs = xs.map((x, i) => mk(ty(i), x));
  return ["ear", "fill", "say"].flatMap((t) => qs.filter((q) => q.ty === t));
}
const placeQs = (g) => { const xs = spread(BY[g.id].filter((x) => x.f >= 2), 4); return [mk("ear", xs[0]), mk("fill", xs[1]), mk("say", xs[2]), mk("say", xs[3])]; };
/** 단원 수업: 5개씩 듣기 → 빈칸 → 말하기 */
const lessonQs = (xs) => [xs.slice(0, 5), xs.slice(5)].flatMap((h) => [...shuffle(h).map((x) => mk("ear", x, 3)), ...shuffle(h).map((x) => mk("fill", x, 3)), ...shuffle(h).map((x) => mk("say", x))]);

// ── 소리 ────────────────────────────────────────────────
const hasTts = () => !!(window.speechSynthesis && window.SpeechSynthesisUtterance);
let playNo = 0;
const hush = () => { playNo++; if (hasTts()) speechSynthesis.cancel(); $$(".sc-stage [data-talk]").forEach((n) => delete n.dataset.talk); $$(".sc-play.on").forEach((b) => b.classList.remove("on")); };
const say = (t, lang, rate) => { hush(); if (hasTts()) A.speak(t, lang, rate); };
/** 대화 차례로 읽기(A 미국·B 영국 발음). 끝 신호가 안 오는 기기가 있어 시간으로도 넘어감 */
async function playTalk(t, on) {
  hush(); const me = playNo;
  for (let i = 0; i < t.lines.length; i++) { const [who, en] = t.lines[i]; if (me !== playNo) return; on && on(i); await Promise.race([A.speak(en, who === "A" ? "en-US" : "en-GB"), sleep(1800 + en.length * 130)]); await sleep(180); }
  if (me === playNo) { on && on(-1); playNo++; }
}

// ── 그림·공통 조각 ──────────────────────────────────────
const nzNow = () => { try { return window.ETGame?.nzTime?.() || "day"; } catch { return "day"; } };
const banner = (s, time) => { try { return window.ETScene?.campus ? window.ETScene.campus(s, time || nzNow()) : ""; } catch { return ""; } };
const bar = (s) => `<span class="sc-bar" role="img" aria-label="내 말 ${s.own}개, 배우는 중 ${s.seen - s.own}개, 남은 표현 ${s.n - s.seen}개"><i class="own" style="width:${(s.own / s.n) * 100}%"></i><i class="seen" style="width:${((s.seen - s.own) / s.n) * 100}%"></i></span>`;
const legend = (s) => `<span class="sc-leg"><span class="own">내 말 <b>${s.own}</b></span><span class="seen">배우는 중 <b>${s.seen - s.own}</b></span><span class="new">남은 표현 <b>${s.n - s.seen}</b></span></span>`;
const seal = (s) => `<svg class="sc-seal" viewBox="0 0 60 72" aria-hidden="true"><path d="M20 44 L12 70 L24 63 L32 72 L36 46 Z" fill="#c0392b"/><path d="M40 44 L48 70 L36 63 L28 72 L26 46 Z" fill="#a5281d"/><path d="M30 2 l6 5 8 -2 3 8 8 3 -2 8 5 6 -5 6 2 8 -8 3 -3 8 -8 -2 -6 5 -6 -5 -8 2 -3 -8 -8 -3 2 -8 -5 -6 5 -6 -2 -8 8 -3 3 -8 8 2 Z" fill="#e0a63c"/><circle cx="30" cy="30" r="17" fill="#fff6dc"/><text x="30" y="36" text-anchor="middle" font-size="17" font-weight="800" fill="#7a4a12">${s}</text></svg>`;
const dot = (d) => d.slice(0, 10).replace(/-/g, ".");

// ── 그림: 학교 가는 길·교내 지도·수업 장면. scene.js·campus.js·schoolpics.js 가운데 하나라도 없으면 PIC 가 null 이고 글자 화면으로 보임 ──
const PIC = (() => { const T = window.ETScene, C = window.ETCampus, B = window.SCHOOLPICS; return T?.stage && T.kit?.campus && C && B ? { T, C, B } : null; })();
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const still = (svg) => svg.replace('class="propicon"', 'class="propicon still"').replace('class="scn-svg"', 'class="scn-svg still"');
/** 표현의 그림: 장소, 소품, 표정, 말하는 사람(data/schoolpics.js) */
function beat(x) {
  const [place, codes] = PIC.B[x.gd.id]["abcd"[x.un]], [p, mood, who] = codes[x.i].split("|");
  return { place, props: p.split(" + "), mood: mood || "n", npc: who || PIC.C.friends(x.gd.id)[x.un % 2] };
}
const MAPNAME = PIC ? "학교 가는 길" : "학교 지도";
const isKid = (k) => !k || !!PIC.T.kit.PEOPLE[k]?.kid, who = (k) => PIC.C.name(k).replace(/^졸업생 /, "");
/** 장면 한 장. npc2 는 왼쪽에 선 두 번째 사람. 칸 모양이 달라도 말하는 사람(오른쪽)의 얼굴이 남게 맞추고, 낮은 띠(wide)는 머리 쪽을 남김 */
const shot = (o) => {
  const small = o.npc && isKid(o.npc) && isKid(o.npc2);
  return PIC.T.stage(o.place, { time: "day", ...o, kids: !o.npc2 && o.kids !== false, label: `그림: ${[o.npc2, o.npc].filter(Boolean).map(who).join(", ") || "장면"}`, box: o.wide ? `0 ${small ? 100 : 20} 780 400` : "0 0 780 600", par: o.wide ? "" : `${o.npc2 ? "xMid" : "xMax"}Y${small ? "Mid" : "Min"}` });
};
const pics = (ps) => ps.map((p) => `<span class="sc-pic">${PIC.T.propIcon(p)}</span>`).join("");
const talkShot = (g, o) => { const [a, b] = PIC.C.talkers(g.id); return shot({ place: PIC.B[g.id].talk, npc2: a, npc: b, mood: "happy", ...o }); };
/** 시험 보는 곳과 물어보는 사람 */
const EXAMAT = (s) => (s === "w" ? ["boardroom", "simon"] : ["examroom", { c: "professor", p: "advisor" }[s] || "teacher"]), GRADAT = (s) => (s === "w" ? "terrace" : "graduation");
const EARS = '<span class="gm-ears"><i></i><i></i><i></i></span>';
/** 문제 한 개의 장면: 말풍선과 그림은 왼쪽, 말하는 사람은 오른쪽. 시험에서는 선생님이 물어봄 */
function stageHtml(q, r) {
  const x = q.x, g = x ? x.gd : q.g, say = q.ty === "say";
  if (q.ty === "talk") return `<div class="sc-stage two">${talkShot(g)}<button class="sc-play" data-r="talk" aria-label="대화 듣기">▶</button></div>`;
  const b = beat(x), ask = { exam: EXAMAT(g.sch), grad: { w: ["terrace", "simon"], p: ["defence", "professor"], c: ["graduation", "advisor"] }[r.s] || ["hall", "teacher"], place: ["schooloffice", "office"] }[r.k], [place, npc] = ask || [b.place, b.npc];
  const line = q.ty === "ear" ? `<button class="sc-play" data-r="play" aria-label="다시 듣기">${EARS}다시 듣기</button><div class="en" id="scTxt" ${hasTts() ? "hidden" : ""}>${askLine(x)}</div>` : `<div class="en">${gapHtml(x)}</div>`;
  return `<div class="sc-stage">${shot({ place, npc, mood: say ? "happy" : q.ty === "fill" && !ask ? b.mood : "n" })}<div class="sc-l"><div class="gm-say sc-say ${say ? "mine" : ""}" id="scSay" lang="en">${line}</div><div class="sc-pics ${q.ty === "ear" ? "hide" : ""}">${say ? `<span class="sc-me">${PIC.C.head(g.sch, "happy")}</span>` : ""}${pics(b.props)}</div></div><span class="sc-who">${esc(who(npc) || "선생님")}</span></div>`;
}
/** 답한 뒤: 말풍선에 문장 전체, 가렸던 그림을 보이고, 친구가 그 말에 맞는 표정을 지음 */
function stageDone(v, q, ok) {
  const st = $(".sc-stage", v), x = q.x; if (!st || !x) return;
  $("#scSay", st).innerHTML = `<div class="en">${A.tappable(x.x, x.key, x.xk)}</div>`; $(".sc-pics", st).classList.remove("hide");
  const n = $('[data-role="npc"]', st), me = $('[data-role="me"]', st); n.dataset.mood = q.ty === "say" ? (ok ? "joy" : "happy") : beat(x).mood; if (me) me.dataset.mood = ok ? "joy" : "n";
}
/** 문장을 읽는 동안 말하는 사람의 입이 움직임 */
async function speakIn(v, x, rate) {
  hush(); if (!hasTts()) return; const me = playNo, st = $(".sc-stage", v), n = st && ($('[data-role="me"]', st) || $('[data-role="npc"]', st)), ear = st && $(".sc-play", st);
  if (n) n.dataset.talk = "1"; ear?.classList.add("on");
  await Promise.race([A.speak(x.x, undefined, rate), sleep((1800 + x.x.length * 130) / (rate || 1))]);
  if (me === playNo && n) { delete n.dataset.talk; ear?.classList.remove("on"); }
}
/** 수업·시험 동안에는 위아래 막대를 감춰 장면을 크게 봄 */
const focusOn = (on) => document.documentElement.classList.toggle("sc-on", !!(on && PIC));

/** 오늘 수업(app.js curSession)의 그림 띠. 학교 표현은 그 표현의 장면, 생활 표현은 단원에 맞는 장소, 문법은 교실 */
const LIFE = { u01: "kitchen", u02: "bathroom", u03: "kitchen", u04: "kitchen", u05: "kitchen", u06: "garage", u07: "busstop", u08: "checkout", u09: "cafe", u10: "daycare", u11: "classroom", u12: "clinic", u13: "clinic", u14: "bathroom", u15: "homecall", u16: "street", u17: "meeting", u18: "teamroom", u19: "bank", u20: "checkout", u21: "gym", u22: "backyard", u23: "lounge", u24: "lounge" };
function strip(x) {
  if (!PIC) return ""; let b;
  if (x.sch) b = beat(x);
  else { const a = window.ETGame?.autoBeat?.(x.g ? x.e : `${x.e}. ${x.x}`) || { props: [] }, place = x.g ? "classroom" : LIFE[x.unit.id] || "street"; b = { place, npc: x.g ? "teacher" : PIC.T.kit.PLACES[place].npc, mood: "happy", props: a.props.map((p) => p.id) }; }
  return `<div class="sc-stage strip">${shot({ ...b, mood: "happy", wide: 1 })}<div class="sc-l"><div class="sc-pics">${pics(b.props)}</div></div>${x.sch ? `<span class="sc-who">${esc(who(b.npc))}</span>` : ""}</div>`;
}
const stripDone = (el, ok) => { const n = $('.sc-stage [data-role="npc"]', el); if (n) n.dataset.mood = ok ? "joy" : "puzzled"; };

// ── 지도: 학교 가는 길(학년 고르기)과 교내(단원·대화·시험 고르기) ───────────────
/** 지도에서 걷기: at(id) 는 내가 서는 자리(발) */
function mapCtl(v, W, at, sel) {
  const box = $(".tg-scroll", v), ava = $(".tg-ava", v);
  const put = (id) => { const p = at(id); ava.style.left = (p.x / W) * 100 + "%"; ava.style.top = (p.y / 420) * 100 + "%"; };
  const look = (id, smooth) => box.scrollTo({ left: (at(id).x / 420) * box.clientHeight - box.clientWidth / 2, behavior: smooth && !calm() ? "smooth" : "auto" });
  const nav = () => { const m = box.scrollWidth - box.clientWidth; $('[data-d="-1"]', v).disabled = box.scrollLeft < 8; $('[data-d="1"]', v).disabled = box.scrollLeft > m - 8; };
  box.onscroll = nav; put(sel); look(sel); nav();
  V.map = { go(id) { ava.classList.add("walk"); clearTimeout(ava._t); ava._t = setTimeout(() => ava.classList.remove("walk"), 900); put(id); look(id, true); }, nav: (d) => box.scrollBy({ left: d * box.clientWidth * .7, behavior: calm() ? "auto" : "smooth" }) };
}
const world = (W, svg, inner, sch, label) => `<div class="tg-map"><div class="tg-scroll" tabindex="0" role="region" aria-label="${label}(옆으로 밀어 보기)"><div class="tg-world" style="--w:${W};--h:420">${svg}${inner}<div class="tg-ava">${PIC.C.avatar(sch)}</div></div></div><button class="tg-nav l" data-sc="nav" data-d="-1" aria-label="왼쪽으로">‹</button><button class="tg-nav r" data-sc="nav" data-d="1" aria-label="오른쪽으로">›</button>`;
const nums = (s) => `<small class="sc-nums">내 말 <b>${s.own}</b> · 배우는 중 <b>${s.seen - s.own}</b> · 남은 <b>${s.n - s.seen}</b></small>`;
const spot = (pic, h, p, mid, btns, on) => `<button class="tg-thumb" ${on} tabindex="-1" aria-hidden="true">${pic}</button><div class="tg-pi"><h3>${h}</h3><p>${p}</p></div><div class="sc-spot-m">${mid}</div><div class="sc-spot-b">${btns}</div>`;
const spotBtn = (t, k, d, main) => `<button class="btn ${main ? "primary" : ""}" data-sc="${k}" ${d}>${t}</button>`;

const roadNow = () => !!(ST().cur || ST().placed);
function roadSpot() {
  const id = V.sel;
  if (id[0] === "g") {
    const s = id[1], w = U(s), gs = D.filter((g) => g.sch === s), d = ST().dip[s] || {}, last = gs[gs.length - 1], ps = gs.filter((g) => stat(g).pass).length, f = PIC.C.friends(last.id);
    return spot(PIC.T.thumb(GRADAT(s), { npc: f[0], mood: d.p ? "joy" : "happy", time: "day" }), `${w.full} ${d.p ? w.dip : w.grad}`, d.p ? `${dot(d.p)}에 ${w.done}했어요. ${d.b}/${GRAD[0]}` : `${GRAD[0]}문제 가운데 ${GRAD[1]}개 이상 맞히면 ${eul(w.dip)} 받아요.${d.n ? ` 지금까지 최고 ${d.b}` : ""}`,
      `${bar({ own: ps, seen: ps, n: gs.length })}<small class="sc-nums">통과한 ${w.yr} <b>${ps}</b>/${gs.length}</small>`, spotBtn(`${d.p ? w.dip : w.grad} 보기`, d.p ? "dip" : "grad", `data-s="${s}"`, 1) + spotBtn(`${gname(last)} ${w.room}로`, "grade", `data-g="${last.id}"`), `data-sc="${d.p ? "dip" : "grad"}" data-s="${s}"`);
  }
  const g = grade(id), s = stat(g), c = cur(), on = roadNow() && g === c, u = Math.max(0, g.units.findIndex((_, i) => BY[g.id].some((x) => x.un === i && !itemSt(x)))), t = A.todayLeft(), dg = `data-g="${g.id}"`;
  return spot(PIC.T.thumb(PIC.B[g.id]["abcd"[u]][0], { npc: PIC.C.friends(g.id)[u % 2], mood: "happy", time: "day" }), `${gname(g)}${on ? ' <span class="tag">지금</span>' : s.master ? ' <span class="tag">★ 마스터</span>' : s.pass ? ' <span class="tag">✓ 통과</span>' : ""}`, esc(g.t), bar(s) + nums(s),
    spotBtn(`${U(g.sch).room}로 들어가기`, "grade", dg, 1) + (on ? spotBtn(t.left ? `오늘 수업 ${t.left}개` : "10개 더 하기", "go", "") : spotBtn(`이 ${U(g.sch).yr}부터 배우기`, "enrol", dg)), `data-sc="grade" ${dg}`);
}
/** 배치 시험 권하기, 또는 다른 학년을 보고 있을 때 지금 학년으로 돌아가기 */
const roadPill = () => (!roadNow() ? '<button class="tg-new" data-sc="place">배치 시험으로 내 학년 찾기</button>' : V.sel !== cur().id ? `<button class="tg-new" data-sc="pin" data-p="${cur().id}">지금 ${to(U(cur().sch).yr)}</button>` : "");
function roadHtml(all, ps, dips) {
  const C = PIC.C, c = cur(), now = roadNow(), pl = ST().placed, pi = pl ? D.findIndex((y) => y.id === pl.g) : -1; if (!V.sel || !C.gradeAt[V.sel]) V.sel = c.id;
  const at = (id) => `style="left:${((C.gradeAt[id].x / C.RW) * 100).toFixed(3)}%;top:${((C.gradeAt[id].y / C.RH) * 100).toFixed(3)}%"`, pin = (id, cls, inner, nm, aria) => `<button class="tg-pin sc-pin ${cls} ${V.sel === id ? "sel" : ""}" data-sc="pin" data-p="${id}" ${at(id)} aria-label="${aria}">${inner}<span class="nm">${nm}</span></button>`;
  const grades = D.map((g, i) => { const s = stat(g), on = now && g === c, skip = i < pi && !s.seen && !s.pass, st = s.master ? "마스터" : s.pass ? "시험 통과" : skip ? "건너뜀" : "";
    return pin(g.id, `${on ? "now" : ""} ${s.master ? "master" : s.pass ? "pass" : skip ? "skip" : ""}`, `<span class="sc-ring" style="--a:${(s.own / s.n) * 100};--b:${(s.seen / s.n) * 100}"><b>${s.master ? "★" : g.g}</b></span>${on ? '<span class="td">지금</span>' : ""}`, skip ? "건너뜀" : s.seen || s.pass ? `${s.pass ? "✓ " : ""}${s.own}/${s.n}` : lname(g), `${gname(g)}${on ? `, 지금 ${U(g.sch).yr}` : ""}${st ? `, ${st}` : ""}, 내 말 ${s.own}개`); }).join("");
  const grads = SCHS.map((s) => { const d = ST().dip[s]?.p; return pin("g" + s, d ? "dip" : "", `<span class="ic">${still(PIC.T.propIcon(d ? "medal" : "gradcap"))}</span>`, d ? U(s).dip : U(s).grad, `${U(s).full} ${d ? U(s).dip : U(s).grad}`); }).join("");
  const signs = SCHS.map((s) => `<span class="sc-sign" style="left:${((C.schoolAt[s] / C.RW) * 100).toFixed(3)}%"><b>${SCH[s].t}</b><small>${SCH[s].a}</small></span>`).join("");
  return `<section class="tg sc-world" aria-label="학교 가는 길"><div class="tg-hud"><span class="tg-face">${C.head(c.sch, "happy")}</span><div class="tg-lv"><b>${now ? (c.sch === "w" ? `${to(gname(c))} 일하는 중` : `${gname(c)}에 다니는 중`) : "원어민 학교"}</b><div class="tg-xp"><i style="width:${(all / items.length) * 100}%"></i></div><small>내 말 ${all}/${items.length} · 통과 ${ps}/${D.length} · 졸업 ${dips}/${SCHS.length}</small></div></div>
    ${world(C.RW, C.road(nzNow()), signs + grades + grads, V.sel[0] === "g" ? V.sel[1] : grade(V.sel).sch, "학교 가는 길")}<span id="scPill">${roadPill()}</span></div><div class="sc-spot" id="scSpot">${roadSpot()}</div></section>`;
}
const roadAt = (id) => ({ x: PIC.C.gradeAt[id].x, y: 400 });
/** 지도에서 자리 고르기. 같은 자리를 한 번 더 누르면 들어감 */
function choosePin(id) {
  if (id === V.sel && id[0] !== "g" && !$("#scPill [data-p]")?.matches(":focus")) return toHash("school/" + id);
  const was = V.sel, sch = (k) => (k[0] === "g" ? k[1] : grade(k).sch), v = $(".sc-world"); V.sel = id;
  $$(".sc-pin", v).forEach((p) => p.classList.toggle("sel", p.dataset.p === id)); if (sch(was) !== sch(id)) $(".tg-ava", v).innerHTML = PIC.C.avatar(sch(id));
  $("#scSpot").innerHTML = roadSpot(); $("#scPill").innerHTML = roadPill(); V.map.go(id);
}

/** 교내(회사)의 방 여섯: 단원 a~d, 또래의 대화, 시험 */
function roomPic(g, i) {
  if (i === 4) { const [a, b] = PIC.C.talkers(g.id); return still(PIC.T.stage(PIC.B[g.id].talk, { npc2: a, npc: b, mood: "happy", kids: false, time: "day", box: "130 40 532 560", par: `xMidY${isKid(a) && isKid(b) ? "Mid" : "Min"}` })); }
  return i === 5 ? PIC.T.thumb(EXAMAT(g.sch)[0], { npc: EXAMAT(g.sch)[1], mood: "happy", time: "day" }) : PIC.T.thumb(PIC.B[g.id]["abcd"[i]][0], { npc: PIC.C.friends(g.id)[i % 2], mood: "happy", time: "day" });
}
const unitStat = (g, i) => { const xs = BY[g.id].filter((x) => x.un === i); return { own: xs.filter((x) => isMine(itemSt(x))).length, seen: xs.filter((x) => itemSt(x)).length, n: xs.length }; };
/** 지금 학년에서 다음으로 갈 방: 새 표현이 남은 단원 → 학년말 시험 */
const nextRoom = (g) => { const i = [0, 1, 2, 3].findIndex((u) => unitStat(g, u).seen < 10); return i >= 0 ? i : stat(g).pass ? 4 : 5; };
function roomSpot(g) {
  const i = V.room.i, dg = `data-g="${g.id}"`, pic = roomPic(g, i), tk = ST().talk[g.id], e = ST().ex[g.id] || {};
  if (i === 4) return spot(pic, esc(g.talk.t), esc(Object.values(g.talk.who).join(", ")), `<small class="sc-nums">${tk === undefined ? "듣고 두 문제를 풀어요." : `두 문제 가운데 <b>${tk}</b>개 맞혔어요.`}</small>`, spotBtn("대화 듣기", "talk", dg, 1) + spotBtn(`AI ${U(g.sch).mate}와 말하기`, "ai", dg), `data-sc="talk" ${dg}`);
  if (i === 5) return spot(pic, U(g.sch).exam, `네 가지 유형 ${EXAM[0]}문제. ${EXAM[1]}개 이상이면 통과예요.`, `<small class="sc-nums">${e.p ? `✓ ${dot(e.p)} 통과 · 최고 <b>${e.b}</b>/${EXAM[0]}` : e.n ? `${e.n}번 봤고 최고 <b>${e.b}</b>/${EXAM[0]}` : "언제든 볼 수 있어요."}</small>`, spotBtn(e.n ? "다시 보기" : "시험 보기", "exam", dg, 1) + spotBtn("마스터 조건 보기", "goal", ""), `data-sc="exam" ${dg}`);
  const s = unitStat(g, i), m = askable(g, i).length;
  return spot(pic, esc(g.units[i].t.split(" — ")[0]), esc(g.can[i]), bar(s) + nums(s), (s.seen === s.n && m ? spotBtn("내 말로 만들기", "mine", `${dg} data-u="${i}"`, 1) : spotBtn(s.seen ? "단원 수업 다시 하기" : "단원 수업 시작", "lesson", `${dg} data-u="${i}"`, 1)) + spotBtn("표현 10개 보기", "list", `${dg} data-u="${i}"`), `data-sc="lesson" ${dg} data-u="${i}"`);
}
function groundsHtml(g) {
  const C = PIC.C, s = stat(g), on = ST().cur === g.id, nx = D[D.indexOf(g) + 1], w = U(g.sch), go = nextRoom(g), dg = `data-g="${g.id}"`; if (V.room?.g !== g.id) V.room = { g: g.id, i: go };
  const names = [...g.units.map((u, i) => { const k = unitStat(g, i); return [u.t, `내 말 ${k.own}/${k.n}`]; }), [w.talk, ST().talk[g.id] === undefined ? "두 문제" : `${ST().talk[g.id]}/2`], [w.exam, s.pass ? "✓ 통과" : s.ex.n ? `최고 ${s.ex.b}/${EXAM[0]}` : `${EXAM[0]}문제`]];
  const rooms = names.map(([t, k], i) => `<button class="sc-room ${V.room.i === i ? "sel" : ""}" data-sc="room" data-i="${i}" style="left:${((C.roomAt[i].x / C.GW) * 100).toFixed(3)}%;top:${((C.roomAt[i].y / 420) * 100).toFixed(3)}%" aria-label="${esc(t)}, ${k}${i === go ? ", 다음 차례" : ""}"><span class="fr">${roomPic(g, i)}</span>${i === go ? '<span class="td">다음</span>' : ""}<span class="nm"><b>${esc(t.split(" — ")[0])}</b><small>${k}</small></span></button>`).join("");
  const main = s.pass && on && nx ? [`다음 ${to(U(nx.sch).yr)}`, "up"] : on ? ["오늘 수업", "go"] : [`이 ${w.yr}부터`, "enrol"];
  return `<section class="tg sc-world" aria-label="${gname(g)} ${w.in}"><div class="tg-hud"><span class="tg-face">${C.head(g.sch, "happy")}</span><div class="tg-lv"><b>${gname(g)}${s.master ? " ★ 마스터" : s.pass ? " ✓ 통과" : ""}</b>${bar(s)}<small class="sc-nums">내 말 <b>${s.own}</b>/${s.n} · 배우는 중 <b>${s.seen - s.own}</b></small></div><button class="btn primary sc-hb" data-sc="${main[1]}" ${dg}>${main[0]}</button></div>
    ${world(C.GW, C.grounds(g.sch, nzNow()), rooms, g.sch, `${gname(g)} ${w.in}`)}</div><div class="sc-spot" id="scSpot">${roomSpot(g)}</div></section>`;
}
const roomAtId = (i) => ({ x: PIC.C.roomAt[i].x, y: 390 });
function chooseRoom(i) {
  V.room.i = i; $$(".sc-room").forEach((r, k) => r.classList.toggle("sel", k === i)); $("#scSpot").innerHTML = roomSpot(grade(V.g)); V.map.go(i);
}

// ── 홈 카드 ─────────────────────────────────────────────
function home(v) {
  V.g = ""; const g = cur(), s = stat(g), t = A.todayLeft(), fresh = !ST().cur && !ST().placed, next1 = D[D.indexOf(g) + 1], goUp = s.pass && next1, ready = !s.pass && s.seen >= 30;
  const old = $(".cur-card", v), card = document.createElement("section"); card.className = "card sc-card";
  card.innerHTML = `<button class="sc-ban" data-sc="map" aria-label="${MAPNAME} 열기">${nextPic(g)}<span class="sc-tag">${fresh ? "원어민 학교" : gname(g)}</span></button><div class="sc-in">${fresh
    ? `<h3>몇 학년부터 다닐까요?</h3><p class="small muted sc-p">원어민이 초등학교부터 대학원, 직장까지 실제로 자주 쓰는 표현을 차례로 익혀요. 배치 시험(최대 20문제)이 시작할 학년을 찾아 줘요.</p>
      <div class="row sc-btns"><button class="btn primary big" data-sc="place">내 학년 찾기</button><button class="btn" data-sc="first">초등 1학년부터</button></div>${t.left ? `<button class="lnk small" data-sc="go">나중에 정하고 오늘 수업 하기 (${t.left}개)</button>` : ""}`
    : `<h3>${esc(g.t)}</h3>${bar(s)}${legend(s)}
      <p class="sc-today">${t.left ? `오늘 수업: 새 표현 <b>${t.doneNew}/${t.quota}</b>, 문법 <b>${t.doneGram}/${t.gramQuota}</b>${t.due + t.gDue ? `, 복습 <b>${t.due + t.gDue}</b>` : ""}` : `<b class="good">✓ 오늘 수업 끝</b> 새 표현 ${t.doneNew}개, 문법 ${t.doneGram}문장`}${t.backlog ? '<span class="bad small"> 복습이 많이 밀려 새 표현은 잠시 쉬어요</span>' : ""}</p>
      ${goUp ? `<button class="btn primary big" data-sc="up">${upTo(next1)}</button><button class="btn big" data-sc="go">${t.left ? `오늘 수업 (${t.left}개)` : "10개 더 하기"}</button>`
      : t.left ? `<button class="btn primary big" data-sc="go">${t.doneNew ? "오늘 수업 이어 하기" : "오늘 수업 시작하기"} (${t.left}개)</button>` : `<button class="btn big" data-sc="more">10개 더 하기</button>`}
      <div class="row sc-btns"><button class="btn sm ${V.run ? "hot" : ""}" data-sc="map">${V.run ? "풀던 문제 이어 풀기" : MAPNAME}</button><button class="btn sm" data-sc="grade">${gname(g)} ${U(g.sch).room}</button>${ready ? `<button class="btn sm hot" data-sc="exam">${U(g.sch).exam} 보기</button>` : ""}${t.test ? `<button class="btn sm" data-sc="week">주간 테스트</button>` : ""}</div>`}</div>`;
  if (old) old.remove();
  ($("#homeSlot", v) || v).prepend(card);
  bind(card);
}
const toHash = (h) => { if (location.hash.slice(1) === h) A.go(h); else location.hash = h; };
/** 홈 카드 그림: 다음에 배울 표현 셋을 말하는 친구와 함께 */
function nextPic(g) {
  const xs = PIC ? ring().flatMap((y) => [...BY[y.id]].sort((a, b) => a.un - b.un || b.f - a.f || a.i - b.i)).filter((x) => !itemSt(x)).slice(0, 3) : []; if (!xs.length) return banner(g.sch);
  return `${shot({ ...beat(xs[0]), wide: 1 })}<span class="sc-next"><small>다음에 배울 말</small>${pics(xs.map((x) => beat(x).props[0]))}</span>`;
}
/** 버튼 한곳에서 처리 */
function act(k, b) {
  const g = V.g ? grade(V.g) : cur(), G = b.dataset.g ? grade(b.dataset.g) : g;
  ({ map: () => toHash("school"), grade: () => toHash("school/" + G.id), home: () => toHash("home"), go: () => (A.todayLeft().left ? A.curSession() : A.more()), more: () => A.more(), week: () => A.curTest(),
    place: () => startPlace(), first: () => enrol(D[0], "초등 1학년부터 시작해요"), up: () => { const n = D[D.indexOf(cur()) + 1]; if (n) enrol(n, `${be(gname(n))} 됐어요`); }, enrol: () => enrol(G, `${to(gname(G))} 옮겼어요`),
    pin: () => choosePin(b.dataset.p), room: () => chooseRoom(+b.dataset.i), nav: () => V.map?.nav(+b.dataset.d), goal: () => $("#scGoal").scrollIntoView({ behavior: calm() ? "auto" : "smooth" }),
    list: () => { const d = $(`details[data-u="${G.id}${"abcd"[+b.dataset.u]}"]`); d.open = true; d.scrollIntoView({ behavior: calm() ? "auto" : "smooth" }); },
    exam: () => startExam(G), grad: () => startGrad(b.dataset.s), dip: () => showDip(b.dataset.s), lesson: () => startLesson(G, +b.dataset.u), mine: () => startMine(G, b.dataset.u), talk: () => talkSheet(G), info: () => infoSheet(), resume: () => A.render(), life: () => A.curMap(), gram: () => A.gramOpen(b.dataset.key),
    scene: () => { const sc = (window.SCENARIOS || []).find((x) => x.id === b.dataset.id); if (sc && window.ETGame) window.ETGame.play(sc); }, mono: () => A.openMono(b.dataset.id), ai: () => aiTalk(G) })[k]?.();
}
const bind = (el) => { el.onclick = (e) => { const b = e.target.closest("[data-sc]"); if (b?.closest("summary")) e.preventDefault(); if (b && el.contains(b)) act(b.dataset.sc, b); }; };
function enrol(g, msg) { ST().cur = g.id; V.sel = g.id; V.room = null; ST().at = new Date().toISOString(); A.save(); if (msg) A.toast(msg); if (A.tab() === "school") toHash("school/" + g.id); else A.render(); scrollTo(0, 0); }

// ── 내 말로 만들기 ───────────────────────────────────────
/** 단원(또는 학년)에서 배운 표현을 바로 물어봄. 화면과 셈은 오늘 수업의 복습과 같음(app.js curSession → mark) */
function startMine(g, u) {
  const un = u === undefined ? undefined : +u, xs = askable(g, un).slice(0, 10);
  if (!xs.length) {   // 오늘 물어볼 것이 없으면 그 단원을 열어 까닭을 보여 줌
    if (un === undefined) return;
    const d = $(`details[data-u="${g.id}${"abcd"[un]}"]`); if (d) { d.open = true; d.scrollIntoView({ behavior: calm() ? "auto" : "smooth" }); } return A.toast(mineSay(g, un));
  }
  A.curSession(xs.map((x) => ({ x, kind: "review" })), "내 말로 만들기", () => {
    const own = xs.filter((x) => isMine(itemSt(x))).length, one = xs.filter((x) => itemSt(x).o === 1).length, no = xs.length - own - one, left = askable(g, un).length;
    return [own && `<b>${own}개가 내 말이 됐어요.</b>`, one && `${one}개는 내일부터 한 번 더 바로 말하면 내 말이 돼요.`, no && `틀린 ${no}개는 내일 다시 물어봐요.`, left && `오늘 물어볼 표현이 ${left}개 더 있어요.`].filter(Boolean).join(" ");
  });
}
/** 단원에서 내 말을 어떻게 채우는지, 지금 무엇을 하면 되는지 한 줄 */
function mineSay(g, un) {
  const s = unitStat(g, un), n = askable(g, un), one = n.filter((x) => itemSt(x).o).length, wait = s.seen - s.own - n.length;
  return n.length ? `다른 날 두 번 이어서 바로 말하면 내 말이 돼요. ${one === n.length ? `오늘 ${one}개는 한 번만 더 말하면 돼요.` : `오늘 ${n.length}개를 물어볼 수 있어요.${one ? ` 그중 ${one}개는 한 번만 더 말하면 돼요.` : ""}`}`
    : wait ? `오늘 물어볼 것은 다 했어요. 내일부터 ${wait}개를 다시 물어봐요.` : s.own === s.n ? "이 단원은 모두 내 말이에요." : "단원 수업을 들으면 다음 날부터 여기서 내 말로 만들 수 있어요.";
}
/** 표현마다 내 말까지 얼마나 남았는지. 오늘 처음 물어보는 것은 단원 설명에 있으니 비워 둠 */
const mineRow = (c) => { if (!c || isMine(c)) return ""; const now = canAsk(c), t = c.o ? `두 번 중 한 번 말했어요. ${now ? "오늘" : "내일부터"} 한 번 더` : now ? "" : "내일부터 물어봐요"; return t && `<em class="${now ? "now" : ""}">${t}</em>`; };

// ── 학교 지도 ───────────────────────────────────────────
function view(box, sub) {
  const v = document.createElement("div"); v.className = "sc-root"; box.replaceChildren(v);
  if (V.run) return drawRun(v);
  V.g = grade(sub) ? sub : ""; focusOn(false);
  v.innerHTML = V.g ? gradeHtml(grade(V.g)) : mapHtml(); bind(v);
  if (PIC) V.g ? mapCtl(v, PIC.C.GW, roomAtId, V.room.i) : mapCtl(v, PIC.C.RW, roadAt, V.sel);
  $$("details[data-u]", v).forEach((d) => (d.ontoggle = () => { V.open[d.dataset.u] = d.open; }));
}
function mapHtml() {
  const c = cur(), all = items.filter((x) => isMine(itemSt(x))).length, ms = D.filter((g) => stat(g).master).length, ps = D.filter((g) => stat(g).pass).length, dips = SCHS.filter((s) => ST().dip[s]?.p), pl = ST().placed, now = !!(ST().cur || pl);
  const gbtn = (g) => { const s = stat(g), skip = pl && D.indexOf(g) < D.findIndex((y) => y.id === pl.g) && !s.seen && !s.pass, on = now && g === c;
    return `<button class="sc-g ${on ? "on" : ""} ${s.master ? "master" : s.pass ? "pass" : skip ? "skip" : ""}" data-sc="grade" data-g="${g.id}"><span class="sc-ring" style="--a:${(s.own / s.n) * 100};--b:${(s.seen / s.n) * 100}"><b>${s.master ? "★" : g.g}</b></span><small>${on ? "지금" : s.master ? "마스터" : s.pass ? "시험 통과" : skip ? "건너뜀" : s.seen ? `${s.own}/${s.n}` : lname(g)}</small></button>`; };
  const four = `<div class="sc-four">${SCHS.map((s) => { const w = U(s), gs = D.filter((g) => g.sch === s), d = ST().dip[s] || {}; return `<section class="card sc-school"><div class="sc-ban">${banner(s)}<span class="sc-tag">${SCH[s].t}</span></div><div class="sc-in"><p class="small muted sc-p">${SCH[s].a}. ${SCH[s].d}</p><div class="sc-gs n${gs.length}">${gs.map(gbtn).join("")}</div>
      ${d.p ? `<button class="sc-dip" data-sc="dip" data-s="${s}">${seal(SCH[s].k || SCH[s].s[0])}<span><b>${w.full} ${w.dip}</b><small>${dot(d.p)} · ${w.grad} ${d.b}/${GRAD[0]}</small></span></button>` : `<button class="btn sm sc-grad" data-sc="grad" data-s="${s}">${w.grad} (${GRAD[0]}문제, ${GRAD[1]}개 이상 통과)${d.n ? ` · 최고 ${d.b}` : ""}</button>`}</div></section>`; }).join("")}</div>`;
  return `<button class="lnk sc-back" data-sc="home">‹ 홈</button>${PIC ? roadHtml(all, ps, dips.length) : ""}
    <div class="card sc-head"><h2>원어민 학교</h2><p class="small muted sc-p">또래 원어민이 실제로 자주 쓰는 표현 ${items.length}개를 초등 1학년부터 대학 4학년까지 16개 학년, 대학원 4학기, 직장 4단계로 나눴어요. 표현을 내 말로 만들고 마지막 시험을 통과하면 그 학년을 마스터해요.</p>
      <div class="stats sc-stats"><div class="stat"><b>${all}<em>/${items.length}</em></b><span>내 말</span></div><div class="stat"><b>${ps}<em>/${D.length}</em></b><span>통과한 단계${ms ? ` (마스터 ${ms})` : ""}</span></div><div class="stat"><b>${dips.length}<em>/${SCHS.length}</em></b><span>졸업과 수료</span></div></div>
      <div class="row sc-btns"><button class="btn ${now ? "" : "primary"}" data-sc="place">${pl ? "배치 시험 다시 보기" : "내 학년 찾기 (배치 시험)"}</button><button class="btn" data-sc="info">어떻게 나눴나요</button></div></div>
    ${PIC ? `<details class="card sc-all" data-u="all" ${V.open.all ? "open" : ""}><summary><b>학년, 대학원, 직장 전체 목록</b></summary>${four}</details>` : four}
    <div class="card"><h3>생활 표현 600개</h3><p class="small muted sc-p">어른의 생활에 필요한 표현(집안일, 병원, 회사 등) 24개 단원도 학년과 직장 단계에 나눠 함께 배워요. 하루 새 표현 10개 가운데 6개가 또래 표현, 4개가 생활 표현이에요.</p><button class="btn sm" data-sc="life">생활 단원과 문법 전체 보기</button></div>`;
}
function gradeHtml(g) {
  const s = stat(g), mine = askable(g).length, on = ST().cur === g.id, nx = D[D.indexOf(g) + 1], w = U(g.sch), ck = (ok) => `<span class="sc-ck ${ok ? "on" : ""}" aria-hidden="true">${ok ? "✓" : ""}</span>`, ic = (c) => (isMine(c) ? ["own", "✓", "내 말"] : c ? ["seen", "·", "배우는 중"] : ["new", "", "아직"]);
  const lifeU = g.life.map((id) => { const i = (window.CURRICULUM || []).findIndex((u) => u.id === id), u = (window.CURRICULUM || [])[i]; return u && { i, u, n: u.items.filter((_, k) => A.S.cur.items[`${id}-${String(k + 1).padStart(2, "0")}`]).length }; }).filter(Boolean);
  const scs = g.sc.map((id) => (window.SCENARIOS || []).find((x) => x.id === id)).filter(Boolean), mos = g.mo.map((id) => (window.MONOLOGUES || []).find((x) => x.id === id)).filter(Boolean);
  return `<button class="lnk sc-back" data-sc="map">‹ ${MAPNAME}</button>
    ${PIC ? groundsHtml(g) : `<section class="card sc-card"><div class="sc-ban">${banner(g.sch)}<span class="sc-tag">${gname(g)}${s.master ? " ★ 마스터" : s.pass ? " · 시험 통과" : ""}</span></div><div class="sc-in"><h2>${esc(g.t)}</h2><p class="small muted sc-p">${peer(g)}</p>${bar(s)}${legend(s)}
      ${s.pass && on && nx ? `<button class="btn primary big" data-sc="up">${upTo(nx)}</button>` : on ? `<button class="btn primary big" data-sc="go">오늘 수업 하기</button>` : `<button class="btn primary big" data-sc="enrol" data-g="${g.id}">이 ${w.yr}부터 배우기</button>`}</div></section>`}
    <div class="card" id="scGoal"><h3>이 ${w.yr} 마스터까지</h3>${PIC ? `<p class="small muted sc-p">${esc(g.t)}. ${peer(g)}</p>` : ""}
      <div class="sc-goal">${ck(s.own >= NEED)}<span><b>표현 ${NEED}개를 내 말로</b> <span class="small muted">지금 ${s.own}개. 다른 날 두 번 이어서 바로 말하면 내 말이 돼요.</span>${mine ? `<button class="btn sm hot sc-mb" data-sc="mine" data-g="${g.id}">내 말로 만들기 (${mine > 10 ? `오늘 ${mine}개 중 10개` : `${mine}개`})</button>` : ""}</span></div>
      <div class="sc-goal">${ck(s.pass)}<span><b>${w.exam} ${EXAM[1]}/${EXAM[0]} 이상</b> <span class="small muted">${s.ex.n ? `${s.ex.n}번 봤고 최고 ${s.ex.b}점.` : "듣기, 대화, 빈칸, 말하기."} 언제든 볼 수 있어요.</span></span></div>
      <button class="btn ${!s.pass && s.seen >= 30 ? "primary" : ""}" data-sc="exam" data-g="${g.id}" style="margin-top:8px">${w.exam} ${s.ex.n ? "다시 " : ""}보기</button></div>
    <div class="card"><h3>마치면 이런 말을 할 수 있어요</h3>${g.units.map((u, ui) => { const xs = BY[g.id].filter((x) => x.un === ui), own = xs.filter((x) => isMine(itemSt(x))).length, seen = xs.filter((x) => itemSt(x)).length, key = g.id + "abcd"[ui], n = askable(g, ui).length, at = `data-g="${g.id}" data-u="${ui}"`;
      return `<details class="sc-unit" data-u="${key}" ${V.open[key] ? "open" : ""}><summary><span class="sc-ut"><b>${esc(g.can[ui])}</b><small class="muted">${esc(u.t)} · <button class="sc-ml" data-sc="mine" ${at} aria-label="내 말 ${own}/${xs.length}, ${n ? `${n}개 내 말로 만들기` : "채우는 방법 보기"}">내 말 ${own}/${xs.length} ›</button></small>${bar({ own, seen, n: xs.length })}</span></summary>
        <div class="row sc-ub">${n ? `<button class="btn sm primary" data-sc="mine" ${at}>내 말로 만들기 (${n}개)</button>` : ""}<button class="btn sm ${n || seen === xs.length ? "" : "primary"}" data-sc="lesson" ${at}>단원 수업 (듣기, 빈칸, 말하기)</button></div>
        <p class="small muted sc-how">${mineSay(g, ui)}</p>
        <ul>${xs.map((x) => { const [c, m, l] = ic(itemSt(x)), st = `<span class="sc-ic ${c}" title="${l}" aria-label="${l}">${m}</span>`; return `<li>${PIC ? `<span class="sc-lp">${still(PIC.T.propIcon(beat(x).props[0]))}${c === "new" ? "" : st}</span>` : st}<span class="sc-it"><b>${esc(x.e)}</b> ${freq(x)}${nz(x)}<small>${esc(x.k)}</small>${mineRow(itemSt(x))}</span><button class="act" data-say="${esc(x.x)}" aria-label="${esc(x.e)} 예문 듣기">🔊</button></li>`; }).join("")}</ul></details>`; }).join("")}
      <p class="small muted sc-key">${freq({ f: 3 })} 아주 자주 ${freq({ f: 2 })} 자주 ${freq({ f: 1 })} 가끔 <button class="lnk small" data-sc="info">무슨 기준인가요?</button></p></div>
    <div class="card" ${PIC ? "hidden" : ""}><h3>${w.talk}</h3><button class="sc-row" data-sc="talk" data-g="${g.id}"><span><b>${esc(g.talk.t)}</b><small>${esc(Object.values(g.talk.who).join(", "))} · 듣고 두 문제 풀기</small></span><em>${ST().talk[g.id] === undefined ? "듣기" : `${ST().talk[g.id]}/2`}</em></button>
      <button class="sc-row" data-sc="ai" data-g="${g.id}"><span><b>AI ${w.mate}와 말하기</b><small>${esc(Array.isArray(g.ai) ? g.ai.map((a) => a.t).join(", ") : g.ai.split(". ")[0].replace(/\.$/, ""))}</small></span><em>시작</em></button></div>
    <div class="card" ${lifeU.length + scs.length + mos.length + g.gr.length ? "" : "hidden"}><h3>같은 ${w.yr}에 함께 배우는 것</h3>
      ${lifeU.map(({ i, u, n }) => `<button class="sc-row" data-sc="life"><span><b>${esc(u.t)}</b><small>생활 단원 ${i + 1}</small></span><em>${n}/${u.items.length}</em></button>`).join("")}
      ${scs.map((x) => { const st = A.S.game?.stars?.[x.id] || 0; return `<button class="sc-row" data-sc="scene" data-id="${esc(x.id)}"><span><b>${esc(x.title.split(" — ")[0])}</b><small>장면 게임</small></span><em>${st ? "★".repeat(st) : "플레이"}</em></button>`; }).join("")}
      ${mos.map((m) => `<button class="sc-row" data-sc="mono" data-id="${esc(m.id)}"><span><b>${esc(m.title)}</b><small>독백 낭독</small></span><em>읽기</em></button>`).join("")}
      ${g.gr.length ? `<div class="chips sc-gr"><span class="small muted">문법</span>${g.gr.map((k) => { const p = A.gramInfo(k); return p ? `<button class="chip ${p.seen === p.n ? "on" : ""}" data-sc="gram" data-key="${esc(k)}">${esc(p.name)} <small>${p.seen}/${p.n}</small></button>` : ""; }).join("")}</div>` : ""}</div>`;
}

// ── 수업·시험 진행 ───────────────────────────────────────
function start(r) { V.run = { i: 0, res: [], ...r }; A.closeSheet(); if (A.tab() === "school") A.render(); else toHash("school"); scrollTo(0, 0); }
const startLesson = (g, un) => start({ k: "lesson", g, un, title: `${gname(g)} · ${g.units[un].t}`, qs: lessonQs([...BY[g.id].filter((x) => x.un === un)].sort((a, b) => b.f - a.f || a.i - b.i)) });
const startExam = (g) => start({ k: "exam", g, title: `${gname(g)} ${U(g.sch).exam}`, qs: examQs(g) });
const startGrad = (s) => start({ k: "grad", s, title: `${U(s).full} ${U(s).grad}`, qs: gradQs(s) });
/** 배치 시험: 4문제씩(듣기 1·빈칸 1·말하기 2), 3개 이상 맞으면 위로·아니면 아래로 좁혀 감. 중등 3학년에서 시작해야 24단계 어디든 20문제 안에 끝남 */
const startPlace = () => { const i = Math.min(8, D.length - 1); start({ k: "place", title: "배치 시험", lo: -1, hi: D.length, at: i, tried: [], qs: placeQs(D[i]) }); };
const TY = { ear: "듣기", talk: "대화", fill: "빈칸", say: "말하기" };
function drawRun(v) {
  const r = V.run; hush(); focusOn(true);
  if (r.set) return advance();
  if (r.i >= r.qs.length) return r.k === "place" ? placeNext(v) : finish(v);
  const q = r.qs[r.i], x = q.x, typing = A.S.settings.curMode === "type", total = r.k === "place" ? 20 : r.qs.length; r.tries = 0;
  const opts = q.o ? `<div class="sc-opts">${q.o.map((o, i) => `<button class="sc-opt" data-o="${i}">${esc(o.h)}</button>`).join("")}</div>` : "", play = (k, t) => (PIC ? "" : `<button class="sc-play" data-r="${k}" aria-label="${t}">${k === "talk" ? "▶" : "🔊"}</button>`);
  const body = q.ty === "ear" ? `<p class="small muted">듣고 뜻을 고르세요</p><div class="sc-ear">${play("play", "다시 듣기")}<button class="btn sm" data-r="slow">천천히</button><button class="btn sm" data-r="text">글로 보기</button></div>${PIC ? "" : `<div class="sc-line" id="scTxt" ${hasTts() ? "hidden" : ""}>${askLine(x)}</div>`}${opts}`
    : q.ty === "fill" ? `<p class="small muted">빈칸에 들어갈 말은?</p><b class="sc-ko">${esc(x.xk)}</b>${PIC ? "" : `<div class="sc-line">${gapHtml(x)}</div>`}${opts}`
    : q.ty === "talk" ? `<p class="small muted">대화를 듣고 답하세요. ${esc(Object.values(q.g.talk.who).join(", "))}</p><div class="sc-ear">${play("talk", "대화 듣기")}<button class="btn sm" data-r="text">글로 보기</button></div><div id="scTxt" class="sc-lines" ${hasTts() ? "hidden" : ""}>${q.g.talk.lines.map(([w, en]) => `<p class="${w}"><b>${w}</b> <span data-en="${esc(en)}" data-ask="1">${A.wrapWords(en)}</span></p>`).join("")}</div><b class="sc-ko">${esc(q.q)}</b>${opts}`
    : `<div class="cur-mode" role="group" aria-label="답하는 방법"><button class="chip ${typing ? "" : "on"}" data-r="voice" aria-pressed="${!typing}">🎙 말하기</button><button class="chip ${typing ? "on" : ""}" data-r="type" aria-pressed="${typing}">⌨️ 타이핑</button></div><p class="small muted">${how(typing)}</p><b class="sc-ko">${esc(x.xk)}</b>${PIC ? "" : `<div class="sc-line">${gapHtml(x)}</div>`}<p class="small muted">빈칸 뜻: ${esc(x.k)}</p><div class="cur-hint" id="scHint" hidden>${esc(A.hint(x.key))}</div>
      ${typing ? `<textarea id="scIn" rows="2" placeholder="${PH} (Enter로 확인)" autocapitalize="sentences" autocomplete="off" spellcheck="false"></textarea>` : ""}<div id="scOut" class="small" aria-live="polite"></div><div class="row sc-btns"><button class="btn primary big" data-r="mic">${typing ? "✓ 확인" : "🎙 말하기"}</button><button class="btn" data-r="hint">힌트</button></div>`;
  const askB = `<span class="tag">${TY[q.ty]}</span>${body}${r.k === "lesson" ? "" : '<button class="lnk small sc-idk" data-r="idk">모르겠어요</button>'}`, ans = '<div id="scAns" aria-live="polite"></div>';
  v.innerHTML = `<div class="sc-run ${PIC ? "pic" : ""} ${q.ty} ${typing ? "typing" : ""}"><div class="sc-top"><button class="btn sm" data-r="quit">그만하기</button><b>${esc((PIC && r.k === "lesson" && r.g.units[r.un].t) || r.title)}</b><span class="small muted">${r.k === "place" ? `${r.res.length + 1}번째` : `${r.i + 1}/${total}`}</span></div>
    <div class="sc-prog"><i style="width:${Math.min(100, ((r.k === "place" ? r.res.length : r.i) / total) * 100)}%"></i></div>
    ${PIC ? `${stageHtml(q, r)}<div class="card sc-q"><div class="sc-askb">${askB}</div>${ans}</div>` : `<div class="card sc-q">${askB}</div>${ans}`}</div>`;
  if (q.ty === "ear") speakIn(v, x);
  const el = $("#scIn", v); if (el) { el.focus({ preventScroll: true }); el.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $('[data-r="mic"]', v)?.click(); } }; }
  v.onclick = (e) => { const o = e.target.closest("[data-o]"), b = e.target.closest("[data-r]"); if (o && !r.set) return settle(v, !!q.o[+o.dataset.o].ok, +o.dataset.o); if (b) runAct(v, b.dataset.r, q); };
}
async function runAct(v, k, q, b = $(`[data-r="${k}"]`, v)) {
  const r = V.run, x = q.x;
  if (k === "quit") { if (r.res.length && !confirm("그만할까요? 지금까지 푼 답은 남지 않아요.")) return; hush(); V.run = null; return A.render(); }
  if (k === "play") return speakIn(v, x); if (k === "slow") return speakIn(v, x, .7);
  if (k === "text") { const t = $("#scTxt", v); t.hidden = !t.hidden; b.textContent = t.hidden ? "글로 보기" : "글 가리기"; if (!t.hidden) q.read = 1; return; }
  if (k === "talk") { const b = $(".sc-play", v); if (b.textContent === "■") { hush(); b.textContent = "▶"; return; } b.textContent = "■"; await playTalk(q.g.talk, (i) => { $$("#scTxt p", v).forEach((p, j) => p.classList.toggle("now", j === i)); talkFace(v, q.g.talk, i); }); if ($(".sc-play", v) === b) b.textContent = "▶"; return; }
  if (k === "next") return advance(); if (k === "idk") return r.set || settle(v, false, -1);
  if (k === "hint") { $("#scHint", v).hidden = false; q.hint = 1; return; }
  if (k === "voice" || k === "type") { if (r.set || (A.S.settings.curMode === "type") === (k === "type")) return; A.S.settings.curMode = k; A.save(); return drawRun(v); }
  if (k === "heard") {
    if (A.S.settings.curMode === "type") {   // 타이핑한 말은 AI 가 고칠 데 없이 맞다고 할 때만 통과
      b.disabled = true; b.textContent = "AI가 확인하는 중…";
      let c; try { c = await A.aiAccept(x.xk, x.x, filled(x, q.said)); }
      catch (err) { A.toast(err.message); if (b.isConnected) { b.disabled = false; b.textContent = "다른 말이에요 · AI로 확인"; } return; }
      if (!b.isConnected || V.run !== r) return;
      if (!c.ok) { b.outerHTML = `<div class="small" role="status"><b style="color:var(--bad)">아직 틀린 곳이 있어요.</b> ${A.esc(c.why)}</div>`; return; }
    }
    r.res[r.res.length - 1].ok = true; const a = $("#scAns", v); $(".sc-exp", a)?.classList.replace("bad", "ok"); $(".sc-res", a).textContent = "✓ 맞은 걸로 했어요"; $('[data-r="heard"]', a)?.remove(); $(".sc-diff", a)?.remove(); return; }
  if (k === "mic") {
    if (r.set || r.busy) return; const out = $("#scOut", v), inp = $("#scIn", v); let text = "";
    if (inp) { text = inp.value.trim(); if (!text) return inp.focus(); } else { r.busy = 1; hush(); try { const h = await A.hearSentence(x.x, out); text = h?.text || ""; } catch (e) { out.textContent = e.message; } r.busy = 0; if (V.run !== r || !out.isConnected || !text) return; }
    const j = judge(x, text, !!inp); r.tries++; q.said = text;
    if (j.ok) return settle(v, true, -1, j);
    if (inp && j.moved) {   // 낱말은 다 맞고 순서만 다르면 맞는 문장일 수 있어 AI 에게 바로 물어봄
      r.busy = 1; out.textContent = "순서가 달라서 AI가 확인하는 중…"; let c = null; try { c = await A.aiAccept(x.xk, x.x, filled(x, text), "", true); } catch {} r.busy = 0;
      if (V.run !== r || r.set || !out.isConnected) return; if (c?.ok) { out.textContent = ""; return settle(v, true, -1, j); }
    }
    out.innerHTML = `<div>${inp ? "내가 쓴 말" : "들린 말"}: “${esc(text)}”</div>${r.tries < 2 ? (j.moved ? "낱말은 다 맞았는데 순서가 달라요. " : "") + "한 번 더 해 보세요." : ""}`;
    if (r.tries >= 2) settle(v, false, -1, j);
  }
}
/** 대화에서 지금 말하는 사람(왼쪽 A, 오른쪽 B)의 입만 움직임 */
const talkFace = (v, t, i) => ["npc2", "npc"].forEach((k, j) => { const n = $(`.sc-stage [data-role="${k}"]`, v); if (!n) return; t.lines[i]?.[0] === "AB"[j] ? (n.dataset.talk = "1") : delete n.dataset.talk; });
/** 답이 정해짐: 맞고 틀림과 설명을 보여 주고 다음으로 */
function settle(v, ok, oi, j) {
  const r = V.run, q = r.qs[r.i], x = q.x; r.set = true; hush(); r.res.push({ q, ok });
  $$(".sc-opt", v).forEach((b, i) => { b.disabled = true; if (q.o[i].ok) b.classList.add("ok"); else if (i === oi) b.classList.add("bad"); });
  $$('.sc-idk, [data-r="mic"], [data-r="hint"]', v).forEach((b) => (b.disabled = true)); const inp = $("#scIn", v); if (inp) inp.disabled = true;
  const card = PIC && $(".sc-q", v); if (card) card.style.minHeight = card.offsetHeight + "px";   // 문제 자리에 설명이 들어가도 화면 높이가 그대로이게
  const mine = !ok && oi >= 0 ? `<div class="small sc-mine"><span class="muted">내가 고른 답</span> ${esc(q.o[oi].h)}</div>` : "";
  $("#scAns", v).innerHTML = `<div class="${PIC ? "" : "card "}sc-exp ${ok ? "ok" : "bad"}"><div class="small sc-res">${ok ? "✓ 맞았어요" : q.ty === "say" ? "이렇게 말해요" : "✗ 정답은 이거예요"}</div>${x ? reveal(x, !!PIC) : `${PIC ? `<p class="small muted">${esc(q.q)}</p>` : ""}<b>${esc(q.o.find((o) => o.ok).h)}</b>`}${PIC ? mine : ""}
    ${j && !ok && j.score >= 20 ? `<div class="small sc-diff"><span class="muted">빠지거나 다른 곳</span> ${j.html}</div>` : ""}${!ok && q.ty === "say" && q.said ? `<button class="lnk small" data-r="heard">${A.S.settings.curMode === "type" ? "다른 말이에요 · AI로 확인" : "제대로 말했는데 잘못 들었어요"}</button>` : ""}</div><button class="btn primary big" data-r="next" id="scNext">${r.i + 1 >= r.qs.length && r.k !== "place" ? "결과 보기" : "다음"}</button>`;
  if (card) { stageDone(v, q, ok); card.classList.add("done"); }
  if (x) speakIn(v, x); const n = $("#scNext", v); n.focus({ preventScroll: true }); if (!PIC) n.scrollIntoView({ block: "nearest" });
}
function advance() {
  const r = V.run, last = r.res[r.res.length - 1], q = last.q; hush();
  if (r.k === "lesson" && q.ty === "say") { if (!q.re) A.curMark(q.x, last.ok, true); if (!last.ok && !q.re) r.qs.push({ ...q, re: 1, said: "" }); }   // 틀린 문장은 끝에 한 번 더
  r.set = false; r.i++; A.render(); scrollTo(0, 0);
}
// 키보드: 1~4 보기 고르기, Enter 다음
addEventListener("keydown", (e) => { if (!A || !V.run || A.tab() !== "school" || /^(TEXTAREA|INPUT)$/.test(document.activeElement?.tagName || "") || !$("#sheet").hidden) return; const b = /^[1-4]$/.test(e.key) && $$(".sc-opt")[+e.key - 1]; if (b && !b.disabled) b.click(); });

function placeNext(v) {
  const r = V.run, n = r.res.slice(-4).filter((a) => a.ok).length; r.tried.push([D[r.at].id, n]); n >= 3 ? (r.lo = r.at) : (r.hi = r.at);
  if (r.hi - r.lo > 1 && r.res.length < 20) { r.at = Math.floor((r.lo + r.hi) / 2); r.qs = placeQs(D[r.at]); r.i = 0; r.set = false; return drawRun(v); }
  const g = D[Math.min(r.hi, D.length - 1)], by = (t) => { const a = r.res.filter((y) => t.includes(y.q.ty)); return `${a.filter((y) => y.ok).length}/${a.length}`; }, tried = r.tried;
  V.run = null; focusOn(false); V.sel = g.id; ST().placed = { at: new Date().toISOString(), g: g.id, r: tried }; A.save();
  v.innerHTML = `<button class="lnk sc-back" data-sc="map">‹ ${MAPNAME}</button><section class="card sc-card"><div class="sc-ban">${PIC ? shot({ place: PIC.B[g.id].a[0], npc: PIC.C.friends(g.id)[0], mood: "joy", wide: 1 }) : banner(g.sch)}<span class="sc-tag">배치 시험 결과</span></div><div class="sc-in"><h2>${gname(g)}부터 시작해요</h2><p class="small sc-p">${esc(g.t)}. ${r.hi >= D.length ? "끝까지 통과했어요. 마지막 단계로 마무리해요." : `처음으로 막힌 ${U(g.sch).yr}${bat(U(g.sch).yr) ? "이에요" : "예요"}.`}</p>
    <div class="grid2 sc-two"><div class="stat"><b>${by(["ear", "fill"])}</b><span>알아듣기, 고르기</span></div><div class="stat"><b>${by(["say"])}</b><span>직접 말하기</span></div></div>
    <ul class="sc-tried">${[...tried].sort((a, b) => D.findIndex((y) => y.id === a[0]) - D.findIndex((y) => y.id === b[0])).map(([id, k]) => `<li class="${k >= 3 ? "ok" : "bad"}"><span>${gname(grade(id))}</span><b>${k}/4 ${k >= 3 ? "통과" : "막힘"}</b></li>`).join("")}</ul>
    <button class="btn primary big" data-sc="enrol" data-g="${g.id}">${g.sch === "w" ? `${to(gname(g))} 들어가기` : `${gname(g)}에 들어가기`}</button><button class="btn big" data-sc="map">지도에서 직접 고르기</button><p class="small muted sc-p">앞부분은 '건너뜀'으로 남아요. 짧은 시험이라 정확한 등급은 아니니, 쉬우면 ${to(U(g.sch).exam)} 바로 넘어가세요.</p></div></section>`;
  V.g = ""; bind(v);
}
function finish(v) {
  const r = V.run, ok = r.res.filter((a) => a.ok).length, n = r.res.length, bad = r.res.filter((a) => !a.ok && a.q.x), read = r.res.filter((a) => a.q.read && a.q.ty !== "fill").length; V.run = null; focusOn(false);
  const types = ["ear", "talk", "fill", "say"].map((t) => [t, r.res.filter((a) => a.q.ty === t)]).filter(([, a]) => a.length), score = types.map(([t, a]) => `<div class="stat"><b>${a.filter((y) => y.ok).length}<em>/${a.length}</em></b><span>${TY[t]}</span></div>`).join("");
  const miss = bad.length ? `<h3 style="margin-top:14px">놓친 표현</h3><ul class="sc-miss">${[...new Map(bad.map((a) => [a.q.x.id, a.q.x])).values()].map((x) => `<li>${PIC ? `<span class="sc-lp">${still(PIC.T.propIcon(beat(x).props[0]))}</span>` : ""}<span><b>${esc(x.e)}</b><small>${esc(x.k)}</small></span><button class="act" data-say="${esc(x.x)}" aria-label="예문 듣기">🔊</button></li>`).join("")}</ul>` : "";
  if (r.k === "lesson") {
    const say1 = r.res.filter((a) => a.q.ty === "say" && !a.q.re), k = say1.filter((a) => a.ok).length, nu = r.un + 1;
    if (!ST().cur && !ST().placed) { ST().cur = r.g.id; ST().at = new Date().toISOString(); A.save(); }   // 학년을 안 정하고 수업부터 들었으면 그 학년으로
    v.innerHTML = `<button class="lnk sc-back" data-sc="grade" data-g="${r.g.id}">‹ ${gname(r.g)}</button><div class="card sc-end">${PIC ? `<div class="sc-ban in">${shot({ place: PIC.B[r.g.id]["abcd"[r.un]][0], npc: PIC.C.friends(r.g.id)[r.un % 2], mood: "joy", wide: 1 })}</div>` : ""}<h2>단원 수업 끝</h2><p class="sc-p"><b>${k}/${say1.length}</b>개를 바로 말했어요. 내일부터 오늘 수업이나 ${U(r.g.sch).room}의 '내 말로 만들기'에서 다시 물어볼게요. 다른 날 두 번 이어서 바로 말하면 내 말이 돼요.</p>${miss}
      ${nu < 4 ? `<button class="btn primary big" data-sc="lesson" data-g="${r.g.id}" data-u="${nu}">다음 단원: ${esc(r.g.units[nu].t)}</button>` : ""}<button class="btn big" data-sc="grade" data-g="${r.g.id}">${gname(r.g)} ${U(r.g.sch).room}로</button></div>`;
    V.g = r.g.id; return bind(v);
  }
  // 시험: 말하기 정답은 오늘 바로 말한 것으로, 틀린 것은 내일 복습으로
  for (const a of r.res) if (a.q.x) { if (!a.ok) A.curMark(a.q.x, false); else if (a.q.ty === "say") A.curMark(a.q.x, true); }
  const box = r.k === "exam" ? ST().ex : ST().dip, id = r.k === "exam" ? r.g.id : r.s, [, need] = r.k === "exam" ? EXAM : GRAD, was = box[id] || { b: 0, n: 0, p: "" }, pass = ok >= need;
  box[id] = { b: Math.max(was.b, ok), n: was.n + 1, p: was.p || (pass ? A.today() : "") };
  if (r.k === "grad" && pass) for (const g of D.filter((y) => y.sch === r.s)) { const e = ST().ex[g.id] || { b: 0, n: 0, p: "" }; if (!e.p) ST().ex[g.id] = { ...e, p: A.today(), g: 1 }; }   // 졸업하면 그 학교 학년은 모두 통과
  A.save();
  const lastG = r.k === "exam" ? r.g : D.filter((g) => g.sch === r.s).pop(), nx = D[D.indexOf(lastG) + 1], w = U(lastG.sch), s = r.k === "exam" ? stat(r.g) : null;
  v.innerHTML = `<button class="lnk sc-back" data-sc="map">‹ ${MAPNAME}</button><section class="card sc-card"><div class="sc-ban">${PIC ? shot({ place: r.k === "grad" && pass ? GRADAT(r.s) : pass ? ({ w: "breakroom", p: "quad" }[lastG.sch] || "hall") : EXAMAT(lastG.sch)[0], npc: PIC.C.friends(lastG.id)[0], mood: pass ? "joy" : "happy", wide: 1 }) : banner(lastG.sch, "day")}<span class="sc-tag">${esc(r.title)}</span></div><div class="sc-in sc-end">${r.k === "grad" && pass ? dipHtml(r.s) : `<h2>${pass ? "통과했어요" : "조금 모자라요"}</h2>`}
    <p class="sc-big"><b>${ok}</b>/${n}<small>통과 ${need}</small></p><div class="stats sc-types">${score}</div>${read ? `<p class="small muted">글로 보고 푼 문제 ${read}개</p>` : ""}
    <p class="sc-p">${pass ? (r.k === "grad" ? `${eul(w.all)} 모두 통과로 올렸어요.` : s.master ? `이 ${eul(w.yr)} 마스터했어요.` : `표현 ${NEED - s.own}개를 더 내 말로 만들면 마스터예요.`) : `${need - ok}개만 더 맞히면 통과예요. 놓친 표현은 내일 수업에서 다시 물어볼게요.`}</p>
    ${pass && nx ? `<button class="btn primary big" data-sc="enrol" data-g="${nx.id}">${upTo(nx)}</button>` : pass ? "" : `<button class="btn primary big" data-sc="${r.k}" data-g="${r.g?.id || ""}" data-s="${r.s || ""}">다시 보기</button>`}<button class="btn big" data-sc="grade" data-g="${lastG.id}">${gname(lastG)} ${w.room}로</button>${miss}</div></section>`;
  V.g = ""; bind(v);
}

// ── 졸업장·대화·설명 ─────────────────────────────────────
const dipHtml = (s) => { const d = ST().dip[s] || {}, w = U(s), gs = D.filter((g) => g.sch === s); return `<div class="sc-paper">${seal(SCH[s].k || SCH[s].s[0])}<small>원어민 학교</small><h2>${w.full} ${w.dip}</h2><p>${w.span}, 표현 ${gs.length * 40}개 과정의 ${eul(w.grad)} 통과했습니다.</p><p><b>${dot(d.p || A.today())}</b> · ${d.b}/${GRAD[0]}</p></div>`; };
function showDip(s) { A.openSheet(`${dipHtml(s)}<p class="small muted" style="margin-top:12px">이 과정의 표현을 알아듣고 바로 말할 수 있다는 뜻이에요. ${{ w: "직장에서 일하는", p: "대학원에 다니는" }[s] || "같은 나이"} 원어민과 어휘 전체가 같다는 뜻은 아니에요.${s === "p" ? " 실제 학위와도 관계없어요." : ""}</p><button class="btn big" id="scDipAgain">${U(s).grad} 다시 보기</button>`); $("#scDipAgain").onclick = () => startGrad(s); }
function talkSheet(g) {
  const t = g.talk, qs = talkQs(g); let left = qs.length, right = 0;
  A.openSheet(`<h2>${esc(t.t)}</h2><p class="small muted">${gname(g)} · A ${esc(t.who.A)}, B ${esc(t.who.B)}</p>${PIC ? `<div class="sc-stage two" id="scTalkPic">${talkShot(g)}</div>` : ""}<div class="row sc-btns"><button class="btn primary" id="scPlay">▶ 처음부터 듣기</button><button class="btn" id="scHide" aria-pressed="false">글 가리기</button></div>
    <div class="sc-dlg" id="scDlg">${t.lines.map(([w, en, ko]) => `<div class="${w}"><div class="en">${A.tappable(en, "", ko)}</div><div class="ko">${esc(ko)}</div>${A.rvBtn(en, ko)}<button class="act" data-say="${esc(en)}" data-lang="${w === "A" ? "en-US" : "en-GB"}" aria-label="이 줄 듣기">🔊</button></div>`).join("")}</div>
    ${qs.map((q, i) => `<div class="sc-tq" data-q="${i}"><b>${esc(q.q)}</b><div class="sc-opts">${q.o.map((o, k) => `<button class="sc-opt" data-o="${k}">${esc(o.h)}</button>`).join("")}</div></div>`).join("")}<p id="scTalkEnd" class="small" aria-live="polite"></p>`);
  const pb = $("#scPlay"), lines = $$("#scDlg > div"), idle = () => { pb.textContent = "▶ 처음부터 듣기"; lines.forEach((l) => l.classList.remove("now")); };
  pb.onclick = async () => { if (pb.dataset.on) { delete pb.dataset.on; hush(); return idle(); } pb.dataset.on = 1; pb.textContent = "■ 멈춤"; await playTalk(t, (i) => { lines.forEach((l, j) => l.classList.toggle("now", j === i)); talkFace(document, t, i); }); if (pb.isConnected && pb.dataset.on) { delete pb.dataset.on; idle(); } };
  $("#scDlg").onclick = (e) => { if (!e.target.closest("[data-say], .w")) return; hush(); if (pb.dataset.on) { delete pb.dataset.on; idle(); } };
  $("#scHide").onclick = (e) => { const h = $("#scDlg").classList.toggle("hide"); e.target.textContent = h ? "글 보이기" : "글 가리기"; e.target.setAttribute("aria-pressed", h); };
  $$(".sc-tq").forEach((el) => (el.onclick = (e) => { const b = e.target.closest(".sc-opt"); if (!b || b.disabled) return; const q = qs[+el.dataset.q], ok = !!q.o[+b.dataset.o].ok; $$(".sc-opt", el).forEach((o, i) => { o.disabled = true; if (q.o[i].ok) o.classList.add("ok"); }); if (!ok) b.classList.add("bad"); else right++;
    if (!--left) { ST().talk[g.id] = Math.max(ST().talk[g.id] || 0, right); A.save(); A.log("school"); $("#scTalkEnd").innerHTML = `<b>${right}/2</b> ${right === 2 ? "다 알아들었어요." : "글을 보며 한 번 더 들어 보세요."}`; } }));
}
/** 대학원: 교수와 만나는 상황 셋 가운데 하나를 고름 */
function aiPick(g) {
  A.openSheet(`<h2>AI ${U(g.sch).mate}와 말하기</h2><p class="small muted">${gname(g)} · 어떤 상황을 연습할까요?</p><div class="sc-ais">${g.ai.map((a, i) => `<button class="sc-ai" data-i="${i}">${PIC ? `<span class="pic">${still(PIC.T.thumb(a.at || PIC.B[g.id].talk, { npc: PIC.C.talkers(g.id)[1], mood: "happy", time: "day" }))}</span>` : ""}<span><b>${esc(a.t)}</b><small>${esc(a.s)}</small></span></button>`).join("")}</div>`);
  $$(".sc-ai").forEach((b) => (b.onclick = () => { A.closeSheet(); aiTalk(g, g.ai[+b.dataset.i]); }));
}
const AIROLE = {
  w: "A = me (a Korean adult learner), B = a native speaker I deal with at work, as described in the situation. B must talk like a real person in a New Zealand workplace: natural spoken English, friendly but professional, no textbook lines",
  p: "A = me (a Korean adult learner playing a master's student in business), B = Fiona, my thesis supervisor at a New Zealand university. B must talk like a real supervisor in a one-to-one meeting: natural spoken English, warm but sharp, reacts to what I just said, then asks one short question at a time. No lectures, no textbook lines. My study and its numbers are a made-up example; never cite real papers or real statistics",
};
/** AI 대화: 이 학년에서 배우는 중인 표현 3개를 목표로. one 은 aiPick 에서 고른 상황 */
function aiTalk(g, one) {
  if (Array.isArray(g.ai) && !one) return aiPick(g);
  const xs = BY[g.id], t = [...shuffle(xs.filter((x) => itemSt(x) && !isMine(itemSt(x)))), ...shuffle(xs.filter((x) => isMine(itemSt(x)))), ...shuffle(xs.filter((x) => !itemSt(x) && x.f === 3))].slice(0, 3);
  A.startRoleplay(null, `[${gname(g)}] ${one ? one.s : g.ai}`, { targets: t, banner: PIC ? shot({ place: one?.at || PIC.B[g.id].talk, npc: PIC.C.talkers(g.id)[1], mood: "happy", wide: 1 }) : banner(g.sch), roles: AIROLE[g.sch] || "A = me (a Korean adult learner practising as someone of the same age as B), B = a native speaker of the age described in the situation. B must talk exactly like a real native speaker of that age: the same easy or advanced words, the same tone" });
}
function infoSheet() {
  const n = (f) => items.filter((x) => x.f === f).length;
  A.openSheet(`<h2>이 학교는 이렇게 만들었어요</h2><div class="sc-info">
    <h3>학년을 나눈 기준</h3><p>미국 학생들이 어느 학년에 그 말을 아는지 시험으로 잰 연구(Brysbaert와 Biemiller, 2017)와 몇 살에 익혔는지 물은 연구(Kuperman 외, 2012)를 참고했어요. 그 위에 나이마다 실제로 하는 말(놀이, 친구 문제, 진로, 토론, 회의)을 주제로 묶었어요. 정부가 정한 등급이나 공인 시험은 아니에요.</p><p>대학원 네 학기와 직장 네 단계는 이 연구로 나눈 것이 아니에요. 대학원은 논문 한 편을 쓰는 차례(주제, 설계, 분석, 심사)로 묶었어요. 직장은 새로 들어온 사람, 혼자 일을 맡은 사람, 고객을 설득하는 사람, 팀을 이끄는 사람이 자주 하게 되는 말로 묶었어요.</p><p>대학원 이야기에 나오는 연구, 참가자 수, 결과는 지어낸 예시예요. 석사 논문을 심사하는 방식은 학교마다 달라요. 말로 하는 심사 없이 글로만 심사하는 곳도 많아요.</p>
    <h3>자주 쓰는 말인지 확인한 방법</h3><p>원어민이 실제로 말한 기록 약 1,680만 단어에서 ${items.length}개를 하나씩 세었어요. 부모와 아이의 대화, 전화 통화, 얼굴을 보고 한 대화, 시트콤 대본, 회의, 최근 몇 년의 팟캐스트예요. 대학원과 직장 표현의 횟수는 일과 연구를 다룬 대담과 회의 기록에서 주로 나왔어요.</p>
    <ul class="sc-flist">${[3, 2, 1].map((f) => `<li>${freq({ f })} <b>${F[f][0]}</b> ${F[f][1]} <span class="muted">${n(f)}개</span></li>`).join("")}</ul>
    <h3>마스터의 뜻</h3><p>'내 말'은 다른 날 두 번 이어서 바로 말한 표현이에요. 단원의 '내 말로 만들기', 오늘 수업의 복습, 시험의 말하기에서 채워져요. 한 학년(대학원은 한 학기, 직장은 한 단계)의 표현 40개 가운데 ${NEED}개를 내 말로 만들고 학년말 시험(대학원은 학기말 시험, 직장은 승진 시험)에서 ${EXAM[1]}/${EXAM[0]} 이상을 받으면 마스터예요. 졸업 시험, 논문 심사, 수료 시험은 ${GRAD[1]}/${GRAD[0]} 이상이에요.</p>
    <h3>알아 두세요</h3><p>원어민은 여기 있는 표현보다 훨씬 많은 단어를 알아요. 졸업과 수료는 그 단계에서 자주 쓰는 표현을 알아듣고 바로 말할 수 있다는 뜻이에요. 셈에 쓴 기록은 대부분 미국 영어예요. <span class="sc-nz">NZ</span> 표시는 뉴질랜드에서 흔한 쓰임을 설명에 따로 적은 것으로, 센 결과가 아니에요.</p>
    <p class="small muted">센 자료: AO-CHILDES, Switchboard, Santa Barbara Corpus, AMI Meeting Corpus, 시트콤 대본(Friends, Seinfeld), Overheard in New York, 공개된 팟캐스트 녹취록</p></div>`);
}
return { init: (app) => { A = app; }, items, mark, next, judge, filled, how, PH, ask, reveal, gramOrder, gramGrade, home, view, gname, stat, cur: () => cur(), leave: () => { hush(); focusOn(false); }, busy: () => !!V.run, strip, stripDone, _: { choices, examQs, gradQs, placeQs, lessonQs, V: () => V } };
})();
