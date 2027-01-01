/* English Trainer — 코드별 학습 이력(Cloudflare KV) + Gemini 보조 */
(() => {
"use strict";

// ── 유틸 ────────────────────────────────────────────────
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Pacific/Auckland" }).format(new Date());
const addDays = (d, n) => { const t = new Date(d + "T12:00:00Z"); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const dayNum = (d) => Math.floor(new Date(d + "T12:00:00Z").getTime() / 86400000);
const norm = (s) => String(s || "").toLowerCase().replace(/[’']/g, "'").replace(/[^a-z0-9' ]+/g, " ").replace(/\s+/g, " ").trim();
const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
const lsDel = (k) => { try { localStorage.removeItem(k); } catch {} };
const SRS = [1, 3, 7, 14, 30, 60];

function toast(msg, ms = 2200) {
  const t = $("#toast"); t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), ms);
}

// ── 상태 & 동기화 ───────────────────────────────────────
let CODE = "";
let S = null;
const blank = () => ({ v: 1, rev: 0, created: today(), saved: [], scenarios: [], wrong: [], words: [], history: {}, done: {}, expr: {}, speak: {}, train: {}, errors: [], monos: [], monoLog: [], monoWeak: {}, game: {}, school: {}, settings: { accent: "en-US", rate: 0.95, showKo: true } });
/** 장면 게임 기록(별·스티커·돌발 상황·퀘스트·친밀도·경험치). 두 기기 기록은 큰 값끼리 합침 */
const fixGame = (g) => { g = g && typeof g === "object" && !Array.isArray(g) ? g : {}; for (const k of ["stars", "stk", "ev", "f", "d", "q", "xp", "c"]) if (!g[k] || typeof g[k] !== "object" || Array.isArray(g[k])) g[k] = {}; return g; };
const mergeGame = (a, b) => { const out = { ...b }; for (const [k, v] of Object.entries(a || {})) { const c = out[k]; out[k] = v && typeof v === "object" ? mergeGame(v, c && typeof c === "object" ? c : {}) : typeof v === "number" ? Math.max(v, +c || 0) : c && c < v ? c : v; } return out; };
/** 원어민 학교 기록(school.js): cur 지금 학년(at 바꾼 때), placed 배치 결과, ex[학년]·dip[학교] = { b 최고, n 횟수, p 통과한 날 }, talk[학년] 점수 */
const isObj = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const fixSchool = (x) => { x = isObj(x) ? x : {}; for (const k of ["ex", "dip", "talk"]) if (!isObj(x[k])) x[k] = {}; if (typeof x.cur !== "string") x.cur = ""; return x; };
function mergeSchool(a, b) {
  const out = fixSchool({ ...b }), o = fixSchool({ ...a });
  if ((o.at || "") > (out.at || "")) { out.cur = o.cur; out.at = o.at; }
  if ((o.placed?.at || "") > (out.placed?.at || "")) out.placed = o.placed;
  for (const k of ["ex", "dip"]) for (const [g, v] of Object.entries(o[k])) { const c = out[k][g]; out[k][g] = c ? { ...c, b: Math.max(c.b || 0, v.b || 0), n: Math.max(c.n || 0, v.n || 0), p: [c.p, v.p].filter(Boolean).sort()[0] || "" } : v; }
  for (const [g, v] of Object.entries(o.talk)) out.talk[g] = Math.max(out.talk[g] || 0, +v || 0);
  return out;
}

function fix(s) {
  const b = blank();
  s = Object.assign(b, s || {});
  s.settings = Object.assign(blank().settings, s.settings || {});
  for (const k of ["saved", "scenarios", "wrong", "words", "errors", "monos", "monoLog"]) if (!Array.isArray(s[k])) s[k] = [];
  for (const k of ["expr", "speak", "train", "monoWeak"]) if (!s[k] || typeof s[k] !== "object" || Array.isArray(s[k])) s[k] = {};
  if (!s.cur || typeof s.cur !== "object") s.cur = {};
  s.cur = Object.assign({ items: {}, extra: {}, tests: [], lastTest: "" }, s.cur);
  s.game = fixGame(s.game);
  s.school = fixSchool(s.school);
  return s;
}

function setDot(cls, title) { const d = $("#syncDot"); d.className = "dot " + (cls || ""); d.title = title || ""; }

async function api(path, opt = {}) {
  UP.calls++;   // 답을 기다리는 중에는 새 버전으로 바꾸지 않음
  try {
    const r = await fetch(path, { ...opt, headers: { "content-type": "application/json", "x-code": CODE, ...(opt.headers || {}) } });
    let data = {};
    try { data = await r.json(); } catch {}
    return { status: r.status, ok: r.ok, data };
  } finally { UP.calls--; }
}

function mergeStates(a, b) {
  // 두 기기에서 동시에 바꾼 경우: 목록은 id 기준 합치고(최근 것 우선), 날짜별 기록은 큰 값
  const out = fix(JSON.parse(JSON.stringify(b)));
  for (const k of ["saved", "scenarios", "wrong", "words", "monos"]) {
    const m = new Map();
    for (const x of [...(b[k] || []), ...(a[k] || [])]) {
      const id = x.id || x.w;
      const cur = m.get(id);
      if (!cur || (x.upd || x.at || "") > (cur.upd || cur.at || "")) m.set(id, x);
    }
    out[k] = [...m.values()].filter((x) => !x.del);
  }
  for (const [d, h] of Object.entries(a.history || {})) {
    out.history[d] = out.history[d] || {};
    for (const [k, v] of Object.entries(h)) out.history[d][k] = Math.max(out.history[d][k] || 0, v);
  }
  for (const [k, v] of Object.entries(a.done || {})) out.done[k] = out.done[k] || v;
  out.game = fixGame(mergeGame(a.game, out.game));
  out.school = mergeSchool(a.school, out.school);
  out.settings = Object.assign({}, b.settings, a.settings);
  for (const [k, v] of Object.entries(a.expr || {})) out.expr[k] = Object.assign({}, v, out.expr[k] || {});
  if (a.cur) {
    for (const [k, v] of Object.entries(a.cur.items || {})) { const c = out.cur.items[k]; if (!c || (v.at || "") > (c.at || "")) out.cur.items[k] = v; }
    for (const [d, v] of Object.entries(a.cur.extra || {})) out.cur.extra[d] = Math.max(out.cur.extra[d] || 0, v);
    const td = new Set(out.cur.tests.map((t) => t.at)); for (const t of a.cur.tests || []) if (!td.has(t.at)) out.cur.tests.push(t);
    if ((a.cur.lastTest || "") > (out.cur.lastTest || "")) out.cur.lastTest = a.cur.lastTest;
  }
  for (const [k, v] of Object.entries(a.speak || {})) { const c = out.speak[k]; if (!c || (v.at || "") > (c.at || "")) out.speak[k] = v; }
  for (const [k, v] of Object.entries(a.train || {})) { const c = out.train[k]; if (!c || (v.n || 0) > (c.n || 0)) out.train[k] = v; }
  const eid = new Set(out.errors.map((e) => e.id));
  for (const e of a.errors || []) if (!eid.has(e.id)) out.errors.push(e);
  out.errors = out.errors.sort((x, y) => (y.at || "").localeCompare(x.at || "")).slice(0, 300);
  const lid = new Set(out.monoLog.map((e) => e.id));
  for (const e of a.monoLog || []) if (!lid.has(e.id)) out.monoLog.push(e);
  out.monoLog = out.monoLog.sort((x, y) => (y.at || "").localeCompare(x.at || "")).slice(0, 300);
  for (const [k, v] of Object.entries(a.monoWeak || {})) { const c = out.monoWeak[k]; if (!c || (v.n || 0) > (c.n || 0)) out.monoWeak[k] = v; }
  return out;
}

let saveTimer = null, saving = false, dirty = false, online = true;
function save() {
  lsSet("et:s:" + CODE, JSON.stringify(S));
  lsSet("et:dirty:" + CODE, "1");
  dirty = true;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(push, 1200);
  setDot("busy", "저장 중");
}
async function push() {
  if (saving) { saveTimer = setTimeout(push, 800); return; }
  if (!dirty) return;
  saving = true; dirty = false;
  try {
    const body = JSON.stringify({ ...S, baseRev: S.rev });
    let r = await api("/api/state", { method: "PUT", body });
    if (r.status === 409 && r.data.state) {
      S = mergeStates(S, r.data.state);
      S.rev = r.data.state.rev;
      r = await api("/api/state", { method: "PUT", body: JSON.stringify({ ...S, baseRev: S.rev }) });
      render();
    }
    if (r.ok) { S.rev = r.data.rev; lsSet("et:s:" + CODE, JSON.stringify(S)); if (!dirty) lsDel("et:dirty:" + CODE); setDot("ok", "동기화됨 " + new Date().toLocaleTimeString()); online = true; }
    else { dirty = true; setDot("err", r.data.error || "저장 실패 — 이 기기에만 보관 중"); online = false; }
  } catch {
    dirty = true; online = false; setDot("err", "오프라인 — 이 기기에만 보관 중, 연결되면 자동 저장");
  } finally { saving = false; }
}
window.addEventListener("online", () => { if (dirty) push(); });
// 오프라인 앱(홈 화면 설치): 서비스 워커 등록 + 설치 안내
if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "127.0.0.1" || location.hostname === "localhost"))
  addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));
// 새 버전 자동 적용: 이 화면이 쓰는 파일의 버전 표시(ETag)를 서버와 견주어, 바뀌었으면 하던 일이 없을 때 스스로 새로 연다
const UP = { base: null, sig: "", at: 0, touch: Date.now(), calls: 0, going: false }, UP_KEY = "et:up";
const upFiles = () => [...document.querySelectorAll("script[src], link[rel=stylesheet]")].map((n) => n.src || n.href).filter((u) => u.startsWith(location.origin));
const upTag = (r) => (r && r.ok && r.headers.get("etag") || "").replace(/^W\//, "");
const upHead = (u) => fetch(u, { method: "HEAD", cache: "no-store" }).then(upTag);
/** 지금 열려 있는 파일의 버전. 느려서 저장본으로 열렸을 수도 있어 저장본의 표시를 먼저 봄 */
async function upBase() {
  const m = {};
  await Promise.all(upFiles().map(async (u) => { let t = ""; try { t = navigator.serviceWorker?.controller ? upTag(await caches.match(u)) : ""; } catch {} m[u] = t || (await upHead(u).catch(() => "")); }));
  if (Object.values(m).some(Boolean)) UP.base = m;
}
async function upCheck() {
  if (UP.sig || Date.now() - UP.at < 60000 || navigator.onLine === false) return;
  UP.at = Date.now();
  if (!UP.base) return upBase();
  try {
    const us = Object.keys(UP.base).filter((u) => UP.base[u]), now = await Promise.all(us.map(upHead));
    if (now.some((t) => !t) || us.every((u, i) => now[i] === UP.base[u])) return;
    const sig = now.join(), last = upLast();   // 새로 열어도 안 바뀌는 때(느린 인터넷 등) 되풀이하지 않게: 같은 버전은 10분에 한 번, 세 번까지
    if (last?.sig === sig && (last.n >= 3 || Date.now() - last.at < 600000)) return;
    UP.sig = sig;
  } catch {}
}
function upLast() { try { return JSON.parse(sessionStorage.getItem(UP_KEY) || "null"); } catch { return null; } }
/** 새로 열어도 잃을 것이 없는 때인지. moved: 방금 탭을 옮긴 때(어차피 화면이 새로 그려짐) */
function upSafe(moved) {
  if (!S || UP.calls || saving || !$("#sheet").hidden || document.documentElement.classList.contains("gm-on") || monoRun || window.speechSynthesis?.speaking || school((s) => s.busy())) return false;
  if (!moved && (!["home", "vault"].includes(TAB) || $("#view #qIn") || $("#rvAddOut")?.innerHTML)) return false;
  return ![...document.querySelectorAll("#app textarea, #app input")].some((n) => n.value !== n.defaultValue && !/^(checkbox|radio|range)$/.test(n.type));
}
async function upApply(moved, t = UP.touch) {
  const ok = () => UP.touch === t && document.visibilityState === "visible" && upSafe(moved);
  if (!UP.sig || UP.going || !ok()) return;
  UP.going = true;
  try {
    save(); await Promise.race([push(), new Promise((r) => setTimeout(r, 4000))]);   // 쓰다 만 영작처럼 잠깐 뒤에 저장하려던 것까지 올리고
    if (dirty || !ok()) return;   // 못 올린 기록이 있거나 그사이 눌렀으면 다음에
    const last = upLast();
    sessionStorage.setItem(UP_KEY, JSON.stringify({ sig: UP.sig, n: last?.sig === UP.sig ? last.n + 1 : 1, at: Date.now(), back: 1, vm: vaultMode, y: Math.round(scrollY) }));
    location.reload();
  } catch {} finally { UP.going = false; }
}
/** 새 버전으로 바뀐 뒤 보던 자리로 */
function upBack() {
  const x = upLast(); if (!x?.back) return null;
  try { sessionStorage.setItem(UP_KEY, JSON.stringify({ ...x, back: 0 })); } catch {}
  return Date.now() - x.at < 60000 ? x : null;
}
for (const k of ["pointerdown", "keydown", "input"]) addEventListener(k, () => { UP.touch = Date.now(); }, true);
if (location.protocol === "https:") {
  addEventListener("load", () => setTimeout(upBase, 4000));
  document.addEventListener("visibilitychange", async () => { if (document.visibilityState !== "visible") return; const t = UP.touch; await upCheck(); upApply(false, t); });   // 앱으로 돌아왔을 때
  setInterval(async () => { if (document.visibilityState !== "visible") return; if (Date.now() - UP.at > 600000) await upCheck(); if (Date.now() - UP.touch > 30000) upApply(); }, 10000);   // 켜 둔 채로는 10분마다 확인하고, 30초 동안 손대지 않을 때만
}
let installPrompt = null;
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installPrompt = e; });
addEventListener("appinstalled", () => { installPrompt = null; toast("홈 화면에 설치했어요 📱"); });
const isStandalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
function installHtml() {
  if (isStandalone()) return `<p class="small muted">✅ 홈 화면 앱으로 실행 중이에요. 인터넷이 끊겨도 화면이 열리고, 기록은 연결되면 자동으로 올라가요.</p>`;
  if (installPrompt) return `<button class="btn big" id="installApp" style="margin-top:6px">📱 홈 화면에 앱 설치</button><p class="small muted">설치하면 주소창 없이 앱처럼 열리고, 오프라인에서도 복습·낭독 화면이 열려요.</p>`;
  if (/iphone|ipad|ipod/i.test(navigator.userAgent)) return `<p class="small muted">📱 홈 화면에 설치: Safari 아래쪽 <b>공유</b> 버튼 → <b>홈 화면에 추가</b>. 설치하면 오프라인에서도 열려요.</p>`;
  return `<p class="small muted">📱 브라우저 메뉴(⋮)의 <b>앱 설치</b> 또는 <b>홈 화면에 추가</b>로 설치할 수 있어요.</p>`;
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden" && dirty) push(); });


// 한자·가나 제거 (AI 가 한국어 풀이에 섞은 경우). 바뀐 게 있으면 true
const HAN_RE = /[\u2E80-\u2FDF\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\uFF66-\uFF9F]/g;
function cleanHan(o) {
  let changed = false;
  const fix = (v) => {
    if (typeof v === "string") {
      if (!HAN_RE.test(v)) { HAN_RE.lastIndex = 0; return v; }
      HAN_RE.lastIndex = 0; changed = true;
      return v.replace(HAN_RE, "").replace(/\(\s*\)/g, "").replace(/\s+([,.!?])/g, "$1").replace(/,\s*,/g, ",").replace(/^[,\s]+|[,\s]+$/g, "").replace(/\s{2,}/g, " ");
    }
    if (Array.isArray(v)) return v.map(fix);
    if (v && typeof v === "object") { for (const k of Object.keys(v)) v[k] = fix(v[k]); }
    return v;
  };
  fix(o);
  return changed;
}

async function login(code) {
  CODE = code.trim();
  lsSet("et:code", CODE);
  const local = lsGet("et:s:" + CODE);
  S = fix(local ? JSON.parse(local) : null);
  setDot("busy", "불러오는 중");
  try {
    const r = await api("/api/state");
    if (r.ok) {
      const remote = r.data.state;
      const unsynced = !!lsGet("et:dirty:" + CODE);
      if (remote && !unsynced) S = fix(remote);                       // 이 기기에 안 올린 변경이 없으면 서버본 그대로 (다른 기기에서 지운 것도 반영)
      else if (remote) { S = mergeStates(S, remote); S.rev = remote.rev; save(); }  // 이 기기 변경 + 서버본 합쳐서 다시 올림
      else save();                                                      // 서버에 아직 없음 → 처음 올림
      setDot("ok", "동기화됨");
    } else setDot("err", r.data.error || "서버 연결 실패 — 이 기기에만 저장");
  } catch { setDot("err", "오프라인 — 이 기기에만 저장"); online = false; }
  const cleaned = cleanHan(S);   // 예전에 저장된 시나리오·문장에 섞인 한자 제거
  let back = false;              // 이전에 저장한 문장의 핵심 표현을 표현 마스터에 등록
  for (const sv of S.saved) if (sv.key) { const id = exprId(sv.key); if (id && !S.expr[id]) { S.expr[id] = { k: sv.key, ko: sv.keyKo || "", seen: (sv.at || today()).slice(0, 10) }; back = true; } }
  const synced = syncSavedReview();   // 저장 문장 전체를 복습 목록에
  if (cleaned || back || synced) save();
  lsSet("et:s:" + CODE, JSON.stringify(S));
  $("#login").hidden = true; $("#app").hidden = false;
  $("#codeLabel").textContent = maskCode(CODE);
  const was = upBack(); if (was?.vm) vaultMode = was.vm;
  go(location.hash.slice(1) || "home");
  if (was) { scrollTo(0, was.y || 0); toast("새 버전으로 바뀌었어요"); }
  if (S.words.some((w) => !w.ko) || S.wrong.some((w) => (!w.del && !w.mastered && !hasKo(w)) || koRough(w))) fillSoon(4000);   // 뜻 없이·말한 그대로 담긴 것 고치기
  takePendingAdd();
  { let iv = null; try { iv = JSON.parse(sessionStorage.getItem("et:pendingInterview") || "null"); sessionStorage.removeItem("et:pendingInterview"); } catch {}
    if (iv?.title) interviewSheet(iv); }
}
let rvAddCtx = null;   // 외부에서 보낸 문장의 출처({from:"news", ko}) — 검토 요청·출처 표시에 사용
function takePendingAdd() {
  let p = null; try { p = JSON.parse(sessionStorage.getItem("et:pendingAdd") || "null"); sessionStorage.removeItem("et:pendingAdd"); } catch {}
  if (!p || !p.text) return;
  rvAddCtx = { from: p.from || "", ko: p.ko || "" };
  vaultMode = "due"; go("vault");
  const box = $("#rvAddBox"), inp = $("#rvAddIn"); if (!box || !inp) return;
  box.open = true; inp.value = p.text;
  if (p.from === "news") toast("데일리 브리프에서 보낸 문장이에요. 검토할게요");
  box.scrollIntoView({ block: "start" });
  $("#rvAddGo").click();
}

// ── 기록 ────────────────────────────────────────────────
function log(kind, n = 1) {
  const d = today();
  S.history[d] = S.history[d] || {};
  S.history[d][kind] = (S.history[d][kind] || 0) + n;
  save();
}
const todayH = () => S.history[today()] || {};
function streak() {
  let n = 0, d = today();
  const any = (x) => Object.values(S.history[x] || {}).some((v) => v > 0);
  if (!any(d)) d = addDays(d, -1);
  while (any(d)) { n++; d = addDays(d, -1); }
  return n;
}
// ── 복습 엔진: 약점 우선 + 잘 아는 문장은 간격을 늘림 + 하루 목표 ──
const REVIEW_DAILY_CAP = 20;   // 하루 목표. 막는 수가 아니라서 다 하면 복습 탭에서 더 이어 할 수 있음
/** 문장별 기록(예전 문장은 단계·횟수로 추정): 시도·정답·오답·연속 정답 */
function rvStats(w) {
  const reps = w.reps || 0;
  const okc = w.okc ?? Math.min(reps, w.box || 0);
  const miss = w.miss ?? Math.max(w.manual ? 0 : 1, reps - okc + (w.manual ? 0 : 1));
  return { reps, okc, miss, streak: w.streak ?? (w.box || 0), acc: reps ? Math.round((okc / reps) * 100) : null };
}
/** 오늘 복습 순서 점수: 자주 틀린 문장 → 아직 한 번도 복습 안 한 문장 → 오래 안 본 문장 */
function rvPriority(w) {
  const st = rvStats(w), overdue = Math.max(0, dayNum(today()) - dayNum(w.due || today()));
  const oftenWrong = st.miss >= 2 && st.miss > st.okc;
  return (oftenWrong ? 100 : 0) + (st.reps === 0 ? (w.saved ? 25 : 60) : 0) + Math.min(overdue, 30) + st.miss * 3
    - Math.min(st.okc, 12) * 3 - st.streak * 2 + (w.lastOk === false ? 10 : 0);
}
/** 다음 복습 간격(일): 단계 간격 × 정답 횟수 배율(맞힌 횟수 − 틀린 횟수가 클수록 최대 3배) × 연속 3번 정답이면 1.5배 */
function rvInterval(w) {
  const st = rvStats(w), base = SRS[Math.min(w.box || 1, SRS.length) - 1] || 1;
  const f = Math.min(3, Math.max(1, 1 + 0.25 * (st.okc - st.miss - 1))) * (st.streak >= 3 ? 1.5 : 1);
  return Math.min(Math.round(base * f), w.saved ? 180 : 120);
}
/** 저장 문장을 모두 복습 목록에 넣는다(뜻이 있는 문장만, '복습 제외'로 뺀 것은 빼고).
 *  id 를 저장 문장 id 로 정해 여러 기기에서 동시에 넣어도 하나로 합쳐진다. 한꺼번에 들어오면 하루 8문장씩 나눠 나오게 함 */
function syncSavedReview(startIn = 0) {
  const now = new Date().toISOString(), byKey = new Map(S.wrong.filter((w) => !w.del).map((w) => [norm(w.en), w]));
  let n = 0, k = 0;
  for (const sv of S.saved) {
    const key = norm(sv.en); if (!key || sv.noRv || !String(sv.ko || "").trim()) continue;
    const w = byKey.get(key);
    if (w) {   // 이미 복습 중인 문장(틀려서 들어온 것 등) → 저장 문장 표시. 저장한 문장은 졸업 없이 긴 주기로 계속 돎
      if (!w.saved) { w.saved = true; if (w.mastered) { w.mastered = false; const d = addDays(w.last || today(), 90); w.due = d > today() ? d : today(); } w.upd = now; n++; }
      continue;
    }
    const nw = { id: "sv:" + sv.id, ko: sv.ko, en: sv.en, src: "저장 문장", saved: true, manual: true, reps: 0, okc: 0, miss: 0, streak: 0, box: 0,
      due: addDays(today(), startIn + Math.floor(k / 8)), at: sv.at || now, upd: now, mine: "", why: "", natural: "", types: [] };
    S.wrong.push(nw); byKey.set(key, nw); n++; k++;
  }
  return n;
}
const savedReviewOf = (sv) => S.wrong.find((w) => !w.del && w.saved && norm(w.en) === norm(sv.en));
const hasKo = (w) => !!String(w.ko || "").trim();   // 뜻을 아직 못 찾은 문장은 물어볼 수 없어 대기 목록에만 둠
const allDue = () => S.wrong.filter((w) => !w.del && !w.mastered && w.due <= today() && hasKo(w)).sort((a, b) => rvPriority(b) - rvPriority(a));
const reviewLeftToday = () => Math.max(0, REVIEW_DAILY_CAP - (todayH().review || 0));
/** 오늘 복습할 문장(우선순위 순, 하루 목표까지). 남은 건 더 하거나 내일로 */
const dueItems = () => allDue().slice(0, reviewLeftToday());

function addWrong(it, mine, res) {
  const key = norm(it.en);
  let w = S.wrong.find((x) => norm(x.en) === key);
  const now = new Date().toISOString();
  if (!w) { w = { id: uid(), ko: it.ko, en: it.en, src: it.src || "", reps: 0, at: now }; S.wrong.unshift(w); }
  Object.assign(w, { mine, fix: res?.fixed || "", why: res?.why || "", natural: res?.natural || "", types: Array.isArray(res?.types) ? res.types : (w.types || []), box: 0, due: addDays(today(), 1), upd: now });
  save();
}
/** 따라 말하기·발음 연습에서 80% 미만이면 복습함에 저장. 같은 화면에서 다시 해서 통과하면 방금 새로 넣은 문장은 뺌(원래 있던 복습 문장은 그대로) */
const shadowAdded = new Map();
function shadowResult(it, r, src) {
  const key = norm(it.en); if (!key || !r) return;
  if (r.score >= 80) {
    const id = shadowAdded.get(key); if (!id) return;
    const w = S.wrong.find((x) => x.id === id); if (w && !(w.reps > 0)) { S.wrong = S.wrong.filter((x) => x.id !== id); save(); }
    shadowAdded.delete(key); return;
  }
  const existed = S.wrong.some((x) => !x.del && norm(x.en) === key);
  addWrong({ ko: it.ko || "", en: it.en, src }, r.text || "", { why: `따라 말하기 ${r.score}%${r.missed && r.missed.length ? ` — 놓친 단어: ${r.missed.slice(0, 5).join(", ")}` : ""}`, types: [] });
  if (!existed) { const w = S.wrong.find((x) => norm(x.en) === key); if (w) shadowAdded.set(key, w.id); }
}
/** 이미 복습 목록(저장 문장 포함)에 있는 영어 문장인지 */
const inReview = (en) => { const k = norm(en); return !!k && S.wrong.some((x) => !x.del && norm(x.en) === k); };
/** 직접 넣은 영어 문장을 복습 목록에 추가(이미 있으면 기록은 두고 뜻·해설만 갱신) */
function addManualReview(it, useNatural) {
  const en = String(useNatural ? it.natural : it.en).trim(), key = norm(en);
  if (!key) return false;
  const now = new Date().toISOString();
  let w = S.wrong.find((x) => !x.del && norm(x.en) === key);
  const ko = useNatural && it.naturalKo ? it.naturalKo : it.ko;
  if (w) { Object.assign(w, { ko: ko || w.ko, upd: now }); save(); return "dup"; }
  w = { id: uid(), ko, en, src: rvAddCtx?.from === "news" ? "뉴스에서" : "직접 추가", reps: 0, okc: 0, miss: 0, streak: 0, manual: true, at: now, upd: now, box: 0, due: today(),
    mine: useNatural && norm(it.en) !== key ? it.en : "", why: it.why || "", natural: it.natural || "", types: Array.isArray(it.types) ? it.types : [] };
  S.wrong.unshift(w); save(); return true;
}
async function reviewAddCheck(v) {
  const typed = $("#rvAddIn").value; if (typed.split("\n").some(isKo)) { $("#rvAddIn").value = ""; return openTools("check", typed); }   // 한국어가 있으면 문장 체크로
  const lines = $("#rvAddIn").value.split(/\n+/).map((x) => x.trim()).filter((x) => /[A-Za-z]/.test(x));
  const msg = $("#rvAddMsg"), out = $("#rvAddOut"), btn = $("#rvAddGo");
  if (!lines.length) return toast("영어 문장을 한 줄에 하나씩 넣어 주세요");
  // 이미 복습 목록에 있는 문장·입력 안의 중복 문장은 검토(AI 호출) 전에 걸러냄
  const seen = new Set(), fresh = [], skipped = [];
  for (const x of lines) { const k = norm(x); if (!k || seen.has(k)) continue; seen.add(k); (inReview(x) ? skipped : fresh).push(x); }
  if (!fresh.length) { msg.textContent = ""; out.innerHTML = ""; return toast(skipped.length ? `이미 복습 목록에 있는 문장이에요 (${skipped.length}개)` : "영어 문장을 한 줄에 하나씩 넣어 주세요"); }
  if (fresh.length > 10) toast("한 번에 10문장까지만 검토해요. 앞의 10문장만 볼게요");
  const pick = fresh.slice(0, 10);
  btn.disabled = true; msg.innerHTML = `<span class="spinner"></span> ${pick.length}문장 검토 중…`; out.innerHTML = "";
  try {
    const fromNews = rvAddCtx?.from === "news";
    const r = await ai("review_add", { text: pick.map((x, i) => `${i + 1}. ${x}`).join("\n"), ...(fromNews ? { ctx: "news", hint: rvAddCtx.ko || "" } : {}) });
    const items = (r.items || []).filter((x) => x && x.en && x.ko).slice(0, pick.length);
    if (!items.length) throw new Error("검토 결과가 비었어요. 다시 눌러 주세요");
    msg.textContent = `${items.length}문장 검토 완료${skipped.length ? ` · 이미 있는 ${skipped.length}문장은 뺐어요` : ""}`;
    renderReviewAdd(v, items);
  } catch (e) { msg.textContent = ""; toast(e.message); }
  finally { btn.disabled = false; }
}
function renderReviewAdd(v, items) {
  const out = $("#rvAddOut");
  const same = (it) => norm(it.natural) === norm(it.en);
  // 문법이 틀리면 고친 문장이 기본, 문법은 맞는데 어색하면(6점 이하) 고친 문장 추천, 아니면 내 문장 그대로
  const news = rvAddCtx?.from === "news";   // 뉴스 제목은 말할 때 쓰는 문장으로 바꾼 쪽이 기본
  const pref = (it) => (!same(it) && (news || it.grammar === false || (+it.score || 10) <= 6) ? "fix" : "mine");
  out.innerHTML = items.map((it, i) => {
    const sc = Math.max(1, Math.min(10, Math.round(+it.score || 0))) || null, p = pref(it), isSame = same(it), d = !isSame && !news && it.grammar === false ? fixMarks(it.en, it.natural) : null;
    return `<div class="item rvadd" data-i="${i}">
      <div class="en">${d ? `<span class="fx-old" data-en="${esc(it.natural)}" data-ko="${esc(it.naturalKo || it.ko)}">${d.old}</span>` : tappable(it.en, "", it.ko)}</div><div class="ko">${esc(it.ko)}</div>
      <div class="row" style="gap:6px;flex-wrap:wrap;margin:6px 0">
        <span class="rvtag ${it.grammar === false ? "bad" : "good"}">${it.grammar === false ? "문법 ✗" : "문법 ✓"}</span>
        ${sc ? `<span class="rvtag ${sc >= 8 ? "good" : sc >= 6 ? "new" : "bad"}">자연스러움 ${sc}/10</span>` : ""}</div>
      ${it.grammar === false && it.grammarNote ? `<div class="small">📝 ${esc(it.grammarNote)}</div>` : ""}
      ${!isSame ? `<div class="keybox"><b>${news ? "말로 하면" : "원어민이라면"}</b> ${d ? `<span class="en in fx-new" data-en="${esc(it.natural)}" data-ko="${esc(it.naturalKo || it.ko)}">${d.fix}</span>` : `<span class="en in">${tappable(it.natural, "", it.naturalKo || it.ko)}</span>`} ${sayBtns(it.natural)}${it.naturalKo ? `<div class="small muted">${esc(it.naturalKo)}</div>` : ""}</div>` : ""}
      ${it.why ? `<div class="small muted">${esc(it.why)}</div>` : ""}
      <div class="acts" data-acts="${i}"${(isSame ? inReview(it.en) : inReview(it.en) && inReview(it.natural)) ? ' data-done="1"' : ""}>${
        isSame ? (inReview(it.en) ? `<span class="small muted">이미 복습 목록에 있어요</span>` : `<button class="btn sm primary" data-add="mine">복습에 추가</button>`)
        : inReview(it.en) && inReview(it.natural) ? `<span class="small muted">내 문장·고친 문장 모두 이미 복습 목록에 있어요</span>`
        : `${inReview(it.en) ? `<span class="small muted">내 문장은 이미 있어요</span>` : `<button class="btn sm ${p === "mine" ? "primary" : ""}" data-add="mine">${news ? "제목 그대로 추가" : "내 문장 그대로 추가"}</button>`}${inReview(it.natural) ? `<span class="small muted">고친 문장은 이미 있어요</span>` : `<button class="btn sm ${p === "fix" ? "primary" : ""}" data-add="fix">${news ? "말하는 문장으로 추가" : "고친 문장으로 추가"}${p === "fix" ? " (추천)" : ""}</button>`}`}</div></div>`;
  }).join("") + (items.length > 1 ? `<button class="btn primary big" id="rvAddAll" style="margin-top:8px">추천대로 모두 추가 (${items.length})</button>` : "");
  const done = (i, res, useFix) => {
    const box = out.querySelector(`[data-acts="${i}"]`); if (!box) return;
    box.innerHTML = `<span class="small" style="color:var(--good)">${res === "dup" ? "이미 복습 목록에 있어요 (뜻만 갱신)" : `✓ ${useFix ? "고친 문장" : "내 문장"}으로 추가됨 · 오늘 복습에 나와요`}</span>`;
    box.dataset.done = "1";
  };
  out.querySelectorAll("[data-add]").forEach((b) => (b.onclick = () => {
    const i = +b.closest("[data-i]").dataset.i, fix = b.dataset.add === "fix";
    done(i, addManualReview(items[i], fix), fix); afterAdd();
  }));
  const afterAdd = () => { if ([...out.querySelectorAll("[data-acts]")].every((x) => x.dataset.done)) { $("#rvAddIn").value = ""; rvAddCtx = null; const a = $("#rvAddAll"); if (a) a.remove(); toast("복습 목록에 추가했어요"); setTimeout(() => renderVault(v), 1200); } };
  if ($("#rvAddAll")) $("#rvAddAll").onclick = () => { items.forEach((it, i) => { if (!out.querySelector(`[data-acts="${i}"]`)?.dataset.done) { let fix = pref(it) === "fix"; if (inReview(fix ? it.natural : it.en)) fix = !fix; if (inReview(fix ? it.natural : it.en)) return; done(i, addManualReview(it, fix), fix); } }); afterAdd(); };
}
function reviewResult(w, ok) {
  const st = rvStats(w);   // 예전 문장은 여기서 처음으로 실제 기록 필드를 갖게 된다
  w.reps = st.reps + 1; w.okc = st.okc + (ok ? 1 : 0); w.miss = st.miss + (ok ? 0 : 1);
  w.streak = ok ? st.streak + 1 : 0; w.lastOk = ok; w.last = today();
  w.box = ok ? Math.min((w.box || 0) + 1, SRS.length) : 0;
  w.upd = new Date().toISOString();
  if (ok) { const n = norm(w.en); for (const [id, e] of Object.entries(S.expr)) if (id && n.includes(id) && !e.passed) e.passed = today(); log("review_ok"); }
  if (ok && w.box >= SRS.length && !w.saved) { w.mastered = true; w.due = "9999-12-31"; log("mastered"); }
  else w.due = addDays(today(), ok ? rvInterval(w) : 1);   // 많이 맞힌 문장일수록 간격이 길어짐(저장 문장 최대 180일), 틀리면 내일부터
  save();
}
function saveSentence(x) {
  const key = norm(x.en);
  if (S.saved.some((s) => norm(s.en) === key)) { toast("이미 저장된 문장이에요"); return false; }
  S.saved.unshift({ id: uid(), en: x.en, ko: x.ko || "", key: x.key || "", keyKo: x.keyKo || "", src: x.src || "", at: new Date().toISOString() });
  if (x.key) exprMark(x.key, x.keyKo, "seen");
  syncSavedReview(1);
  save(); toast("저장했어요 ☆ · 내일부터 복습에도 나와요"); return true;
}
const isSaved = (en) => S.saved.some((s) => norm(s.en) === norm(en));

// ── YouGlish · 표현 마스터 · 말하기 기록 · 약점 ───────────────
// YouGlish 검색어: 주어·조동사를 떼고 핵심만 (최대 4단어) — 예) "I'm ringing about" → "ringing about"
function ygPhrase(k) {
  let t = String(k || "").toLowerCase().replace(/[’]/g, "'").replace(/[^a-z0-9' -]+/g, " ").replace(/\s+/g, " ").trim();
  for (let i = 0; i < 2; i++) {
    const m = t.replace(/^(i|you|we|they|he|she|it|that|there|let's)(?:'(?:m|re|ve|d|ll|s))?\s+/, "").replace(/^(am|are|is|was|were|do|does|did|will|would|could|can|should)\s+/, "");
    if (m && m.split(" ").length >= 2) t = m; else break;
  }
  const w = t.split(" ").filter(Boolean);
  return (w.length > 4 ? w.slice(0, 4) : w).join(" ");
}
function ygUrl(k) {
  const p = ygPhrase(k); if (!p) return "";
  const acc = { "en-US": "us", "en-GB": "uk", "en-AU": "aus" }[S.settings.accent];   // 뉴질랜드는 억양 지정 없이 전체 검색
  return "https://youglish.com/pronounce/" + encodeURIComponent(p) + "/english" + (acc ? "/" + acc : "");
}
const ygBtn = (k) => (ygUrl(k) ? `<a class="act yg" href="${ygUrl(k)}" target="_blank" rel="noopener">▶ 실제 예문</a>` : "");
const exprId = (k) => norm(ygPhrase(k) || k);
const STAGES = [["seen", "저장"], ["dict", "받아쓰기"], ["spoken", "따라 말함"], ["used", "영작 사용"], ["passed", "복습 통과"]];
function exprMark(key, ko, stage) {
  const id = exprId(key); if (!id) return;
  const e = S.expr[id] || (S.expr[id] = { k: key, ko: ko || "" });
  if (ko && !e.ko) e.ko = ko;
  if (!e[stage]) { e[stage] = today(); save(); }
}
function markUsed(mine) {
  const n = norm(mine); let ch = false;
  for (const [id, e] of Object.entries(S.expr)) if (id && n.includes(id) && !e.used) { e.used = today(); ch = true; }
  if (ch) save();
}
const exprDone = (e) => STAGES.filter(([k]) => e[k]).length;
function recordSpeak(sc, i, score) {
  const key = sc.id + ":" + i, c = S.speak[key];
  const rec = { sc: sc.id, t: sc.title, i, en: sc.lines[i].en, first: c ? c.first : score, last: score, best: Math.max(c ? c.best : 0, score), n: (c ? c.n : 0) + 1, at: new Date().toISOString() };
  S.speak[key] = rec; save(); return rec;
}
const ERR_TYPES = ["관사", "시제", "전치사", "어순", "어휘 선택", "수 일치", "구어체 표현", "기타"];
const ERR_TEXT = 120;   // 문장까지 남기는 기록 수(학습 이력 용량을 아끼려고 그보다 오래된 것은 유형과 날짜만)
/** 틀린 유형 기록(약점 TOP 3·실수 노트). 되돌릴 수 있게 넣은 줄의 id 를 돌려줌
 *  o: mine 내가 쓴 문장, fix 고친 문장, ko 뜻, why 이유(글 또는 {유형: 글}). 문장은 첫 줄에만 두고(m·f·k) 같은 문장의 나머지 줄은 r 로 가리킴 */
function recordErrors(types, o = {}) {
  const at = new Date().toISOString(), id0 = uid(), put = (t, n) => String(t || "").trim().slice(0, n), text = put(o.mine, 200) && put(o.fix, 200);
  const add = types.slice(0, 3).map((t, i) => {
    const e = { id: i ? uid() : id0, at, d: today(), t: ERR_TYPES.includes(t) ? t : "기타" }; if (!text) return e;
    const w = put(o.why && typeof o.why === "object" ? o.why[t] : i ? "" : o.why, 140); if (w && !looksBroken(w)) e.w = w;
    return i ? { ...e, r: id0 } : { ...e, m: put(o.mine, 200), f: put(o.fix, 200), k: put(o.ko, 90) };
  });
  S.errors = [...add, ...S.errors].slice(0, 300);
  for (const e of S.errors.slice(ERR_TEXT)) for (const k of ["m", "f", "k", "w", "r"]) delete e[k];
  return add.map((e) => e.id);
}

// ── 음성: 듣기(TTS)·따라 말하기(STT) ────────────────────
let voices = [];
const loadVoices = () => { voices = window.speechSynthesis ? speechSynthesis.getVoices() : []; };
if (window.speechSynthesis) { loadVoices(); speechSynthesis.onvoiceschanged = loadVoices; }
function pickVoice(lang) {
  const pref = voices.filter((v) => v.lang.replace("_", "-").toLowerCase() === lang.toLowerCase());
  return pref.find((v) => /natural|neural|google|samantha|daniel|serena|karen/i.test(v.name)) || pref[0]
    || voices.find((v) => v.lang.toLowerCase().startsWith(lang.slice(0, 2).toLowerCase()));
}
function speak(text, lang, rate) {
  if (!window.speechSynthesis) { toast("이 브라우저는 음성 재생을 지원하지 않아요"); return Promise.resolve(); }
  speechSynthesis.cancel();
  return new Promise((res) => {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang || S.settings.accent; u.rate = rate || S.settings.rate;
    const v = pickVoice(u.lang); if (v) u.voice = v;
    u.onend = u.onerror = () => res();
    speechSynthesis.speak(u);
  });
}
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
function listen(lang = "en-NZ") {
  return new Promise((res, rej) => {
    if (!SR) return rej(new Error("이 브라우저는 음성 인식을 지원하지 않아요 (Chrome·Safari 권장)"));
    const r = new SR(); r.lang = lang; r.interimResults = false; r.maxAlternatives = 3;
    r.onresult = (e) => res([...e.results[0]].map((a) => a.transcript));
    r.onerror = (e) => rej(new Error(e.error === "not-allowed" ? "마이크 권한을 허용해 주세요" : "다시 말해 주세요"));
    r.onend = () => res([]);
    r.start();
  });
}
function similarity(a, b) {
  const x = toks(a), y = toks(b);
  if (!x.length || !y.length) return 0;
  const m = Array.from({ length: x.length + 1 }, () => new Array(y.length + 1).fill(0));
  for (let i = 1; i <= x.length; i++) for (let j = 1; j <= y.length; j++)
    m[i][j] = sameTok(x[i - 1], y[j - 1]) ? m[i - 1][j - 1] + 1 : Math.max(m[i - 1][j], m[i][j - 1]);
  return Math.round((m[x.length][y.length] / Math.max(x.length, y.length)) * 100);
}
// ── 순서만 바꾼 문장 ─────────────────────────────────────
/** 낱말은 그대로 두고 자리만 바꿔도 맞는 문장들(모범 답안은 빼고). 쓴 문장이 이 가운데 하나와 같으면 정답으로 봄
 *  ① 절(If A, B ↔ B if A) ② 때(Yesterday A ↔ A yesterday) ③ 곁들인 말(Actually·please·Mum) ④ 구동사(turn off the light ↔ turn the light off) ⑤ 부사(I usually A ↔ Usually, I A) */
const orders = (() => {
  const re = (s, f = "i") => new RegExp(s, f), n = (t) => t.trim().split(/\s+/).length;
  const SUB = "(?:right |just |ever |straight )?(?:even though|even if|as soon as|as long as|by the time|in case|every time|each time|now that|whenever|although|though|because|unless|until|till|while|when|once|since|after|before|if)";
  const UNIT = "(?:second|minute|hour|day|night|week|weekend|month|year|morning|afternoon|evening|summer|winter|spring|autumn|time|(?:mon|tues|wednes|thurs|fri|satur|sun)day)s?", HOW = "(?:an?|one|two|three|four|five|six|seven|eight|nine|ten|twenty|thirty|\\d+|a few|a couple of|several)";
  const TIME = `(?:(?:yesterday|tomorrow|(?:on )?(?:mon|tues|wednes|thurs|fri|satur|sun)days?)(?: (?:morning|afternoon|evening|night))?|today|tonight|nowadays|these days|right now|now|one day|someday|sometimes|recently|lately|eventually|(?:last|next|this|every) (?:other |single )?${UNIT}|(?:at|on|over) (?:the )?weekends?|in the (?:morning|afternoon|evening|end|meantime)|at (?:night|noon|midnight|lunchtime|first|the moment|the (?:last minute|end of the (?:day|week|month|year))|(?:\\d+(?::\\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)(?: (?:am|pm|o'clock|thirty))?)|in (?:${HOW} ${UNIT}|\\d{4}|spring|summer|autumn|winter)|${HOW} ${UNIT} ago|for (?:${HOW} ${UNIT}|ages|years)|all (?:day|night|morning|week)(?: long)?|(?:once|twice|three times) a ${UNIT})`;
  const DET = "(?:the|an?|my|your|his|her|our|their|this|that|these|those|some|any|all)", AUX = "(?:(?:am|is|are|was|were|have|has|had|will|would|can|could|should|do|does|did)(?:n['’]t)?|can['’]t|won['’]t|cannot)", ADV = "(?:usually|sometimes|normally|often|generally|occasionally|actually|honestly|finally|recently|eventually|currently|suddenly)";
  const ASIDE = "(?:actually|honestly|hopefully|unfortunately|luckily|apparently|personally|basically|technically|seriously|sorry|by the way|to be (?:honest|fair)|in (?:my (?:opinion|view)|fact|general|theory|hindsight|retrospect|a way|other words|that case|most cases)|from \\w+ point of view|for (?:example|instance|some reason|the most part|what it's worth)|between you and me|believe it or not|as far as i know|as usual|of course|at least|on average|mum|mom|mummy|dad|daddy|grandma|grandpa|mate|guys|everyone|honey|sweetie|sweetheart)";
  // 이 말 뒤의 if·when 은 '~인지'이거나 앞말과 한 덩어리라서 앞으로 옮기면 뜻이 달라짐
  const STUCK = /(?:\b(?:know|knows|knew|known|wonder(?:s|ed|ing)?|ask(?:s|ed|ing)?(?: \w+)?|see|sure|certain|remember(?:s|ed)?|forgot|forget|check(?:ed)?|out|matters?|minds?|cares?|decided?|idea|guess|says?|said|understand|depends on|(?:love|hate|like)s? it|what|as|like|not|and|or|but|than|so|even|just|partly|mainly|is|are|was|were|am|be|been|an?|the|every|at|for|of|about|to|with|from|by|into|all|worth|long|little|look(?:s|ed|ing)?|takes?|took|named|go(?:es|ing)?|went|run|ran|soon|shortly|days?|times?|moment|years?|night|week|point|age)|['’](?:s|re|m))$/i;
  const LOOSE = /\b(?:is|are|was|were|am|be|been|how|what|about|for|to|until|till|by|from|since|before|after|of|than|like|with|on|in|at|the|spend|spent|love|hate|enjoy|miss|mean|remember|not|and|or)$|['’](?:s|re|m)$/i;   // 바로 뒤의 때가 목적어·보어인 자리
  const SUBJ = /^(?:I|you|he|she|it|we|they|there|the|an?|my|your|his|her|our|their|this|that|these|those|someone|everyone|nobody|people|let['’]s)\b/i, FRAG = /^(?:no|not|yes|yeah|ok|okay|thanks|sure|and|but|so|or|to|on my way|on and off)\b/i;
  /** 문장 속에 문장이 또 있나(He told me he'd call …). 있으면 뒤의 말이 어느 쪽 것인지 알 수 없어 옮기지 않음 */
  const nested = (a) => { const t = a.replace(/^I (?:think|reckon|guess) /i, "").replace(re(`^(?:\\S+ ){0,3}?${AUX} (?:I|you|he|she|it|we|they) `), ""); return /\S\s(?:.*\s)?(?:I|he|she|we|they)(?:\s|['’])/i.test(t) || /\b(?:believe|think|thought|knew|know|says?|said|hope|afraid|sure|glad|told|heard|means?|wish)(?: \w+)? (?:that )?(?:you|it|the|my|your|there)\b/i.test(t); };
  // 떼었다 붙일 수 있는 구동사: 뒤에 오는 말: 동사들
  const PV = Object.fromEntries("up:pick put set clean tidy wash fill give bring take call wake warm heat hang look make mess mix pack roll screw sum tear use wrap zip back blow break chop cheer do draw dig eat fix hold lock open ring save speed split start stir tie top turn type write cut fire light cover lift pull clear|off:turn switch take drop put call cut pay lay pull shut send show tell wash wipe break cross dry kick let set shake start write brush close finish|out:take put find figure sort throw fill pick point print rule check try cut let work hand give hang lay leave carry blow cross kick knock lock pull read roll send clean clear bring help map pass plan rent rinse share shut spell spread stretch test wash wipe write eat draw empty flesh|on:turn switch put try take bring pass|down:turn put take write cut shut break bring burn calm close jot knock let mark narrow note play pull scale slow tear track water wipe lay hold hunt pin|away:put throw give take pack clear send file store lock scare wash wipe hide|back:put give take bring call send pay hold push cut get hand move pull win text ring read|over:hand bring take knock think talk turn send flick win invite move|in:hand turn plug fill bring let take trade send type call put book".split("|").map((l) => { const [p, v] = l.split(":"); return [p, new Set(v.split(" "))]; }));
  const pairs = (v, p) => { v = v.toLowerCase(); return [v, v.replace(/(.)\1(?:ed|ing)$/, "$1"), v.replace(/(?:ed|ing|s)$/, ""), v.replace(/(?:ed|ing|es)$/, "e"), v.replace(/ies$|ied$/, "y"), { took: "take", taken: "take", threw: "throw", thrown: "throw", gave: "give", given: "give", brought: "bring", wrote: "write", written: "write", found: "find", woke: "wake", broke: "break", made: "make", paid: "pay", sent: "send", told: "tell", hung: "hang", held: "hold", laid: "lay", got: "get", blew: "blow", tore: "tear", thought: "think", did: "do", ate: "eat", drew: "draw", won: "win", taking: "take" }[v]].some((b) => PV[p.toLowerCase()].has(b)); };
  const LATE = "(?:today|tonight|tomorrow|yesterday|overnight|now|then|again|first|please|yet|already|later|soon|early|inside|outside|upstairs|downstairs|home|here|there|\\w+ly)";
  const PART = `(${Object.keys(PV).join("|")})`, NP = `(${DET} (?!(?:few|little|bit|lot|step|${UNIT})\\b)[\\w'’-]+(?: (?!(?:${Object.keys(PV).join("|")}|for|to|at|from|with|by|and|upside|${SUB}|${LATE})\\b)[\\w'’-]+){0,2}?|[A-Z][a-z]+)`, EDGE = `(?=$|,| (?:${SUB}|${TIME}|${LATE}|at|for|to|from|with|by|a (?:bit|little)|and|or|so|but|then)\\b)`;
  const pvA = re(`\\b([a-z]+) ${PART} ${NP}${EDGE}`, ""), pvB = re(`\\b([a-z]+) ${NP} ${PART}${EDGE}`, ""), pvC = re(`^([A-Z][a-z]+) ${PART} ${NP}${EDGE}`, ""), pvD = re(`^([A-Z][a-z]+) ${NP} ${PART}${EDGE}`, "");
  const NAME = /^(?:I\b|[A-Z]{2}|(?:Mum|Mom|Mummy|Dad|Daddy|Nana|Grand(?:ma|pa)|(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)days?|January|February|March|April|June|July|August|September|October|November|December|Christmas|Easter|Kiwis?|Māori|Korean?s?|English|New Zealand|Auckland|Wellington|Seoul|Sydney|Leo|Mia|Max|Sam|Sami|Ella|Lily|Liam|Josh|Ruby|Zoe|Ethan|Priya|Tama|Jin|Yuna|Minji|Fiona|Daniel|Lucas|Helen|Emma|Sarah|Tom|Kim|Lucky|Crabby|Ping|Pamol)\b)/;
  const up = (t) => t.replace(/[a-z]/i, (c) => c.toUpperCase()), low = (t) => (NAME.test(t) ? t : t[0].toLowerCase() + t.slice(1));
  /** 문장 하나(마침표 뺀 것)에서 자리를 한 번 바꾼 것들 */
  const once = (s, ask) => {
    const out = []; let m; if (FRAG.test(s)) return out;
    // ① 앞의 절 → 뒤로. 앞 절의 주어가 이름인데 뒤에서 he·she 로 받으면, 바꿨을 때 누구인지 달라져서 뺌
    if ((m = re(`^(${SUB} [^,]+), (?:then )?([^,]+)$`).exec(s)) && n(m[2]) > 1 && !FRAG.test(m[2]) && (!/\b(?:he|she|it|they|him|her|them|his|their)\b/i.test(m[2]) || /^(?:\w+ )*?(?:if|when|whenever|though|although|because|unless|until|till|while|once|since|after|before|as|time|case|that) (?:I|you|he|she|it|we|they|there|this|that|\w+ing)\b/i.test(m[1]))) out.push(m[2] + " " + low(m[1]));
    //    뒤의 절 → 앞으로 (접속사가 여럿이면 마지막 것)
    const at = [...s.matchAll(re(`\\s(${SUB})\\s(?=\\S)`, "gi"))].pop();
    if (at) { const a = s.slice(0, at.index).replace(/,$/, ""), b = s.slice(at.index + 1); if (n(a) > 1 && !/,/.test(a + b) && !/\bonly\b/i.test(a) && !re(`^${SUB}\\b`).test(a) && !/^(?:right |just )?(?:after|before) (?:me|you|him|her|us|them|all|\w+sel(?:f|ves))$/i.test(b) && (/\blet \w+ know$/i.test(a) || (!STUCK.test(a) && !nested(a)))) out.push(b + ", " + low(a)); }
    // ② 때를 나타내는 말: 앞 ↔ 뒤, 나란히 있는 두 말끼리
    if ((m = re(`^(${TIME})(,?) ([^,]+)$`).exec(s)) && n(m[3]) > 1 && (m[2] || (SUBJ.test(m[3]) && !/^now that/i.test(s)))) out.push(m[3] + " " + low(m[1]));
    if ((m = re(`^([^,]+?) (${TIME})(?: (${TIME}))?$`).exec(s)) && n(m[1]) > 1) {
      const [, a, t1, t2] = m, free = !LOOSE.test(a) && !nested(a) && !re(`\\s${SUB}\\s`).test(a), front = (t) => free && !ask && SUBJ.test(a) && !(/n['’]t\b|\b(?:not|never|no|cannot|hardly)\b/i.test(a) && /^(?:every|all|once|twice|three)/i.test(t));
      if (t2) { if (free) out.push(a + " " + t2 + " " + t1); if (front(t2)) out.push(t2 + ", " + low(a) + " " + t1); if (front(t1) && /^at /i.test(t1) !== /^at /i.test(t2)) out.push(t1 + " " + t2 + ", " + low(a)); } else if (front(t1)) out.push(t1 + ", " + low(a));
    }
    const PP = `(?:for|at) (?:${DET} )?(?!(?:${DET}|it|me|you|him|us|them|last)\\b)[\\w'’-]+`;   // meet Sarah for lunch tomorrow ↔ tomorrow for lunch. 그 밖의 곳(to·in·from)은 때가 뒤에 와야 자연스러움
    for (const [x, y] of [[PP, TIME], [TIME, PP]]) if ((m = re(`^([^,]+?) (${x}) (${y})$`).exec(s)) && (n(m[1]) > 2 || /\b(?:me|you|him|her|us|them|it)$/i.test(m[1])) && !LOOSE.test(m[1]) && !nested(m[1]) && !re(`^${TIME}$`).test(m[2] === m[3] ? "" : x === PP ? m[2] : m[3])) out.push(`${m[1]} ${m[3]} ${m[2]}`);
    // ③ 쉼표로 곁들인 말: 앞 ↔ 뒤, please 의 세 자리
    if ((m = re(`^(${ASIDE}|(?:in|at|on|during|with|without|despite|instead of|because of|from|by) [^,]+), ([^,]+)$`).exec(s)) && n(m[2]) > 1 && !FRAG.test(m[2])) out.push(m[2] + (re(`^${ASIDE}$`).test(m[1]) ? ", " : " ") + low(m[1]));
    if ((m = re(`^([^,]+), (${ASIDE}|(?!I$|\\w+day$)[A-Z][a-z]+)$`, "").exec(s) || re(`^([^,]+), (${ASIDE})$`).exec(s) || /^([^,]+) (actually|honestly|by the way|of course|as usual|for example|for instance|unfortunately|hopefully)$/i.exec(s)) && n(m[1]) > 1 && !/^please$/i.test(m[2]) && !re(`^${SUB}\\b`).test(m[1])) out.push(m[2] + ", " + low(m[1]));
    if ((m = /^((?:can|could|would|will|may) (?:I|you|we)) please ([^,]+)$/i.exec(s) || /^please,? ([^,]+)$/i.exec(s) || /^([^,]+),? please$/i.exec(s))) {
      const c = m[2] ? m[1] + " " + m[2] : m[1], q = /^((?:can|could|would|will|may) (?:I|you|we)) (.+)$/i.exec(c);
      if (q) out.push(c + ", please", "Please " + low(c), `${q[1]} please ${q[2]}`); else if (n(c) > 1 && !SUBJ.test(c) && !/^(?:one|two|three|four|just|more|some)\b/i.test(c)) out.push(c + ", please", "Please " + low(c));
    }
    // ④ 구동사: 목적어가 대명사가 아닐 때만(turn it off 는 그대로)
    const noun = (i) => re(`\\b(?:takes?|took|taking|${DET}) $`).test(s.slice(0, i));   // take turns on the swing 의 turns 는 동사가 아님
    for (const r of [pvA, pvC]) if ((m = r.exec(s)) && pairs(m[1], m[2]) && !noun(m.index)) out.push(s.slice(0, m.index) + `${m[1]} ${m[3]} ${m[2]}` + s.slice(m.index + m[0].length));
    for (const r of [pvB, pvD]) if ((m = r.exec(s)) && pairs(m[1], m[3]) && !noun(m.index)) out.push(s.slice(0, m.index) + `${m[1]} ${m[3]} ${m[2]}` + s.slice(m.index + m[0].length));
    // ⑤ 빈도·태도 부사: 주어 뒤 ↔ 문장 앞, already 는 뒤로도
    if (!ask && (m = re(`^((?:I|you|he|she|it|we|they|${DET} \\w+)(?:['’]\\w+)?(?: ${AUX})?) (${ADV}) (.+)$`).exec(s))) out.push(m[2] + ", " + low(m[1]) + " " + m[3]);
    if ((m = re(`^(${ADV}),? ((?:I|you|he|she|it|we|they)(?:['’]\\w+| (?:(?:am|is|are|was|were|will|would|can|could|should)(?:n['’]t)?|can['’]t|won['’]t|(?:do|does|did)n['’]t|(?:have|has|had)(?= (?:been|\\w+(?:ed|en))\\b)))?) (.+)$`).exec(s))) out.push(`${m[2]} ${low(m[1])} ${m[3]}`);
    if ((m = /^((?:\S+ ){1,4})already (\S+ )([^,]+)$/i.exec(s)) && !re(`\\s${SUB}\\s`).test(s)) out.push(m[1] + m[2] + m[3] + " already"); else if ((m = re(`^((?:\\S+ ){0,2}(?:['’\\w]+['’](?:ve|s|d)|have|has|had)) ([^,]+) already$`).exec(s))) out.push(m[1] + " already " + m[2]);
    return out;
  };
  const step = (all) => { const parts = /\b(?:Mr|Mrs|Ms|Dr|St|a\.m|p\.m|e\.g|etc)\.|\d\.\d/i.test(all) ? [all] : all.match(/[^.!?…]+(?:[.!?…]+["”’)]*\s*|$)/g) || [];
    return parts.flatMap((p, k) => { const [, pre, s, end] = /^(["“‘(]*)([\s\S]*?)([.!?…]*["”’)]*\s*)$/.exec(p); return once(s, end.includes("?")).map((t) => parts.slice(0, k).join("") + pre + up(t) + end + parts.slice(k + 1).join("")); }); };
  return (en) => { const s0 = String(en).trim(), got = new Set([s0]); let now = [s0]; if (/[/|]/.test(s0)) return []; for (let d = 0; d < 2; d++) now = now.flatMap(step).filter((t) => got.size < 60 && !got.has(t) && got.add(t)); got.delete(s0); return [...got]; };
})();

// ── AI ──────────────────────────────────────────────────
// ── AI 호출: 같은 질문은 기기에 저장해 둔 답을 바로 쓰고(한도 절약), 연결이 끊기거나 서버가 잠깐 바쁘면 자동으로 다시 시도 ──
const AI_CACHE_TASKS = new Set(["native", "correct", "review_add", "gloss"]);   // 같은 입력이면 같은 답이 맞는 작업만(새로 만들기 작업은 제외, 단어 풀이는 따로 저장)
const AI_CACHE_MAX = 300, AI_CACHE_DAYS = 60;
const hashStr = (str) => { let h1 = 5381, h2 = 52711; for (let i = 0; i < str.length; i++) { const c = str.charCodeAt(i); h1 = (h1 * 33) ^ c; h2 = (h2 * 33) ^ c; } return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36); };
const aiCacheKey = (task, payload) => "et:aic:" + hashStr(task + "|" + JSON.stringify(payload, Object.keys(payload).sort()));
function aiCacheGet(k) {
  try { const x = JSON.parse(lsGet(k) || "null"); if (x && x.t > Date.now() - AI_CACHE_DAYS * 864e5) return x.r; } catch {}
  return null;
}
function aiCachePut(k, r) {
  lsSet(k, JSON.stringify({ t: Date.now(), r }));
  let idx = []; try { idx = JSON.parse(lsGet("et:aic:idx") || "[]"); } catch {}
  idx = [...idx.filter((x) => x !== k), k];
  while (idx.length > AI_CACHE_MAX) { const old = idx.shift(); try { localStorage.removeItem(old); } catch {} }
  lsSet("et:aic:idx", JSON.stringify(idx));
}
function waitOnline(maxMs = 30000) {
  if (navigator.onLine !== false) return Promise.resolve(true);
  toast("인터넷이 끊겼어요. 연결되면 자동으로 다시 시도할게요", 3500);
  return new Promise((res) => { const t = setTimeout(() => { removeEventListener("online", on); res(false); }, maxMs); const on = () => { clearTimeout(t); res(true); }; addEventListener("online", on, { once: true }); });
}
async function ai(task, payload, opt = {}) {
  const useCache = AI_CACHE_TASKS.has(task) && !opt.fresh && payload.engine !== "best";
  const ck = useCache ? aiCacheKey(task, payload) : "";
  if (ck) { const hit = aiCacheGet(ck); if (hit) return hit; }
  let lastErr;   // quiet: 알림을 띄우지 않고 한 번만(작은 단어 창·뒤에서 채우기)
  for (let attempt = 0; attempt < (opt.quiet ? 1 : 3); attempt++) {
    if (opt.quiet ? navigator.onLine === false : !(await waitOnline())) throw new Error("인터넷 연결이 없어요. 연결된 뒤 다시 눌러 주세요");
    let r;
    try { r = await api("/api/ai", { method: "POST", body: JSON.stringify({ task, ...payload }) }); }
    catch (e) { lastErr = new Error("연결이 불안정해요. 다시 시도 중…"); if (!opt.quiet) await sleep(1000 * (attempt + 1) * 1.5); continue; }   // 네트워크 끊김
    if (r.ok && r.data.result) { if (ck) aiCachePut(ck, r.data.result); return r.data.result; }
    lastErr = new Error(r.data.error || "AI를 쓸 수 없어요");
    if (r.status === 429 || (r.status >= 400 && r.status < 500)) break;   // 한도·잘못된 요청은 다시 해도 같음
    if (attempt < 2 && !opt.quiet) { if (attempt === 0) toast("AI가 잠깐 바빠요. 자동으로 다시 시도할게요"); await sleep(1500 * (attempt + 1)); }
  }
  throw lastErr;
}

// "다른 표현이지만 맞게 썼어요": 타이핑한 문장은 AI 가 고칠 데 없이 맞다고 할 때만 통과 (철자·전치사까지 그대로 봄)
async function aiAccept(ko, answer, mine, target = "", auto = false) {   // auto: 앱이 스스로 물어본 것이라 한 번만, 알림 없이, 12초까지만 기다림
  const ask = ai("correct", { ko, answer, mine, target, strict: true }, { quiet: auto }), r = await (auto ? Promise.race([ask, sleep(12000).then(() => { throw new Error("AI 답이 늦어요"); })]) : ask), fix = r.corrected || mine;
  const d = wordDiff(fix, mine, true);   // 맞다고 하면서 순서만 다듬어 적은 것은 고친 것이 아님(2027-01-01 실제 답 37개로 확인). 낱말까지 고쳤으면 틀린 곳이 있는 것
  return { ok: !!r.ok && (d.score === 100 || d.moved), fix, why: r.why && !looksBroken(r.why) ? r.why : "" };
}

// ── 공통 렌더 조각 ──────────────────────────────────────
const WORD_RE = /[A-Za-zĀ-ūā-ū][A-Za-zĀ-ūā-ū'’-]*/g;
function wrapWords(raw) {
  let out = "", last = 0;
  for (const m of raw.matchAll(WORD_RE)) {
    out += esc(raw.slice(last, m.index)) + `<span class="w" data-w="${esc(m[0])}">${esc(m[0])}</span>`;
    last = m.index + m[0].length;
  }
  return out + esc(raw.slice(last));
}
/** 단어마다 눌러서 뜻 보기 + 핵심 표현 형광펜 */
function markWords(en, key) {
  en = String(en || "");
  const i = key ? en.toLowerCase().indexOf(String(key).toLowerCase()) : -1;
  if (i < 0) return wrapWords(en);
  return wrapWords(en.slice(0, i)) + '<mark class="key">' + wrapWords(en.slice(i, i + key.length)) + "</mark>" + wrapWords(en.slice(i + key.length));
}
/** 문장 하나. 뜻(ko)을 같이 주면 단어 창과 '복습에 넣기'가 그 뜻을 씀 */
const tappable = (en, key, ko) => `<span data-en="${esc(en)}"${ko ? ` data-ko="${esc(ko)}"` : ""}>${markWords(en, key)}</span>`;
const sayBtns = (en) => `<button class="act" data-say="${esc(en)}" data-lang="en-US">🔊 US</button><button class="act" data-say="${esc(en)}" data-lang="en-GB">🔊 UK</button><button class="act" data-say="${esc(en)}" data-slow="1">🐢</button>`;
const starBtn = (o) => `<button class="act ${isSaved(o.en) ? "on" : ""}" data-star='${esc(JSON.stringify(o))}'>${isSaved(o.en) ? "★" : "☆"} 저장·복습</button>`;

// ── 문장에서 바로 담기: 단어는 단어장에, 문장은 복습에 ─────────
/** 앱에 들어 있는 문장의 한국어 뜻과 핵심 표현 찾기. pub: 앱 자료에 있는 문장(내가 쓰거나 말한 문장이 아님) */
let sentMap = null;
function sentInfo(en) {
  if (!sentMap) {
    sentMap = new Map();
    const put = (t, ko, key, keyKo) => { const k = norm(t); if (!k) return; const c = sentMap.get(k) || {}; sentMap.set(k, { ko: c.ko || ko || "", key: c.key || key || "", keyKo: c.key ? c.keyKo : keyKo || "", pub: true }); };
    for (const sc of [...(window.SCENARIOS || []), ...(window.WRITING_SETS || [])]) for (const l of sc.lines || []) put(l.en, l.ko, l.key, l.keyKo);
    for (const g of window.SCHOOL || []) { for (const u of g.units) for (const [e, k, x, xk] of u.items) put(x.replace(/[[\]]/g, ""), xk, e, k); for (const [, e, ko] of g.talk?.lines || []) put(e, ko); }
    for (const u of window.CURRICULUM || []) for (const [e, k, x] of u.items) { put(x, "", e, k); put(e, k, e, k); }
    for (const g of [...(window.VERBS || []), ...(window.FORMS || []), ...(window.TENSES || [])]) for (const it of g.items || []) put(it.en, it.ko);
    for (const m of MONOS) for (const l of m.lines) put(monoText(l.en), l.ko);
    for (const e of window.SCENE_EVENTS || []) put(e.say, e.ko);
  }
  const k = norm(en), hit = sentMap.get(k); if (hit && hit.ko) return hit;
  const mine = k && [...S.saved, ...S.wrong, ...S.scenarios.flatMap((s) => s.lines || []), ...S.monos.flatMap((m) => m.lines.map((l) => ({ ...l, en: monoText(l.en) })))].find((x) => x && !x.del && x.ko && norm(x.en) === k);
  return { ko: mine?.ko || "", key: hit?.key || mine?.key || "", keyKo: hit?.keyKo || mine?.keyKo || "", pub: !!hit };
}
const tomorrow = () => addDays(today(), 1), nowIso = () => new Date().toISOString();
const mmdd = (d) => `${+d.slice(5, 7)}월 ${+d.slice(8, 10)}일`;

// 복습: 한 번 누르면 내일부터 나오고, 방금 넣은 것은 다시 누르면 빠짐. 원래 있던 문장의 기록은 건드리지 않음
const rvFresh = new Map();   // 이번에 새로 넣은 문장(norm → id)
const rvBack = new Map();    // 다 익힌 문장을 다시 넣은 것(norm → 넣기 전 상태). 다시 누르면 그대로 되돌림
const rvRow = (en) => { const k = norm(en); return k ? S.wrong.find((x) => !x.del && norm(x.en) === k) : null; };
const rvOn = (en) => { const w = rvRow(en); return !!w && !w.mastered; };
/** 이번에 넣었고 아직 풀지 않아서 되돌릴 수 있는지: "new" 새로 넣음, "back" 다 익힌 것을 다시 넣음, "" 원래 있던 문장 */
const rvUndo = (en) => { const k = norm(en), w = rvRow(en), old = rvBack.get(k); return !w || w.mastered ? "" : old && old.id === w.id && (w.reps || 0) === old.reps ? "back" : rvFresh.get(k) === w.id && !w.reps ? "new" : ""; };
/** o: en 문장, ko 뜻, why 해설, src 출처. 문장 체크는 mine 내가 쓴 영어, types 틀린 유형, koOk 점검이 끝난 뜻, koSaid 처음 쓴 한국어도 남김 */
function toggleReview({ en, ko, why, src, mine, types, koOk, koSaid }) {
  const k = norm(en), w = rvRow(en), now = nowIso(); if (!k) return "";
  if (w && !w.mastered) {
    const u = rvUndo(en); if (!u) return "dup";
    if (u === "back") { Object.assign(w, rvBack.get(k), { upd: now }); rvBack.delete(k); } else { S.wrong = S.wrong.filter((x) => x.id !== w.id); rvFresh.delete(k); }
    save(); return "off";
  }
  if (w) { rvBack.set(k, { id: w.id, mastered: true, box: w.box, streak: w.streak, due: w.due, reps: w.reps || 0 }); Object.assign(w, { mastered: false, box: 0, streak: 0, due: tomorrow(), upd: now }); save(); return "on"; }   // 다 익힌 문장을 다시 넣음
  const info = sentInfo(en), nw = { id: uid(), ko: ko || info.ko || "", en: String(en).trim(), src: src || "문장에서 담음", reps: 0, okc: 0, miss: 0, streak: 0, manual: true, at: now, upd: now, box: 0, due: tomorrow(),
    mine: mine || "", why: why || (info.key ? `${info.key} = ${info.keyKo}` : ""), natural: "", types: types || [], ...(koOk ? { koOk } : {}), ...(koSaid ? { koSaid } : {}) };
  S.wrong.unshift(nw); rvFresh.set(k, nw.id); save();
  if (!nw.ko) fillSoon();
  return "on";
}
const rvLabel = (on) => `<i>${on ? "✓" : "＋"}</i>복습`, wdLabel = (on) => `<i>${on ? "✓" : "＋"}</i>단어장`;
/** 문장 옆 '＋ 복습' 단추 */
const rvBtn = (en, ko, why, more) => { const on = rvOn(en); return norm(en) ? `<button type="button" class="act pick${on ? " on" : ""}" aria-pressed="${on}" data-rv="${esc(JSON.stringify({ en, ko: ko || "", why: why || "", ...more }))}">${rvLabel(on)}</button>` : ""; };
/** 자동으로 넣은 문장의 복습 상태 한 줄(빼기·다시 넣기). o = toggleReview 에 넣는 값 */
function rvLine(o) {
  const w = rvRow(o.en), on = !!w && !w.mastered, u = rvUndo(o.en), b = (t) => `<button type="button" class="act" data-rv="${esc(JSON.stringify(o))}" data-own aria-pressed="${on}">${t}</button>`;
  if (!on) return w ? `<span>이미 다 익힌 문장이에요</span>${b("다시 복습하기")}` : `<span class="muted">복습에서 뺐어요</span>${b("다시 넣기")}`;
  const when = w.due <= today() ? "오늘" : w.due === tomorrow() ? "내일" : mmdd(w.due);
  if (!u) return `<span class="muted">이미 복습에 있어요 · 다음 복습 ${when}</span>`;
  return `<span><b>✓ ${u === "back" ? "다 익힌 문장인데 다시 넣었어요" : "복습에 넣었어요"}</b> · ${when}부터</span>${b("빼기")}`;
}

// 단어장: 뜻이 아직 없어도 담기고, 찾는 대로 채워짐
const wordKey = (w) => String(w || "").toLowerCase().replace(/[’]/g, "'").replace(/'s$/, "").replace(/\s+/g, " ").trim();
const wordRow = (w) => { const k = wordKey(w); return k ? S.words.find((x) => x.w === k || (x.f || []).includes(k)) : null; };
/** 담겨 있으면 빼고(되돌릴 수 있게 그 줄을 돌려줌), 없으면 담음 */
function toggleWord({ w, ko, ex, exKo, back }) {
  const r = wordRow(w), key = wordKey(w); if (!key) return null;
  if (r) { S.words = S.words.filter((x) => x.id !== r.id); save(); return { off: r }; }
  if (back) { S.words.unshift(back); save(); return { on: back }; }
  const nw = { id: "w:" + key, w: key, ko: ko || "", at: nowIso(), box: 0, due: tomorrow(), ...(ex ? { ex, exKo: exKo || "" } : {}) };
  S.words.unshift(nw); log("words"); if (!nw.ko) fillSoon(20000);
  return { on: nw };
}
/** 표현 옆 '＋ 단어장' 단추 */
const wdBtn = (w, ko, ex, exKo) => { const on = !!wordRow(w); return `<button type="button" class="act pick${on ? " on" : ""}" aria-pressed="${on}" data-wd="${esc(JSON.stringify({ w, ko: ko || "", ex: ex || "", exKo: exKo || "" }))}">${wdLabel(on)}</button>`; };
/** 화면에 보이는 담기 단추를 지금 상태로 맞춤 */
function paintPicks() {
  for (const el of document.querySelectorAll("[data-rvtx]")) { const had = el.contains(document.activeElement); el.innerHTML = rvLine(JSON.parse(el.dataset.rvtx)); if (had) $("button", el)?.focus({ preventScroll: true }); }
  for (const b of document.querySelectorAll("[data-rv]:not([data-own]),[data-wd]")) {
    const rv = "rv" in b.dataset, on = rv ? rvOn(JSON.parse(b.dataset.rv).en) : !!wordRow(JSON.parse(b.dataset.wd).w);
    if ((b.getAttribute("aria-pressed") === "true") === on) continue;
    b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); b.innerHTML = rv ? rvLabel(on) : wdLabel(on);
  }
}
function pickClick(b) {
  if ("rv" in b.dataset) {
    const o = JSON.parse(b.dataset.rv), r = toggleReview(o);
    toast(r === "on" ? "복습에 넣었어요 · 내일부터 나와요" : r === "off" ? "복습에서 뺐어요" : `이미 복습에 있어요 · 다음 복습 ${rvRow(o.en).due <= today() ? "오늘" : mmdd(rvRow(o.en).due)}`);
  } else { const o = JSON.parse(b.dataset.wd), r = toggleWord(o); toast(r?.on ? "단어장에 담았어요" : "단어장에서 뺐어요"); }
  paintPicks();
}
// 복습 문제의 한국어 점검: koOk 에 점검을 마친 뜻을 적어 둠(뜻이 바뀌면 다시 점검). 처음 뜻은 koSaid 에 남김
const koRough = (w) => !w.del && !w.mastered && w.en && hasKo(w) && w.koOk !== w.ko;
/** 복습 문장의 뜻을 바꿈(점검 완료 표시 포함). 같은 저장 문장의 뜻도 맞춤 */
function setKo(w, ko) {
  if (w.ko === ko) return Object.assign(w, { koOk: ko, upd: nowIso() });
  Object.assign(w, { koSaid: w.koSaid || w.ko || "", ko, koOk: ko, upd: nowIso() });
  for (const sv of S.saved) if (norm(sv.en) === norm(w.en)) Object.assign(sv, { ko, upd: nowIso() });
  for (const el of document.querySelectorAll("[data-wko]")) if (el.dataset.wko === w.id) {   // 화면에 떠 있는 목록·문제의 뜻도 바로 바꿈
    el.textContent = ko; const en = el.closest(".item")?.querySelector(".en[data-ko], .en [data-ko]"); if (en) en.dataset.ko = ko;
  }
}
/** 복습 문제의 뜻을 저장된 것과 맞춤(푸는 사이에 다듬기로 바뀌었을 수 있음) */
const freshKo = (it) => { const w = it._ref && S.wrong.find((x) => x.id === it._ref.id); if (w && hasKo(w)) it.ko = w.ko; return it; };
/** 한 묶음(10개까지) 점검. 바뀐 것 [{en, from, to}] 를 돌려줌. 앱에 들어 있는 문장은 AI 없이 원래 뜻으로 */
async function koCheck(rows, opts) {
  const changed = [], ask = [];
  const put = (id, ko) => {
    const w = S.wrong.find((x) => x.id === id); if (!w) return;
    if (ko !== w.ko) changed.push({ en: w.en, from: w.ko, to: ko });
    setKo(w, ko);
  };
  for (const w of rows) { sentInfo(w.en); const own = sentMap.get(norm(w.en))?.ko; if (own) put(w.id, own); else ask.push({ id: w.id, en: w.en, ko: w.ko }); }
  if (ask.length) {
    const r = await ai("ko_fix", { items: ask.map(({ en, ko }) => ({ en, ko })) }, opts);
    for (const it of r.items || []) {
      const q = ask[it.n - 1], ko = String(it.ko || "").trim();
      if (q && /[가-힣]/.test(ko) && !looksBroken(ko) && S.wrong.find((x) => x.id === q.id)?.ko === q.ko) put(q.id, ko);
    }
  }
  return changed;
}
let koLog = [], koJob = null, koMax = 0, koOpen = false;
/** 점검 안 한 복습 문장을 max 묶음까지. 이미 도는 중이면 한도만 늘림. 진행 상황은 koJob 에 담아 화면에 보여 줌 */
async function koRun(max, opts) {
  koMax = Math.max(koMax, max);
  if (koJob?.running) return koPaint();
  const tried = new Set(), job = (koJob = { running: true, done: 0, fixed: 0, total: 0, err: "" });
  let fails = 0, lastFail = "";
  try {
    for (let i = 0; i < koMax; i++) {
      // 실패했던 문장은 뒤로 보내서 같은 자리에서 계속 막히지 않게
      const rest = S.wrong.filter((w) => koRough(w) && !tried.has(w.id)).sort((a, b) => (a.koTry || 0) - (b.koTry || 0)), rows = rest.slice(0, 10);
      job.total = job.done + Math.min(rest.length, (koMax - i) * 10); koPaint();
      if (!rows.length) break;
      rows.forEach((w) => tried.add(w.id));
      let changed;
      try { changed = await koCheck(rows, { ...opts, quiet: true }); fails = 0; }
      catch (e) {
        lastFail = e.message;
        // 한 묶음이 실패해도 다음 묶음으로. 한도를 다 썼거나 연달아 3번 실패하면 멈춤
        rows.forEach((w) => (w.koTry = (w.koTry || 0) + 1)); save();
        if (++fails >= 3 || /한도|인터넷/.test(e.message)) throw e;
        continue;
      }
      const ok = rows.filter((r) => { const w = S.wrong.find((x) => x.id === r.id); if (!w || !koRough(w)) return true; w.koTry = (w.koTry || 0) + 1; return false; });
      koLog.push(...changed); job.fixed += changed.length; job.done += ok.length; save(); koPaint();
    }
    if (fails) job.err = `일부 문장은 AI가 답하지 못했어요. 다시 누르면 이어서 해요 · ${lastFail}`;
  } catch (e) { job.err = e.message; throw e; }
  finally { job.running = false; koMax = 0; koPaint(); }
}
/** 다듬기 카드의 속: 전체 중 점검 완료 수, 진행 막대, 고친 문장 */
function koView() {
  const all = S.wrong.filter((w) => !w.del && !w.mastered && w.en && hasKo(w)).length, left = S.wrong.filter(koRough).length, j = koJob, run = !!j?.running;
  const state = run ? `<span class="spinner"></span> 점검 중… <b>${j.done} / ${j.total}문장</b> 완료 · 고친 문장 ${j.fixed}개`
    : j ? `${j.err ? `⚠️ 중간에 멈췄어요 (${esc(j.err)})<br>` : left ? "" : "✓ "}이번에 <b>${j.done}문장</b> 점검 · <b>${j.fixed}개</b> 고침${left ? ` · 남은 ${left}문장` : ""}` : "";
  return `<div class="row spread"><b>한국어 문장 다듬기</b><span class="small muted">전체 ${all}문장 중 ${all - left} 완료</span></div>
    <div class="quiz-prog" role="progressbar" aria-label="다듬기 진행" aria-valuemin="0" aria-valuemax="${all}" aria-valuenow="${all - left}"><i style="width:${all ? Math.round(((all - left) / all) * 100) : 100}%"></i></div>
    <p class="small" role="status" style="margin:6px 0">${state || `<span class="muted">AI가 영어 문장에 맞춰 어색한 한국어만 고쳐요. 영어 문장과 복습 기록은 그대로예요.</span>`}</p>
    ${left && !run ? `<button class="btn" id="koGo">남은 ${left}문장 다듬기</button>` : ""}
    ${koLog.length ? `<details id="koList" style="margin-top:8px"${koOpen || (!left && !run) ? " open" : ""}><summary class="small">고친 문장 ${koLog.length}개</summary>${koLog.slice(-40).reverse().map((c) => `<div class="item small"><div class="muted"><s>${esc(c.from)}</s></div><div>${esc(c.to)}</div><div class="muted" lang="en">${esc(c.en)}</div></div>`).join("")}</details>` : ""}`;
}
function koPaint() {
  const el = $("#koCard"); if (!el) return;
  const d = $("#koList", el); if (d) koOpen = d.open;
  el.innerHTML = koView();
  const b = $("#koGo", el);
  if (b) b.onclick = () => koRun(20, {}).catch((e) => toast(e.message));
}
/** 한국어 뜻이 없이 담긴 문장·단어의 뜻을 뒤에서 채움(연결돼 있을 때만, 조용히) */
let fillT = 0, filling = false;
const fillSoon = (ms = 1500) => { clearTimeout(fillT); fillT = setTimeout(fillMissing, ms); };
async function fillMissing() {
  if (filling || !S || navigator.onLine === false) return; filling = true;
  let ch = false; const set = (list, id, ko, more) => { const r = S[list].find((x) => x.id === id); if (r && !r.ko && ko && !looksBroken(ko)) { Object.assign(r, { ko, upd: nowIso() }, more); ch = true; } };
  try {
    const rows = S.wrong.filter((w) => !w.del && !w.mastered && w.en && !String(w.ko || "").trim());
    for (const w of rows) set("wrong", w.id, sentInfo(w.en).ko);
    const left = rows.filter((w) => !w.ko).slice(0, 8);
    if (left.length) {
      const r = await ai("review_add", { text: left.map((w, i) => `${i + 1}. ${w.en}`).join("\n") }, { quiet: true });
      (r.items || []).forEach((it, i) => { const w = left.find((x) => norm(x.en) === norm(it.en)) || (r.items.length === left.length && left[i]); if (w && /[가-힣]/.test(it.ko || "")) set("wrong", w.id, it.ko); });
    }
    await koRun(2, { quiet: true });   // 앱을 열 때마다 20문장씩 조용히
    for (const w of S.words.filter((x) => !x.ko).slice(0, 4)) {
      const r = w.ex ? await ai("gloss", { word: w.w, sent: w.ex, pub: sentInfo(w.ex).pub }, { quiet: true }) : await ai("word", { word: w.w }, { quiet: true });
      set("words", w.id, r.ko, w.ex && !w.exKo && r.sentKo ? { exKo: r.sentKo } : {}); const row = S.words.find((x) => x.id === w.id); if (row?.ko) lemmaFix(row, r);
    }
  } catch {} finally { filling = false; }
  if (ch) save();
}

// 단어를 누르면 아래에서 올라오는 작은 창: 이 문장에서의 뜻 → 단어장에 담기 / 문장 → 복습에 넣기
let Q = null;
const qwEl = () => {
  let el = $("#qw"); if (el) return el;
  el = document.createElement("div"); el.id = "qw"; el.className = "qw"; el.hidden = true;
  el.innerHTML = `<div class="qw-bg" data-qx></div><div class="qw-p" role="dialog" aria-modal="true" aria-label="단어 뜻" tabindex="-1"></div>`;
  document.body.append(el); el.addEventListener("click", quickClick); return el;
};
function closeQuick() {
  const el = $("#qw"); if (!Q || !el) return; const back = Q.back; Q = null; el.hidden = true; $(".qw-p", el).innerHTML = ""; document.documentElement.classList.remove("qw-on");
  if (back && back.isConnected && !/^(INPUT|TEXTAREA)$/.test(back.tagName)) back.focus({ preventScroll: true });
}
/** el: 누른 단어. 둘레의 [data-en] 이 문장, data-ko 뜻, data-mask 아직 가려 둘 자리(시작,길이), data-ask 답하기 전(문장 뜻을 먼저 보여 주지 않음) */
function quickWord(el) {
  const box = el.closest("[data-en]"), inside = !!el.closest("#qw"), w = el.dataset.w.replace(/[’]/g, "'").replace(/[-']+$/, "").replace(/'s$/i, "");
  const n = box ? [...box.querySelectorAll(".w[data-w]")].indexOf(el) : -1;
  if (inside && Q) { Q = { ...Q, w, n, inKey: !!el.closest("mark.key"), g: null, err: "", undo: null, undoP: null }; return quickDraw(true); }
  const en = box?.dataset.en || "", info = en ? sentInfo(en) : {}, ask = !!box && "ask" in box.dataset, mask = box?.dataset.mask || "";
  Q = { w, n, en, ko: box?.dataset.ko || info.ko || "", mask, ask, key: ask || mask ? "" : info.key || "", keyKo: info.keyKo || "", mark: box?.querySelector("mark.key")?.textContent || "", pub: !!info.pub, inKey: !!el.closest("mark.key"), g: null, err: "", back: document.activeElement };
  if (!S.settings.qw) { S.settings.qw = 1; save(); }
  quickDraw(true); const p = $(".qw-p", qwEl()); p.focus({ preventScroll: true });
}
/** 지금 단어의 뜻: 이 문장에서의 뜻 → 담아 둔 뜻 → 찾아 둔 풀이 */
function quickKo() {
  if (Q.inKey && Q.key && norm(Q.key) === norm(Q.w)) return Q.keyKo;
  return Q.g?.ko || wordRow(Q.w)?.ko || wordCache.get(wordKey(Q.w))?.x?.ko || "";
}
const quickWordKey = () => (Q.g?.lemma && /^[a-z][a-z' -]{0,40}$/i.test(Q.g.lemma) ? wordKey(Q.g.lemma) : wordKey(Q.w));
/** 함께 담을 만한 표현: 앱이 아는 핵심 표현 안의 단어면 그 표현, 아니면 풀이가 알려 준 숙어 */
function quickPhrase() {
  if (Q.inKey && Q.key && norm(Q.key) !== norm(Q.w)) return { w: Q.key, ko: Q.keyKo };
  const b = Q.ask || Q.mask ? "" : String(Q.g?.base || "").trim(); return b && Q.g.baseKo && /\s/.test(b) && /^[a-z][a-z' -]{2,40}$/i.test(b) ? { w: b, ko: Q.g.baseKo } : null;
}
function quickDraw(first) {
  const root = qwEl(), p = $(".qw-p", root), ko = quickKo(), on = !!(wordRow(quickWordKey()) || wordRow(Q.w)), ph = quickPhrase(), busy = !ko && !Q.err;
  const [mi, mn] = Q.mask.split(",").map(Number), sent = !Q.en ? "" : Q.mask ? wrapWords(Q.en.slice(0, mi)) + '<span class="qw-gap" role="img" aria-label="빈칸"></span>' + wrapWords(Q.en.slice(mi + mn)) : markWords(Q.en, Q.mark);
  const hint = Q.err ? (/^[a-z]/i.test(Q.err) ? "영영 사전 풀이예요" : "") : !ko ? "" : Q.g?.ko || (Q.inKey && Q.key) ? (Q.en ? "이 문장에서의 뜻이에요" : "") : wordRow(Q.w) ? "단어장에 담아 둔 뜻이에요" : "";
  const rv = Q.en && rvRow(Q.en), rvIs = !!rv && !rv.mastered, fresh = rvIs && rvFresh.get(norm(Q.en)) === rv.id && !rv.reps;
  p.innerHTML = `<div class="qw-top"><b class="qw-w" lang="en">${esc(Q.w)}</b><button class="act" data-say="${esc(Q.w)}" aria-label="${esc(Q.w)} 듣기">🔊</button><button class="icon-btn qw-x" data-qx aria-label="닫기">✕</button></div>
    <div class="qw-ko${ko ? "" : " wait"}" aria-live="polite">${ko ? esc(ko) : busy ? '<span class="spinner"></span> 뜻 찾는 중…' : esc(Q.err)}</div>
    <div class="qw-ph">${ph ? `<button class="act pick${wordRow(ph.w) ? " on" : ""}" data-q="phrase" aria-pressed="${!!wordRow(ph.w)}"><i>${wordRow(ph.w) ? "✓" : "＋"}</i><b lang="en">${esc(ph.w)}</b>&nbsp;${esc(ph.ko)}</button>` : `<span class="small muted">${hint}</span>`}</div>
    <div class="qw-b"><button class="btn ${on ? "on" : "primary"}" data-q="word" aria-pressed="${on}">${on ? "✓ 단어장에 담음 · 빼기" : "＋ 단어장에 담기"}</button><button class="btn" data-q="more" aria-expanded="${!!Q.more}">자세히</button></div>
    ${Q.en ? `<div class="qw-s" data-en="${esc(Q.en)}"><div class="en" lang="en">${sent}</div><div class="ko${Q.en.length > 42 ? " two" : ""}">${Q.ask ? '<span class="muted">문장 뜻은 답한 뒤에 보여요</span>' : esc(Q.ko)}</div>
      <button class="btn ${rvIs ? "on" : ""}" data-q="rv" aria-pressed="${rvIs}"${rvIs && !fresh ? " disabled" : ""}>${!rvIs ? "＋ 이 문장 복습에 넣기" : fresh ? "✓ 복습에 넣음 · 취소" : `✓ 이미 복습에 있어요 · ${rv.due <= today() ? "오늘" : mmdd(rv.due)}`}</button></div>` : ""}
    <div id="qwMore"></div>`;
  const ws = [...p.querySelectorAll(".qw-s .w[data-w]")], hit = ws[Q.n] && ws[Q.n].dataset.w.startsWith(Q.w.slice(0, 2)) ? ws[Q.n] : ws.find((x) => wordKey(x.dataset.w) === wordKey(Q.w)); if (hit) hit.classList.add("cur");
  root.hidden = false; document.documentElement.classList.add("qw-on"); if (first) { p.scrollTop = 0; quickAsk(); }
}
async function quickAsk() {
  const q = Q; if (!q || q.g) return;
  const known = quickKo(); if (known && (q.ko || !q.en || q.ask)) return;   // 이미 아는 뜻이면 묻지 않음
  let g = null, err = "";
  try { g = q.en ? await ai("gloss", { word: q.w, sent: q.en, pub: q.pub }, { quiet: true }) : await ai("word", { word: q.w }, { quiet: true }); if (looksBroken(g.ko)) g = null; } catch (e) { err = e.message; }
  if (!g && !known) {   // AI 를 못 쓰면 영영 사전이라도
    const d = await api("/api/dict?w=" + encodeURIComponent(wordKey(q.w))).then((r) => r.data || {}).catch(() => ({})), f = (d.defs || [])[0];
    err = f ? `${f.pos ? f.pos + ". " : ""}${f.def}` : "뜻을 지금 찾지 못했어요. 담아 두면 나중에 채워 드려요";
  }
  if (g && q.en && !q.ko && g.sentKo && !looksBroken(g.sentKo)) { q.ko = g.sentKo; const r = rvRow(q.en); if (r && !r.ko) { r.ko = g.sentKo; r.upd = nowIso(); save(); } }
  // 창을 닫았거나 다른 단어로 옮겨도, 뜻 없이 담아 둔 줄은 채움
  const r = g && wordRow(q.w); if (r && !r.ko) { Object.assign(r, { ko: g.ko, upd: nowIso() }, q.en && !r.exKo && q.ko && !q.ask ? { exKo: q.ko } : {}); lemmaFix(r, g); save(); }
  if (Q !== q) return; q.g = g || {}; q.err = err;
  quickRedraw();
}
/** 펼쳐 둔 풀이·초점·스크롤은 그대로 두고 다시 그림 */
function quickRedraw(focus) {
  const p = $("#qw .qw-p"), keep = [...$("#qwMore").childNodes], top = p.scrollTop, f = focus || (p.contains(document.activeElement) && document.activeElement.dataset.q);
  quickDraw(); $("#qwMore").append(...keep); p.scrollTop = top; (f && $(`[data-q="${f}"]:not([disabled])`, p) || p).focus({ preventScroll: true });
}
/** 'reckons' 로 담긴 줄을 원형 'reckon' 으로(원래 꼴도 알아보게 남김) */
function lemmaFix(r, g) {
  const l = wordKey(g?.lemma); if (!l || l === r.w || !/^[a-z][a-z' -]{0,40}$/.test(l) || wordRow(l)) return;
  r.f = [...(r.f || []), r.w]; r.w = l; r.id = "w:" + l;
}
function quickClick(e) {
  if (e.target.closest("[data-qx]")) { e.stopPropagation(); closeQuick(); return; }
  const b = e.target.closest("[data-q]"); if (!b || !Q) return; const k = b.dataset.q;
  if (k === "more") {
    Q.more = !Q.more; b.setAttribute("aria-expanded", Q.more); const out = $("#qwMore"); if (!Q.more) { out.innerHTML = ""; return; }
    wordLookup(quickWordKey(), out); setTimeout(() => out.scrollIntoView({ block: "nearest" }), 60); return;
  }
  if (k === "word") {
    const had = wordRow(quickWordKey()) || wordRow(Q.w), r = toggleWord({ w: had ? had.w : quickWordKey(), ko: quickKo(), ex: Q.en, exKo: Q.ask ? "" : Q.ko, back: Q.undo }); Q.undo = r?.off || null;
    if (r?.on && quickWordKey() !== wordKey(Q.w) && !(r.on.f || []).includes(wordKey(Q.w))) { r.on.f = [...(r.on.f || []), wordKey(Q.w)]; save(); }
  }
  if (k === "phrase") { const x = quickPhrase(); if (x) Q.undoP = toggleWord({ ...x, ex: Q.en, exKo: Q.ko, back: Q.undoP })?.off || null; }
  if (k === "rv") toggleReview({ en: Q.en, ko: Q.ko });
  quickRedraw(k); paintPicks();
}
// 창이 떠 있는 동안에는 뒤의 수업·게임이 숫자·Enter 를 받지 않게 하고, Tab 은 창 안에서만 돌게 함
window.addEventListener("keydown", (e) => {
  if (!Q || (/^(INPUT|TEXTAREA)$/.test(e.target.tagName) && !/^(Escape|Tab)$/.test(e.key))) return; e.stopImmediatePropagation();
  if (e.key === "Escape") { e.preventDefault(); closeQuick(); }
  if (e.key === "Tab") { const p = $("#qw .qw-p"), f = [...p.querySelectorAll("button:not([disabled]),a[href],input,textarea")], i = f.indexOf(document.activeElement), j = e.shiftKey ? i - 1 : i + 1; if (i < 0 || j < 0 || j >= f.length) { e.preventDefault(); f[e.shiftKey ? f.length - 1 : 0]?.focus(); } }
}, true);
/** 단어를 눌러 본 적이 없는 사람에게만 보이는 한 줄 */
const tapTip = () => (S.settings.qw ? "" : '<p class="small muted taptip">👆 모르는 단어를 누르면 뜻을 보고 단어장에 담을 수 있어요</p>');

// 전역 클릭: 듣기·저장·단어
document.addEventListener("click", (e) => {
  const say = e.target.closest("[data-say]");
  if (say) { speak(say.dataset.say, say.dataset.lang, say.dataset.slow ? 0.7 : undefined); return; }
  const st = e.target.closest("[data-star]");
  if (st) { const o = JSON.parse(st.dataset.star); if (saveSentence(o)) { st.classList.add("on"); st.textContent = "★ 저장·복습"; paintPicks(); } return; }
  const pk = e.target.closest("[data-rv],[data-wd]");
  if (pk) { pickClick(pk); return; }
  const wq = e.target.closest("[data-wq]");
  if (wq) { wordQuiz(wq.dataset.wq === "more"); return; }
  const w = e.target.closest(".w[data-w]");
  if (w && !e.target.closest(".hidden-en")) { "full" in w.dataset ? openWord(w.dataset.w) : quickWord(w); return; }
  if (e.target.closest("[data-close]")) closeSheet();
});

// ── 시트(단어·변환) ─────────────────────────────────────
function openSheet(html) { sheetDone = null; $("#sheetBody").innerHTML = html; $("#sheet").hidden = false; document.body.style.overflow = "hidden"; }
let sheetDone = null;   // 창을 닫을 때 한 번 할 일(수업 중간에 닫아도 뒤 화면의 숫자를 새로 그림)
function closeSheet() { closeQuick(); $("#sheet").hidden = true; document.body.style.overflow = ""; window.speechSynthesis?.cancel(); const f = sheetDone; sheetDone = null; f?.(); }

/** 도구 창: word 단어 검색, check 원어민 문장 체크. prefill 을 주면 바로 찾음 */
function openTools(tab = "word", prefill = "") {
  openSheet(`<h2 style="margin-bottom:6px">도구</h2>
    <div class="seg" id="toolSeg"><button data-t="word">단어 검색</button><button data-t="check">원어민 문장 체크</button></div>
    <div id="toolBody"></div>`);
  const show = (t) => {
    [...$("#toolSeg").children].forEach((b) => b.classList.toggle("on", b.dataset.t === t));
    if (t === "word") {
      $("#toolBody").innerHTML = `<form id="wForm" class="row"><input class="text" id="wIn" placeholder="모르는 단어·표현 (예: stoked)" value="${esc(prefill)}"><button class="btn primary">검색</button></form><div id="wOut"></div>
        ${S.words.length ? `<div class="label" style="margin-top:14px">최근 찾은 단어</div><div class="chips">${S.words.slice(0, 15).map((w) => `<button class="chip" data-rw="${esc(w.w)}">${esc(w.w)}</button>`).join("")}</div>` : ""}`;
      $("#wForm").onsubmit = (e) => { e.preventDefault(); const v = $("#wIn").value.trim(); if (v) wordLookup(v, $("#wOut")); };
      $("#toolBody").querySelectorAll("[data-rw]").forEach((b) => (b.onclick = () => { $("#wIn").value = b.dataset.rw; wordLookup(b.dataset.rw, $("#wOut")); }));
      if (prefill) wordLookup(prefill, $("#wOut"));
    } else ncOpen(prefill);
  };
  $("#toolSeg").onclick = (e) => { const b = e.target.closest("button"); if (b && !b.classList.contains("on")) { prefill = ""; show(b.dataset.t); } };
  show(tab);
}
const openWord = (w) => openTools("word", w);

async function wordLookup(word, out) {
  const simple = /^[a-z' -]{1,40}$/i.test(word);
  const key = word.toLowerCase();
  out.innerHTML = `<div class="card"><span class="spinner"></span> 찾는 중…</div>`; out.dataset.word = key;   // 그사이 다른 단어로 옮기면 늦게 온 답은 버림
  const cached = wordCache.get(key);
  const dictP = cached ? Promise.resolve(cached.d) : simple ? api("/api/dict?w=" + encodeURIComponent(key)).then((r) => r.data || {}).catch(() => ({})) : Promise.resolve({});
  const aiP = cached?.x ? Promise.resolve(cached.x) : ai("word", { word }).catch((e) => ({ _err: e.message }));
  const bestP = cached?.x?._best ? null : ai("word", { word, engine: "best" }).catch(() => null);   // 정밀 풀이(느림) — 오면 교체
  const draw = (d, x, pending) => {
    const ok = x && !x._err;
    if (!ok && !(d.defs || []).length && !pending) { out.innerHTML = `<div class="card empty">찾지 못했어요. ${x?._err ? esc(x._err) : ""}</div>`; return; }
    const au = d.audio || {};
    const audioBtn = (reg, label, lang) => au[reg] ? `<button class="btn sm" data-audio="${esc(au[reg])}">🔊 ${label} 원어민</button>` : `<button class="btn sm" data-say="${esc(word)}" data-lang="${lang}">🔊 ${label}</button>`;
    out.innerHTML = `<div class="card">
    <div class="row spread"><h2>${esc(ok ? x.word || word : word)}</h2><span class="row" style="gap:4px"><span class="tag">${esc((ok && x.pos) || d.defs?.[0]?.pos || "")}</span>${ok && x.register ? `<span class="tag">${esc(x.register)}</span>` : ""}${ok && x.region ? `<span class="tag" style="background:var(--b-bubble)">${esc(x.region)}</span>` : ""}</span></div>
    <div class="row wrap" style="margin:6px 0 10px;gap:12px">
      <span><span class="small muted">US</span> <span class="ipa">${esc((ok && x.ipaUS) || d.phon?.us || "")}</span></span>
      <span><span class="small muted">UK</span> <span class="ipa">${esc((ok && x.ipaUK) || d.phon?.uk || "")}</span></span></div>
    <div class="row wrap">${audioBtn("us", "미국", "en-US")}${audioBtn("uk", "영국", "en-GB")}${au.au ? audioBtn("au", "호주", "en-AU") : ""}${ygBtn(word)}</div>
    ${ok ? `<p style="font-size:17px;font-weight:700;margin:12px 0 4px">${esc(x.ko)}</p><p class="small muted" style="margin:0">${esc(x.nuance || "")}</p>` : ""}
    ${!ok ? ((d.defs || []).map((f) => `<p class="small"><b>${esc(f.pos)}</b> ${esc(f.def)}</p>`).join("") + (pending ? `<p class="small muted"><span class="spinner"></span> 한국어 뜻·예문 만드는 중…</p>` : `<p class="small muted">AI 설명을 불러오지 못해 영영 풀이만 보여 드려요. (${esc(x?._err || "")})</p>`)) : ""}
    ${ok && x.similar?.length ? `<div class="label" style="margin-top:12px">비슷한 표현</div>${x.similar.map((m) => `<div class="small"><b class="w" data-w="${esc(m.w)}" data-full style="cursor:pointer">${esc(m.w)}</b> — ${esc(m.d)}</div>`).join("")}` : ""}
    ${ok && x.collocations?.length ? `<div class="label" style="margin-top:12px">자주 같이 쓰는 말</div><div class="row wrap">${x.collocations.map((c) => `<span class="tag">${esc(c)}</span>`).join("")}</div>` : ""}
  </div>
  ${ok && x.examples?.length ? `<div class="card"><div class="label">예문</div>${x.examples.map((e) => `<div class="item"><div class="en">${tappable(e.en, "", e.ko)}</div><div class="ko">${esc(e.ko)}</div><div class="acts">${sayBtns(e.en)}${starBtn({ en: e.en, ko: e.ko, key: word, src: "단어 " + word })}</div></div>`).join("")}</div>` : ""}
  ${ok && x.drill?.length ? `<div class="card"><div class="label">이 단어로 말해 보기</div><div id="wDrill"></div></div>` : ""}
  <button class="btn big" id="wSave">${wordRow(key) ? "✓ 단어장에 있음" : "＋ 단어장에 담기"}</button>`;
    out.querySelectorAll("[data-audio]").forEach((b) => (b.onclick = () => new Audio(b.dataset.audio).play().catch(() => speak(word))));
    if (ok && x.drill?.length) quiz($("#wDrill", out), x.drill.map((q) => ({ ...q, src: "단어 " + word })), { kind: "drill", compact: true });
    $("#wSave", out).onclick = () => {
      if (!wordRow(key)) { toggleWord({ w: key, ko: (ok && x.ko) || d.defs?.[0]?.def || "" }); toast("단어장에 담았어요"); paintPicks(); if (Q && out.id === "qwMore") quickRedraw(); }
      $("#wSave", out).textContent = "✓ 단어장에 있음";
    };
  };
  // 사전(빠름)을 먼저 보여 주고, AI 설명이 오면 채운다
  const d = await dictP;
  if (out.dataset.word !== key) return;
  if ((d.defs || []).length || (d.audio && (d.audio.us || d.audio.uk))) draw(d, null, true);
  let x = await aiP;
  if (x && !x._err) wordCache.set(key, { d, x });
  if (out.dataset.word !== key) return;
  draw(d, x, false);
  if (bestP) {   // 정밀 풀이가 도착하면 더 정확한 내용으로 교체
    const bx = await bestP;
    if (bx && !bx._err && bx.ko && out.isConnected && $("#wSave", out) && out.dataset.word === key && !$("#wDrill input, #wDrill textarea", out)?.value) {
      wordCache.set(key, { d, x: bx }); draw(d, bx, false);
      const t = document.createElement("div"); t.className = "small muted"; t.style.margin = "6px 2px"; t.textContent = "✓ 더 정확한 풀이로 업데이트했어요";
      out.prepend(t); setTimeout(() => t.remove(), 4000);
    }
  }
}
const wordCache = new Map();

// ── 원어민 문장 체크 ────────────────────────────────────
// 한국어나 영어로 쓴 문장(한 번에 5문장) → 맞는지 + 원어민 문장 + 복습에 자동으로 넣기.
// 복습에 남아 외우는 문장이라 AI 가 적은 '고칠 곳'을 그대로 믿지 않고 nativeVerdict 로 다시 판정함. 쓴 문장은 내 학습 이력(복습 줄)에만 남음
/** 한국어로 쓴 문장인지(worker 의 sayRows 와 같은 기준) */
const isKo = (t) => { const h = (t.match(/[가-힣ㄱ-ㅎ]/g) || []).length, e = (t.match(/[A-Za-z]/g) || []).length; return h >= 2 || (h >= 1 && h >= e); };
const SAY_ABBR = /(^|[\s\d("'“‘])((?:[a-z]\.)+[a-z]|mr|mrs|ms|dr|st|mt|rd|ave|jr|sr|prof|vs|etc|approx|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec|[a-hj-z])\.$/i;
/** 붙여 쓴 글을 문장으로 나눔: 줄바꿈은 늘 나누고, 한 줄 안에서는 마침표 뒤에서 나눔(Mr.·a.m.·말줄임표·따옴표 뒤 이어지는 말은 그대로). 한두 낱말은 옆 문장에 붙임 */
function splitSay(text) {
  const out = [], few = (t) => t.split(/\s+/).length <= (isKo(t) ? 1 : 2);
  for (const raw of String(text || "").split(/\n+/)) {
    const line = raw.replace(/^\s*(?:[-•*·]|\d{1,2}[.)])\s+/, "").trim(), put = []; let from = 0;
    const add = (t) => { const p = put[put.length - 1]; if (!t) return; if (p && (few(t) || few(p))) put[put.length - 1] = p + " " + t; else put.push(t); };
    for (const m of line.matchAll(/[.!?。！？…]+["'”’)]*\s+/g)) {
      const end = m.index + m[0].length, part = line.slice(from, end).trim(), next = line[end] || "";
      if (SAY_ABBR.test(part) || (/["'”’)…]|\.\./.test(m[0]) && !/[A-Z가-힣"'“‘(]/.test(next))) continue;
      add(part); from = end;
    }
    add(line.slice(from).trim());
    out.push(...put.filter((t) => /[A-Za-z가-힣]/.test(t)));
  }
  return out;
}
/** 판정 v: ko 한국어로 씀 · same 그대로 맞음 · nat 문법은 맞고 원어민은 다르게 말함 · fix 고칠 곳 있음 · soft 고칠 곳은 없는데 다듬음.
 *  줄임말·대소문자·미국/영국 철자만 다른 것은 틀린 것이 아님. 고칠 곳을 적고도 문장은 안 고친 답이면 고쳐 넣어, 틀린 문장이 복습에 들어가지 않게 함
 *  (고칠 말이 "enjoyed... very much"처럼 줄여져 있어 끼워 넣을 수 없으면 깨진 답으로 보고 null) */
function nativeVerdict(x) {
  if (!ncFine(x)) return null;
  if (x.isKo) return { ...x, v: "ko", errors: [], fixed: "" };
  const eq = (a, b) => similarity(a, b) === 100, src = x.src;
  const swap = (t, a, b) => { if (!a) return t; const re = new RegExp(`(^|[^A-Za-z'’])${a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z'’])`, "i"); return t.replace(re, (m, p) => p + b).replace(/\s+/g, " ").trim(); };
  let en = x.en, fixed = x.fixed || x.en, errors = (x.errors || []).filter((e) => !eq(e.wrong || "", e.right || ""));
  if (errors.length && eq(fixed, src)) {
    errors = errors.filter((e) => swap(src, e.wrong, e.right) !== src);
    fixed = errors.some((e) => /\.\.|…|\s\/\s/.test(e.right || "")) ? (eq(en, src) ? "" : en) : errors.reduce((t, e) => swap(t, e.wrong, e.right), fixed);
    if (!fixed) return null;
  }
  if (errors.length && eq(en, src)) en = fixed;
  return { ...x, en, fixed, errors, v: errors.length ? "fix" : !eq(fixed, src) ? "soft" : !eq(en, src) ? "nat" : "same" };
}
/** 복습 목록이 보이는 중이면 새 문장이 보이게 다시 그림(푸는 중이거나 쓰던 글이 있으면 건드리지 않음) */
function ncRefresh() {
  if (!NC.dirty) return; NC.dirty = false;
  if (TAB !== "vault" || vaultMode !== "due" || ($("#rvQ") && !$("#rvGo")) || $("#rvAddIn")?.value) return;
  const y = window.scrollY; render(); window.scrollTo(0, y);
}
const NC = { list: [], busy: false, text: "", note: "", err: "", dirty: false }, NC_SRC = "문장 체크", NC_MAX = 5;
const ncFine = (x) => !!x && /[A-Za-z]/.test(x.en || "") && /[가-힣]/.test(x.ko || "") && !looksBroken(x.en) && !looksBroken(x.ko);
/** 판정이 끝난 답 하나의 원어민 문장을 복습에 넣음. again: '다시 확인'으로 바뀐 답(문장 수는 다시 세지 않음) */
function ncTake(c, again) {
  const w = rvRow(c.en), ko = c.v === "ko", types = [...new Set(c.errors.map((e) => e.type))].filter((t) => ERR_TYPES.includes(t));
  c.o = { en: c.en, ko: c.ko, why: c.why, src: NC_SRC, koOk: c.ko, mine: ko || c.v === "same" ? "" : c.src, types, koSaid: ko ? c.src : "" };
  if (w && !w.mastered) return c;   // 이미 복습 중이면 기록을 건드리지 않음
  if (!w || c.v !== "same") c.added = toggleReview(c.o) === "on";   // 다 익힌 문장을 이번에도 맞게 썼으면 다시 넣지 않음
  if (c.v === "fix") c.er = recordErrors(types.length ? types : ["기타"], { mine: c.src, fix: c.fixed, ko: c.ko, why: Object.fromEntries((types.length ? types : ["기타"]).map((t) => [t, c.errors.filter((e) => e.note && (types.length ? e.type === t : true)).map((e) => e.note).join(" ")])) });
  NC.dirty = true;
  if (again) save(); else log(ko ? "convert" : "check");
  return c;
}
async function nativeCheck(text) {
  const rows = splitSay(text).filter((t, i, all) => all.indexOf(t) === i), inp = $("#nIn");
  if (NC.busy) return toast("앞 문장을 아직 보고 있어요");
  if (!rows.length) { inp?.focus(); return toast("한국어나 영어로 문장을 써 주세요"); }
  if (rows.some((t) => t.length > 300)) return toast("한 문장이 너무 길어요(300자까지). 나눠서 써 주세요");
  const pick = rows.slice(0, NC_MAX), rest = rows.slice(NC_MAX), sent = pick.join("\n");
  Object.assign(NC, { list: [], busy: true, text, note: "", err: "" }); inp?.blur(); ncDraw();
  try {
    const r = await ai("native", { text: sent }), got = pick.map((src, i) => { const x = (r.items || []).find((y) => +y.n === i + 1); return x ? nativeVerdict({ ...x, src, isKo: isKo(src) }) : null; });
    const miss = pick.filter((_, i) => !got[i]);
    if (miss.length) lsDel(aiCacheKey("native", { text: sent }));
    if (miss.length === pick.length) throw new Error("답이 깨져서 왔어요. 다시 눌러 주세요");
    NC.list = got.filter(Boolean).map((c) => ncTake(c)); NC.list.forEach((c) => (c.sent = sent));
    NC.text = [...miss, ...rest].join("\n");
    NC.note = miss.length ? `${miss.length}문장은 답이 깨져서 입력칸에 남겨 두었어요.` : rest.length ? `한 번에 ${NC_MAX}문장씩 봐요. 남은 ${rest.length}문장은 입력칸에 있어요.` : "";
    const box = $("#nIn"); if (box) { if (box.value === text) box.value = NC.text; }
    if (!box || $("#sheet").hidden) { toast(`원어민 문장 ${NC.list.length}개를 찾았어요. 위쪽 ‘문장 체크’를 누르면 볼 수 있어요`, 3500); ncRefresh(); }
  } catch (e) { NC.err = e.message; }
  finally { NC.busy = false; ncDraw(); }
}
/** 답이 이상할 때: 더 정확한 모델이 생각하고 다시 답함. 답이 바뀌면 첫 답으로 넣은 복습과 틀린 유형 기록을 되돌리고 새 답을 넣음 */
async function ncRedo(c) {
  if (c.busy) return; Object.assign(c, { busy: true, re: "" }); ncDraw();
  try {
    const r = await ai("native", { text: c.src, engine: "best" }), x = (r.items || [])[0], v = nativeVerdict({ ...x, src: c.src, isKo: isKo(c.src) });
    if (!v) throw new Error("답이 깨져서 왔어요. 다시 눌러 주세요");
    if (similarity(v.en, c.en) === 100 && (v.v === "fix") === (c.v === "fix")) c.re = "✓ 다시 확인해도 같은 답이에요";
    else {
      if (c.added && rvUndo(c.en)) toggleReview(c.o);
      if (c.er) S.errors = S.errors.filter((e) => !c.er.includes(e.id));
      lsDel(aiCacheKey("native", { text: c.sent })); aiCachePut(aiCacheKey("native", { text: c.src }), { items: [{ ...x, n: 1 }] });
      const n = ncTake(v, true), i = NC.list.indexOf(c); n.sent = c.src; n.re = "다시 확인해서 답을 바꿨어요. 복습도 새 문장으로 바꿨어요"; if (i >= 0) NC.list[i] = n;
      save();
    }
  } catch (e) { c.re = "⚠️ " + e.message; }
  finally { c.busy = false; ncDraw(); }
}
/** 결과 카드: 원어민 문장(바뀐 말은 초록), 뜻, 복습 상태, 내가 쓴 문장(고칠 말은 빨강)과 이유, 다른 표현 */
function ncCard(c, i, all) {
  const d = c.v === "ko" || c.v === "same" ? null : fixMarks(c.src, c.en);
  const own = c.v !== "ko" && c.v !== "nat" && similarity(c.fixed, c.en) < 100 ? c.fixed : "", more = { src: NC_SRC, koOk: c.ko };   // 내 말을 살린 문장도 고를 수 있게
  const bare = (t) => t.replace(/[\s.,!?~…]/g, ""), said = c.v === "ko" ? (bare(c.src) === bare(c.ko) ? "" : "내가 쓴 말: " + c.src) : c.v === "same" && bare(c.src) !== bare(c.en) ? "대문자·줄임말·철자 방식만 다듬었어요" : "";
  const tag = { ko: ["", "한국어 → 영어"], same: ["good", "✓ 그대로 맞아요"], nat: ["new", "문법은 맞아요"], fix: ["bad", `고칠 곳 ${c.errors.length}개`], soft: ["new", "조금 다듬었어요"] }[c.v];
  const why = c.why && !looksBroken(c.why) && (c.v !== "fix" || own || !c.errors.some((e) => e.note)) ? c.why : "", alts = (c.alts || []).filter((a) => !looksBroken(a.en) && !looksBroken(a.ko));
  const open = c.open ?? (all.length === 1);
  return `<section class="card nc" aria-label="문장 체크 결과 ${i + 1}">
    <div class="row spread"><span class="label" style="margin:0">${c.v === "same" ? "원어민도 이렇게 말해요" : "원어민은 이렇게 말해요"}</span><span class="rvtag ${tag[0]}">${tag[1]}</span></div>
    <div class="en nc-en">${d && !d.much ? `<span data-en="${esc(c.en)}" data-ko="${esc(c.ko)}">${d.fix}</span>` : tappable(c.en, c.key, c.ko)}</div>
    <div class="ko">${esc(c.ko)}</div>
    <div class="acts">${sayBtns(c.en)}</div>
    <div class="nc-rv small" role="status" data-rvtx="${esc(JSON.stringify(c.o))}">${rvLine(c.o)}</div>
    ${said ? `<p class="small muted nc-said">${esc(said)}</p>` : ""}
    ${c.v === "fix" || c.v === "soft" || c.v === "nat" ? `<div class="nc-mine"><div class="label">내가 쓴 문장${c.v === "nat" ? " · 이것도 맞아요" : ""}</div><div class="en nc-old"><span data-en="${esc(c.fixed)}" data-ko="${esc(c.ko)}">${fixMarks(c.src, c.fixed).old}</span>${c.v === "nat" ? ` ${rvBtn(c.fixed, c.ko, "", more)}` : ""}</div></div>` : ""}
    ${c.errors.length ? `<ul class="nc-er">${c.errors.map((e) => `<li><span class="en">${e.wrong ? `<s>${esc(e.wrong)}</s>` : ""}${e.wrong && e.right ? " → " : ""}${e.right ? `<b>${esc(e.right)}</b>` : ""}</span>${e.wrong && e.right ? "" : e.right ? " 넣기" : " 빼기"}${ERR_TYPES.includes(e.type) && e.type !== "기타" ? ` <span class="rvtag">${esc(e.type)}</span>` : ""}${e.note && !looksBroken(e.note) ? `<div class="small muted">${esc(e.note)}</div>` : ""}</li>`).join("")}</ul>` : ""}
    <details class="nc-more" data-nci="${i}"${open ? " open" : ""}><summary class="small">설명 · 다른 표현 · 다시 확인</summary>
      ${why ? `<p class="small">💡 ${esc(why)}</p>` : ""}
      ${own ? `<div class="nc-alt"><div class="label">내 말을 살려 고치면</div><div class="en">${tappable(own, "", c.ko)}</div><div class="acts"><button class="act" data-say="${esc(own)}">🔊</button>${rvBtn(own, c.ko, "", more)}</div></div>` : ""}
      ${alts.length ? `<div class="nc-alt"><div class="label">이렇게도 말해요</div>${alts.map((a) => `<div class="nc-a"><div class="en">${tappable(a.en, "", a.ko)}${a.when ? ` <span class="rvtag">${esc(a.when)}</span>` : ""}</div><div class="small muted">${esc(a.ko)}</div><div class="acts"><button class="act" data-say="${esc(a.en)}">🔊</button>${rvBtn(a.en, a.ko, "", { ...more, koOk: a.ko })}</div></div>`).join("")}</div>` : ""}
      ${c.key && c.keyKo ? `<div class="keybox"><b>${esc(c.key)}</b> — ${esc(c.keyKo)} ${ygBtn(c.key)}${wdBtn(c.key, c.keyKo, c.en, c.ko)}</div>` : ""}
      <p class="small nc-re">${c.busy ? '<span class="spinner"></span> 더 꼼꼼히 다시 보고 있어요 (10~30초)' : `${c.re ? `<span role="status">${esc(c.re)}</span> ` : ""}<button type="button" class="lnk" data-nre="${i}">답이 이상해요 · 다시 확인</button>`}</p></details>
  </section>`;
}
function ncDraw() {
  const out = $("#nOut"); if (!out) return;
  out.querySelectorAll("details[data-nci]").forEach((el) => { const c = NC.list[+el.dataset.nci]; if (c && c.open != null) c.open = el.open; });
  $("#nGo").disabled = NC.busy;
  const shown = new Set(NC.list.map((c) => norm(c.en))), past = NC.busy ? [] : S.wrong.filter((w) => !w.del && w.src === NC_SRC && !shown.has(norm(w.en))).sort((a, b) => (b.at || "").localeCompare(a.at || "")).slice(0, 5);
  out.innerHTML = (NC.busy ? `<div class="card" role="status"><span class="spinner"></span> 원어민 문장을 찾고 있어요 <span class="small muted">보통 5초, 길면 20초</span></div>`
    : NC.err ? `<div class="card" role="alert"><b>답을 받지 못했어요</b><p class="small muted" style="margin:4px 0 0">${esc(NC.err)}<br>쓴 문장은 입력칸에 그대로 있고, 복습에는 넣지 않았어요.</p></div>`
    : `${NC.note ? `<p class="small nc-note" role="status">${esc(NC.note)}</p>` : ""}${NC.list.map(ncCard).join("")}`)
    + (past.length ? `<div class="label nc-past">최근 체크한 문장</div><div class="card tight">${past.map((w) => `<div class="item row spread"><div><div class="en">${tappable(w.en, "", w.ko)}</div><div class="ko">${esc(w.ko)}</div></div><button class="act" data-say="${esc(w.en)}" aria-label="듣기">🔊</button></div>`).join("")}</div>` : "");
  out.querySelectorAll("details[data-nci]").forEach((el) => (el.ontoggle = () => { const c = NC.list[+el.dataset.nci]; if (c) c.open = el.open; }));
  out.querySelectorAll("[data-nre]").forEach((b) => (b.onclick = () => ncRedo(NC.list[+b.dataset.nre])));
}
/** 도구 창의 문장 체크 화면. 창을 닫았다 열어도 방금 결과와 못 보낸 문장이 남아 있음 */
function ncOpen(prefill) {
  $("#toolBody").innerHTML = `<p class="small muted" style="margin:0 0 6px">한국어로 쓰면 영어로, 영어로 쓰면 맞는지 알려 드려요. 원어민 문장은 복습에 자동으로 들어가요.</p>
    <textarea id="nIn" rows="2" enterkeyhint="go" aria-label="확인할 문장" placeholder="예: 창가 자리로 바꿔도 될까요?&#10;예: I am agree with you."></textarea>
    <button class="btn primary big" id="nGo" style="margin-top:8px">원어민 문장 보기</button><div id="nOut"></div>`;
  const inp = $("#nIn"), run = () => nativeCheck(inp.value); inp.value = prefill || NC.text;
  $("#nGo").onclick = run;
  inp.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); run(); } };
  sheetDone = ncRefresh;
  ncDraw();
  if (prefill) run(); else if (!NC.list.length && !NC.busy) inp.focus();
}
/** 홈·복습 탭의 한 줄 입력칸 → 도구 창에서 이어짐 */
const ncBar = (id) => `<h3>원어민 문장 체크</h3><p class="small muted" style="margin:4px 0 8px">맞는 문장인지 보고 원어민 문장을 복습에 넣어 드려요.</p>
  <form class="row nc-bar" id="${id}"><input class="text" enterkeyhint="go" autocomplete="off" aria-label="확인할 문장" placeholder="한국어나 영어 문장"><button class="btn primary">확인</button></form>`;
function ncBind(id) { const f = $("#" + id), i = f && $("input", f); if (f) f.onsubmit = (e) => { e.preventDefault(); const t = i.value.trim(); if (!t) return i.focus(); i.value = ""; openTools("check", t); }; }

// 깨진 AI 문장(낱자모 나열·같은 글자 반복·0/1 나열) 숨김
const looksBroken = (t) => typeof t === "string" && (((t.match(/[\u3131-\u318E\u1100-\u11FF]/g) || []).length >= 4) || /(.{1,6}?)\1{6,}/u.test(t) || /[01]{8,}/.test(t) || /[\uFFFD\u25A1\u25A0]/.test(t));

/** 채점 결과의 문장들: 내가 쓴 문장(고칠 말 빨강) → 고친 문장(바뀐 말 초록) → 원어민이라면 → 모범 답안. 같은 문장은 한 줄로 합침.
 *  고친 답이 없으면(AI 없이 채점했거나 다른 표현이면) 틀렸다는 색 대신 내 문장과 다른 말에 점선만 그음 */
function answerPairs(it, mine, r) {
  const rows = [], model = it.en, nat = r.offline || !r.natural || looksBroken(r.natural) ? model : r.natural, m = r.fixed ? fixMarks(mine, r.fixed) : null;
  const add = (name, en, html, btn = "") => { const x = rows.find((y) => norm(y.en) === norm(en)); if (x) { x.name += " · " + name; x.btn = x.btn || btn; } else rows.push({ name, en, html, btn }); };
  const plain = (en) => { const d = mine && !r.fixed && !r.swap ? fixMarks(mine, en) : null; return d && !d.much && d.edits.length ? `<span class="en fx-alt" data-en="${esc(en)}" data-ko="${esc(it.ko || "")}">${d.fix}</span>` : `<span class="en">${tappable(en, "", it.ko)}</span>`; };
  if (mine && similarity(mine, model) < 100) add("내가 쓴 문장", mine, `<span class="en fx-old" data-en="${esc(r.fixed || (r.offline ? model : mine))}" data-ko="${esc(it.ko || "")}">${m ? m.old : wrapWords(mine)}</span>`);
  if (m) add(m.much ? "고친 문장 (거의 새로 썼어요)" : "고친 문장", r.fixed, `<span class="en fx-new" data-en="${esc(r.fixed)}" data-ko="${esc(it.ko || "")}">${m.fix}</span>`, rvBtn(r.fixed, it.ko));
  if (nat !== model) add("원어민이라면", nat, plain(nat));
  add("모범 답안", model, plain(model), norm(nat) !== norm(model) ? rvBtn(model, it.ko) : "");
  return rows.map((x) => `<div class="pair"><small>${x.name}</small>${x.html} ${x.btn}</div>`).join("");
}

// ── 퀴즈(영작·드릴·복습 공통) ───────────────────────────
// items: [{ko, en, hint?, sp?, context?}] / opts.kind: write|drill|review / onDone()
// opts.start/results: 이어하기 위치·지난 결과, opts.draft/draftI: 쓰다 만 문장, onProgress(i, results)·onDraft(text, i): 진행 저장
function quiz(box, items, opts = {}) {
  let i = Math.min(opts.start || 0, items.length), results = (opts.results || []).slice(0, i);
  const step = () => {
    if (i >= items.length) {
      const ok = results.filter(Boolean).length;
      if (opts.noSummary) { opts.onDone?.(ok, items.length); return; }
      box.innerHTML = `<div class="result ${ok === items.length ? "ok" : ""}" style="text-align:center"><div class="score">${ok} / ${items.length}</div><p>${ok === items.length ? "완벽해요! 👏" : "틀린 문장은 복습함에 자동으로 들어갔어요."}</p></div>`;
      opts.onDone?.(ok, items.length);
      return;
    }
    const it = freshKo(items[i]);
    const ctx = opts.context ? items.slice(0, i).map((p) => `<div><b>${esc(p.sp || "")}</b>${tappable(p.en, "", p.ko)}</div>`).join("") : "";
    box.innerHTML = `
      ${opts.compact ? "" : `<div class="row spread small muted"><span>${i + 1} / ${items.length}</span>${it.sp ? `<span class="tag">${esc(it.sp)} 차례</span>` : ""}</div><div class="quiz-prog"><i style="width:${(i / items.length) * 100}%"></i></div>`}
      ${ctx ? `<div class="ctx en">${ctx}</div>` : ""}
      <div class="q-ko"><span id="qKo"${it._ref ? ` data-wko="${esc(it._ref.id)}"` : ""}>${esc(it.ko)}</span>${it._ref ? ` <button type="button" class="act" id="qKoFix">뜻이 이상해요</button>` : ""}</div>
      ${it.hint ? `<details class="small muted" style="margin-bottom:8px"><summary>힌트</summary>${esc(it.hint)}</details>` : ""}
      <textarea rows="2" id="qIn" placeholder="영어로 써 보세요 (또는 🎙로 말하기)" autocapitalize="sentences"></textarea>
      <div class="row" style="margin-top:8px"><button class="btn" id="qMic">🎙 말하기</button><button class="btn ghost" id="qSkip">모르겠어요</button><button class="btn primary" id="qGo" style="flex:1">확인</button></div>
      <div id="qRes"></div>`;
    const inp = $("#qIn", box);
    if (opts.draft && opts.draftI === i) { inp.value = opts.draft; opts.draft = ""; }
    if (opts.onDraft) inp.oninput = () => opts.onDraft(inp.value, i);
    if (!opts.compact) inp.focus({ preventScroll: true });
    $("#qMic", box).onclick = async () => {
      const b = $("#qMic", box); b.innerHTML = '<span class="spinner"></span> 듣는 중';
      try { const alts = await listen(); if (alts[0]) inp.value = alts[0]; } catch (e) { toast(e.message); }
      b.textContent = "🎙 말하기";
    };
    if ($("#qKoFix", box)) $("#qKoFix", box).onclick = async () => {
      const b = $("#qKoFix", box); b.disabled = true; b.textContent = "다시 만드는 중…";
      try {
        const r = await ai("ko_fix", { items: [{ en: it.en, ko: "" }] }, { fresh: true });
        const ko = String(r.items?.[0]?.ko || "").trim();
        if (!/[가-힣]/.test(ko) || looksBroken(ko)) throw new Error("뜻을 만들지 못했어요. 잠시 뒤 다시 눌러 주세요.");
        const row = S.wrong.find((x) => x.id === it._ref.id) || it._ref;
        setKo(row, ko); it.ko = ko; save();
        if (b.isConnected) { $("#qKo", box).textContent = ko; b.textContent = "✓ 고쳤어요"; }
      } catch (e) { toast(e.message); if (b.isConnected) { b.disabled = false; b.textContent = "뜻이 이상해요"; } }
    };
    $("#qSkip", box).onclick = () => judge("", true);
    $("#qGo", box).onclick = () => inp.value.trim() ? judge(inp.value.trim()) : inp.focus();
    inp.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("#qGo", box).click(); } };

    async function judge(mine, skipped = false) {
      const res = $("#qRes", box); freshKo(it);
      ["#qGo", "#qMic", "#qSkip"].forEach((s) => ($(s, box).disabled = true));
      let r = null;
      if (!skipped) {
        const sim = similarity(mine, it.en), swap = sim < 100 && orders(it.en).some((t) => similarity(mine, t) === 100);
        if (sim === 100 || swap) r = { score: 100, ok: true, swap, corrected: mine, natural: it.en, why: swap ? "모범 답안과 순서만 다른 문장이에요. 이것도 맞아요!" : "정답과 같아요!" };
        else {
          res.innerHTML = `<div class="result"><span class="spinner"></span> AI 코치가 확인 중…</div>`;
          try { r = await ai("correct", { ko: it.ko, answer: it.en, mine, target: opts.target || "", context: ctx ? items.slice(0, i).map((p) => `${p.sp || ""}: ${p.en}`).join("\n") : "" }); }
          catch (e) { r = { score: sim, ok: sim === 100, corrected: mine, natural: it.en, why: `AI 확인을 못 해서 정답과 단어 일치율(${sim}%)로만 판단했어요. 맞다고 생각되면 '맞은 걸로'를 눌러요.`, offline: true }; }
        }
      } else r = { score: 0, ok: false, corrected: "", natural: it.en, why: "정답을 소리 내어 3번 따라 말해 보세요." };
      const ok = !!r.ok;
      r.fixed = mine && !r.offline && r.corrected && !looksBroken(r.corrected) && similarity(r.corrected, mine) < 100 ? r.corrected : "";
      res.innerHTML = `<div class="result ${ok ? "ok" : "no"}">
        <div class="row spread"><span class="score">${ok ? "👍" : "✍️"} ${r.score ?? ""}</span><span class="tag ${ok ? "good" : "bad"}">${ok ? "통과" : "복습함에 저장"}</span></div>
        ${answerPairs(it, mine, r)}
        ${r.why && !looksBroken(r.why) ? `<p class="small" style="margin:8px 0 0">${esc(r.why)}</p>` : ""}
        ${(r.points || []).filter((p) => !looksBroken(p)).length ? `<ul>${r.points.filter((p) => !looksBroken(p)).map((p) => `<li>${esc(p)}</li>`).join("")}</ul>` : ""}
        <div class="acts">${sayBtns(r.natural || it.en)}${starBtn({ en: r.natural || it.en, ko: it.ko, src: opts.src || "" })}</div>
      </div>
      <div class="row" style="margin-top:10px">${!ok && r.offline ? `<button class="btn" id="qOk">맞은 걸로</button>` : ""}<button class="btn primary big" id="qNext">${i + 1 < items.length ? "다음 →" : opts.noSummary ? "다음 단계 →" : "결과 보기"}</button></div>`;
      inp.hidden = $("#qGo", box).parentElement.hidden = true;   // 쓴 문장은 결과 안에 표시와 함께 나오므로 입력칸은 접음
      let final = ok;
      const record = () => {
        if (opts.kind === "review") reviewResult(it._ref, final);
        else if (!final) addWrong({ ...it, src: opts.src || it.src }, mine, r);
        if (mine && final) markUsed(mine);
        if (r && Array.isArray(r.types) && r.types.length && (!final || (r.score ?? 100) < 90)) recordErrors(r.types, { mine, fix: r.fixed || (similarity(r.natural || it.en, mine) < 100 ? r.natural || it.en : ""), ko: it.ko, why: r.why });
        results.push(final);
        if (opts.kind) log(opts.kind === "review_saved" ? "review" : opts.kind);
        if (opts.kind === "review_saved" && final) log("review_ok");   // 저장 문장 퀴즈도 정답률에 넣음
        opts.onEach?.(it, final, i);
      };
      if ($("#qOk", box)) $("#qOk", box).onclick = () => { final = true; $("#qOk", box).remove(); toast("맞은 걸로 처리했어요"); };
      $("#qNext", box).onclick = () => { record(); i++; opts.onProgress?.(i, results); step(); };
      $("#qNext", box).focus({ preventScroll: true });
      if (ok) speak(r.natural || it.en);
    }
  };
  step();
}

// ── 독백 낭독 ───────────────────────────────────────────
// 1 낭독(듣기·같이 읽기·혼자 읽기, 노래방 하이라이트) 2 점점 지우기 3 녹음·원어민 비교(기기 저장)
// 4 받아쓰기 대조(Whisper) 5 내 이야기로 독백 만들기(AI) 6 매일 루틴·기록
const MONOS = window.MONOLOGUES || [];
const allMonos = () => [...S.monos.filter((m) => !m.del), ...MONOS];
const monoSaved = (m) => !!(m && (m.custom || S.done["mfav:" + m.id]));
const savedMonos = () => [...S.monos.filter((m) => !m.del), ...MONOS.filter((m) => S.done["mfav:" + m.id])];
function todayMono() {
  const pick = S.done["mpick:" + today()];
  return allMonos().find((m) => m.id === pick) || MONOS[dayNum(today()) % Math.max(1, MONOS.length)];
}
const monoText = (en) => String(en || "").replace(/\s*\/\s*/g, " ").trim();
const chunksOf = (en) => String(en || "").split(/\s*\/\s*/).map((c) => c.trim()).filter(Boolean);
const STOP = new Set("a an the and or but so to of in on at for with from by up out is am are was were be been it its it's i i'm i've i'd i'll me my we we're we've our you you're your he she they them their this that there these those just really very do did does don't didn't can can't will would could should have has had not no yes as if about like then than too also all some any".split(" "));
const MONO_ROUNDS = [["full", "1 전체"], ["key", "2 핵심 단어"], ["first", "3 첫 단어"], ["cue", "4 줄거리만"]];
// ④-4 줄거리만: 문장마다 영어 정답을 숨겨 두고 눌렀을 때만 보여 준다 (바꾸면 다시 가림)
let monoAns = new Set(), monoAnsKey = "";
const cueLineHtml = (m, li) => {
  const ln = m.lines[li], on = monoAns.has(li);
  return `<div class="ko mq"><b>${li + 1}.</b> ${esc(ln.ko)}</div>` + (on
    ? `<div class="mans"><p class="en" data-en="${esc(monoText(ln.en))}" data-ko="${esc(ln.ko)}">${chunksOf(ln.en).map((c) => wrapWords(c)).join('<i class="mslash">/</i>')}</p>
        ${ln.tip ? `<div class="tip">${esc(ln.tip)}</div>` : ""}
        <div class="acts macts">${sayBtns(monoText(ln.en))}${starBtn({ en: monoText(ln.en), ko: ln.ko, src: m.title })}<button type="button" class="act" data-ans="${li}">🙈 다시 가리기</button></div></div>`
    : `<button type="button" class="mans-btn" data-ans="${li}" aria-label="${li + 1}번 영어 정답 보기">👆 눌러서 영어 정답 보기</button>`);
};
let monoStep = "listen", monoRound = "full", monoRate = 1, monoKo = true, monoRun = null, monoLast = null;

// 점점 지우기: 단어를 밑줄 칸으로
function blankWord(w) { return `<span class="mblank" data-w="${esc(w)}" style="width:${Math.min(w.length, 9) * 0.62 + 0.4}em"></span>`; }
// 빈칸을 누르고 있는 동안만 그 단어를 보여 주고, 손을 떼면(또는 화면을 스크롤하면) 다시 가린다
const peekOff = () => document.querySelectorAll(".mblank.peek").forEach((b) => b.classList.remove("peek"));
document.addEventListener("pointerdown", (e) => { const b = e.target.closest?.(".mblank"); if (b) { peekOff(); b.classList.add("peek"); } });
["pointerup", "pointercancel", "dragstart", "scroll"].forEach((ev) => window.addEventListener(ev, peekOff, true));
document.addEventListener("contextmenu", (e) => { if (e.target.closest?.(".mblank")) e.preventDefault(); });   // 길게 누를 때 뜨는 메뉴 막기
function maskChunk(c, round) {
  if (round === "full") return wrapWords(c);
  const words = c.split(/\s+/);
  return words.map((w, i) => {
    const bare = norm(w);
    if (round === "key") return !bare || STOP.has(bare) || bare.length < 4 ? blankWord(w) : esc(w);
    return i === 0 ? esc(w) : blankWord(w);   // first
  }).join(" ");
}

// 문장 단위로 읽어 주면서 끊어 읽기 덩어리를 하이라이트 (boundary 이벤트가 없으면 시간으로 추정)
function speakChunks(en, rate, onChunk) {
  const parts = chunksOf(en), text = parts.join(" ");
  const starts = []; let pos = 0; for (const p of parts) { starts.push(pos); pos += p.length + 1; }
  return new Promise((res) => {
    if (!window.speechSynthesis) { toast("이 브라우저는 음성 재생을 지원하지 않아요"); return res(); }
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = S.settings.accent; u.rate = (S.settings.rate || 0.95) * rate;
    const v = pickVoice(u.lang); if (v) u.voice = v;
    let got = false, cur = -1, timers = [];
    const set = (k) => { if (k !== cur) { cur = k; onChunk(k); } };
    u.onboundary = (e) => { got = true; timers.forEach(clearTimeout); let k = 0; while (k + 1 < starts.length && e.charIndex >= starts[k + 1]) k++; set(k); };
    u.onstart = () => {
      set(0);
      // 추정 타이밍(단어당 약 0.4초/속도) — boundary 가 오면 취소됨
      let t = 0;
      parts.forEach((p, k) => { if (k) timers.push(setTimeout(() => { if (!got) set(k); }, t)); t += (p.split(/\s+/).length * 400) / u.rate + 180; });
    };
    u.onend = u.onerror = () => { timers.forEach(clearTimeout); res(); };
    speechSynthesis.speak(u);
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ── 녹음 (기기 안 IndexedDB 에만 저장) ──
const recDB = (() => {
  let p = null;
  const open = () => p || (p = new Promise((res, rej) => {
    if (!window.indexedDB) return rej(new Error("no idb"));
    const r = indexedDB.open("et-rec", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("recs", { keyPath: "id" });
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  }));
  const tx = async (mode, fn) => { const db = await open(); return new Promise((res, rej) => { const t = db.transaction("recs", mode), st = t.objectStore("recs"); const out = fn(st); t.oncomplete = () => res(out && out.result !== undefined ? out.result : out); t.onerror = () => rej(t.error); }); };
  return {
    put: (rec) => tx("readwrite", (st) => st.put(rec)).catch(() => null),
    all: () => tx("readonly", (st) => st.getAll()).then((a) => (a || []).filter((x) => x.code === CODE)).catch(() => []),
    del: (id) => tx("readwrite", (st) => st.delete(id)).catch(() => null),
  };
})();
async function startRecorder() {
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) throw new Error("이 브라우저는 녹음을 지원하지 않아요 (Chrome·Safari 최신 버전 권장)");
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
  catch { throw new Error("마이크 권한을 허용해 주세요"); }
  const rec = new MediaRecorder(stream), parts = [], t0 = Date.now();
  rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
  rec.start(250);
  return {
    stream,
    stop: () => new Promise((res) => {
      rec.onstop = () => { stream.getTracks().forEach((t) => t.stop()); res({ blob: new Blob(parts, { type: rec.mimeType || "audio/webm" }), dur: (Date.now() - t0) / 1000 }); };
      if (rec.state !== "inactive") rec.stop(); else rec.onstop();
    }),
  };
}
// 받아쓰기용: 16kHz 모노 WAV 로 변환
async function toWav16k(blob) {
  const AC = window.AudioContext || window.webkitAudioContext; const ac = new AC();
  const ab = await blob.arrayBuffer();
  const buf = await new Promise((res, rej) => { const p = ac.decodeAudioData(ab, res, rej); if (p && p.then) p.then(res, rej); });
  ac.close?.();
  const len = Math.ceil(buf.duration * 16000), off = new OfflineAudioContext(1, len, 16000), src = off.createBufferSource();
  src.buffer = buf; src.connect(off.destination); src.start();
  const pcm = (await off.startRendering()).getChannelData(0);
  const out = new DataView(new ArrayBuffer(44 + pcm.length * 2)), ws = (o, s) => { for (let i = 0; i < s.length; i++) out.setUint8(o + i, s.charCodeAt(i)); };
  ws(0, "RIFF"); out.setUint32(4, 36 + pcm.length * 2, true); ws(8, "WAVE"); ws(12, "fmt "); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true);
  out.setUint32(24, 16000, true); out.setUint32(28, 32000, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true); ws(36, "data"); out.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) { const v = Math.max(-1, Math.min(1, pcm[i])); out.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true); }
  return new Blob([out], { type: "audio/wav" });
}
async function transcribe(blob, kind = "") {
  const wav = await toWav16k(blob);
  let r, d = {}; UP.calls++;
  try { r = await fetch("/api/stt", { method: "POST", headers: { "content-type": "audio/wav", "x-code": CODE, ...(kind ? { "x-kind": kind } : {}) }, body: wav }); try { d = await r.json(); } catch {} } finally { UP.calls--; }
  if (!r.ok) { const e = new Error(d.error || "받아쓰기 실패"); e.status = r.status; throw e; }
  return d;
}

// ── 따라 말하기 채점: 녹음 → Whisper 받아쓰기 → 단어별 대조. 안 되면 브라우저 음성 인식으로 ──
let sttOffToday = "";   // 한도 초과 등으로 오늘은 브라우저 인식만 쓰는 날
/** 말이 끝나고 조용해지면(1.2초) 자동으로 녹음을 멈춘다. 끝 버튼으로도 멈춤 */
function autoStop(rec, out, maxMs) {
  return new Promise((resolve) => {
    let done = false, ac, timer, iv;
    const finish = (heard) => { if (done) return; done = true; clearTimeout(timer); clearInterval(iv); try { ac && ac.close(); } catch {} resolve(heard); };
    let spoke = false, quietSince = 0, floor = 0, n = 0;
    try {
      const AC = window.AudioContext || window.webkitAudioContext; ac = new AC();
      const an = ac.createAnalyser(); an.fftSize = 1024; ac.createMediaStreamSource(rec.stream).connect(an);
      const buf = new Float32Array(an.fftSize), t0 = Date.now();
      iv = setInterval(() => {
        an.getFloatTimeDomainData(buf); let sum = 0; for (const x of buf) sum += x * x; const rms = Math.sqrt(sum / buf.length);
        if (Date.now() - t0 < 300) { floor = (floor * n + rms) / ++n; return; }   // 처음 0.3초로 주변 소음 크기 측정
        const loud = rms > Math.max(0.015, floor * 3);
        if (loud) { spoke = true; quietSince = 0; } else if (spoke) { quietSince = quietSince || Date.now(); if (Date.now() - quietSince > 1200) finish(true); }
        if (!spoke && Date.now() - t0 > 6000) finish(false);   // 6초 동안 말이 없으면 끝
      }, 100);
    } catch { spoke = true; }   // 소리 크기를 못 재는 기기는 시간·버튼으로만
    timer = setTimeout(() => finish(true), maxMs);
    out.innerHTML = `<span class="recdot"></span> 듣는 중… 말을 마치면 자동으로 끝나요 <button class="act" data-recstop>■ 끝</button>`;
    out.querySelector("[data-recstop]").onclick = () => finish(true);
  });
}
/** 목표 문장 단어마다 맞음/빠짐 표시. 순서만 바꾼 문장(orders)에 더 가까우면 그 문장으로 채점함(swap) */
function wordDiff(target, heard, typed = false) {
  const first = diffWith(target, heard, typed); if (first.hit === 1) return first;
  const best = orders(target).map((t) => diffWith(t, heard, typed)).reduce((a, b) => (b.hit > a.hit ? b : a), first);
  return best !== first && best.hit >= 0.6 ? { ...best, swap: true } : first;
}
/** 빠진 말과 더 들어간 말이 똑같음 = 낱말은 다 맞고 순서만 다름 */
const justMoved = (miss, extra) => { const left = [...extra]; return miss.length > 0 && miss.length === extra.length && miss.every((w) => { const i = left.findIndex((h) => sameTok(w, h)); return i >= 0 && left.splice(i, 1); }); };
function diffWith(target, heard, typed) {
  const words = String(target).split(/\s+/).filter(Boolean);
  const ref = wordToks(words);
  const hyp = toks(heard), R = ref.length, H = hyp.length;
  const m = Array.from({ length: R + 1 }, () => new Array(H + 1).fill(0));
  for (let i = 1; i <= R; i++) for (let j = 1; j <= H; j++) m[i][j] = editOk(ref[i - 1].t, hyp[j - 1]) ? m[i - 1][j - 1] + 1 : Math.max(m[i - 1][j], m[i][j - 1]);
  const ok = new Set(), used = new Set(); for (let i = R, j = H; i && j;) { if (editOk(ref[i - 1].t, hyp[j - 1]) && m[i][j] === m[i - 1][j - 1] + 1) { ok.add(i - 1); used.add(j - 1); i--; j--; } else if (m[i - 1][j] >= m[i][j - 1]) i--; else j--; }
  const wordOk = words.map((_, wi) => ref.filter((r) => r.wi === wi).every((r) => ok.has(ref.indexOf(r))));
  const hit = R ? m[R][H] / Math.max(R, H) : 0; let score = Math.round(hit * 100);
  const miss = ref.filter((_, k) => !ok.has(k)).map((r) => r.t), extra = hyp.filter((_, k) => !used.has(k)), moved = justMoved(miss, extra);
  // 타이핑은 모든 단어가 맞아야, 말하기는 시제·동사 형태가 맞아야 통과 (통과가 아니면 79% 를 넘지 않게)
  const note = moved && (typed || slip(miss, extra)) ? "낱말은 다 맞았는데 순서가 달라요" : typed && (miss.length || extra.length) ? `타이핑은 모든 단어가 맞아야 통과예요${extra.length ? ` · 더 들어가거나 다른 말: ${extra.slice(0, 4).join(", ")}` : ""}` : slip(miss, extra) ? "시제나 동사 형태가 달라서 통과가 아니에요" : "";
  if (note) score = Math.min(score, 79);
  const html = words.map((w, wi) => `<span class="${wordOk[wi] ? "dw-ok" : "dw-miss"}">${wrapWords(w)}</span>`).join(" ");
  return { score, hit, moved, swap: false, note, target, html, missed: words.filter((_, wi) => !wordOk[wi]).map((w) => w.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9'’]+$/g, "")).filter(Boolean) };
}
/** 내가 쓴 문장과 고친 문장에서 다른 말만 표시. old: 내 문장(고칠 말 del.dw-miss, 빠뜨린 자리 .dw-gap) · fix: 고친 문장(바뀐 말 ins.dw-miss)
 *  edits: [[내 말, 고친 말]] 한쪽이 비면 넣기·빼기 · much: 거의 새로 쓴 문장이라 칠하지 않음. 줄임말·대소문자·미국/영국 철자 차이는 표시하지 않음 */
function fixMarks(mine, fixed) {
  const A = String(mine).split(/\s+/).filter(Boolean), B = String(fixed).split(/\s+/).filter(Boolean), a = wordToks(A), b = wordToks(B), n = a.length, m = b.length;
  const L = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0)), hit = [];
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = sameTok(a[i].t, b[j].t) ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  for (let i = 0, j = 0; i < n && j < m;) { if (sameTok(a[i].t, b[j].t)) { hit.push([a[i].wi, b[j].wi]); a[i].ok = b[j].ok = true; i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++; }
  const okA = A.map((_, w) => a.every((t) => t.wi !== w || t.ok)), okB = B.map((_, w) => b.every((t) => t.wi !== w || t.ok));
  for (let go = true; go;) { go = false; for (const [x, y] of hit) if (okA[x] !== okB[y]) { okA[x] = okB[y] = false; go = true; } }   // I → I'd 처럼 한 낱말의 일부만 같으면 낱말째 바뀐 것으로
  const old = [], fix = [], edits = [], bare = (ws) => ws.join(" ").replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9'’]+$/g, "");
  const seg = (x0, x1, y0, y1) => {   // 똑같은 낱말 사이의 다른 부분
    const cut = (W, ok, p, q, out, tag) => { const bad = []; for (let k = p; k < q; k++) if (!ok[k]) bad.push(k); if (!bad.length) { for (let k = p; k < q; k++) out.push(wrapWords(W[k])); return []; }
      for (let k = p; k < bad[0]; k++) out.push(wrapWords(W[k])); const to = bad[bad.length - 1]; out.push(`<${tag} class="dw-miss">${W.slice(bad[0], to + 1).map(wrapWords).join(" ")}</${tag}>`); for (let k = to + 1; k < q; k++) out.push(wrapWords(W[k])); return W.slice(bad[0], to + 1); };
    const x = cut(A, okA, x0, x1, old, "del"), y = cut(B, okB, y0, y1, fix, "ins");
    if (!x.length && y.length) old.push('<span class="dw-gap" role="img" aria-label="빠진 말"></span>');
    if (x.length || y.length) edits.push([bare(x), bare(y)]);
  };
  let x = 0, y = 0; for (const [p, q] of hit) { if (!okA[p] || !okB[q] || p < x || q < y) continue; seg(x, p, y, q); old.push(wrapWords(A[p])); fix.push(wrapWords(B[q])); x = p + 1; y = q + 1; }
  seg(x, A.length, y, B.length);
  const bad = okB.filter((o) => !o).length, much = bad > 4 && bad > B.length * 0.6;
  return { old: much ? wrapWords(String(mine)) : old.join(" "), fix: much ? wrapWords(String(fixed)) : fix.join(" "), edits, much };
}
/** 한 문장 듣고 채점: { score, text, html, via } (소리가 없으면 null) */
async function hearSentence(target, out) {
  const canRec = navigator.mediaDevices?.getUserMedia && window.MediaRecorder;
  if (S.settings.stt !== "browser" && sttOffToday !== today() && canRec) {
    let rec;
    try { rec = await startRecorder(); } catch (e) { out.textContent = e.message; return null; }
    const maxMs = Math.min(20000, 4000 + toks(target).length * 700);
    const heard = await autoStop(rec, out, maxMs);
    const { blob } = await rec.stop();
    if (!heard) { out.textContent = "소리가 안 들렸어요. 다시 눌러 주세요."; return null; }
    out.innerHTML = '<span class="spinner"></span> AI가 받아쓰는 중…';
    try {
      const d = await transcribe(blob, "shadow");
      if (!d.text) { out.textContent = "말소리를 알아듣지 못했어요. 조금 더 크게 다시 해 보세요."; return null; }
      return { ...wordDiff(target, d.text), text: d.text, via: "AI" };
    } catch (e) {
      if (e.status === 429) { sttOffToday = today(); toast("오늘 AI 채점 한도를 다 써서 브라우저 인식으로 바꿀게요. 한 번 더 말해 주세요", 3500); }
      else toast("AI 받아쓰기가 안 돼서 브라우저 인식으로 들을게요. 한 번 더 말해 주세요", 3000);
    }
  }
  out.innerHTML = '<span class="spinner"></span> 말해 보세요…';
  const alts = await listen();
  if (!alts.length) { out.textContent = "소리가 안 들렸어요. 다시 눌러 주세요."; return null; }
  const best = alts.map((a) => ({ a, d: wordDiff(target, a) })).sort((x, y) => y.d.score - x.d.score)[0];
  return { ...best.d, text: best.a, via: "브라우저" };
}
/** 정답 없이 듣기(역할극): 녹음 → Whisper, 안 되면 브라우저 인식. 들린 글자를 돌려줌(없으면 "") */
async function hearFree(out) {
  const canRec = navigator.mediaDevices?.getUserMedia && window.MediaRecorder;
  if (S.settings.stt !== "browser" && sttOffToday !== today() && canRec) {
    let rec;
    try { rec = await startRecorder(); } catch (e) { out.textContent = e.message; return ""; }
    const heard = await autoStop(rec, out, 20000);
    const { blob } = await rec.stop();
    if (!heard) { out.textContent = "소리가 안 들렸어요. 다시 눌러 주세요."; return ""; }
    out.innerHTML = '<span class="spinner"></span> 받아쓰는 중…';
    try { const d = await transcribe(blob, "shadow"); if (d.text) return d.text; out.textContent = "말소리를 알아듣지 못했어요. 다시 해 보세요."; return ""; }
    catch (e) { if (e.status === 429) sttOffToday = today(); toast("AI 받아쓰기가 안 돼서 브라우저 인식으로 들을게요. 한 번 더 말해 주세요", 3000); }
  }
  out.innerHTML = '<span class="spinner"></span> 말해 보세요…';
  const alts = await listen().catch((e) => { out.textContent = e.message; return []; });
  if (!alts.length && !out.textContent) out.textContent = "소리가 안 들렸어요. 다시 눌러 주세요.";
  return alts[0] || "";
}

// ── 🎭 AI 역할극: AI가 B 역할, 내가 A. 말하면 받아 적고 → 내 문장 교정 + B가 대답(음성). 끝나면 고친 문장을 복습에 ──
const RP_MAX_TURNS = 7;
function startRoleplay(sc, custom, o = {}) {
  const scenario = custom || `${sc.title}${sc.setting ? " — " + sc.setting : ""}`;
  const roles = o.roles ? o.roles : custom ? "A = me (the learner, a Korean parent living in Auckland), B = the other person in this situation" : `A = ${sc.roles?.A || "me"}, B = ${sc.roles?.B || "the other person"}`;
  const rp = { scenario, roles, lines: [], turns: 0, done: false, busy: false, targets: o.targets || curRoleTargets(), used: {} };
  openSheet(`<div class="rp-scene" id="rpScene" hidden></div><h2>🎭 AI 역할극</h2><p class="small muted" style="margin:2px 0 8px">${esc(scenario)}<br>AI가 상대(B), 내가 A예요. 🎙를 누르고 말하면 받아 적어 대답해요. 막히면 🆘 모범답안을 보거나, ✍ 로 <b>한국어로 쓰면 영어로</b> 바꿔 줘요.</p>
    ${rp.targets.length ? `<div class="rp-targets" id="rpTargets"></div>` : ""}
    <div id="rpLog" class="rplog"></div>
    <div id="rpOut" class="small muted" style="min-height:22px;margin:6px 0"></div>
    <div class="row" style="gap:6px"><button class="btn primary big" id="rpMic" style="flex:1">🎙 말하기</button><button class="btn" id="rpType" aria-label="글로 쓰기 (한국어도 가능)">✍ 글로</button><button class="btn" id="rpEnd">끝내기</button></div>
    <div id="rpTypeBox" hidden style="margin-top:6px"><div class="row" style="gap:6px"><input class="text" id="rpIn" placeholder="영어로, 또는 한국어로 쓰세요" style="flex:1"><button class="btn primary" id="rpSend">보내기</button></div>
      <div class="small muted" id="rpKoHint" style="margin-top:4px">🇰🇷 영어가 안 나오면 <b>한국어로 쓰세요</b>. 지금 상황에 맞는 영어로 바꿔 주고, 복습 문장에도 자동으로 저장해요.</div></div>`);
  const log = $("#rpLog"), out = $("#rpOut"), scn = o.banner ? null : game((g) => g.rpScene($("#rpScene"), sc, custom));
  if (o.banner) { $("#rpScene").innerHTML = o.banner; $("#rpScene").classList.add("ban"); $("#rpScene").hidden = false; }
  const hist = () => rp.lines.map((l) => `${l.sp}: ${l.en}`).join("\n");
  // 🎯 커리큘럼 목표 표현: 상대 AI 가 자연스럽게 쓸 기회를 만들고, 내가 쓰면 ✓ (내 힘으로 쓴 훈련 표현은 복습 통과로)
  const drawTargets = () => { const el = $("#rpTargets"); if (!el) return;
    el.innerHTML = `<span class="small muted">🎯 이번 역할극에서 써 볼 표현</span>${rp.targets.map((x) => `<span class="rp-tg ${rp.used[x.id] ? "on" : ""}" title="${esc(x.k)}">${rp.used[x.id] ? "✓ " : ""}${esc(x.e)}<small>${esc(x.k)}</small></span>`).join("")}`; };
  drawTargets();
  const checkTargets = (line, assist) => {
    let hit = false;
    for (const x of rp.targets) if (!rp.used[x.id] && curUses(line, x.e)) { rp.used[x.id] = assist ? "assist" : "own"; hit = true; }
    if (hit) { drawTargets(); toast("🎯 목표 표현을 썼어요!"); }
  };
  // 내 문장 점검 결과: 문법이 틀리면 틀린 부분 → 고친 부분을 짚고, 통과여도 더 자연스러운 표현이 있으면 같이 보여 줌
  const fixHtml = (l) => {
    if (l.assist) return "";
    if (l.fixErr) return `<div class="small muted">⚠ 이 문장은 점검하지 못했어요 (${esc(l.fixErr)})</div>`;
    if (!l.fix) return `<div class="small muted"><span class="spinner"></span> 문법 점검 중…</div>`;
    const f = l.fix;
    if (f.ok) return `<div class="small" style="color:var(--good)">✓ 문법은 맞아요${f.score ? ` · 자연스러움 ${f.score}/10` : ""}${f.why ? " — " + esc(f.why) : ""}</div>${f.natural && norm(f.natural) !== norm(l.en) ? `<div class="small muted">더 자연스럽게: <span class="en in">${tappable(f.natural)}</span> ${sayBtns(f.natural)}${rvBtn(f.natural)}</div>` : ""}`;
    return `<div class="keybox fixbox"><div class="small" style="color:var(--bad);font-weight:700">✗ 고칠 곳이 있어요</div>
      ${(f.errors || []).map((e) => `<div class="small"><span class="dw-miss">${esc(e.wrong)}</span> → <b style="color:var(--good)">${esc(e.right)}</b>${e.note ? ` <span class="muted">· ${esc(e.note)}</span>` : ""}</div>`).join("")}
      <div style="margin-top:4px"><b>이렇게 말하면</b> <span class="en in fx-new" data-en="${esc(f.better)}" data-ko="${esc(f.betterKo || "")}">${fixMarks(l.en, f.better).fix}</span> ${sayBtns(f.better)}${rvBtn(f.better, f.betterKo)}</div>
      ${f.natural && norm(f.natural) !== norm(f.better) ? `<div class="small muted">원어민은 보통: <span class="en in">${tappable(f.natural, "", f.betterKo)}</span> ${sayBtns(f.natural)}${rvBtn(f.natural, f.betterKo)}</div>` : ""}
      <div class="small muted">${esc(f.why || "")}</div></div>`;
  };
  const draw = () => {
    log.innerHTML = rp.lines.map((l, i) => l.sp === "B"
      ? `<div class="rpb"><div class="en">${tappable(l.en, "", l.ko)}</div><div class="ko small muted">${esc(l.ko || "")}</div><div class="acts">${sayBtns(l.en)}${rvBtn(l.en, l.ko)}${l.hint && i === rp.lines.length - 1 && !rp.done ? `<span class="small muted">💡 ${esc(l.hint)}…</span>` : ""}</div>${i === rp.lines.length - 1 && !rp.done ? helpHtml(l) : ""}</div>`
      : `<div class="rpa"><div class="en">${tappable(l.en, "", l.assist ? l.ko : "")}</div>${l.assist === "ko" ? `<div class="small muted">🇰🇷 “${esc(l.ko || "")}” → 영어로 바꿔 답했어요</div>` : l.assist ? `<div class="small muted">🆘 모범답안${l.assist === "said" ? "을 따라 말했어요" : "으로 답했어요"}</div>` : ""}${fixHtml(l)}</div>`).join("");
    log.scrollTop = log.scrollHeight;
  };
  // 🆘 막혔을 때: 모범답안 → 듣기 → (글자 가리고) 따라 말하기 → 이 답으로 이어가기
  const helpHtml = (l) => {
    if (rp.kt) return `<div class="rphelp kt"><div class="small muted">🇰🇷 “${esc(rp.kt.srcKo)}”<br>→ 이 상황에서는 이렇게 말해요 <span class="tag good">✓ 복습에 저장됨</span></div>
      <div class="en ${rp.hide ? "blurred" : ""}" id="rpModel">${tappable(rp.kt.en, "", rp.kt.back || rp.kt.srcKo)}</div>
      <div class="ko small muted ${rp.hide ? "blurred" : ""}">${esc(rp.kt.back || "")}</div>
      ${rp.kt.why ? `<div class="small" style="margin-top:2px">💡 ${esc(rp.kt.why)}</div>` : ""}
      <div class="acts">${sayBtns(rp.kt.en)}<button class="act ${rp.hide ? "on" : ""}" data-help="hide">🙈 글자 가리기</button></div>
      ${rp.kt.alt ? `<div class="small muted" style="margin-top:4px">다른 표현: <span class="alt en in">${tappable(rp.kt.alt, "", rp.kt.back || rp.kt.srcKo)}</span> <button class="act" data-say="${esc(rp.kt.alt)}" data-lang="en-US">🔊</button> <button class="act" data-help="usealt">이걸로</button></div>` : ""}
      <div class="row" style="gap:6px;margin-top:6px"><button class="btn primary" data-help="shadow" style="flex:1">🎙 따라 말하기</button><button class="btn" data-help="use">이 답으로 이어가기 ›</button></div>
      <div id="rpHelpOut" class="small" style="margin-top:6px">${rp.helpRes || ""}</div></div>`;
    if (!l.model) return "";
    if (!rp.help) return `<div class="acts" style="margin-top:6px"><button class="act help-open" data-help="open">🆘 말이 안 나와요 · 모범답안 보기</button></div>`;
    return `<div class="rphelp"><div class="small muted">🆘 이렇게 말해 보세요 — 먼저 듣고, 따라 해 보세요</div>
      <div class="en ${rp.hide ? "blurred" : ""}" id="rpModel">${tappable(l.model, "", l.modelKo)}</div>
      <div class="ko small muted ${rp.hide ? "blurred" : ""}">${esc(l.modelKo || "")}</div>
      <div class="acts">${sayBtns(l.model)}${rvBtn(l.model, l.modelKo)}<button class="act ${rp.hide ? "on" : ""}" data-help="hide">🙈 글자 가리기</button></div>
      <div class="row" style="gap:6px;margin-top:6px"><button class="btn primary" data-help="shadow" style="flex:1">🎙 따라 말하기</button><button class="btn" data-help="use">이 답으로 이어가기 ›</button></div>
      <div id="rpHelpOut" class="small" style="margin-top:6px">${rp.helpRes || ""}</div></div>`;
  };
  const step = async (mine, assist, assistKo) => {
    if (rp.busy) return; rp.busy = true;
    $("#rpMic").disabled = true;
    rp.help = false; rp.hide = false; rp.helpRes = ""; rp.kt = null; rp.shadowed = false;
    if (mine) {
      const line = { sp: "A", en: mine, assist: assist || "", ko: assistKo || "" };
      rp.lines.push(line); rp.turns++; draw();
      if (!line.assist) {   // 모범답안·변환 문장은 이미 올바르니 점검 생략. 내가 직접 말한 문장만 엄격하게 점검(상대 대사와 동시에 진행)
        const chk = ai("rp_check", { scenario: rp.scenario, history: hist().split("\n").slice(0, -1).join("\n"), mine }, { fresh: true })
          .then((f) => {
            const errs = (Array.isArray(f.errors) ? f.errors : []).filter((e) => e && e.wrong && e.right && norm(e.wrong) !== norm(e.right));
            // 문법 오류가 하나라도 있으면 통과가 아님(모델이 grammar:true 라고 해도), 자연스러움이 7 이하여도 고칠 문장으로 취급
            const ok = errs.length === 0 && f.grammar !== false && !(Number(f.score) <= 7);
            line.fix = { ok, errors: errs, better: String(f.better || mine), betterKo: f.betterKo || "", natural: f.natural || "", score: Number(f.score) || 0, why: f.why || "", types: Array.isArray(f.types) ? f.types : [] };
            if (!ok) {
              recordErrors(line.fix.types.length ? line.fix.types : ["기타"], { mine, fix: line.fix.better, ko: line.fix.betterKo, why: line.fix.why });
              const added = addManualReview({ en: line.fix.better, ko: line.fix.betterKo || "", natural: line.fix.better, why: line.fix.errors.map((e) => `${e.wrong} → ${e.right}`).join(", ") || line.fix.why, types: line.fix.types }, false);
              const w = S.wrong.find((x) => !x.del && norm(x.en) === norm(line.fix.better));
              if (w) { if (added === true) w.src = "역할극"; w.mine = w.mine || mine; save(); }
              line.saved = true;
            }
            scn?.mood(ok ? "joy" : "puzzled");
            save(); draw();
          })
          .catch((e) => { line.fixErr = e.message || "AI 오류"; draw(); });
        (rp.checks = rp.checks || []).push(chk);
      }
    }
    out.innerHTML = '<span class="spinner"></span> 상대가 생각 중…';
    try {
      if (mine) checkTargets(mine, !!assist);
      const left = rp.targets.filter((x) => !rp.used[x.id]).map((x) => x.e).join(" | ");
      const r = await ai("roleplay", { scenario: rp.scenario, roles: rp.roles, history: hist().split("\n").slice(0, mine ? -1 : undefined).join("\n"), mine: mine || "", targets: left }, { fresh: true });
      rp.lines.push({ sp: "B", en: r.reply, ko: r.ko, hint: r.hint, model: String(r.model || "").trim(), modelKo: r.modelKo || "" });
      rp.done = !!r.done || rp.turns >= RP_MAX_TURNS;
      draw(); out.textContent = "";
      if (r.mood) scn?.mood(r.mood);
      if (rp.done) scn?.bye();
      scn?.talk(r.reply);
      await speak(r.reply, S.settings.accent === "en-US" ? "en-GB" : undefined);
      scn?.talk("");
      if (rp.done) finish();
    } catch (e) { out.textContent = e.message; if (mine) { rp.lines.pop(); rp.turns--; draw(); } }
    finally { rp.busy = false; if ($("#rpMic")) $("#rpMic").disabled = rp.done; }
  };
  const finish = async () => {
    rp.done = true; log_("roleplay");
    const tgUsed = rp.targets.filter((x) => rp.used[x.id]);
    for (const x of tgUsed) { const c = S.cur.items[x.id]; if (!c) continue; c.rp = today();
      if (rp.used[x.id] === "own" && c.st === "train" && (c.due || "") <= today()) curMark(x, true); }
    if (rp.targets.length) save();
    if ((rp.checks || []).length) { out.innerHTML = '<span class="spinner"></span> 마지막 문장까지 점검하는 중…'; await Promise.all(rp.checks); }
    const fixes = rp.lines.filter((l) => l.sp === "A" && l.fix && !l.fix.ok && l.fix.better);
    // 모범답안을 쓴 문장은 내 실력이 아니므로 '자연스러웠어요' 집계에서 빼고, 복습에는 따로 넣을 수 있게 함
    const helped = rp.lines.filter((l) => l.sp === "A" && (l.assist === "model" || l.assist === "said")), koN = rp.lines.filter((l) => l.sp === "A" && l.assist === "ko").length;
    const own = rp.lines.filter((l) => l.sp === "A" && !l.assist && !l.fixErr), ownFix = fixes.filter((l) => !l.assist);
    const unchecked = rp.lines.filter((l) => l.sp === "A" && l.fixErr).length;
    const nSave = ownFix.length + helped.length;
    out.innerHTML = `<div class="card tight"><b>역할극 끝 👏</b> ${own.length ? `내 힘으로 말한 ${own.length}문장 중 ${own.length - ownFix.length}문장이 자연스러웠어요.` : "이번엔 도움을 받아 말하며 연습했어요."}${helped.length && own.length ? ` <span class="small muted">모범답안 참고 ${helped.length}문장</span>` : ""}${unchecked ? `<div class="small muted" style="margin:4px 0">⚠ ${unchecked}문장은 AI 오류로 점검하지 못했어요.</div>` : ""}${rp.targets.length ? `<div class="small" style="margin:4px 0">🎯 목표 표현 ${tgUsed.length}/${rp.targets.length}개 사용${tgUsed.length ? `: ${tgUsed.map((x) => esc(x.e) + (rp.used[x.id] === "assist" ? "(도움)" : "")).join(", ")}` : " — 다음엔 하나씩 써 봐요"}</div>` : ""}${koN ? `<div class="small muted" style="margin:4px 0">🇰🇷 한국어로 말해 영어로 바꾼 ${koN}문장은 복습에 이미 저장했어요.</div>` : ""}${nSave ? `<div class="small" style="margin:4px 0">📥 ${ownFix.length ? `고친 문장 ${ownFix.length}개` : ""}${ownFix.length && helped.length ? " + " : ""}${helped.length ? `모범답안 ${helped.length}개` : ""}를 복습함에 저장했어요. 다음에 한국어를 보고 다시 말해 봐요.</div>` : ""}</div>`;
    $("#rpMic").disabled = true;
  };
  log.onclick = async (e) => {
    const b = e.target.closest("[data-help]"); if (!b || rp.busy || rp.done) return;
    const last0 = rp.lines[rp.lines.length - 1], k = b.dataset.help;
    if (!last0 || last0.sp !== "B" || (!last0.model && !rp.kt)) return;
    // 한국어로 바꾼 영어가 있으면 그것이, 없으면 AI 모범답안이 연습 대상
    const last = rp.kt ? { model: rp.kt.en, modelKo: rp.kt.back || rp.kt.srcKo } : last0;
    if (k === "open") { rp.help = true; draw(); speak(last.model); return; }
    if (k === "hide") { rp.hide = !rp.hide; draw(); return; }
    if (k === "usealt" && rp.kt) { if (rp.kt.rowId) { S.wrong = S.wrong.filter((w) => w.id !== rp.kt.rowId); }   // 고른 표현만 복습에 남김
      rp.kt.en = rp.kt.alt; rp.kt.alt = ""; rp.helpRes = ""; rp.shadowed = false; saveKt(rp.kt); draw(); speak(rp.kt.en); return; }
    if (k === "use") {
      const said = rp.shadowed; rp.shadowed = false;
      if (!rp.kt) {   // 스스로 말하지 못하고 모범답안으로 답한 문장 → 복습함
        const added = addManualReview({ en: last.model, ko: last.modelKo || "", natural: last.model, why: "역할극에서 말하지 못해 모범답안으로 답한 문장", types: [] }, false);
        const w = S.wrong.find((x) => !x.del && norm(x.en) === norm(last.model)); if (w && added === true) { w.src = "역할극 모범답안"; save(); }
      }
      step(last.model, rp.kt ? "ko" : said ? "said" : "model", last.modelKo); return;
    }
    if (k === "shadow") {
      const o = $("#rpHelpOut"); if (!o) return;
      o.innerHTML = '<span class="spinner"></span> 말해 보세요…';
      try {
        const r = await hearSentence(last.model, o); if (!r) return;
        rp.helpRes = `<span class="tag ${r.score >= 80 ? "good" : "bad"}">${r.score}%</span> ${r.score >= 80 ? "잘했어요! 이제 ‘이 답으로 이어가기’를 눌러요." : "한 번 더 듣고 천천히 따라 해 보세요."}${hearHtml(r)}`;
        if (r.score >= 80) { rp.shadowed = true; log_("shadow"); }   // 이 함수 안의 log 는 대화창 요소라 전역 log_ 를 씀
        const o2 = $("#rpHelpOut"); if (o2) o2.innerHTML = rp.helpRes;
      } catch (err) { o.textContent = err.message; }
    }
  };
  $("#rpMic").onclick = async () => { if (rp.busy || rp.done) return; const t = await hearFree(out); if (t) { out.textContent = ""; step(t); } };
  $("#rpType").onclick = () => { $("#rpTypeBox").hidden = !$("#rpTypeBox").hidden; if (!$("#rpTypeBox").hidden) $("#rpIn").focus(); };
  // 🇰🇷 한국어로 쓰면: 지금 상황에 맞는 영어로 바꾸고 → 복습 문장으로 자동 저장 → 듣기·따라 말하기 → 이어가기
  const saveKt = (kt) => {
    const w = addManualReview({ en: kt.en, ko: kt.back || kt.srcKo, natural: kt.en, why: kt.why || "역할극에서 한국어로 말하고 싶었던 문장", types: [] }, false);
    const row = S.wrong.find((x) => !x.del && norm(x.en) === norm(kt.en));
    if (row && w === true) { row.src = "역할극 한국어"; if (kt.back) row.koSaid = kt.srcKo; kt.rowId = row.id; save(); } else kt.rowId = "";
    return w;
  };
  const translateKo = async (ko) => {
    if (rp.busy) return; rp.busy = true;
    const last = rp.lines[rp.lines.length - 1];
    out.innerHTML = '<span class="spinner"></span> 지금 상황에 맞는 영어로 바꾸는 중…';
    try {
      const r = await ai("rp_translate", { scenario: rp.scenario, roles: rp.roles, history: hist(), ko }, { fresh: true });
      rp.kt = { en: String(r.en).trim(), back: r.back || "", alt: r.alt && /[A-Za-z]/.test(r.alt) && !/[가-힣]/.test(r.alt) ? String(r.alt).trim() : "", why: r.why || "", srcKo: ko };
      rp.help = true; rp.hide = false; rp.helpRes = ""; rp.shadowed = false;
      const saved = saveKt(rp.kt);
      draw(); out.textContent = saved === "dup" ? "이미 복습에 있는 문장이에요." : "";
      speak(rp.kt.en);
    } catch (e) { out.textContent = e.message; $("#rpIn").value = ko; }
    finally { rp.busy = false; }
  };
  const sendText = () => {
    const t = $("#rpIn").value.trim(); if (!t || rp.busy || rp.done) return;
    const last = rp.lines[rp.lines.length - 1];
    $("#rpIn").value = "";
    if (isKo(t)) { if (last && last.sp === "B") translateKo(t.slice(0, 300)); else out.textContent = "상대가 말한 뒤에 쓸 수 있어요."; return; }
    step(t);
  };
  $("#rpSend").onclick = sendText;
  $("#rpIn").oninput = () => { $("#rpSend").textContent = isKo($("#rpIn").value) ? "영어로 바꾸기" : "보내기"; };
  $("#rpIn").onkeydown = (e) => { if (e.key === "Enter" && !e.isComposing) $("#rpSend").click(); };
  $("#rpEnd").onclick = () => { if (rp.turns && !rp.done) finish(); else closeSheet(); };
  step("");
}
const log_ = (k) => log(k);

const hearHtml = (r) => { const typed = r.via === "타이핑"; return `<div class="dwords en"${r.target ? ` data-en="${esc(r.target)}"` : ""}>${r.html}</div><div class="small muted">${typed ? "내가 쓴 말" : `들린 말(${r.via})`}: “${esc(r.text)}”${r.missed.length ? ` · ${r.moved ? "자리가 다른 말" : typed ? "빠지거나 다른 말" : "다시 들어 볼 단어"}: <b>${r.missed.slice(0, 4).map(esc).join(", ")}</b>` : ""}</div>${r.swap && !r.moved ? `<div class="small muted">${r.score >= 80 ? `✓ 순서를 바꿔 ${typed ? "쓴" : "말한"} 것도 맞아요` : "순서는 바꿔도 괜찮아요" + (r.missed.length ? ". 빨간 말만 고쳐 보세요" : "")}</div>` : ""}${r.note ? `<div class="small" style="color:var(--bad)">${esc(r.note)}</div>` : ""}`; };

// ── 원문 대조: 단어 정렬(LCS) ──
const ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const TENS = "_ _ twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
function numWords(n) {
  n = +n; if (!(n >= 0 && n < 1000)) return [String(n)];
  if (n < 20) return [ONES[n]];
  if (n < 100) return n % 10 ? [TENS[Math.floor(n / 10)], ONES[n % 10]] : [TENS[n / 10]];
  return [ONES[Math.floor(n / 100)], "hundred", ...(n % 100 ? numWords(n % 100) : [])];
}
// 줄임말은 풀어 쓴 말과 같게 채점 (would've = would have, hadnt = had not). 's·'d 는 뜻이 둘이라 그대로 떼어 두고 editOk 에서 맞춤
const CONTR = [[/\bgonna\b/g, "going to"], [/\bwanna\b/g, "want to"], [/\bgotta\b/g, "got to"], [/\bkinda\b/g, "kind of"], [/\bsorta\b/g, "sort of"], [/\blemme\b/g, "let me"], [/\blet's\b/g, "let us"],
  [/\b(cannot|can't|cant)\b/g, "can not"], [/\b(won't|wont)\b/g, "will not"], [/\bshan't\b/g, "shall not"], [/\b(do|does|did|is|are|was|were|has|have|had|would|could|should|must|need|might)n'?t\b/g, "$1 not"],
  [/\bi'?m\b/g, "i am"], [/\b(you|they)'?re\b/g, "$1 are"], [/'re\b/g, " are"], [/\b(i|you|we|they|would|could|should|might|must)'?ve\b/g, "$1 have"], [/'ve\b/g, " have"], [/'ll\b/g, " will"],
  [/\b(that|what|he|there|here|where)s\b/g, "$1 's"], [/([a-z])'s\b/g, "$1 's"], [/([a-z])'d\b/g, "$1 'd"]];
const ALT = { "'s": ["is", "has", "s"], "'d": ["would", "had", "d"] };
const sameTok = (a, b) => a === b || spell(a) === spell(b) || !!(ALT[a]?.includes(b) || ALT[b]?.includes(a));
// 불규칙 동사·복수형: "원형:다른 꼴". 같은 낱말의 다른 꼴(likes/liked, drive/drove)은 오타가 아니라 문법 오류
const IRR = {}, PAST = new Set(), PP = new Set("broken driven written spoken taken given eaten seen gone done known grown thrown flown shown chosen forgotten fallen risen ridden hidden woken frozen stolen shaken bitten worn torn sworn begun drunk sung swum rung".split(" "));
"be:am is are was were been being|have:has had having|do:does did done|go:goes went gone|get:got gotten|make:made|take:took taken|come:came|see:saw seen|know:knew known|think:thought|give:gave given|find:found|tell:told|become:became|leave:left|feel:felt|bring:brought|begin:began begun|keep:kept|hold:held|write:wrote written|stand:stood|hear:heard|mean:meant|meet:met|run:ran|pay:paid|sit:sat|speak:spoke spoken|lead:led|grow:grew grown|lose:lost|fall:fell fallen|send:sent|build:built|understand:understood|draw:drew drawn|break:broke broken|spend:spent|rise:rose risen|drive:drove driven|buy:bought|wear:wore worn|choose:chose chosen|eat:ate eaten|sleep:slept|teach:taught|catch:caught|fight:fought|sell:sold|win:won|forget:forgot forgotten|fly:flew flown|ride:rode ridden|swim:swam swum|sing:sang sung|drink:drank drunk|throw:threw thrown|blow:blew blown|hide:hid hidden|wake:woke woken|ring:rang rung|freeze:froze frozen|steal:stole stolen|shake:shook shaken|bite:bit bitten|hang:hung|stick:stuck|feed:fed|lend:lent|shoot:shot|say:said|lay:laid|forgive:forgave forgiven|tear:tore torn|swear:swore sworn|man:men|woman:women|child:children|foot:feet|tooth:teeth|person:people".split("|").forEach((g) => { const [base, forms] = g.split(":"); forms.split(" ").forEach((f) => (IRR[f] = base)); if (!/ |^(came|became|ran|men|women|children|feet|teeth|people)$/.test(forms)) PAST.add(forms); });   // PAST: 과거형과 과거분사가 같은 말(left, sold)
const AUX = new Set("am is are was were be been being have has had do does did will would can could shall should may might must 's 'd".split(" "));
const participle = (w) => PP.has(w) || (/..ed$/.test(w) && !/^(need|feed|bleed|speed|succeed|proceed|exceed|shed|embed)$/.test(w));
// 's·'d 는 뒤에 오는 말로 is/has, would/had 를 정함(사이의 never·just 같은 부사는 건너뜀). 둘 다 되는 자리(he's gone, it's sold, I'd put)만 그대로 둠
const MID = /^(never|just|always|already|really|ever|also|only|even|still|finally|recently|probably|actually|honestly|usually|often|all|both|almost|nearly|not|completely|totally)$/, SAMEPP = /^(put|come|run|become|let|set|cut|hit|hurt|shut|cost|read|quit|split|spread|bet|beat)$/;
const apos = (list) => list.map((t, i) => { if (t !== "'s" && t !== "'d") return t; let k = i + 1; while (MID.test(list[k] || "")) k++; const n = list[k] || list[i + 1]; if (!n) return t;
  if (t === "'s") return /^(been|got|gotten|had|come|become|left|slept|won)$/.test(n) ? "has" : participle(n) || SAMEPP.test(n) || PAST.has(n) ? t : "is";
  return /^(been|better|got|had)$/.test(n) || participle(n) || PAST.has(n) ? "had" : SAMEPP.test(n) ? t : "would"; });
// 미국·영국 철자
const VAR = { jewellery: "jewelry", grey: "gray", tyre: "tire", tyres: "tires", mum: "mom", okay: "ok", programme: "program", programmes: "programs", practise: "practice", practised: "practiced", licence: "license", defence: "defense", pyjamas: "pajamas", cosy: "cozy", kerb: "curb", ageing: "aging", judgement: "judgment", aeroplane: "airplane", cheque: "check", learnt: "learned", dreamt: "dreamed", burnt: "burned", spelt: "spelled", centred: "centered" };
const spell = (w) => VAR[w] || w.replace(/^(col|fav|neighb|behavi|flav|hum|harb|lab|hon)our/, "$1or").replace(/^(cent|met|lit|theat|fib)re(s?)$/, "$1er$2")
  .replace(/^(travel|cancel|model|label|level|fuel)l(ed|ing|er|ers)$/, "$1$2").replace(/(\w{3,})is(e|ed|es|ing|er|ation|ations)$/, "$1iz$2").replace(/(analy|paraly)s(e|ed|es|ing)$/, "$1z$2").replace(/'/g, "");
function bases(w) {
  const out = new Set([w, IRR[w] || w]);
  for (const [re, to] of [[/ie[sd]$/, "y"], [/es$/, ""], [/s$/, ""], [/ed$/, ""], [/ed$/, "e"], [/ing$/, ""], [/ing$/, "e"], [/(.)\1(ed|ing)$/, "$1"]]) { const b = w.replace(re, to); if (b !== w && b.length >= 3) out.add(b); }
  return out;
}
/** 빠진 말(miss)·더 들어간 말(extra)에 시제·동사 형태 오류가 있는지 */
const slip = (miss, extra) => miss.some((w) => AUX.has(w) || extra.some((h) => { const b = bases(h); return [...bases(w)].some((x) => b.has(x)); })) || extra.some((h) => AUX.has(h));
const rawToks = (s) => norm(CONTR.reduce((t, [re, to]) => t.replace(re, to), norm(String(s).replace(/[-–—]/g, " ")))).split(" ").filter(Boolean).flatMap((w) => (/^\d+$/.test(w) ? numWords(w) : [w]));
const toks = (s) => apos(rawToks(s));
/** 단어마다 자른 뒤 문장 전체를 보고 's·'d 를 정함. wi = 몇 번째 단어에서 나왔는지 */
function wordToks(words) {
  const out = []; words.forEach((w, wi) => rawToks(w).forEach((t) => out.push({ wi, t })));
  apos(out.map((r) => r.t)).forEach((t, i) => (out[i].t = t));
  return out;
}
function editOk(a, b) {
  return sameTok(a, b);   // 한 글자 차이는 봐주지 않음 (시제·수가 달라짐)
}
function alignMono(m, hypText) {
  const ref = []; m.lines.forEach((ln, li) => { for (const w of monoText(ln.en).split(/\s+/)) { const t = toks(w); t.forEach((x, k) => ref.push({ li, w: k === 0 ? w : "", t: x })); } });
  const hyp = toks(hypText), n = ref.length, M = hyp.length;
  const L = Array.from({ length: n + 1 }, () => new Uint16Array(M + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = M - 1; j >= 0; j--) L[i][j] = editOk(ref[i].t, hyp[j]) ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  let i = 0, j = 0; while (i < n && j < M) { if (editOk(ref[i].t, hyp[j]) && L[i][j] === L[i + 1][j + 1] + 1) { ref[i].ok = true; i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++; }
  let head; for (const r of ref) { if (r.w) head = r; else if (head && !r.ok) head.part = true; }
  return { ref, hypN: hyp.length, matched: ref.filter((r) => r.ok).length };
}

// ── 기록 ──
function monoStreak() {
  let n = 0, d = today(); const any = (x) => (S.history[x]?.mono || 0) > 0;
  if (!any(d)) d = addDays(d, -1);
  while (any(d)) { n++; d = addDays(d, -1); }
  return n;
}
function monoStatsHtml() {
  const L = S.monoLog.filter((x) => x.wpm).slice(0, 20).reverse();
  const n = S.monoLog.length, mins = Math.round(S.monoLog.reduce((a, x) => a + (x.dur || 0), 0) / 60);
  let spark = `<p class="small muted" style="margin:8px 0 0">🎙 녹음하며 읽고 받아쓰기 채점을 하면 말하기 속도(분당 단어 수)와 완독률 그래프가 생겨요.</p>`;
  if (L.length >= 1) {
    const W = 300, H = 70, mx = Math.max(160, ...L.map((x) => x.wpm)), mn = 0;
    const px = (k) => (L.length === 1 ? W / 2 : (k / (L.length - 1)) * (W - 16) + 8), py = (v) => H - 6 - ((v - mn) / (mx - mn)) * (H - 14);
    const line = (f, c) => `<polyline fill="none" stroke="${c}" stroke-width="2" points="${L.map((x, k) => `${px(k).toFixed(1)},${py(f(x)).toFixed(1)}`).join(" ")}"/>` + L.map((x, k) => `<circle cx="${px(k).toFixed(1)}" cy="${py(f(x)).toFixed(1)}" r="2.6" fill="${c}"/>`).join("");
    const avg = (f, arr) => Math.round(arr.reduce((a, x) => a + f(x), 0) / arr.length);
    const first = L.slice(0, Math.min(3, L.length)), last = L.slice(-Math.min(3, L.length));
    spark = `<svg viewBox="0 0 ${W} ${H}" class="mspark" role="img" aria-label="말하기 속도·완독률 추이">
        <line x1="0" x2="${W}" y1="${py(130)}" y2="${py(130)}" class="mgoal"/><text x="${W - 4}" y="${py(130) - 3}" text-anchor="end" class="mgoal-t">원어민 보통 130</text>
        ${line((x) => x.wpm, "var(--accent)")}${line((x) => (x.acc || 0) * 1.6, "var(--warn)")}</svg>
      <div class="row small muted" style="gap:12px"><span><i class="mdot" style="background:var(--accent)"></i>분당 단어 수</span><span><i class="mdot" style="background:var(--warn)"></i>완독률</span>
      <span style="margin-left:auto">처음 ${avg((x) => x.wpm, first)} → 최근 <b style="color:var(--text)">${avg((x) => x.wpm, last)}</b> wpm · 완독 ${avg((x) => x.acc || 0, last)}%</span></div>`;
  }
  return `<div class="stats" style="margin-top:6px"><div class="stat"><b>🔥 ${monoStreak()}</b><span>독백 연속일</span></div><div class="stat"><b>${n}</b><span>낭독 횟수</span></div><div class="stat"><b>${mins}분</b><span>소리 내 읽은 시간</span></div></div>${spark}`;
}
function weakWordsHtml() {
  const top = Object.entries(S.monoWeak).filter(([, x]) => x.n >= 1).sort((a, b) => b[1].n - a[1].n || (b[1].at || "").localeCompare(a[1].at || "")).slice(0, 14);
  if (!top.length) return `<p class="small muted" style="margin:6px 0 0">받아쓰기 채점에서 자주 놓친 단어가 여기에 모여요. 눌러서 발음을 듣고, ▶로 실제 영상 예문을 보세요.</p>`;
  return `<div class="chips wrap" style="margin-top:8px">${top.map(([w, x]) => `<span class="chip wk-chip"><button class="lnk" data-say="${esc(w)}">🔊 ${esc(w)}</button><small>${x.n}회</small>${ygUrl(w) ? `<a class="lnk" href="${esc(ygUrl(w))}" target="_blank" rel="noopener" title="실제 영상 예문">▶</a>` : ""}<button class="lnk x" data-unweak="${esc(w)}" aria-label="목록에서 빼기">✕</button></span>`).join("")}</div>
    <p class="small muted" style="margin:6px 0 0">3번 이상 놓친 단어는 문장 째로 다시 읽어 보세요. 다 익혔으면 ✕로 빼면 돼요.</p>`;
}

// ── 화면 ──
function renderMono(v) {
  const m = todayMono();
  if (!m) { v.innerHTML = `<div class="card">독백 자료를 불러오지 못했어요.</div>`; return; }
  const words = m.lines.reduce((a, ln) => a + monoText(ln.en).split(/\s+/).length, 0);
  const secs = Math.round((words / 130) * 60 / monoRate);
  const doneToday = (todayH().mono || 0) > 0;
  const solo = monoStep === "solo" || monoStep === "erase";
  v.innerHTML = `
    <div class="chips" id="monoChips">
      <button class="chip" id="newMono">＋ 내 이야기로</button>
      ${allMonos().map((x) => `<button class="chip ${x.id === m.id ? "on" : ""}" data-id="${esc(x.id)}">${monoSaved(x) ? "★ " : ""}${S.done["mono:done:" + x.id] ? "✓ " : ""}${x.custom ? "✍ " : ""}${esc(x.title)}</button>`).join("")}
    </div>
    <div class="card scn-head">
      <div class="row spread"><span class="tag">${m.custom ? "내 이야기" : esc(m.topic || "독백")}</span><span class="small muted">${m.lines.length}문장 · ${words}단어 · 약 ${secs}초</span></div>
      <div class="row spread" style="margin-top:8px;gap:8px;align-items:center"><h2 style="margin:0">${esc(m.title)}</h2><button class="btn sm ${monoSaved(m) ? "primary" : ""}" id="saveMono" style="flex:none">${monoSaved(m) ? "★ 보관됨" : "☆ 보관"}</button></div>
      <p class="small muted" style="margin:4px 0 0">생각하지 말고 입으로 흘려 읽기. <b>/</b> 에서 짧게 숨 쉬고, 틀려도 멈추지 말고 끝까지.</p>
      <div class="seg" id="monoStepSeg" style="margin-top:12px">
        <button data-s="listen">① 듣기</button><button data-s="along">② 같이 읽기</button><button data-s="solo">③ 혼자 읽기</button><button data-s="erase">④ 지우기</button>
      </div>
      ${monoStep === "erase" ? `<div class="seg" id="monoRoundSeg">${MONO_ROUNDS.map(([k, l]) => `<button data-r="${k}" class="${monoRound === k ? "on" : ""}">${l}</button>`).join("")}</div>` : ""}
      <div class="row small" style="gap:8px;margin-top:2px"><span class="muted">속도</span><div class="seg" id="monoRateSeg" style="flex:1;margin:4px 0">${[[0.8, "0.8×"], [1, "1.0×"], [1.1, "1.1×"]].map(([r, l]) => `<button data-v="${r}" class="${monoRate === r ? "on" : ""}">${l}</button>`).join("")}</div>
        <label class="small muted" style="white-space:nowrap"><input type="checkbox" id="monoKo" ${monoKo ? "checked" : ""}> 한국어</label></div>
      <p class="small muted" style="margin:4px 0 0">${({ listen: "원어민 음성을 들으며 끊어 읽는 곳(하이라이트)만 눈으로 따라가세요.", along: "음성과 동시에 소리 내서 같이 읽어요(섀도잉). 음성보다 반 박자 늦어도 괜찮아요.", solo: "음성 없이 하이라이트 속도에 맞춰 혼자 읽어요. 🎙 녹음하면 원어민과 비교하고 채점할 수 있어요.", erase: monoRound === "cue" ? "줄거리와 한국어 문장만 보고 영어로 먼저 말해 보세요. 막히면 문장마다 '눌러서 영어 정답 보기'로 확인하고, 다시 눌러 가릴 수 있어요. 녹음하면 원문을 얼마나 살려 말했는지 채점해요." : "글자를 조금씩 지웠어요. 빈칸은 기억해서 채워 말하고, 막히면 빈칸을 누르고 있어 보세요(떼면 다시 가려져요). 1→4 단계로 갈수록 내 말이 돼요." })[monoStep]}</p>
    </div>
    <div class="card mono-text" id="monoText">${monoStep === "erase" && monoRound === "cue"
      ? `<div class="mcue">${esc(m.cue || "")}</div><p class="small muted" style="margin:6px 0 2px">한국어 문장을 보고 영어로 먼저 말해 보세요. 막히면 눌러서 정답을 확인하세요.</p>
        ${m.lines.map((_, li) => `<div class="mline mcueline" data-li="${li}">${cueLineHtml(m, li)}</div>`).join("")}`
      : m.lines.map((ln, li) => `<div class="mline" data-li="${li}"><p class="en"${monoStep === "erase" && monoRound !== "full" ? "" : ` data-en="${esc(monoText(ln.en))}" data-ko="${esc(ln.ko)}"`}>${chunksOf(ln.en).map((c, ci) => `<span class="mch" data-k="${li}-${ci}">${maskChunk(c, monoStep === "erase" ? monoRound : "full")}</span>`).join('<i class="mslash">/</i>')}</p>
        ${monoKo ? `<div class="ko">${esc(ln.ko)}</div>` : ""}${!solo && ln.tip ? `<div class="tip">${esc(ln.tip)}</div>` : ""}
        <div class="acts macts">${sayBtns(monoText(ln.en))}${starBtn({ en: monoText(ln.en), ko: ln.ko, src: m.title })}</div></div>`).join("")}</div>
    <div class="card" id="monoResult" ${monoLast && monoLast.mono === m.id ? "" : "hidden"}></div>
    <div class="sticky-actions">
      ${solo ? `<button class="btn" id="monoGo">${monoStep === "erase" && monoRound === "cue" ? "⏱ 타이머만" : "▶ 녹음 없이"}</button><button class="btn primary" id="monoRec">🎙 녹음하며 시작</button>`
        : `<button class="btn primary" id="monoGo">▶ ${monoStep === "listen" ? "듣기" : "같이 읽기"} 시작</button><button class="btn" id="monoDone">${doneToday ? "✓ 오늘 완료" : "완료 기록"}</button>`}
    </div>
    <div class="card"><div class="row spread"><h3>내 녹음</h3><span class="small muted">이 기기에만 저장</span></div><div id="monoRecs"><span class="spinner"></span></div></div>
    <div class="card"><h3>자주 놓친 단어</h3>${weakWordsHtml()}</div>
    <div class="card"><div class="row spread"><h3>낭독 기록</h3><span class="small muted">매일 1개 · 30~60초</span></div>${monoStatsHtml()}</div>`;

  const seg = (id, attr, fn) => { const el = $(id); if (!el) return; [...el.children].forEach((b) => b.dataset[attr] !== undefined && b.classList.toggle("on", String(b.dataset[attr]) === String(fn.cur()))); el.onclick = (e) => { const b = e.target.closest("button"); if (b) { stopMono(); fn.set(b.dataset[attr]); renderMono(v); } }; };
  seg("#monoStepSeg", "s", { cur: () => monoStep, set: (x) => (monoStep = x) });
  seg("#monoRoundSeg", "r", { cur: () => monoRound, set: (x) => (monoRound = x) });
  seg("#monoRateSeg", "v", { cur: () => monoRate, set: (x) => (monoRate = +x) });
  $("#monoKo").onchange = (e) => { monoKo = e.target.checked; renderMono(v); };
  const ansKey = m.id + "|" + monoStep + "|" + monoRound;
  if (ansKey !== monoAnsKey) { monoAnsKey = ansKey; monoAns = new Set(); }   // 다른 독백·단계로 가면 정답을 다시 모두 가림
  if (monoStep === "erase" && monoRound === "cue") {
    $("#monoText").onclick = (e) => {
      const b = e.target.closest("[data-ans]"); if (!b) return;
      const li = +b.dataset.ans; monoAns.has(li) ? monoAns.delete(li) : monoAns.add(li);
      const line = b.closest(".mcueline"); if (line) line.innerHTML = cueLineHtml(m, li);   // 그 문장만 바꿔 스크롤 위치 유지
    };
  }
  $("#monoChips").onclick = (e) => {
    const b = e.target.closest("button"); if (!b) return;
    stopMono();
    if (b.id === "newMono") return newMonoSheet();
    S.done["mpick:" + today()] = b.dataset.id; save(); monoLast = null; renderMono(v);
  };
  const go = $("#monoGo"); if (go) go.onclick = () => (monoRun ? stopMono() : runMono(m, false));
  const rc = $("#monoRec"); if (rc) rc.onclick = () => (monoRun ? finishRec() : runMono(m, true));
  const dn = $("#monoDone"); if (dn) dn.onclick = () => { markMonoDone(m, null); renderMono(v); };
  v.querySelectorAll("[data-unweak]").forEach((b) => (b.onclick = () => { delete S.monoWeak[b.dataset.unweak]; save(); renderMono(v); }));
  $("#saveMono").onclick = () => {
    if (m.custom) { toast("내 이야기 독백은 이미 보관돼 있어요 (복습 › 독백)"); return; }
    S.done["mfav:" + m.id] = !S.done["mfav:" + m.id]; save();
    toast(S.done["mfav:" + m.id] ? "보관했어요 ★ 복습 › 독백에서 볼 수 있어요" : "보관을 해제했어요"); renderMono(v);
  };
  if (monoLast && monoLast.mono === m.id) showMonoResult(m);
  renderRecs(m);
}

function markMonoDone(m, sess) {
  if (!S.done["mono:" + today() + ":" + m.id]) { S.done["mono:" + today() + ":" + m.id] = true; log("mono"); }
  S.done["mono:done:" + m.id] = true;
  if (sess) { S.monoLog.unshift(sess); S.monoLog = S.monoLog.slice(0, 300); }
  save();
}

function hl(key) {
  document.querySelectorAll("#monoText .mch.now").forEach((x) => x.classList.remove("now"));
  if (!key) return;
  const el = document.querySelector(`#monoText .mch[data-k="${key}"]`);
  if (el) { el.classList.add("now"); el.classList.add("past"); const line = el.closest(".mline"); if (line && !isVisible(line)) line.scrollIntoView({ block: "center", behavior: "smooth" }); }
}
const isVisible = (el) => { const r = el.getBoundingClientRect(); return r.top > 60 && r.bottom < innerHeight - 140; };

function stopMono() {
  if (!monoRun) return;
  monoRun.stop = true; window.speechSynthesis?.cancel();
  if (monoRun.rec && !monoRun.finishing) { monoRun.rec.stop(); }   // 녹음은 버림
  monoRun = null; hl(null);
  const go = $("#monoGo"); if (go) go.textContent = go.textContent.replace("■ 멈춤", "▶ 다시");
}

async function runMono(m, withRec) {
  const run = (monoRun = { stop: false, rec: null });
  document.querySelectorAll("#monoText .mch").forEach((x) => x.classList.remove("past"));
  const go = $("#monoGo"), rc = $("#monoRec");
  if (withRec) {
    try { run.rec = await startRecorder(); } catch (e) { toast(e.message, 3500); monoRun = null; return; }
    if (rc) rc.textContent = "■ 다 읽었어요"; if (go) go.disabled = true;
    toast("녹음 중 — 끝까지 읽고 '다 읽었어요'를 누르세요");
  } else if (go) go.textContent = "■ 멈춤";
  const cueOnly = monoStep === "erase" && monoRound === "cue";
  if (monoStep === "listen" || monoStep === "along") {
    for (let li = 0; li < m.lines.length && !run.stop; li++) {
      await speakChunks(m.lines[li].en, monoRate, (ci) => !run.stop && hl(li + "-" + ci));
      if (!run.stop) await sleep(monoStep === "along" ? 650 : 400);
    }
    if (!run.stop) { hl(null); monoRun = null; if (go) go.textContent = "▶ 다시"; if (monoStep === "along") { markMonoDone(m, { id: uid(), at: new Date().toISOString(), d: today(), m: m.id, t: m.title, mode: "along", dur: 0 }); toast("같이 읽기 완료! 이제 ③ 혼자 읽기로 넘어가 보세요"); } }
    return;
  }
  if (cueOnly) { if (!withRec) { toast("줄거리를 보며 말해 보세요. 다 했으면 ■ 멈춤"); } return; }
  // 혼자 읽기·지우기: 음성 없이 하이라이트로 속도 안내 (원어민 보통 130 wpm 기준)
  const wps = (130 / 60) * monoRate;
  for (let li = 0; li < m.lines.length && !run.stop; li++) {
    const cs = chunksOf(m.lines[li].en);
    for (let ci = 0; ci < cs.length && !run.stop; ci++) { hl(li + "-" + ci); await sleep((cs[ci].split(/\s+/).length / wps) * 1000 + 220); }
    await sleep(450);
  }
  if (run.stop) return;
  hl(null);
  if (!withRec) { monoRun = null; if (go) go.textContent = "▶ 다시"; markMonoDone(m, { id: uid(), at: new Date().toISOString(), d: today(), m: m.id, t: m.title, mode: monoStep + (monoStep === "erase" ? ":" + monoRound : ""), dur: 0 }); toast("끝까지 읽었어요 👏 다음엔 🎙 녹음하며 해 보세요"); }
  else toast("다 읽었으면 '■ 다 읽었어요'를 누르세요");
}

async function finishRec() {
  const run = monoRun; if (!run || !run.rec) return stopMono();
  run.finishing = true; run.stop = true; monoRun = null; hl(null);
  const m = todayMono(), { blob, dur } = await run.rec.stop();
  const rc = $("#monoRec"), go = $("#monoGo"); if (rc) rc.textContent = "🎙 다시 녹음"; if (go) go.disabled = false;
  if (dur < 3) return toast("녹음이 너무 짧아요");
  const id = uid(), mode = monoStep + (monoStep === "erase" ? ":" + monoRound : "");
  const rec = { id, code: CODE, mono: m.id, title: m.title, at: new Date().toISOString(), d: today(), dur: Math.round(dur), mode, blob };
  await recDB.put(rec);
  monoLast = { mono: m.id, recId: id, dur, mode, url: URL.createObjectURL(blob), status: "stt" };
  showMonoResult(m); renderRecs(m);
  try {
    const t = await transcribe(blob);
    const al = alignMono(m, t.text);
    const acc = Math.round((al.matched / Math.max(1, al.ref.length)) * 100), wpm = Math.round(al.hypN / (dur / 60));
    Object.assign(monoLast, { status: "done", text: t.text, al, acc, wpm });
    // 놓친 단어 기록 (짧은 기능어 제외) — 문장 일부까지 같이 기억해 영상 예문 검색에 사용
    const missed = al.ref.filter((r) => !r.ok && r.t.length >= 3 && !STOP.has(r.t));
    const now = new Date().toISOString();
    for (const r of missed.slice(0, 20)) { const x = S.monoWeak[r.t] || (S.monoWeak[r.t] = { n: 0 }); x.n++; x.at = now; x.m = m.id; }
    for (const r of al.ref) if (r.ok && S.monoWeak[r.t]) { S.monoWeak[r.t].hit = (S.monoWeak[r.t].hit || 0) + 1; }
    const keys = Object.keys(S.monoWeak); if (keys.length > 120) keys.sort((a, b) => (S.monoWeak[a].at || "").localeCompare(S.monoWeak[b].at || "")).slice(0, keys.length - 120).forEach((k) => delete S.monoWeak[k]);
    if (mode !== "erase:cue" && al.matched) {
      const lastLi = Math.max(...al.ref.filter((r) => r.ok).map((r) => r.li)); let n = 0;
      for (let li = 0; li <= lastLi && n < 6; li++) {
        const rs = al.ref.filter((r) => r.li === li); if (!rs.length) continue;
        const a2 = rs.filter((r) => r.ok).length / rs.length; if (a2 >= 0.8) continue;
        const miss = rs.filter((r) => !r.ok && r.t.length >= 3 && !STOP.has(r.t)).map((r) => r.t);
        addWrong({ ko: m.lines[li].ko || "", en: monoText(m.lines[li].en), src: "독백 · " + m.title }, "", { why: `독백 낭독 ${Math.round(a2 * 100)}%${miss.length ? ` — 놓친 단어: ${miss.slice(0, 5).join(", ")}` : ""}`, types: [] }); n++;
      }
      if (n) monoLast.saved = n;
    }
    rec.acc = acc; rec.wpm = wpm; await recDB.put(rec);
    markMonoDone(m, { id, at: now, d: today(), m: m.id, t: m.title, mode, dur: Math.round(dur), wpm, acc });
  } catch (e) {
    Object.assign(monoLast, { status: "err", err: e.message });
    markMonoDone(m, { id, at: new Date().toISOString(), d: today(), m: m.id, t: m.title, mode, dur: Math.round(dur) });
  }
  if (TAB === "mono") renderMono($("#view"));
}

function showMonoResult(m) {
  const box = $("#monoResult"); if (!box || !monoLast) return; box.hidden = false;
  const r = monoLast;
  let body = "";
  if (r.status === "stt") body = `<p class="small muted"><span class="spinner"></span> 받아쓰기로 채점하는 중… (10초 안팎)</p>`;
  else if (r.status === "err") body = `<p class="small" style="color:var(--bad)">채점 실패: ${esc(r.err)}</p><p class="small muted">녹음은 저장됐어요. 아래에서 원어민과 번갈아 들어 보세요.</p>`;
  else {
    const byLine = m.lines.map((_, li) => r.al.ref.filter((x) => x.li === li));
    body = `<div class="stats" style="margin:8px 0"><div class="stat"><b>${r.acc}%</b><span>완독률</span></div><div class="stat"><b>${r.wpm}</b><span>분당 단어</span></div><div class="stat"><b>${Math.round(r.dur)}초</b><span>걸린 시간</span></div></div>
      ${r.saved ? `<p class="small" style="margin:0 0 6px">📥 단어를 많이 놓친 ${r.saved}문장을 복습함에 저장했어요.</p>` : ""}
      <p class="small muted" style="margin:0 0 6px">${r.acc >= 90 ? "아주 좋아요! 거의 다 또렷하게 들렸어요 👏" : r.acc >= 70 ? "좋아요. 빨간 단어만 따로 몇 번 소리 내 보세요." : "빨간 단어가 잘 안 들렸어요. ② 같이 읽기로 한 번 더 듣고 다시 해 보세요."} ${r.wpm < 100 ? "속도는 조금 더 붙여도 돼요." : r.wpm > 165 ? "조금 천천히 또박또박 해도 돼요." : ""}</p>
      <div class="mdiff">${byLine.map((ws) => `<p>${ws.filter((x) => x.w).map((x) => `<span class="${x.ok && !x.part ? "ok" : "miss"}">${esc(x.w)}</span>`).join(" ")}</p>`).join("")}</div>
      <details class="small muted"><summary>들린 그대로 보기</summary><p>${esc(r.text || "(들린 말 없음)")}</p></details>`;
  }
  box.innerHTML = `<div class="row spread"><h3>방금 낭독</h3><span class="small muted">${esc(({ solo: "혼자 읽기", "erase:full": "지우기 1", "erase:key": "지우기 2", "erase:first": "지우기 3", "erase:cue": "지우기 4" })[r.mode] || r.mode)}</span></div>
    <div class="grid2" style="margin-top:8px"><button class="btn" id="abMine">▶ 내 녹음</button><button class="btn" id="abNative">🔊 원어민</button></div>
    <button class="btn ghost" id="abAlt" style="width:100%;margin-top:6px">⇄ 문장별로 원어민 → 나 번갈아 듣기</button>
    ${body}`;
  const audio = new Audio(r.url);
  $("#abMine").onclick = () => { window.speechSynthesis?.cancel(); audio.currentTime = 0; audio.play(); };
  $("#abNative").onclick = async () => { audio.pause(); for (const ln of m.lines) { await speak(monoText(ln.en), undefined, (S.settings.rate || 0.95) * monoRate); await sleep(250); } };
  $("#abAlt").onclick = () => abAlternate(m, r, audio);
}
// 문장별 번갈아 듣기: 받아쓰기 단어 시각이 있으면 그 문장 구간만, 없으면 문장 길이 비율로 내 녹음을 자름
async function abAlternate(m, r, audio) {
  const lens = m.lines.map((ln) => monoText(ln.en).split(/\s+/).length), tot = lens.reduce((a, b) => a + b, 0);
  let acc = 0; const cuts = lens.map((n) => { const s = (acc / tot) * r.dur; acc += n; return [s, (acc / tot) * r.dur]; });
  const btn = $("#abAlt"); btn.disabled = true;
  for (let li = 0; li < m.lines.length; li++) {
    document.querySelectorAll("#monoText .mline").forEach((x) => x.classList.toggle("now", +x.dataset.li === li));
    btn.textContent = `⇄ ${li + 1}/${m.lines.length} 원어민`;
    await speak(monoText(m.lines[li].en), undefined, (S.settings.rate || 0.95) * monoRate);
    await sleep(250);
    btn.textContent = `⇄ ${li + 1}/${m.lines.length} 나`;
    const [s, e] = cuts[li]; audio.currentTime = Math.max(0, s - 0.15); await audio.play().catch(() => {});
    await new Promise((res) => { const t = setInterval(() => { if (audio.currentTime >= e + 0.25 || audio.paused || audio.ended) { clearInterval(t); audio.pause(); res(); } }, 60); });
    await sleep(350);
  }
  document.querySelectorAll("#monoText .mline").forEach((x) => x.classList.remove("now"));
  btn.disabled = false; btn.textContent = "⇄ 문장별로 원어민 → 나 번갈아 듣기";
}

async function renderRecs(m) {
  const box = $("#monoRecs"); if (!box) return;
  const all = (await recDB.all()).sort((a, b) => b.at.localeCompare(a.at));
  const mine = all.filter((x) => x.mono === m.id);
  if (!$("#monoRecs")) return;
  if (!all.length) { box.innerHTML = `<p class="small muted" style="margin:6px 0 0">③ 혼자 읽기나 ④ 지우기에서 🎙 녹음하면 여기에 쌓여요. 1주 전 내 목소리와 비교해 들어 보세요.</p>`; return; }
  const wkAgo = mine.find((x) => x.d <= addDays(today(), -6));
  const row = (x) => `<div class="mrec"><button class="btn sm" data-play="${x.id}">▶</button><div style="flex:1;min-width:0"><b>${esc(x.d.slice(5).replace("-", "/"))}</b> <span class="small muted">${esc(x.mode.startsWith("erase") ? "지우기 " + ({ full: 1, key: 2, first: 3, cue: 4 })[x.mode.split(":")[1]] : "혼자 읽기")} · ${x.dur}초${x.wpm ? ` · ${x.wpm}wpm · 완독 ${x.acc}%` : ""}</span></div><button class="lnk x" data-delrec="${x.id}" aria-label="삭제">✕</button></div>`;
  box.innerHTML = (wkAgo && mine[0] && mine[0].id !== wkAgo.id ? `<div class="mcmp"><b>1주 전과 비교</b><div class="grid2" style="margin-top:6px"><button class="btn sm" data-play="${wkAgo.id}">▶ ${esc(wkAgo.d.slice(5).replace("-", "/"))} (예전)</button><button class="btn sm primary" data-play="${mine[0].id}">▶ ${esc(mine[0].d.slice(5).replace("-", "/"))} (최근)</button></div></div>` : "")
    + (mine.length ? mine.slice(0, 6).map(row).join("") : `<p class="small muted">이 독백의 녹음은 아직 없어요.</p>`)
    + (all.length > mine.length ? `<details class="small" style="margin-top:6px"><summary class="muted">다른 독백 녹음 ${all.length - mine.length}개</summary>${all.filter((x) => x.mono !== m.id).slice(0, 20).map((x) => row(x).replace("<b>", `<b>${esc(x.title || "")} · `)).join("")}</details>` : "")
    + `<p class="small muted" style="margin:6px 0 0">녹음 파일은 용량 때문에 이 기기 브라우저에만 저장돼요(다른 기기로는 기록 숫자만 이어져요).</p>`;
  let cur = null;
  box.querySelectorAll("[data-play]").forEach((b) => (b.onclick = () => { const x = all.find((r) => r.id === b.dataset.play); if (!x) return; if (cur) cur.pause(); window.speechSynthesis?.cancel(); cur = new Audio(URL.createObjectURL(x.blob)); cur.play(); }));
  box.querySelectorAll("[data-delrec]").forEach((b) => (b.onclick = async () => { if (confirm("이 녹음을 지울까요?")) { await recDB.del(b.dataset.delrec); renderRecs(m); } }));
}

function newMonoSheet() {
  openSheet(`<h2>내 이야기로 독백 만들기</h2>
    <p class="small muted">오늘 있었던 일이나 말하고 싶은 주제를 한국어로 편하게 적으면, 원어민이 혼자 이야기하듯 6~8문장 구어체 독백으로 바꿔 드려요. 끊어 읽는 곳(/)과 연음 팁도 같이 붙어요.</p>
    <textarea id="mIn" rows="5" placeholder="예: 오늘 아이 학교에서 학부모 상담이 있었는데 선생님이 아이가 수학을 잘한다고 칭찬해서 기분이 좋았다. 끝나고 같이 아이스크림을 먹었다."></textarea>
    <button class="btn primary big" id="mGo" style="margin-top:10px">독백 만들기</button><div id="mOut" style="margin-top:10px"></div>`);
  $("#mGo").onclick = async () => {
    const t = $("#mIn").value.trim(); if (t.length < 6) return toast("조금 더 자세히 적어 주세요");
    $("#mGo").disabled = true; $("#mOut").innerHTML = '<p class="small muted"><span class="spinner"></span> 만드는 중… (10~20초)</p>';
    try {
      const r = await ai("monologue", { text: t });
      const lines = (r.lines || []).filter((l) => l.en && l.ko);
      if (lines.length < 4) throw new Error("문장이 부족해요. 다시 시도해 주세요");
      const mono = { id: "c-" + uid(), custom: true, title: r.title || t.slice(0, 16), topic: "내 이야기", cue: r.cue || "", src: t.slice(0, 300), lines: lines.map((l) => ({ en: l.en, ko: l.ko, tip: l.tip || "" })), at: new Date().toISOString() };
      S.monos.unshift(mono); S.monos = S.monos.slice(0, 60);
      S.done["mpick:" + today()] = mono.id; monoStep = "listen"; monoLast = null; save();
      closeSheet(); go("mono"); toast("만들었어요! ① 듣기부터 시작해 보세요");
    } catch (e) { $("#mOut").innerHTML = `<p class="small" style="color:var(--bad)">${esc(e.message)}</p>`; $("#mGo").disabled = false; }
  };
}

// ── 화면 ────────────────────────────────────────────────
const TITLES = { ...(window.ETSchool ? { school: "원어민 학교" } : {}), home: "홈", speak: "오늘의 스피킹", mono: "독백 낭독", write: "영작 훈련", train: "동사·5형식·시제", vault: "복습·보관함" };
let TAB = "home", SUB = "";   // SUB: 학교 화면에서 보는 학년(#school/e3)
function go(tab) {
  const [t, sub = ""] = String(tab).split("/"); if (!TITLES[t]) tab = "home";
  if (TAB === "school" && t !== "school") school((s) => s.leave());
  TAB = TITLES[t] ? t : "home"; SUB = TAB === "school" ? sub : "";
  if (location.hash.slice(1) !== tab) history.replaceState(null, "", "#" + tab);
  render();
  window.scrollTo(0, 0);
  if (UP.sig) setTimeout(upApply, 50, true);
}
function dueBadge() { const n = dueItems().length + wordItems().length, b = $("#dueBadge"); b.hidden = !n; b.textContent = n; }   // 오늘 복습할 문장 + 단어
function render() {
  if (!S) return;
  $("#topTitle").textContent = TITLES[TAB];
  document.querySelectorAll("#tabbar button").forEach((b) => b.classList.toggle("on", b.dataset.tab === TAB));
  dueBadge();
  if (TAB !== "mono") stopMono();
  if (TAB === "school") return void (school((s) => (s.view($("#view"), SUB), true)) || go("home"));
  ({ home: renderHome, speak: renderSpeak, mono: renderMono, write: renderWrite, train: renderTrain, vault: renderVault })[TAB]($("#view"));
  curAfterRender(TAB, $("#view"));
  if (TAB === "home") { game((g) => g.home($("#view"))); school((s) => s.home($("#view"))); }
}
/** 장면 게임(game.js)은 덤이라, 못 불러오거나 오류가 나도 나머지 화면은 그대로 돌아가게 감싼다 */
function game(fn) { if (!window.ETGame) return null; try { return fn(window.ETGame); } catch (e) { console.error("장면 게임", e); return null; } }
/** 원어민 학교(school.js)도 마찬가지로 감싼다. 없으면 예전 커리큘럼 카드가 그대로 나옴 */
function school(fn) { if (!window.ETSchool) return null; try { return fn(window.ETSchool); } catch (e) { console.error("원어민 학교", e); return null; } }
$("#tabbar").onclick = (e) => { const b = e.target.closest("button"); if (b) go(b.dataset.tab); };
$("#toolsBtn").onclick = () => openTools();
if ($("#checkBtn")) $("#checkBtn").onclick = () => openTools("check");
$("#codeChip").onclick = () => {
  openSheet(`<h2>코드 ${esc(CODE)}</h2><p class="small muted">${esc($("#syncDot").title)}</p>
    <div class="card tight small">학습을 시작한 날: ${esc(S.created)}<br>저장 문장 ${S.saved.length} · 시나리오 ${S.scenarios.length} · 복습 ${S.wrong.filter((w) => !w.mastered).length} · 단어 ${S.words.length}</div>
    <div class="label">발음 기본값</div><div class="seg" id="accSeg">${[["en-US", "미국"], ["en-GB", "영국"], ["en-NZ", "뉴질랜드"], ["en-AU", "호주"]].map(([v, l]) => `<button data-v="${v}" class="${S.settings.accent === v ? "on" : ""}">${l}</button>`).join("")}</div>
    <div class="label">말하기 속도</div><div class="seg" id="rateSeg">${[[0.8, "천천히"], [0.95, "보통"], [1.1, "빠르게"]].map(([v, l]) => `<button data-v="${v}" class="${S.settings.rate == v ? "on" : ""}">${l}</button>`).join("")}</div>
    <p class="small muted">기기에 뉴질랜드 음성이 없으면 비슷한 영어 음성으로 재생돼요.</p>
    <div class="label">따라 말하기 채점</div><div class="seg" id="sttSeg">${[["ai", "AI 받아쓰기(정확)"], ["browser", "브라우저(빠름)"]].map(([v, l]) => `<button data-v="${v}" class="${(S.settings.stt || "ai") === v ? "on" : ""}">${l}</button>`).join("")}</div>
    <p class="small muted">AI 받아쓰기는 녹음을 Whisper로 받아 적어 단어마다 맞음·빠짐을 보여 줘요. 하루 한도를 넘으면 자동으로 브라우저 인식을 써요.</p>
    <div class="label">앱 설치</div>${installHtml()}
    <button class="btn big" id="syncNow" style="margin-top:6px">지금 동기화</button>
    <button class="btn big ghost" id="logout" style="margin-top:8px">다른 코드로 바꾸기</button>`);
  $("#accSeg").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; S.settings.accent = b.dataset.v; save(); [...$("#accSeg").children].forEach((x) => x.classList.toggle("on", x === b)); speak("Kia ora, how's it going?"); };
  if ($("#installApp")) $("#installApp").onclick = async () => { const p = installPrompt; if (!p) return; installPrompt = null; p.prompt(); try { await p.userChoice; } catch {} closeSheet(); };
  $("#sttSeg").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; S.settings.stt = b.dataset.v; save(); [...$("#sttSeg").children].forEach((x) => x.classList.toggle("on", x === b)); };
  $("#rateSeg").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; S.settings.rate = +b.dataset.v; save(); [...$("#rateSeg").children].forEach((x) => x.classList.toggle("on", x === b)); };
  $("#syncNow").onclick = async () => { dirty = true; await push(); toast($("#syncDot").title); };
  $("#logout").onclick = async () => { if (dirty) await push(); lsDel("et:code"); location.hash = ""; location.reload(); };
};

// ── 생활 상황 역할극 팩 · 영어 면접 연습 ──
const LIFE_PACK = ["gp-visit", "pharmacy", "bank-account", "rental-viewing", "property-repair", "garage-wof", "courier-call", "school-enrol", "parent-teacher", "daycare-pickup", "library-visit"];
function renderLifeCard() {
  const box = $("#lifeCard"); if (!box) return;
  const list = LIFE_PACK.map((id) => SCENARIOS.find((s) => s.id === id)).filter(Boolean);
  box.innerHTML = `<div class="row spread"><h3>🎭 생활 상황 역할극</h3><span class="small muted">AI가 상대역</span></div>
    <p class="small muted" style="margin:4px 0 8px">병원·은행·렌트·정비소·택배·학교에서 실제로 오가는 대화를 AI 상대와 말로 연습해요. 대본은 '스피킹'에서 먼저 볼 수 있어요.</p>
    <div class="chips">${list.map((s) => `<button class="chip" data-life="${esc(s.id)}">${esc(s.title.split(" — ")[0])}</button>`).join("")}<button class="chip" id="ivGo">💼 영어 면접 연습</button></div>`;
  box.querySelectorAll("[data-life]").forEach((b) => (b.onclick = () => startRoleplay(SCENARIOS.find((s) => s.id === b.dataset.life))));
  $("#ivGo").onclick = () => interviewSheet();
}
/** 영어 면접 연습: 직무·회사·공고 요점으로 면접관 역할극 (채용 레이더에서 ?interview=…&co=…&desc=… 로 넘어올 수 있음) */
function interviewSheet(pre = {}) {
  openSheet(`<h2>💼 영어 면접 연습</h2><p class="small muted" style="margin:2px 0 8px">공고 정보를 넣으면 AI가 면접관이 되어 질문해요. 경험 질문(Tell me about a time…)·NZ 직장 문화 질문도 섞어요.</p>
    <label class="small">직무<input class="text" id="ivTitle" value="${esc(pre.title || "")}" placeholder="예: Mechanical Engineer"></label>
    <label class="small">회사<input class="text" id="ivCo" value="${esc(pre.co || "")}" placeholder="예: Rocket Lab"></label>
    <label class="small">공고 요점 (선택, 영어·한국어)<textarea class="text" id="ivDesc" rows="4" placeholder="주요 업무·자격 요건을 붙여 넣으세요">${esc(pre.desc || "")}</textarea></label>
    <div class="row" style="gap:6px;margin-top:8px"><button class="btn primary" id="ivStart">면접 시작</button><button class="btn" id="ivCancel">닫기</button></div>`);
  $("#ivCancel").onclick = closeSheet;
  $("#ivStart").onclick = () => {
    const t = $("#ivTitle").value.trim(), co = $("#ivCo").value.trim(), d = $("#ivDesc").value.trim().slice(0, 900);
    if (!t) { toast("직무를 넣어 주세요"); return; }
    closeSheet();
    startRoleplay(null, `Job interview in Auckland for the role "${t}"${co ? ` at ${co}` : ""}. B is the hiring manager: ask one question at a time — background, a behavioural question (STAR), technical fit, working in NZ teams, visa/right to work, and salary expectations — and react naturally to the answers.${d ? ` Key points from the job ad: ${d}` : ""}`);
  };
}
// ── 오늘의 기사 표현: 데일리 브리프 영어 원문 제목 5개 (AI 없음) ──
async function renderNewsExpr() {
  const box = $("#newsExpr"); if (!box) return;
  let d = null;
  try { const r = await fetch("https://dkwo284-max.github.io/News_Summary/data/latest.json", { cache: "no-store" }); d = r.ok ? await r.json() : null; } catch {}
  const items = Object.entries(d?.sections || {}).filter(([k]) => !k.startsWith("kr_")).flatMap(([, s]) => s.items || [])
    .filter((it) => it.original_title && /^[\x00-\x7F‘’“”–—ā-ūĀ-Ū]+$/.test(it.original_title) && it.original_title.split(" ").length >= 5)
    .sort((a, b) => (b.importance || 0) - (a.importance || 0)).slice(0, 5);
  if (!items.length) { box.hidden = true; return; }
  box.hidden = false;
  box.innerHTML = `<div class="row spread"><h3>📰 오늘의 기사 표현 5</h3><span class="small muted">데일리 브리프 원문</span></div>
    <p class="small muted" style="margin:4px 0 8px">NZ 기사 원문 제목이에요. 소리 내 읽고, 써 보고 싶은 건 복습에 넣으세요.</p>
    ${items.map((it, i) => `<div class="nx"><b lang="en">${esc(it.original_title)}</b><span class="small muted">${esc(it.title_ko || "")}</span>
      <div class="row" style="gap:6px"><button class="btn sm" data-nxsay="${i}">🔊 듣기</button>${inReview(it.original_title) ? `<span class="small muted">복습에 있음 ✓</span>` : `<button class="btn sm primary" data-nxadd="${i}">복습에 추가</button>`}</div></div>`).join("")}`;
  box.querySelectorAll("[data-nxsay]").forEach((b) => (b.onclick = () => { try { const u = new SpeechSynthesisUtterance(items[+b.dataset.nxsay].original_title); u.lang = "en-NZ"; speechSynthesis.cancel(); speechSynthesis.speak(u); } catch {} }));
  box.querySelectorAll("[data-nxadd]").forEach((b) => (b.onclick = () => {
    const it = items[+b.dataset.nxadd];
    if (addManualReview({ en: it.original_title, ko: it.title_ko || "" }) === true) { const w = S.wrong.find((x) => x.en === it.original_title); if (w) { w.src = "오늘의 기사"; save(); } toast("복습에 넣었어요"); }
    renderNewsExpr();
  }));
}

// 오늘의 콘텐츠
const allScenarios = () => [...SCENARIOS, ...S.scenarios.filter((s) => !s.del)];
function todayScenario() {
  const pick = S.done["pick:" + today()];
  return allScenarios().find((s) => s.id === pick) || SCENARIOS[dayNum(today()) % SCENARIOS.length];
}
function todayWriting() {
  const pick = S.done["wpick:" + today()];
  const custom = S.scenarios.filter((s) => s.kind === "writing");
  return [...WRITING_SETS, ...custom].find((s) => s.id === pick) || WRITING_SETS[dayNum(today()) % WRITING_SETS.length];
}


// ── 홈 대시보드 조각 ─────────────────────────────────────
const weekMonday = () => { const d = new Date(today() + "T12:00:00Z"); return addDays(today(), -((d.getUTCDay() + 6) % 7)); };
function weeklyGoals() {
  const mon = weekMonday(), end = addDays(mon, 6), cnt = { speak: 0, write: 0 };
  for (const k of Object.keys(S.done)) { const m = k.match(/^(speak|write):(\d{4}-\d\d-\d\d):/); if (m && m[2] >= mon && m[2] <= end) cnt[m[1]]++; }
  return cnt;
}
// ── 학습 달력: 해당 월의 실제 달력(월~일) + 월간 성과 ──
const SENT_KINDS = ["speak", "write", "drill", "review", "shadow", "dictation", "weak", "cur", "scene", "check", "wordq"];
/** 하루 연습 문장 수: 문장 단위 연습 + 독백·역할극은 1회를 6문장으로 */
const daySent = (x = {}) => SENT_KINDS.reduce((a, k) => a + (x[k] || 0), 0) + (x.mono || 0) * 6 + (x.roleplay || 0) * 6;
/** 오늘의 할 일 4가지(스피킹 12·독백 1·영작 10·동사/5형식 10) 중 끝낸 개수 */
const dayGoalN = (x = {}) => [(x.speak || 0) >= 12, (x.mono || 0) >= 1, (x.write || 0) >= 10, (x.drill || 0) >= 10].filter(Boolean).length;
const isActiveDay = (d) => Object.values(S.history[d] || {}).some((v) => v > 0);
const ACT_LABEL = [["speak", "스피킹"], ["cur", "오늘 수업"], ["school", "학교 대화"], ["write", "영작"], ["drill", "동사·5형식"], ["review", "복습"], ["wordq", "단어 복습"], ["shadow", "따라 말하기"], ["dictation", "받아쓰기"], ["weak", "약점 연습"], ["scene", "장면 다시 플레이"], ["check", "문장 체크"], ["mono", "독백"], ["roleplay", "역할극"]];
const WD_KO = ["일", "월", "화", "수", "목", "금", "토"];
const wdOf = (d) => new Date(d + "T12:00:00Z").getUTCDay();
const monthDays = (m) => { const [y, mo] = m.split("-").map(Number), n = new Date(Date.UTC(y, mo, 0)).getUTCDate(); return [...Array(n)].map((_, i) => `${m}-${String(i + 1).padStart(2, "0")}`); };
const shiftMonth = (m, k) => { const [y, mo] = m.split("-").map(Number); return new Date(Date.UTC(y, mo - 1 + k, 1)).toISOString().slice(0, 7); };
const monthLabel = (m) => `${m.slice(0, 4)}년 ${+m.slice(5)}월`;
const mdShort = (d) => `${+d.slice(5, 7)}/${+d.slice(8)}`;
/** 기록을 세기 시작하는 날(앱 시작일과 첫 기록일 중 이른 날): 그 전 날짜는 '안 한 날'로 세지 않는다 */
function calStart() {
  const first = Object.keys(S.history).filter(isActiveDay).sort()[0], made = S.created || today();
  return first && first < made ? first : made;
}
let calMonth = "", calSel = "";
function monthStats(m, withPrev = true) {
  const t = today(), from = calStart(), all = monthDays(m), H = (d) => S.history[d] || {};
  const days = all.filter((d) => d >= from && d <= t);   // 앱을 쓰기 시작한 뒤 지나간 날
  const act = days.filter(isActiveDay), goal = days.filter((d) => dayGoalN(H(d)) >= 3);
  const sent = days.reduce((a, d) => a + daySent(H(d)), 0), sum = (k) => days.reduce((a, d) => a + (H(d)[k] || 0), 0);
  let run = 0, streak = 0; for (const d of days) { if (isActiveDay(d)) { run++; streak = Math.max(streak, run); } else run = 0; }
  const kinds = ACT_LABEL.map(([k, l]) => [l, sum(k) * (k === "mono" || k === "roleplay" ? 6 : 1), sum(k), k]).filter((x) => x[2] > 0);
  const wk = new Map();   // 월요일 기준 주 단위
  for (const d of all) { const mon = addDays(d, -((wdOf(d) + 6) % 7)); const w = wk.get(mon) || { first: d, last: d, sent: 0, act: 0, n: 0 }; w.last = d; if (d >= from && d <= t) { w.n++; w.sent += daySent(H(d)); if (isActiveDay(d)) w.act++; } wk.set(mon, w); }
  const byWd = [0, 0, 0, 0, 0, 0, 0]; for (const d of days) byWd[wdOf(d)] += daySent(H(d));
  const bestWd = sent ? byWd.indexOf(Math.max(...byWd)) : -1;
  const bestDay = days.reduce((a, d) => (daySent(H(d)) > daySent(H(a || d)) ? d : a), "");
  const rv = days.filter((d) => d >= "2026-11-25").reduce((a, d) => a + (H(d).review || 0), 0), rok = days.filter((d) => d >= "2026-11-25").reduce((a, d) => a + (H(d).review_ok || 0), 0);
  const st = { m, all, days, act, goal, sent, streak, kinds, weeks: [...wk.values()], bestWd, bestDay, mast: sum("mastered"), mono: sum("mono"), words: sum("words"),
    rate: days.length ? act.length / days.length : 0, goalRate: days.length ? goal.length / days.length : 0, perDay: act.length ? Math.round(sent / act.length) : 0,
    review: rv ? Math.round((rok / rv) * 100) : null, prev: null };
  if (withPrev) { const ps = monthStats(shiftMonth(m, -1), false); if (ps.act.length) st.prev = ps; }
  return st;
}
function calGrade(r, n, act) {
  if (!n) return ["", "아직 기록이 없어요"];
  if (!act) return ["📝", "아직 시작 전이에요 — 오늘 한 문장부터!"];
  return r >= 0.8 ? ["🔥", "아주 잘하고 있어요"] : r >= 0.5 ? ["👍", "꾸준히 하고 있어요"] : r >= 0.25 ? ["🙂", "시작이 좋아요, 조금만 더"] : ["🌱", "가볍게 시작한 달이에요"];
}
function calDetailHtml(d) {
  const x = S.history[d] || {}, n = daySent(x), g = dayGoalN(x);
  const parts = ACT_LABEL.filter(([k]) => x[k] > 0).map(([k, l]) => `<span class="chip ghost">${l} ${x[k]}${k === "mono" || k === "roleplay" ? "번" : ""}</span>`).join("");
  const extra = [x.review ? `복습 정답 ${x.review_ok || 0}/${x.review}` : "", x.mastered ? `완전히 익힘 ${x.mastered}` : ""].filter(Boolean).join(" · ");
  return `<div class="cal-detail"><b>${mdShort(d)}(${WD_KO[wdOf(d)]})</b> · ${n ? `연습 ${n}문장 · 오늘의 할 일 ${g}/4` : "쉬었어요"}
    ${n ? `<div class="chips cal-chips">${parts}</div>${extra ? `<div class="small muted">${extra}</div>` : ""}` : ""}</div>`;
}
function renderCalendar() {
  const box = $("#calCard"); if (!box) return;
  const t = today(), cur = t.slice(0, 7), min = calStart().slice(0, 7);
  if (!calMonth || calMonth > cur || calMonth < min) calMonth = cur;
  const m = calMonth, ms = monthStats(m), all = ms.all, from = calStart();
  const tier = (n) => (n === 0 ? 0 : n < 5 ? 1 : n < 15 ? 2 : n < 30 ? 3 : 4);
  const cells = [...Array((wdOf(all[0]) + 6) % 7)].map(() => '<i class="cal-b"></i>');
  for (const d of all) {
    const x = S.history[d] || {}, n = daySent(x), fut = d > t, pre = d < from, goal = dayGoalN(x) >= 3;
    const cls = ["cal-d", "l" + tier(n), d === t ? "today" : "", fut ? "fut" : "", pre ? "pre" : "", goal ? "goal" : "", d === calSel ? "sel" : ""].filter(Boolean).join(" ");
    cells.push(`<button type="button" class="${cls}" data-cd="${d}" ${fut ? "disabled" : ""} aria-label="${+d.slice(5, 7)}월 ${+d.slice(8)}일 ${n}문장${goal ? " 목표 달성" : ""}"><b>${+d.slice(8)}</b><span>${n || ""}</span></button>`);
  }
  const pct = (r) => Math.round(r * 100), g = calGrade(ms.rate, ms.days.length, ms.act.length);
  const mx = Math.max(10, ...ms.weeks.map((w) => w.sent));
  const weeks = ms.weeks.map((w, i) => `<div class="${w.n ? "" : "off"}" title="${mdShort(w.first)}~${mdShort(w.last)}"><b class="small">${w.n ? w.sent : "–"}</b><i style="height:${w.n ? (w.sent / mx) * 56 + 3 : 3}px"></i><span>${i + 1}주<small>${w.n ? w.act + "/" + w.n + "일" : ""}</small></span></div>`).join("");
  const kmx = Math.max(1, ...ms.kinds.map((k) => k[1]));
  const kinds = ms.kinds.sort((a, b) => b[1] - a[1]).slice(0, 5).map(([l, w, n, k]) => `<div class="hb"><span>${l}</span><i><u style="width:${(w / kmx) * 100}%"></u></i><b>${n}${k === "mono" || k === "roleplay" ? "번" : ""}</b></div>`).join("");
  const notes = [];
  if (ms.prev) { const a = pct(ms.prev.rate), b = pct(ms.rate), up = b - a; notes.push(`지난달(${+ms.prev.m.slice(5)}월) 공부한 날 ${a}% → ${b}% <b class="${up >= 0 ? "up" : "down"}">${up >= 0 ? "▲" : "▼"} ${Math.abs(up)}%p</b>${m === cur ? " (지금까지 기준)" : ""}`); }
  if (ms.bestDay) notes.push(`가장 많이 한 날 <b>${mdShort(ms.bestDay)}(${WD_KO[wdOf(ms.bestDay)]})</b> ${daySent(S.history[ms.bestDay])}문장`);
  if (ms.bestWd >= 0) notes.push(`가장 열심히 한 요일 <b>${WD_KO[ms.bestWd]}요일</b>`);
  const strip = []; for (let k = Math.min(5, Math.max(0, (+cur.slice(0, 4) - +min.slice(0, 4)) * 12 + (+cur.slice(5) - +min.slice(5)))); k >= 0; k--) {
    const mm = shiftMonth(cur, -k), st = monthStats(mm, false);
    strip.push(`<button type="button" class="cal-mo${mm === m ? " on" : ""}" data-cm="${mm}" aria-label="${monthLabel(mm)} 공부한 날 ${st.act.length}일"><i style="height:${st.days.length ? Math.max(3, st.rate * 30) : 3}px"></i><b>${+mm.slice(5)}월</b><small>${st.days.length ? st.act.length + "일" : "–"}</small></button>`);
  }
  box.innerHTML = `
    <div class="row" style="justify-content:center">
      <div class="cal-nav"><button class="btn sm ghost" data-cn="-1" aria-label="이전 달" ${m <= min ? "disabled" : ""}>◀</button><b>${monthLabel(m)}</b><button class="btn sm ghost" data-cn="1" aria-label="다음 달" ${m >= cur ? "disabled" : ""}>▶</button></div></div>
    <div class="cal-week" aria-hidden="true">${["월", "화", "수", "목", "금", "토", "일"].map((w) => `<span>${w}</span>`).join("")}</div>
    <div class="cal-grid">${cells.join("")}</div>
    <div class="row small muted cal-legend"><span>칸 안 숫자 = 연습 문장 · ✓ = 목표 달성일</span><span>적음 <i class="hm l0"></i><i class="hm l1"></i><i class="hm l2"></i><i class="hm l3"></i><i class="hm l4"></i> 많음</span></div>
    <div id="calDetail">${calSel && calSel.startsWith(m) ? calDetailHtml(calSel) : ""}</div>
    <div class="cal-sum">
      <div class="row spread"><h3>${+m.slice(5)}월 성과</h3><span class="small muted">${ms.days.length ? `기록 ${ms.days.length}일 중` : ""}</span></div>
      ${ms.days.length ? `<div class="cal-grade"><span class="cal-gi">${g[0]}</span><div><b>${g[1]}</b><div class="small muted">공부한 날 <b>${ms.act.length}</b> / ${ms.days.length}일 (${pct(ms.rate)}%)${ms.days.length < all.length ? "" : ""}</div></div></div>
      <div class="dayprog" role="progressbar" aria-valuenow="${pct(ms.rate)}" aria-valuemin="0" aria-valuemax="100" aria-label="공부한 날 비율"><i style="width:${pct(ms.rate)}%"></i></div>
      <div class="stats cal-stats">
        <div class="stat"><b>${ms.goal.length}일</b><span>목표 달성일<small>4가지 중 3개 이상</small></span></div>
        <div class="stat"><b>${ms.sent}</b><span>연습 문장<small>하루 평균 ${ms.perDay}</small></span></div>
        <div class="stat"><b>${ms.streak}일</b><span>최장 연속</span></div>
      </div>
      <div class="wrrow small"><span>🎙 독백 <b>${ms.mono}</b>번</span><span>✅ 완전히 익힘 <b>${ms.mast}</b></span>${ms.review != null ? `<span>🔁 복습 정답률 <b>${ms.review}%</b></span>` : ""}${ms.words ? `<span>📒 단어 저장 <b>${ms.words}</b></span>` : ""}</div>
      <div class="bars7 cal-weeks">${weeks}</div><p class="small muted" style="margin:2px 0 0">주별 연습 문장 (아래: 공부한 날/지난 날, 월~일 기준)</p>
      ${kinds ? `<div class="cal-kinds">${kinds}</div>` : ""}
      ${notes.length ? `<ul class="wrtips small">${notes.map((x) => `<li>${x}</li>`).join("")}</ul>` : ""}
      <p class="small muted" style="margin:6px 0 0">목표 달성일 = 스피킹 12 · 독백 1 · 영작 10 · 동사/5형식 10 중 3가지 이상 끝낸 날. 앱을 쓰기 시작한 날(${esc(mdShort(from))}) 이전은 세지 않아요.</p>`
      : `<p class="small muted" style="margin:6px 0 0">${m > cur ? "아직 오지 않은 달이에요." : "이 달에는 아직 기록이 없어요. 오늘부터 쌓이면 여기에 월간 성과가 나와요."}</p>`}
    </div>
    ${strip.length > 1 ? `<div class="cal-strip" role="group" aria-label="월별 한눈에">${strip.join("")}</div>` : ""}`;
  box.onclick = (e) => {
    const n = e.target.closest("[data-cn]"), d = e.target.closest("[data-cd]"), mo = e.target.closest("[data-cm]");
    if (n && !n.disabled) { calMonth = shiftMonth(calMonth, +n.dataset.cn); calSel = ""; renderCalendar(); }
    else if (mo) { calMonth = mo.dataset.cm; calSel = ""; renderCalendar(); }
    else if (d && !d.disabled) { calSel = calSel === d.dataset.cd ? "" : d.dataset.cd; renderCalendar(); }
  };
}
function reviewStatsHtml() {
  const act = S.wrong.filter((w) => !w.del), mastered = act.filter((w) => w.mastered).length;
  if (!act.length) return `<p class="small muted" style="margin:6px 0 0">아직 복습할 문장이 없어요. 영작·퀴즈에서 틀린 문장이 여기에 쌓이고 간격 복습으로 익혀요.</p>`;
  const labels = ["새 문장", "1일", "3일", "7일", "14일", "30일", "60일+"];
  const bars = labels.map((_, b) => act.filter((w) => !w.mastered && (b === labels.length - 1 ? (w.box || 0) >= b : (w.box || 0) === b)).length);
  const mx = Math.max(1, ...bars, mastered);
  const bar = (n, lab, cls) => `<div class="${cls || ""}"><b class="small">${n}</b><i style="height:${(n / mx) * 56 + 3}px"></i><span>${lab}</span></div>`;
  // 최근 30일 '완전히 익힘' 누적 추이
  const days = [...Array(30)].map((_, k) => addDays(today(), k - 29));
  const after = (d) => Object.entries(S.history).filter(([x]) => x > d).reduce((a, [, h]) => a + (h.mastered || 0), 0);
  const pts = days.map((d, k) => [k * (280 / 29), 56 - (Math.max(0, mastered - after(d)) / Math.max(1, mastered)) * 50]);
  const line = mastered ? `<svg viewBox="0 0 280 60" class="spark" role="img" aria-label="익힌 문장 누적"><polyline fill="none" stroke="var(--accent)" stroke-width="2.5" points="${pts.map((q) => q[0].toFixed(1) + "," + q[1].toFixed(1)).join(" ")}"/></svg>` : "";
  return `<div class="bars7" style="grid-template-columns:repeat(${labels.length + 1},1fr);gap:4px">${bars.map((n, b) => bar(n, labels[b])).join("")}${bar(mastered, "익힘 ✓", "ok")}</div>
    <p class="small muted" style="margin:6px 0 0">간격 복습 단계별 문장 수 (아래 숫자 = 다음 복습까지 기본 간격, 많이 맞힌 문장은 더 길어짐 · 저장 문장은 졸업 없이 60일+ 주기로 계속). 익힌 문장 <b>${mastered}</b>개${mastered ? " · 최근 30일 누적" : ""}</p>${line}`;
}
/** 최근 7일 학습 리포트(그 전 7일과 비교) */
function weeklyReportHtml() {
  const span = (from) => [...Array(7)].map((_, k) => addDays(today(), from + k));
  const cur = span(-6), prev = span(-13);
  const sentOf = daySent;
  const sum = (days, f) => days.reduce((a, d) => a + f(S.history[d] || {}), 0);
  const active = (days) => days.filter((d) => Object.values(S.history[d] || {}).some((v) => v > 0)).length;
  const sc = sum(cur, sentOf), sp = sum(prev, sentOf), ac = active(cur);
  if (!sc && !sp) return `<p class="small muted" style="margin:6px 0 0">이번 주에 연습을 시작하면 7일 단위로 얼마나 했는지, 복습 정답률과 자주 틀린 유형을 정리해 드려요.</p>`;
  const okDays = cur.filter((d) => d >= "2026-11-25");   // 복습 정답 수(review_ok)는 이날부터 기록
  const rv = sum(okDays, (x) => x.review || 0), rok = sum(okDays, (x) => x.review_ok || 0), mast = sum(cur, (x) => x.mastered || 0), mono = sum(cur, (x) => x.mono || 0);
  const from = cur[0], newWrong = S.wrong.filter((w) => !w.del && (w.at || "").slice(0, 10) >= from);
  const manual = newWrong.filter((w) => w.manual).length;
  const cnt = {}; for (const e of S.errors) if ((e.d || "") >= from) cnt[e.t] = (cnt[e.t] || 0) + 1;
  const topErr = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0];
  const best = cur.reduce((a, d) => (sentOf(S.history[d] || {}) > sentOf(S.history[a] || {}) ? d : a), cur[0]);
  const diff = sp ? Math.round(((sc - sp) / sp) * 100) : null;
  const next7 = S.wrong.filter((w) => !w.del && !w.mastered && w.due <= addDays(today(), 7)).length;
  const wd = (d) => ["일", "월", "화", "수", "목", "금", "토"][new Date(d + "T12:00:00Z").getUTCDay()];
  const tips = [];
  if (ac < 4) tips.push(`이번 주는 ${ac}일 공부했어요. 하루 10분이라도 <b>매일</b> 하면 말이 더 빨리 붙어요.`);
  if (rv && rok / rv < 0.6) tips.push(`복습 정답률이 ${Math.round((rok / rv) * 100)}%예요. 틀린 문장은 🔊 듣고 소리 내 3번 따라 한 뒤 다시 써 보세요.`);
  if (topErr) tips.push(`이번 주 가장 많이 틀린 유형은 <b>${esc(topErr[0])}</b>(${topErr[1]}회) — 홈의 '내 약점 TOP 3'에서 연습 5문장을 해 보세요.`);
  if (!mono) tips.push("독백 낭독을 한 번도 안 했어요. 30초짜리 하나만 소리 내 읽어도 구어체 감각이 살아나요.");
  if (next7 > 60) tips.push(`앞으로 7일 안에 복습할 문장이 ${next7}개예요. 하루 ${REVIEW_DAILY_CAP}문장씩 꾸준히 해야 밀리지 않아요.`);
  if (!tips.length) tips.push("좋은 흐름이에요! 이번 주처럼만 이어 가면 돼요. 👍");
  const stat = (b, t) => `<div class="stat"><b>${b}</b><span>${t}</span></div>`;
  return `<div class="stats" style="grid-template-columns:repeat(3,1fr);margin-top:8px">
      ${stat(`${ac}/7`, "공부한 날")}${stat(sc, `연습 문장${diff == null ? "" : `<br><small class="${diff >= 0 ? "up" : "down"}">지난주 대비 ${diff >= 0 ? "+" : ""}${diff}%</small>`}`)}${stat(rv ? Math.round((rok / rv) * 100) + "%" : "–", `복습 정답률${rv ? `<br><small class="muted">${rok}/${rv}문장</small>` : ""}`)}
    </div>
    <div class="wrrow small"><span>✅ 완전히 익힘 <b>${mast}</b></span><span>🎙 독백 <b>${mono}</b>번</span><span>📥 새 복습 문장 <b>${newWrong.length}</b>${manual ? ` (직접 ${manual})` : ""}</span>${sc ? `<span>⭐ 가장 많이 한 날 <b>${wd(best)}요일</b></span>` : ""}</div>
    <ul class="wrtips small">${tips.slice(0, 3).map((t) => `<li>${t}</li>`).join("")}</ul>`;
}
function weaknessHtml() {
  const from = addDays(today(), -30), cnt = {};
  for (const e of S.errors) if ((e.d || "") >= from) cnt[e.t] = (cnt[e.t] || 0) + 1;
  const top = Object.entries(cnt).sort((a, b) => b[1] - a[1]).slice(0, 3);
  if (!top.length) return `<p class="small muted" style="margin:6px 0 0">영작·복습에서 AI 교정을 받으면 자주 틀리는 유형(관사·시제·전치사 등)을 모아서 보여 드려요.</p>`;
  const mx = top[0][1];
  return top.map(([t, n], i) => `<div class="wk"><span class="wk-r">${i + 1}</span><button type="button" class="wk-o" data-note="${esc(t)}" aria-label="${esc(t)} ${n}회, 틀린 문장 보기"><span class="row spread"><b>${esc(t)}</b><span class="small muted">${n}회 ›</span></span><span class="wk-bar"><i style="width:${(n / mx) * 100}%"></i></span></button><button class="btn sm" data-weak="${esc(t)}">연습 5문장</button></div>`).join("")
    + `<p class="small muted" style="margin:6px 0 0">최근 30일에 가장 자주 틀린 유형이에요. 유형을 누르면 <button class="lnk" data-note="">실수 노트</button>에서 그때 쓴 문장과 고친 문장을 볼 수 있어요.</p>`
    + weakTrendHtml(top.map(([t]) => t));
}
// 약점 주간 추이: 최근 8주(월요일 시작) 동안 AI가 확인한 10문장당 교정 건수 — 전체 + TOP 유형
// 분모 = AI가 확인하는 연습(영작·복습·약점·동사·루틴 영작·영어 문장 체크 수 + 역할극 1회 = 6문장, daySent와 같은 기준)
const CHECK_KINDS = ["write", "review", "weak", "drill", "routine_w", "check"];
const checkedSent = (x = {}) => CHECK_KINDS.reduce((a, k) => a + (x[k] || 0), 0) + (x.roleplay || 0) * 6;
const WT_MIN = 5;   // 한 주에 확인한 문장이 이보다 적으면 비율을 내지 않음(몇 문장으로 비율이 크게 흔들리지 않게)
function weakTrendHtml(types) {
  const t0 = today(), mon0 = weekStart(), first = Object.keys(S.history).filter(isActiveDay).sort()[0] || t0;
  // 교정 기록은 최근 300건만 보관 → 가장 오래된 기록이 든 주와 그 이전 주는 셀 수 없음
  const cut = S.errors.length >= 300 ? S.errors[S.errors.length - 1].d || "" : "";
  const weeks = [...Array(8)].map((_, k) => addDays(mon0, (k - 7) * 7)).filter((m) => addDays(m, 6) >= first).map((m) => {
    const end = addDays(m, 6), days = [...Array(7)].map((_, k) => addDays(m, k)).filter((d) => d <= t0);
    const n = days.reduce((a, d) => a + checkedSent(S.history[d]), 0), cnt = {};
    let all = 0;
    for (const e of S.errors) if ((e.d || "") >= m && (e.d || "") <= end) { cnt[e.t] = (cnt[e.t] || 0) + 1; all++; }
    const ok = n >= WT_MIN && !(cut && m <= cut);
    return { m, end: end < t0 ? end : t0, n, cnt, all, ok, why: cut && m <= cut ? "기록 보관 한도(300건) 이전" : n < WT_MIN ? `확인한 문장 ${n}개(5개 미만)` : "" };
  });
  if (weeks.filter((w) => w.ok).length < 2) return "";
  const rate = (w, t) => (w.ok ? ((t ? w.cnt[t] || 0 : w.all) * 10) / w.n : null);
  const f1 = (x) => (Math.round(x * 10) / 10).toFixed(1);
  const md = (d) => `${+d.slice(5, 7)}/${+d.slice(8)}`;
  const typeMax = Math.max(0.1, ...types.flatMap((t) => weeks.map((w) => rate(w, t) || 0)));
  const allMax = Math.max(0.1, ...weeks.map((w) => rate(w, "") || 0));
  const row = (t, label, mx) => {
    const rs = weeks.map((w) => rate(w, t)), got = rs.filter((r) => r != null);
    const last = got[got.length - 1], firstR = got[0], d = last - firstR;
    const cells = weeks.map((w, i) => {
      const r = rs[i], cur = w.m === mon0 ? " wt-cur" : "";
      if (r == null) return `<i class="wt-b wt-na${cur}" title="${md(w.m)}~${md(w.end)} · ${w.why}"></i>`;
      const k = t ? w.cnt[t] || 0 : w.all;
      return `<i class="wt-b${cur}" style="height:${Math.max(6, (r / mx) * 100)}%" title="${md(w.m)}~${md(w.end)} · ${esc(label)} ${k}건 / 확인 ${w.n}문장 → 10문장당 ${f1(r)}"></i>`;
    }).join("");
    const chg = Math.abs(d) < 0.05 ? `<small class="wt-d">변화 없음</small>` : `<small class="wt-d ${d < 0 ? "wt-good" : "wt-bad"}">${d < 0 ? "▼" : "▲"} ${f1(Math.abs(d))}</small>`;
    return `<div class="wt-row${t ? "" : " wt-all"}" role="img" aria-label="${esc(label)} 10문장당 교정 건수 주별: ${weeks.map((w, i) => `${md(w.m)} ${rs[i] == null ? "없음" : f1(rs[i])}`).join(", ")}">
      <span class="wt-n">${esc(label)}</span><span class="wt-bars">${cells}</span><span class="wt-v"><b>${f1(last)}</b>${chg}</span></div>`;
  };
  const firstOk = weeks.find((w) => w.ok);
  return `<div class="wt"><div class="row spread"><b class="small">주간 추이 · 10문장당 교정 건수</b><span class="small muted">낮을수록 좋아요</span></div>
    ${row("", "전체", allMax)}${types.map((t) => row(t, t, typeMax)).join("")}
    <div class="wt-row wt-axis" aria-hidden="true"><span class="wt-n"></span><span class="wt-bars">${weeks.map((w, i) => `<em>${i === 0 ? md(w.m) : w.m === mon0 ? "이번 주" : ""}</em>`).join("")}</span><span class="wt-v"></span></div>
    <p class="small muted" style="margin:4px 0 0">막대 = 그 주(월~일) AI가 확인한 10문장당 교정 건수(한 문장에 유형이 여럿이면 각각 셈). 오른쪽 = 마지막 주 값, ▼▲ = ${md(firstOk.m)} 주 대비.${weeks.some((w) => !w.ok) ? " 점선 칸 = 확인한 문장이 5개 미만이거나 기록이 없는 주." : ""}</p></div>`;
}
function speakStatsHtml() {
  const recs = Object.values(S.speak);
  if (!recs.length) return `<p class="small muted" style="margin:6px 0 0">스피킹에서 🎙 따라 말하기를 하면 문장별 일치율이 기록돼요.</p>`;
  const avg = Math.round(recs.reduce((a, r) => a + r.last, 0) / recs.length), gain = Math.round(recs.reduce((a, r) => a + (r.last - r.first), 0) / recs.length), low = recs.filter((r) => r.last < 70).length;
  return `<div class="stats" style="grid-template-columns:repeat(3,1fr);margin-top:6px"><div class="stat"><b>${avg}%</b><span>평균 일치율</span></div><div class="stat"><b>${gain >= 0 ? "+" : ""}${gain}p</b><span>첫 시도 대비</span></div><div class="stat"><b>${low}</b><span>다시 연습</span></div></div>`;
}

// 이번 주(월요일 시작) 약점 맞춤 연습: 최근 30일 가장 많이 틀린 유형으로 AI가 새 문장 5개를 만들고, 틀리면 복습으로
const weekStart = () => { const d = new Date(today() + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };
function topWeakType() {
  const from = addDays(today(), -30), cnt = {};
  for (const e of S.errors) if ((e.d || "") >= from && e.t !== "기타") cnt[e.t] = (cnt[e.t] || 0) + 1;
  return Object.entries(cnt).sort((a, b) => b[1] - a[1])[0]?.[0] || "";
}
function weeklyWeakHtml() {
  const wk = S.done["wkset:" + weekStart()], type = wk?.type || topWeakType();
  if (!type) return `<p class="small muted" style="margin:6px 0 0">영작·복습에서 교정을 받으면, 매주 월요일 가장 많이 틀린 유형으로 새 연습 5문장을 만들어 드려요.</p>`;
  return `<p class="small" style="margin:6px 0 8px">이번 주 약점: <b>${esc(type)}</b>${wk ? ` · 5문장 중 ${wk.ok || 0}개 맞힘${wk.tries ? ` (${wk.tries}번 풀이)` : ""}` : ""}</p>
    <div id="wkSetQ"></div><button class="btn ${wk ? "" : "primary"}" id="wkSetGo">${wk ? "다시 풀기" : "AI로 이번 주 5문장 만들기"}</button>`;
}
async function runWeeklyWeak(v) {
  const key = "wkset:" + weekStart(), btn = $("#wkSetGo");
  let wk = S.done[key];
  if (!wk) {
    const type = topWeakType(); if (!type) return;
    btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> 만드는 중…';
    const ex = S.wrong.filter((w) => !w.del && (w.types || []).includes(type) && w.mine).slice(0, 4).map((w) => `- ${w.mine} → ${w.en}`).join("\n");
    try {
      const r = await ai("weak_drill", { type, examples: ex });
      wk = S.done[key] = { type, items: r.items.filter((i) => i.ko && i.en).slice(0, 5), ok: 0, tries: 0 }; save();
    } catch (e) { toast(e.message); btn.disabled = false; btn.textContent = "AI로 이번 주 5문장 만들기"; return; }
  }
  btn.remove(); wk.tries = (wk.tries || 0) + 1;
  quiz($("#wkSetQ"), wk.items.map((i) => ({ ko: i.ko, en: i.en, note: i.note })), { kind: "weak", src: `약점 연습 · ${wk.type}`, target: wk.type, onDone: (ok) => { wk.ok = Math.max(wk.ok || 0, +ok || 0); save(); } });
}

// ── 실수 노트: 유형별로 내가 쓴 문장(고칠 말 빨강)과 고친 문장(바뀐 말 초록) ──
/** 문장이 남아 있는 실수(최신순): { at, d 날짜, m 내 문장, f 고친 문장, k 뜻, ts 유형들, w {유형: 이유} }. 문장을 함께 남기기 전의 기록은 복습 줄의 '내 답'으로 채움 */
function mistakeRows() {
  const out = [], by = new Map(), seen = new Set(), ids = new Map(S.errors.map((e) => [e.id, e]));
  for (const e of S.errors) {
    const b = e.r ? ids.get(e.r) : e; if (!b?.m || !b.f) continue;
    let r = by.get(b.id); if (!r) { r = { at: b.at || "", d: b.d || "", m: b.m, f: b.f, k: b.k || "", ts: [], w: {} }; by.set(b.id, r); out.push(r); seen.add(norm(b.m)); }
    if (!r.ts.includes(e.t)) r.ts.push(e.t); if (e.w) r.w[e.t] = e.w;
  }
  for (const w of S.wrong) {
    const ts = (w.types || []).filter((t) => ERR_TYPES.includes(t)), m = String(w.mine || "").trim(); if (w.del || !ts.length || !/[A-Za-z]/.test(m) || isKo(m) || seen.has(norm(m))) continue;
    const f = w.fix || [w.natural, w.en].filter(Boolean).sort((a, b) => similarity(b, m) - similarity(a, m))[0]; if (!f || similarity(f, m) === 100) continue;
    seen.add(norm(m)); out.push({ at: w.at || "", d: (w.at || "").slice(0, 10), m, f, k: w.ko || "", ts, w: w.why && !looksBroken(w.why) ? { [ts[0]]: w.why } : {} });
  }
  return out.sort((a, b) => b.at.localeCompare(a.at));
}
const PREPS = new Set("in on at to for of with by from about into onto over under off out up down through during since until till before after between around near without across along behind beside against towards toward than as".split(" "));
/** 고친 자리 하나 [내 말, 고친 말] 이 그 유형에 맞으면 짧은 이름("in → at", "the 넣기"), 아니면 "" (관사 유형에서는 a·an·the 만 셈) */
function editName(type, [x, y]) {
  const X = norm(x).split(" ").filter(Boolean), Y = norm(y).split(" ").filter(Boolean); if (!X.length && !Y.length || X.length > 3 || Y.length > 3) return "";
  const all = [...X, ...Y], fit = type === "관사" ? all.every((t) => /^(a|an|the)$/.test(t)) : type === "전치사" ? all.every((t) => PREPS.has(t)) : type === "시제" || type === "수 일치" ? X.length && Y.length && slip(X, Y) : X.length && Y.length;
  return !fit ? "" : !X.length ? `${Y.join(" ")} 넣기` : !Y.length ? `${X.join(" ")} 빼기` : `${X.join(" ")} → ${Y.join(" ")}`;
}
const NT = { type: "", pick: "", n: 10 };
function mistakeSheet(type = "") {
  Object.assign(NT, { type, pick: "", n: 10 });
  openSheet(`<h2>실수 노트</h2><div id="ntBody"></div>`); ntDraw();
}
function ntDraw() {
  const box = $("#ntBody"); if (!box) return;
  const from = addDays(today(), -30), cnt = {}; for (const e of S.errors) if ((e.d || "") >= from) cnt[e.t] = (cnt[e.t] || 0) + 1;
  const all = mistakeRows(), types = ERR_TYPES.filter((t) => cnt[t] || all.some((r) => r.ts.includes(t))).sort((a, b) => (cnt[b] || 0) - (cnt[a] || 0)), t = NT.type;
  const mine = all.filter((r) => !t || r.ts.includes(t)).map((r) => { const x = fixMarks(r.m, r.f); return { ...r, x, names: x.much || !t ? [] : [...new Set(x.edits.map((e) => editName(t, e)).filter(Boolean))] }; });
  const freq = {}; for (const r of mine) for (const n of r.names) freq[n] = (freq[n] || 0) + 1;
  const often = Object.entries(freq).filter(([, c]) => c > 1).sort((a, b) => b[1] - a[1]).slice(0, 6); if (NT.pick && !often.some(([n]) => n === NT.pick)) NT.pick = "";
  const rows = NT.pick ? mine.filter((r) => r.names.includes(NT.pick)) : mine, canDrill = t && S.wrong.some((w) => !w.del && !w.mastered && (w.types || []).includes(t));
  const chip = (k, label, n) => `<button type="button" class="chip${t === k ? " on" : ""}" data-nt="${esc(k)}" aria-pressed="${t === k}">${esc(label)}${n ? ` <small>${n}</small>` : ""}</button>`;
  const old = (t ? cnt[t] || 0 : types.reduce((a, k) => a + (cnt[k] || 0), 0)) - mine.filter((r) => r.d >= from).reduce((a, r) => a + (t ? 1 : r.ts.length), 0);
  const why = (r) => (t ? r.w[t] || Object.values(r.w)[0] : Object.values(r.w).filter((w, i, a) => a.indexOf(w) === i).join(" ")) || "";
  box.innerHTML = `<p class="small muted" style="margin:2px 0 8px">내가 쓴 문장에서 <span class="fx-old"><del class="dw-miss">틀린 말</del></span>과 <span class="fx-new"><ins class="dw-miss">고친 말</ins></span>이에요. 숫자는 최근 30일에 틀린 횟수예요.</p>
    ${types.length ? `<div class="chips" id="ntTypes">${chip("", "전체", types.reduce((a, k) => a + (cnt[k] || 0), 0))}${types.map((k) => chip(k, k, cnt[k])).join("")}</div>` : ""}
    ${often.length ? `<div class="nt-of"><span class="small muted">자주 고친 말</span>${often.map(([n, c]) => `<button type="button" class="act${NT.pick === n ? " on" : ""}" data-np="${esc(n)}" aria-pressed="${NT.pick === n}">${esc(n)} <b>${c}</b></button>`).join("")}</div>` : ""}
    ${canDrill ? `<button class="btn" style="width:100%;margin-top:8px" data-nw>${esc(t)} 연습 5문장</button>` : ""}
    <div class="card tight">${rows.length ? rows.slice(0, NT.n).map((r) => `<div class="item"><div class="row spread small muted"><span>${r.d ? mmdd(r.d) : ""}</span><span class="nt-t">${r.ts.map((k) => `<span class="rvtag${k === t ? " bad" : ""}">${esc(k)}</span>`).join("")}</span></div>
        <div class="en fx-old" data-en="${esc(r.f)}" data-ko="${esc(r.k)}">${r.x.old}</div><div class="en fx-new" data-en="${esc(r.f)}" data-ko="${esc(r.k)}">${r.x.fix}</div>
        ${r.k ? `<div class="ko">${esc(r.k)}</div>` : ""}${why(r) ? `<div class="small nt-w">💡 ${esc(why(r))}</div>` : ""}
        <div class="acts"><button class="act" data-say="${esc(r.f)}">🔊 듣기</button>${rvBtn(r.f, r.k)}</div></div>`).join("")
      : `<div class="empty small">${types.length ? "이 유형은 횟수만 남아 있어요.<br>이제부터 틀린 문장은 여기에 같이 모여요." : "아직 틀린 기록이 없어요.<br>영작·복습·문장 체크에서 고친 문장이 여기에 모여요."}</div>`}</div>
    ${rows.length > NT.n ? `<button class="btn" style="width:100%" data-nm>더 보기 (${rows.length - NT.n})</button>` : ""}
    ${rows.length && old > 0 && !NT.pick ? `<p class="small muted">예전 기록 ${old}번은 문장 없이 횟수만 남아 있어요.</p>` : ""}`;
  $("#ntTypes .on", box)?.scrollIntoView({ block: "nearest", inline: "center" });
  box.onclick = (e) => {
    const a = e.target.closest("[data-nt]"), b = e.target.closest("[data-np]"), at = $("#ntTypes", box)?.scrollLeft;
    if (e.target.closest("[data-nw]")) return weakPractice(NT.type);
    if (a) Object.assign(NT, { type: a.dataset.nt, pick: "", n: 10 }); else if (b) { NT.pick = NT.pick === b.dataset.np ? "" : b.dataset.np; NT.n = 10; } else if (e.target.closest("[data-nm]")) NT.n += 20; else return;
    ntDraw(); if ($("#ntTypes", box)) $("#ntTypes", box).scrollLeft = at;
    $(a ? `[data-nt="${NT.type}"]` : b ? `[data-np="${CSS.escape(b.dataset.np)}"]` : "[data-nm]", box)?.focus({ preventScroll: true });
  };
}

function weakPractice(type) {
  const items = S.wrong.filter((w) => !w.del && !w.mastered && (w.types || []).includes(type)).slice(0, 5);
  if (!items.length) return toast("이 유형으로 저장된 틀린 문장이 아직 없어요. 영작을 더 해 보세요");
  openSheet(`<h2>약점 연습 · ${esc(type)}</h2><p class="small muted">이 유형으로 틀렸던 문장 ${items.length}개를 다시 써 봐요.</p><div id="wkQ"></div>`);
  quiz($("#wkQ"), items.map((w) => ({ ko: w.ko, en: w.en, _ref: w })), { kind: "review", onDone: () => { render(); } });
}

// 홈
// 옆 사람이 보지 않게 학습 코드는 앞 두 글자만 (코드 설정 시트에서는 전체)
const maskCode = (c) => String(c || "").slice(0, 2) + "••••";   // 점 개수는 늘 같게(코드 길이가 드러나지 않고 위쪽 제목 자리가 남게)

// =========================================================
// 📘 오늘 수업: 생활 필수 표현 600개(curriculum.js) + 원어민 학교 표현 960개(학년 640, 대학원 160, 직장 160. school.js)를 하루 10개씩 말해 보고, 모르는 것만 훈련 + 간격 복습
//  배우는 순서는 원어민 학교의 지금 학년부터(school.js next). 학교 파일이 없으면 예전처럼 생활 표현만 순서대로
//  상태 S.cur.items[id] = { st: 'pass'(바로 말함) | 'train'(훈련 중) | 'learned'(익힘), box, due, first, n, at }
// =========================================================
const CUR_DAILY = 10, CUR_BACKLOG = 30, CUR_GAPS = [1, 3, 7, 14, 30];
const CUR_LIST = (() => { const out = []; (window.CURRICULUM || []).forEach((u, ui) => u.items.forEach((it, k) => out.push({ id: `${u.id}-${String(k + 1).padStart(2, "0")}`, ui, unit: u, e: it[0], k: it[1], x: it[2], n: it[3] || "" }))); return out; })();
const SCH_LIST = school((s) => s.items) || [], CUR_ALL = [...CUR_LIST, ...SCH_LIST];   // 학교 표현은 x.sch
const curSt = (id) => S.cur.items[id];
const curDueList = () => CUR_ALL.filter((x) => { const c = curSt(x.id); return c && c.st === "train" && (c.due || "") <= today(); });
const curNewToday = () => CUR_ALL.filter((x) => (curSt(x.id) || {}).first === today()).length;
const curQuota = () => CUR_DAILY * (1 + (S.cur.extra[today()] || 0));
const curNext = (n) => school((s) => s.next(n, CUR_LIST)) || CUR_LIST.filter((x) => !curSt(x.id)).slice(0, n);
/* 🧩 오늘의 문법: 기본동사·5형식·시제·가정법 186문장을 단원 주제에 맞춰 나눠, 커리큘럼 안에서 하루 3문장씩 같이 훈련
 *  진도는 커리큘럼과 같은 S.cur.items 에 'g-…' id로 저장(같은 간격 복습). 결과는 훈련 탭 정답률(S.train)에도 반영 */
const UNIT_GRAM = { u01: ["tense:pres", "verb:get"], u02: ["verb:put", "form:1"], u03: ["tense:presprog", "verb:do"], u04: ["verb:make", "form:3"], u05: ["verb:have", "tense:past"],
  u06: ["verb:take", "form:2"], u07: ["tense:fut", "verb:go"], u08: ["verb:give", "form:4"], u09: ["tense:presperf"], u10: ["verb:keep", "form:5"], u11: ["tense:pastprog", "verb:let"],
  u12: ["tense:futprog"], u13: ["tense:presperfprog", "verb:come"], u14: ["tense:pastperf"], u15: ["tense:futperf"], u16: ["tense:subj2"], u17: ["verb:work", "tense:pastperfprog"],
  u18: ["tense:wish"], u19: ["tense:futperfprog"], u20: ["tense:subj3"], u22: ["tense:subjmix"] };
const GRAM_DAILY = 3;
const GRAM_SETS = (() => {
  const V = window.VERBS || [], F = window.FORMS || [], T = window.TENSES || [], units = window.CURRICULUM || [], out = [], seen = new Set();
  const make = (key, ui) => {
    if (seen.has(key)) return; const [kind, id] = key.split(":");
    const set = kind === "verb" ? V.find((x) => x.v === id) : kind === "form" ? F.find((x) => String(x.n) === id) : T.find((x) => x.id === id);
    if (!set) return; seen.add(key);
    const name = kind === "verb" ? `기본동사 ${set.v}` : kind === "form" ? set.name.split(" ")[0] : set.name;
    const rule = kind === "verb" ? set.core : kind === "form" ? set.name.replace(/^\d형식\s*/, "") : set.form;
    out.push({ key, kind, id, ui, name, rule, set });
  };
  units.forEach((u, ui) => (UNIT_GRAM[u.id] || []).forEach((k) => make(k, ui)));
  V.forEach((x) => make("verb:" + x.v, units.length - 1)); F.forEach((x) => make("form:" + x.n, units.length - 1)); T.forEach((x) => make("tense:" + x.id, units.length - 1));
  return out;
})();
const GRAM_LIST = GRAM_SETS.flatMap((g) => g.set.items.map((it, k) => ({ id: `g-${g.kind}-${g.id}-${k + 1}`, g: true, gs: g, gkey: g.key, ui: g.ui,
  unit: { t: "문법 · " + g.name }, e: it.en, k: it.ko, x: it.en, hl: it.hl || "",
  n: g.kind === "verb" ? (it.note || "") : g.kind === "form" ? (it.parts || "") : `${g.set.name}: ${g.set.form}` })));
const gramDueList = () => GRAM_LIST.filter((x) => { const c = curSt(x.id); return c && c.st === "train" && (c.due || "") <= today(); });
const gramNewToday = () => GRAM_LIST.filter((x) => (curSt(x.id) || {}).first === today()).length;
const gramQuota = () => GRAM_DAILY * (1 + (S.cur.extra[today()] || 0));
const gramNext = (n) => { const o = school((s) => s.gramOrder()), at = (x) => { const i = o.indexOf(x.gkey); return i < 0 ? 999 : i; }, xs = GRAM_LIST.filter((x) => !curSt(x.id)); return (o ? xs.map((x, i) => [at(x), i, x]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((p) => p[2]) : xs).slice(0, n); };
const gramSeen = () => GRAM_LIST.filter((x) => curSt(x.id)).length;
/** 오늘 커리큘럼이 다루는 문법 세트(훈련 탭 기본 선택에도 씀) */
function gramToday() { const x = gramNext(1)[0] || GRAM_LIST.filter((y) => (curSt(y.id) || {}).first === today()).pop(); return x ? x.gs : null; }
function curStats() {
  let seen = 0, pass = 0, train = 0, learned = 0;
  for (const x of CUR_LIST) { const c = curSt(x.id); if (!c) continue; seen++; if (c.st === "pass") pass++; else if (c.st === "train") train++; else learned++; }
  return { seen, pass, train, learned, total: CUR_LIST.length };
}
/** 오늘 할 몫이 끝났나: 오늘 새 표현 몫(복습 밀림이 크면 0) + 오늘 복습 */
function curTodayLeft() {
  const dues = curDueList(), due = dues.length, backlog = dues.filter((x) => !(x.sch && !curSt(x.id).w)).length > CUR_BACKLOG;   // 바로 말한 학교 표현의 확인 복습은 밀림으로 치지 않음
  const newLeft = backlog && S.cur.forceNew !== today() ? 0 : Math.max(0, Math.min(curQuota() - curNewToday(), CUR_ALL.length - CUR_ALL.filter((x) => curSt(x.id)).length));
  const gDue = Math.min(gramDueList().length, 10), gNew = backlog && S.cur.forceNew !== today() ? 0 : Math.max(0, Math.min(gramQuota() - gramNewToday(), GRAM_LIST.length - gramSeen()));
  return { due, newLeft, backlog, gDue, gNew, left: due + newLeft + gDue + gNew };
}
/** taught: 수업에서 방금 배우고 말한 것(원어민 학교 단원 수업) */
function curMark(x, ok, taught) {
  const c = S.cur.items[x.id] || { first: today(), n: 0, box: 0 };
  c.n = (c.n || 0) + 1; c.at = new Date().toISOString();
  if (x.sch) window.ETSchool.mark(c, ok, taught);
  else if (!c.st) { if (ok) { c.st = "pass"; } else { c.st = "train"; c.box = 0; c.due = addDays(today(), 1); } }
  else if (c.st === "train") {
    if (ok) { c.box = (c.box || 0) + 1; if (c.box >= CUR_GAPS.length) { c.st = "learned"; c.due = ""; } else c.due = addDays(today(), CUR_GAPS[c.box]); }
    else { c.box = 0; c.due = addDays(today(), 1); }
  } else if (!ok) { c.st = "train"; c.box = 0; c.due = today(); }   // 테스트에서 틀리면 다시 훈련
  S.cur.items[x.id] = c; log("cur");
  if (x.g) { const t = { ...(S.train[x.gkey] || { n: 0, ok: 0 }) }; t.n++; if (ok) t.ok++; t.at = today(); S.train[x.gkey] = t; log("drill"); }
  if (!ok) curToReview(x); else save();
}
/** 표현마다 물어볼 한국어·정답·힌트: 학교 표현은 예문 전체(빈칸 채워 말하기), 나머지는 표현 */
const curAsk = (x) => (x.sch ? { ko: x.xk, en: x.x, hint: x.key, src: "원어민 학교 · " } : { ko: x.k, en: x.e, hint: x.e, src: "커리큘럼 · " });
function curToReview(x) {
  const q = curAsk(x), existed = S.wrong.some((w) => !w.del && norm(w.en) === norm(q.en));
  addWrong({ ko: q.ko, en: q.en, src: q.src + x.unit.t }, "", { why: x.sch ? `${x.e} = ${x.k}${x.n ? " · " + x.n : ""}` : x.g ? `${x.gs.name} — ${x.gs.rule}${x.n ? " · " + x.n : ""}` : `예: ${x.x}${x.n ? " · " + x.n : ""}`, types: x.g && x.gs.kind === "tense" ? ["시제"] : [] });
  if (!existed && !x.sch) { const w = S.wrong.find((y) => norm(y.en) === norm(q.en)); if (w) w.natural = x.x; save(); }
}
const curHint = (e) => e.replace(/[A-Za-z']+/g, (w) => w[0] + "_".repeat(Math.max(1, w.length - 1)));
function curEta() {
  const left = CUR_LIST.length - curStats().seen; if (!left) return "완주!";
  const d = new Date(today() + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + Math.ceil(left / CUR_DAILY) - (curNewToday() >= CUR_DAILY ? 0 : 1));
  return d.toISOString().slice(0, 10).slice(2).replace(/-/g, ".") + " 완주 예상";
}
function curHomeCard() {
  if (!CUR_LIST.length) return "";
  const st = curStats(), t = curTodayLeft(), next = curNext(CUR_DAILY).find((x) => !x.sch), unit = next ? next.unit : CUR_LIST[CUR_LIST.length - 1].unit;
  const ui = next ? next.ui : (window.CURRICULUM.length - 1), inUnit = next ? CUR_LIST.filter((x) => x.ui === ui && curSt(x.id)).length : 25;
  const doneNew = curNewToday(), q = curQuota(), finished = t.left === 0;
  const testDue = curTestDue();
  return `<div class="card cur-card ${finished ? "done" : ""}">
    <div class="row spread"><b>📘 오늘 수업</b><button class="lnk" data-cur-map>전체 지도 ›</button></div>
    <div class="cur-where">단원 ${ui + 1}/24 · <b>${esc(unit.t)}</b> <span class="muted">${inUnit}/25</span></div>
    <div class="cur-bar" title="전체 ${st.seen}/${st.total}"><i style="width:${(st.seen / st.total) * 100}%"></i></div>
    <div class="small muted">전체 ${st.seen}/${st.total} 훑음 · 바로 말함 ${st.pass} · 훈련 중 ${st.train} · 익힘 ${st.learned} · ${curEta()}</div>
    ${GRAM_LIST.length ? (() => { const g = gramToday(), gn = gramNewToday(); return `<div class="small cur-gram">🧩 문법 ${gramSeen()}/${GRAM_LIST.length} · 오늘 ${Math.min(gn, gramQuota())}/${gramQuota()}문장${t.gDue ? ` · 복습 ${t.gDue}` : ""}${g ? ` · <button class="lnk small" data-gram-open="${esc(g.key)}">${esc(g.name)}</button>` : ""}</div>`; })() : ""}
    <div class="cur-today">${finished ? `<b class="good">✓ 오늘 몫 끝!</b> 새 표현 ${doneNew}개 + 문법 ${gramNewToday()}문장${t.due ? "" : " · 복습 완료"}` : `오늘: 새 표현 <b>${Math.min(doneNew, q)}/${q}</b> + 문법 <b>${Math.min(gramNewToday(), gramQuota())}/${gramQuota()}</b>${t.due ? ` · 복습 <b>${t.due}</b>개` : ""}${t.backlog ? ' <span class="bad small">복습이 30개를 넘어 새 표현은 잠시 쉬어요</span>' : ""}`}</div>
    <div class="row" style="gap:6px;margin-top:8px">${finished ? `<button class="btn" data-cur-more>+10개 더 하기</button>` : `<button class="btn primary big" data-cur-go style="flex:1">${doneNew || st.seen ? "이어 하기" : "시작하기"} (${t.left}개)</button>`}
      ${testDue ? `<button class="btn" data-cur-test>📝 주간 테스트</button>` : ""}</div>
  </div>`;
}
function curBanner() {
  const t = curTodayLeft(); if (!CUR_LIST.length || t.left === 0) return "";
  return `<button class="cur-banner" data-cur-go>📘 오늘 수업 ${t.left}개 남음 · 이어 하기 ›</button>`;
}
function curAfterRender(tab, v) {
  if (!CUR_LIST.length) return;
  if (tab === "home") ($("#homeSlot", v) || v).insertAdjacentHTML("afterbegin", curHomeCard()); else { const b = curBanner(); if (b) v.insertAdjacentHTML("afterbegin", b); }
  v.querySelectorAll("[data-cur-go]").forEach((b) => (b.onclick = () => curSession()));
  v.querySelectorAll("[data-cur-map]").forEach((b) => (b.onclick = () => curMap()));
  v.querySelectorAll("[data-cur-test]").forEach((b) => (b.onclick = () => curTest()));
  v.querySelectorAll("[data-gram-open]").forEach((b) => (b.onclick = () => gramOpen(b.dataset.gramOpen)));
  v.querySelectorAll("[data-cur-more]").forEach((b) => (b.onclick = curMoreToday));
}
const curMoreToday = () => { S.cur.extra[today()] = (S.cur.extra[today()] || 0) + 1; save(); curSession(); };
/** 한 번의 학습(복습 먼저, 그다음 새 표현). 표현마다: 한국어 뜻 → 🎙 영어로 말하기(음성 채점) → 정답·예문 → 모르면 훈련 2단계 */
function curSession(queueIn, title, endNote) {
  const t = curTodayLeft();
  let queue = queueIn;
  if (!queue) {   // 새 표현 사이에 오늘의 문법을 끼워 넣어 자연스럽게 같이 훈련
    const nw = curNext(t.newLeft).map((x) => ({ x, kind: "new" })), gn = gramNext(t.gNew).map((x) => ({ x, kind: "new" })), mix = [];
    const every = gn.length ? Math.max(2, Math.ceil(nw.length / (gn.length + 1))) : 0;
    nw.forEach((q, i) => { mix.push(q); if (every && (i + 1) % every === 0 && gn.length) mix.push(gn.shift()); });
    queue = [...curDueList().slice(0, 30).map((x) => ({ x, kind: "review" })), ...gramDueList().slice(0, 10).map((x) => ({ x, kind: "review" })), ...mix, ...gn];
  }
  if (!queue.length && !queueIn && t.backlog) { S.cur.forceNew = today(); queue = [...curNext(CUR_DAILY), ...gramNext(GRAM_DAILY)].map((x) => ({ x, kind: "new" })); }
  if (!queue.length) { toast("오늘 몫은 끝났어요. +10개 더 하기로 이어갈 수 있어요"); render(); return; }
  let i = 0; const res = { ok: 0, bad: 0 };
  openSheet(`<h2>📘 ${esc(title || "오늘 수업")}</h2><div id="curBox"></div>`);
  const box = $("#curBox");
  const step = () => {
    if (i >= queue.length) return finish();
    const { x, kind } = queue[i], q = curAsk(x);
    const typing = S.settings.curMode === "type", verb = typing ? "써" : "말해";
    const inBox = (id, ph) => typing ? `<textarea id="${id}" rows="2" placeholder="${ph}" autocapitalize="sentences" autocomplete="off" spellcheck="false" style="margin-bottom:6px"></textarea>` : "";
    // 말하기면 녹음·인식, 타이핑이면 쓴 문장을 같은 방식(단어별 대조)으로 채점. 학교 표현은 빈칸에 들어갈 말만 봄(훈련에서는 문장 전체)
    const grade = (r, whole) => { if (!r) return null; const j = x.sch && school((s) => s.judge(x, r.text, r.via === "타이핑", whole)); return j ? { ...r, ...j } : { ...r, ok: r.score >= 80 }; };
    const answer = async (target, o, inId) => {
      const whole = inId !== "curIn"; if (!typing) return grade(await hearSentence(target, o), whole);
      const el = $("#" + inId), v = (el?.value || "").trim();
      if (!v) { el?.focus(); return null; }
      return grade({ ...wordDiff(target, v, true), text: v, via: "타이핑" }, whole);
    };
    box.innerHTML = `<div class="cur-prog"><span>${i + 1}/${queue.length}</span><span class="muted">${x.g ? `🧩 ${kind === "review" ? "문법 복습" : "오늘의 문법"} · ${esc(x.gs.name)}` : kind === "review" ? "🔁 복습" : kind === "test" ? "📝 테스트" : x.sch ? `🏫 ${esc(x.unit.t)}` : `단원 ${x.ui + 1} · ${esc(x.unit.t)}`}</span></div>
      <div class="cur-mode" role="group" aria-label="답하는 방법"><button class="chip ${typing ? "" : "on"}" data-curmode="voice" aria-pressed="${!typing}">🎙 말하기</button><button class="chip ${typing ? "on" : ""}" data-curmode="type" aria-pressed="${typing}">⌨️ 타이핑</button></div>
      ${school((s) => s.strip(x)) || ""}
      <div class="cur-q"><small class="muted">${x.sch ? window.ETSchool.how(typing) : x.g ? `문장 전체를 영어로 ${verb} 보세요` : `영어로 ${verb} 보세요`}</small>${x.sch ? window.ETSchool.ask(x) : `<b>${esc(x.k)}</b>`}${x.g ? `<div class="gram-rule"><span class="tag">${esc(x.gs.name)}</span> ${esc(x.gs.rule)}</div>` : ""}</div>
      <div id="curHint" class="cur-hint" hidden>${esc(curHint(q.hint))}</div>
      <div id="curOut" class="small" style="min-height:22px;margin:8px 0"></div>
      ${inBox("curIn", `${x.sch ? window.ETSchool.PH : "영어로 써 보세요"} (Enter로 확인)`)}
      <div class="row" style="gap:6px"><button class="btn primary big" id="curMic" style="flex:1">${typing ? "✓ 확인" : "🎙 말하기"}</button><button class="btn" id="curHintBtn">💡 힌트</button><button class="btn" id="curIdk">모르겠어요</button></div>
      <div id="curAns"></div>`;
    let tries = 0, settled = false, lastOk = null, prev = null;
    const reveal = (ok) => {
      if (settled) return; settled = true; lastOk = ok;
      prev = S.cur.items[x.id] ? JSON.parse(JSON.stringify(S.cur.items[x.id])) : null;
      if (kind !== "test" || !ok || x.sch) curMark(x, ok);
      sheetDone = render;
      ok ? res.ok++ : res.bad++; school((s) => s.stripDone(box, ok));
      $("#curMic").disabled = true; $("#curHintBtn").disabled = true; $("#curIdk").disabled = true; if ($("#curIn")) $("#curIn").disabled = true;
      $("#curAns").innerHTML = `${x.g ? `<div class="cur-ans ${ok ? "ok" : "bad"}"><div class="small">${ok ? "✓ 맞았어요" : "이렇게 말해요"}</div><div class="en"><b>${tappable(x.e, x.hl, x.k)}</b></div><div class="acts">${sayBtns(x.e)}${rvBtn(x.e, x.k)}</div>${x.n ? `<div class="small muted">💡 ${esc(x.n)}</div>` : ""}
          <button class="lnk small" data-gram-open="${esc(x.gkey)}">${esc(x.gs.name)} 그림·예문 전체 보기 ›</button></div>`
        : x.sch ? `<div class="cur-ans ${ok ? "ok" : "bad"}"><div class="small">${ok ? "✓ 맞았어요" : "이렇게 말해요"}</div>${window.ETSchool.reveal(x)}</div>`
        : `<div class="cur-ans ${ok ? "ok" : "bad"}"><div class="small">${ok ? "✓ 맞았어요" : "이렇게 말해요"}</div><div class="row wrap" style="gap:4px 8px"><b>${esc(x.e)}</b>${wdBtn(x.e, x.k, x.x)}</div>
        <div class="en" style="margin-top:6px">${tappable(x.x, x.e)}</div><div class="acts">${sayBtns(x.x)}${rvBtn(x.x)}</div>${x.n ? `<div class="small muted">💡 ${esc(x.n)}</div>` : ""}</div>`}
        ${ok || kind === "test" ? `<button class="btn primary big" id="curNext" style="width:100%;margin-top:8px">다음 ›</button>${ok && kind === "new" ? '<button class="lnk small" id="curUnsure" style="margin-top:4px">사실 헷갈렸어요 → 훈련 목록에 넣기</button>' : ""}`
        : `<div class="cur-train"><b class="small">훈련 1/2 · 예문을 듣고 따라 ${typing ? "쓰기" : "말하기"}</b><div id="curT1" class="small" style="min-height:20px"></div>
           ${inBox("curT1In", "들은 예문을 써 보세요")}
           <div class="row" style="gap:6px"><button class="btn" id="curListen">🔊 듣기</button><button class="btn primary" id="curShadow" style="flex:1">${typing ? "✓ 확인" : "🎙 따라 말하기"}</button></div>
           <div id="curT2wrap" hidden><b class="small">훈련 2/2 · 뜻만 보고 다시 ${typing ? "쓰기" : "말하기"}: ${esc(q.ko)}${x.g ? ` (${esc(x.gs.rule)})` : ""}</b><div id="curT2" class="small" style="min-height:20px"></div>${inBox("curT2In", "뜻만 보고 다시 써 보세요")}<button class="btn primary" id="curAgain" style="width:100%">${typing ? "✓ 확인" : "🎙 다시 말하기"}</button></div>
           <button class="btn" id="curNext" style="width:100%;margin-top:8px">다음 ›</button></div>`}`;
      speak(x.x);
      $("#curNext").onclick = () => { i++; step(); };
      const go2 = box.querySelector("[data-gram-open]"); if (go2) go2.onclick = () => gramOpen(go2.dataset.gramOpen);
      const un = $("#curUnsure"); if (un) un.onclick = () => { const c = S.cur.items[x.id]; c.st = "train"; c.box = 0; if (x.sch) { c.o = 0; c.w = 1; } c.due = addDays(today(), 1); c.at = new Date().toISOString(); curToReview(x); un.outerHTML = '<span class="small muted">훈련 목록에 넣었어요 (내일 복습)</span>'; };
      if (!ok && kind !== "test") {
        $("#curListen").onclick = () => speak(x.x);
        $("#curShadow").onclick = async () => { const o = $("#curT1"); const r = await answer(x.x, o, "curT1In"); if (!r) return; o.innerHTML = `<span class="tag ${r.ok ? "good" : "bad"}">${r.score}%</span>${hearHtml(r)}`; if (r.ok || ++tries >= 2) $("#curT2wrap").hidden = false; };
        $("#curAgain").onclick = async () => { const o = $("#curT2"); const r = await answer(q.en, o, "curT2In"); if (!r) return; o.innerHTML = `<span class="tag ${r.ok ? "good" : "bad"}">${r.score}%</span> ${r.ok ? "좋아요! 내일 다시 물어볼게요." : "괜찮아요, 내일 복습에서 다시 해요."}${hearHtml(r)}`; };
        if (typing) [["curT1In", "#curShadow"], ["curT2In", "#curAgain"]].forEach(([id, b]) => { const el = $("#" + id); if (el) el.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $(b).click(); } }; });
      }
    };
    box.querySelectorAll("[data-curmode]").forEach((b) => (b.onclick = () => {
      const m = b.dataset.curmode; if ((m === "type") === typing) return;
      S.settings.curMode = m; save();
      if (!settled) step(); else { box.querySelectorAll("[data-curmode]").forEach((c) => { const on = c.dataset.curmode === m; c.classList.toggle("on", on); c.setAttribute("aria-pressed", on); }); toast("다음 문장부터 바뀌어요"); }
    }));
    if (typing) { const el = $("#curIn"); el.focus({ preventScroll: true }); el.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("#curMic").click(); } }; }
    $("#curHintBtn").onclick = () => { $("#curHint").hidden = false; };
    $("#curIdk").onclick = () => reveal(false);
    $("#curMic").onclick = async () => {
      const o = $("#curOut"); const r = await answer(q.en, o, "curIn"); if (!r) return;
      tries++;
      if (r.ok) { o.innerHTML = `<span class="tag good">${r.score}%</span>${hearHtml(r)}`; reveal(true); return; }
      o.innerHTML = `<span class="tag bad">${r.score}%</span> ${tries < 2 ? (typing ? "고쳐서 한 번 더 확인해 보세요." : "한 번 더 말해 보세요.") : ""}${hearHtml(r)}<div class="row" style="gap:6px;margin-top:4px"><button class="lnk small" id="curSttOk">${typing ? "다른 표현이에요 · AI로 확인" : "제대로 말했는데 잘못 들었어요 ✓"}</button></div>`;
      const check = async (auto) => {   // 말하기: 음성 인식이 잘못 들은 경우. 타이핑: AI 가 맞다고 할 때만. 통과면 방금 결과를 되돌림. auto: 낱말은 다 맞고 순서만 달라서 앱이 바로 물어봄
        const b = $("#curSttOk"), late = () => { if (auto && tries >= 2 && !settled) reveal(false); };
        if (typing) {
          b.disabled = true; b.textContent = "AI가 확인하는 중…";
          const mine = (x.sch && school((s) => s.filled(x, r.text))) || r.text;   // 빈칸만 썼으면 문장에 끼워서 물어봄
          let c; try { c = await aiAccept(q.ko, q.en, mine, x.g ? `${x.gs.name} (${x.gs.rule})` : "", auto); }
          catch (err) { if (!b.isConnected) return; if (!auto) toast(err.message); b.disabled = false; b.textContent = "다른 표현이에요 · AI로 확인"; return late(); }
          if (!b.isConnected) return;   // 그사이 다음 문제로 넘어감
          if (!c.ok) { b.outerHTML = auto && tries < 2 ? '<div class="small" role="status"><b style="color:var(--bad)">이 순서로는 쓰지 않아요.</b> 빨간 말의 자리를 바꿔 보세요.</div>' : `<div class="small" role="status"><b style="color:var(--bad)">아직 틀린 곳이 있어요.</b> ${esc(c.why)}${c.fix !== mine ? `<br>고치면: <span class="en">${esc(c.fix)}</span>` : ""}</div>`; return late(); }
          o.innerHTML = `<span class="tag good">정답</span><div class="small muted">내가 쓴 말: “${esc(r.text)}”</div><div class="small" role="status" style="color:var(--good)">✓ AI 확인: 맞는 표현이에요</div>`;   // 맞는 말에 빨간 표시와 점수를 남기지 않음
        }
        if (!settled) return reveal(true);
        if (lastOk) return;
        if (prev) S.cur.items[x.id] = prev; else delete S.cur.items[x.id];
        { const w = S.wrong.find((y) => !y.del && norm(y.en) === norm(q.en) && (y.src || "").startsWith(q.src) && !(y.reps > 0) && (y.at || "").slice(0, 10) === today()); if (w) S.wrong = S.wrong.filter((y) => y.id !== w.id); save(); }   // 잘못 들은 거라 복습함에서도 뺌
        res.bad--; settled = false; reveal(true); $("#curSttOk")?.remove();
      };
      $("#curSttOk").onclick = () => check(false);
      if (typing && r.moved) check(true); else if (tries >= 2) reveal(false);
    };
  };
  const finish = () => {
    const t2 = curTodayLeft();
    const gq = queue.filter((q) => q.x.g), gs = [...new Set(gq.map((q) => q.x.gs.name))];
    box.innerHTML = `<div class="result ok" style="text-align:center"><div class="score">${res.ok}/${queue.length}</div><p>${title ? "끝!" : "오늘 학습 끝!"} 바로 말한 표현 ${res.ok}개, 훈련한 표현 ${res.bad}개</p>${gq.length ? `<p class="small">🧩 오늘의 문법 ${gq.length}문장 · ${esc(gs.join(", "))}</p>` : ""}
      <p class="small muted">${endNote ? endNote() : `훈련한 표현은 1·3·7·14·30일 뒤에 다시 물어봐요.${queue.some((y) => y.x.sch) ? " 바로 말한 학교 표현은 3일 뒤 한 번 더 확인해요." : ""}${t2.left ? ` 아직 ${t2.left}개 남았어요.` : ""}`}</p></div>
      <div class="row" style="gap:6px;margin-top:10px">${!queueIn && !t2.left ? '<button class="btn" id="curMore2">+10개 더</button>' : ""}<button class="btn primary big" id="curClose" style="flex:1">닫기</button></div>`;
    $("#curClose").onclick = () => { sheetDone = render; closeSheet(); };
    const m2 = $("#curMore2"); if (m2) m2.onclick = curMoreToday;
  };
  step();
}
/** 역할극 목표 표현 최대 3개: 복습이 다가온 훈련 표현 → 최근 7일에 처음 본 표현 (매번 조금씩 바뀌게 섞음) */
function gramOpen(key) {
  const [kind, id] = String(key).split(":"); if (!kind) return;
  trainMode = kind; if (kind === "verb") verbPick = id; else if (kind === "form") formPick = +id; else tensePick = id;
  closeSheet(); go("train");
}
function curRoleTargets() {
  if (!CUR_LIST.length || !S.cur) return [];
  const since = addDays(today(), -7), sh = (a) => a.map((x) => [Math.random(), x]).sort((p, q) => p[0] - q[0]).map((p) => p[1]);
  const train = CUR_ALL.filter((x) => (curSt(x.id) || {}).st === "train").sort((a, b) => (curSt(a.id).due || "").localeCompare(curSt(b.id).due || "")).slice(0, 6);
  const recent = CUR_ALL.filter((x) => { const c = curSt(x.id); return c && c.st !== "train" && (c.first || "") > since; });
  const out = []; for (const x of [...sh(train), ...sh(recent)]) { if (out.length >= 3) break; if (!out.some((y) => y.id === x.id)) out.push(x); }
  return out;
}
/** 문장에 표현을 썼나: someone·your 같은 자리 단어는 빼고, 남은 단어마다 앞 4글자가 순서대로 나오면(활용형 허용) */
function curUses(line, phrase) {
  const words = norm(line).split(/\s+/).filter(Boolean);
  const core = norm(phrase).split(/\s+/).filter((w) => w && !["someone", "your", "my", "the", "a", "an", "it's", "its"].includes(w));
  if (!core.length) return false;
  let i = 0;
  for (const w of core) { const k = w.slice(0, Math.min(4, w.length)); while (i < words.length && !words[i].startsWith(k)) i++; if (i >= words.length) return false; i++; }
  return true;
}
/** 주간 테스트: 지난 7일 동안 처음 본 표현 중 20개 무작위, 틀리면 다시 훈련 */
function curTestDue() {
  const since = addDays(today(), -7), pool = CUR_ALL.filter((x) => { const c = curSt(x.id); return c && (c.first || "") > since && c.first < today(); });
  return pool.length >= 10 && (S.cur.lastTest || "") <= since ? pool : null;
}
function curTest() {
  const pool = curTestDue() || []; if (!pool.length) return toast("이번 주 테스트할 표현이 아직 없어요");
  const pick = pool.slice().sort(() => Math.random() - 0.5).slice(0, 20);
  S.cur.lastTest = today(); S.cur.tests.push({ at: new Date().toISOString(), d: today(), n: pick.length }); save();
  curSession(pick.map((x) => ({ x, kind: "test" })), "주간 테스트");
}
function curMap() {
  const C = window.CURRICULUM || [], nx = curNext(CUR_DAILY).find((x) => !x.sch);
  openSheet(`<h2>📘 생활 단원과 문법</h2><p class="small muted">${SCH_LIST.length ? `지금 학년에 맞는 단원부터 하루 새 표현 ${CUR_DAILY}개(또래 6, 생활 4) + 문법 ${GRAM_DAILY}문장.` : `순서대로 하루 ${CUR_DAILY}개 + 문법 ${GRAM_DAILY}문장.`} 바로 말한 표현은 통과, 모르는 표현은 훈련 뒤 1·3·7·14·30일 간격으로 다시 물어봐요.</p>
    <div class="cur-gmap">${GRAM_SETS.map((g) => { const xs = GRAM_LIST.filter((x) => x.gkey === g.key), sn = xs.filter((x) => curSt(x.id)).length; return `<button class="chip ${sn === xs.length ? "on" : ""}" data-gram-open="${esc(g.key)}" title="${esc(school((s) => s.gramGrade(g.key)) || `단원 ${g.ui + 1}과 함께`)}">${esc(g.name)} <small>${sn}/${xs.length}</small></button>`; }).join("")}</div>
    <div class="cur-map">${C.map((u, ui) => { const xs = CUR_LIST.filter((x) => x.ui === ui), c = (s) => xs.filter((x) => (curSt(x.id) || {}).st === s).length, seen = xs.filter((x) => curSt(x.id)).length;
      return `<details class="cur-unit ${nx && nx.ui === ui ? "now" : ""}"><summary><span>${ui + 1}. ${esc(u.t)}</span><span class="small muted">${seen}/25${c("train") ? ` · 훈련 ${c("train")}` : ""}</span><i class="cur-bar mini"><i style="width:${(seen / 25) * 100}%"></i></i></summary>
        <ul>${xs.map((x) => { const s2 = (curSt(x.id) || {}).st; return `<li class="${s2 || "new"}"><span>${s2 === "train" ? "🔁" : s2 === "learned" ? "⭐" : s2 === "pass" ? "✓" : "·"}</span> <b>${esc(x.e)}</b> <small class="muted">${esc(x.k)}</small> <button class="act" data-say="${esc(x.x)}">🔊</button>${wdBtn(x.e, x.k, x.x)}</li>`; }).join("")}</ul></details>`; }).join("")}</div>
    <p class="small muted">✓ 바로 말함 · 🔁 훈련 중 · ⭐ 익힘(30일 간격까지 통과) · · 아직 안 봄</p>`);
  $("#sheetBody").querySelectorAll("[data-gram-open]").forEach((b) => (b.onclick = () => gramOpen(b.dataset.gramOpen)));
}

// ── 홈: 할 일 → 문장 체크 → 학교·동네 지도 → 접어 둔 내 기록 ─────────
let recOpen = new Set(); try { recOpen = new Set(JSON.parse(lsGet("et:rec") || "[]")); } catch {}   // 펼쳐 둔 기록 줄. 이 기기에만 기억
/** 오늘 할 일 줄들. p = 0~1 진행, n = 고리 안 글자 */
function homeTasks() {
  const h = todayH(), sent = dueItems().length, words = wordItems().length, left = sent + words, rd = (h.review || 0) + (h.wordq || 0), more = allDue().length;
  const speakN = Math.min(h.speak || 0, 12), writeN = Math.min(h.write || 0, 10), drillN = h.drill || 0, ms = monoStreak(), L = CUR_LIST.length ? curTodayLeft() : null, ld = L ? curNewToday() + gramNewToday() : 0;
  return [
    L && { k: "cur", p: L.left ? ld / (ld + L.left) : 1, n: `${ld}/${ld + L.left}`, t: "오늘 수업", s: L.left ? [L.newLeft && `새 표현 ${L.newLeft}`, L.gNew && `문법 ${L.gNew}`, L.due + L.gDue && `복습 ${L.due + L.gDue}`].filter(Boolean).join(" · ") + "개 남음" : `새 표현 ${curNewToday()}개, 문법 ${gramNewToday()}문장 끝` },
    { k: "speak", p: speakN / 12, n: `${speakN}/12`, t: "스피킹 12문장", s: todayScenario().title },
    { k: "mono", p: h.mono ? 1 : 0, n: "0/1", t: "독백 낭독 1개", s: `${todayMono()?.title || "30~60초 소리 내 읽기"}${ms ? ` · 🔥${ms}일째` : ""}` },
    { k: "write", p: writeN / 10, n: `${writeN}/10`, t: "영작 10문장", s: todayWriting().title },
    { k: "train", p: Math.min(drillN / 10, 1), n: `${drillN}/10`, t: "기본동사 · 5형식", s: `오늘 ${drillN}문장 · 목표 10` },
    { k: "vault", p: left ? rd / (rd + left) : 1, n: `${rd}/${rd + left}`, t: "복습", s: left ? [sent && `문장 ${sent}개`, words && `단어 ${words}개`].filter(Boolean).join(" · ") + " 남음" : rd ? `오늘 복습 끝! 👍${more ? ` · 더 할 문장 ${more}개` : ""}` : "오늘은 복습할 것이 없어요" },
  ].filter(Boolean);
}
/** 접어 둔 기록 한 줄: 이름 + 한 줄 요약. 누르면 원래 카드 내용이 그 자리에서 펼쳐짐 */
const recRow = (k, name, sum, body) => `<details class="rec" data-rec="${k}"${recOpen.has(k) ? " open" : ""}><summary><b>${name}</b><span>${sum}</span></summary><div class="rec-b">${body}</div></details>`;
function homeRecords() {
  const wg = weeklyGoals(), due = dueItems().length, days = [...Array(14)].map((_, k) => addDays(today(), k - 13)), sum = (ds) => ds.reduce((a, d) => a + daySent(S.history[d]), 0);
  const w1 = days.slice(7), now = sum(w1), was = sum(days.slice(0, 7)), act = w1.filter((d) => Object.values(S.history[d] || {}).some((x) => x > 0)).length, diff = was ? Math.round(((now - was) / was) * 100) : null;
  const mine = S.wrong.filter((w) => !w.del), done = mine.filter((w) => w.mastered).length, recs = Object.values(S.speak), low = recs.filter((r) => r.last < 70).length;
  const from = addDays(today(), -30), cnt = {}; for (const e of S.errors) if ((e.d || "") >= from) cnt[e.t] = (cnt[e.t] || 0) + 1;
  const top = Object.entries(cnt).sort((a, b) => b[1] - a[1]).slice(0, 3), ms = monthStats(today().slice(0, 7), false), mins = Math.round(S.monoLog.reduce((a, x) => a + (x.dur || 0), 0) / 60);
  const ring = (n, all, t) => `<div class="goal"><div class="ring" style="--p:${Math.min(n / all, 1) * 100}">${n}/${all}</div><span>${t}</span></div>`, range = `${mdShort(w1[0])}~${mdShort(w1[6])}`, soon = [];
  const row = (has, k, name, line, body) => (has ? recRow(k, name, line, body()) : (soon.push(name), ""));   // 아직 기록이 없는 것은 줄을 만들지 않고 이름만 모음
  const rows = recRow("goal", "이번 주 목표", `스피킹 ${wg.speak}/3 · 영작 ${wg.write}/3`, `<div class="grid3">${ring(wg.speak, 3, "스피킹 3세트")}${ring(wg.write, 3, "영작 3세트")}<div class="goal"><div class="ring" style="--p:${due ? 0 : 100}">${due}</div><span>복습 0개 유지</span></div></div><p class="small muted" style="margin:8px 0 0">월요일부터 일요일까지 세요.</p>`)
    + row(days.some((d) => S.history[d]), "week", "주간 리포트", `${act}일 · ${now}문장${diff == null ? "" : ` (${diff >= 0 ? "+" : ""}${diff}%)`}`, () => `<p class="small muted" style="margin:0">${range} · 괄호는 그 전 7일과 비교</p>${weeklyReportHtml()}`)
    + row(mine.length, "review", "복습 성과", `익힘 ${done} · 배우는 중 ${mine.length - done}`, () => `${reviewStatsHtml()}<button class="btn sm" data-go="vault" style="margin-top:8px">복습하기</button>`)
    + row(top.length, "weak", "내 약점 TOP 3", top.map(([t, n]) => `${esc(t)} ${n}`).join(" · "), () => `${weaknessHtml()}<div class="rec-s"><div class="row spread"><h3>이번 주 약점 맞춤 연습</h3><span class="small muted">매주 월요일 새로</span></div>${weeklyWeakHtml()}</div>`)
    + row(recs.length, "speak", "말하기 기록", recs.length ? `평균 ${Math.round(recs.reduce((a, r) => a + r.last, 0) / recs.length)}%${low ? ` · 다시 연습 ${low}` : ""}` : "", () => `${speakStatsHtml()}<button class="btn sm" id="goSpeakRec" style="margin-top:8px">문장별 보기</button>`)
    + row(S.monoLog.length, "mono", "독백 낭독", `${S.monoLog.length}번${mins ? ` · ${mins}분` : ""}`, () => `${monoStatsHtml()}<button class="btn sm" data-go="mono" style="margin-top:8px">낭독하기</button>`)
    + recRow("cal", "학습 달력", `${+today().slice(5, 7)}월 ${ms.act.length}일 · ${ms.sent}문장`, `<div id="calCard"></div>`)
    + `<button type="button" class="rec-l" data-go-saved><b>저장 문장</b><span>${S.saved.length}개 ›</span></button>`;
  return `<div class="card" id="recCard"><div class="row spread"><h3>내 기록</h3><span class="small muted">누적 ${Object.values(S.history).reduce((a, x) => a + daySent(x), 0).toLocaleString()}문장</span></div>${rows}
    ${soon.length ? `<p class="small muted" style="margin:8px 0 0">연습하면 열려요: ${soon.join(", ")}</p>` : ""}</div>`;
}
function renderHome(v) {
  const hour = +new Intl.DateTimeFormat("en-NZ", { hour: "numeric", hour12: false, timeZone: "Pacific/Auckland" }).format(new Date());
  const greet = hour < 12 ? "Morning! ☀️" : hour < 18 ? "Kia ora! 👋" : "Evening! 🌙", days = streak();
  const tasks = homeTasks(), end = tasks.filter((t) => t.p >= 1).length, pct = Math.round((tasks.reduce((a, t) => a + Math.min(t.p, 1), 0) / tasks.length) * 100), nx = tasks.find((t) => t.p < 1);
  v.innerHTML = `
    <div class="hello row spread"><h2>${greet}</h2><span class="small muted">${days ? `🔥 ${days}일 연속` : "오늘도 짧게, 소리 내서"}</span></div>
    <div class="card" id="todoCard">
      <div class="row spread"><h3>오늘의 할 일</h3><span class="small muted">${end === tasks.length ? "모두 끝! 🎉" : `${tasks.length}개 중 ${end}개 끝`}</span></div>
      <div class="dayprog" role="progressbar" aria-label="오늘의 할 일 진행" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div>
      ${tasks.map((t) => `<button type="button" class="task${t === nx ? " next" : ""}${t.p >= 1 ? " fin" : ""}" ${t.k === "cur" ? "data-cur-go" : `data-go="${t.k}"`}><span class="ring" style="--p:${Math.min(t.p, 1) * 100}">${t.p >= 1 ? "✓" : t.n}</span><span class="t"><b>${t.t}${t === nx ? ' <span class="nexttag">다음</span>' : ""}</b><span>${esc(t.s)}</span></span><span aria-hidden="true">›</span></button>`).join("")}
    </div>
    <div class="card">${ncBar("homeCheck")}</div>
    <div id="homeSlot"></div>
    ${homeRecords()}
    <div class="card" id="lifeCard"></div>
    <div class="card" id="newsExpr"></div>`;
  renderCalendar();
  renderLifeCard();
  renderNewsExpr();
  v.querySelectorAll("[data-go]").forEach((t) => (t.onclick = () => go(t.dataset.go)));
  v.querySelectorAll("[data-weak]").forEach((b) => (b.onclick = () => weakPractice(b.dataset.weak)));
  v.querySelectorAll("[data-note]").forEach((b) => (b.onclick = () => mistakeSheet(b.dataset.note)));
  v.querySelectorAll("details.rec").forEach((d) => (d.ontoggle = () => { recOpen[d.open ? "add" : "delete"](d.dataset.rec); lsSet("et:rec", JSON.stringify([...recOpen])); }));
  if ($("#wkSetGo")) $("#wkSetGo").onclick = () => runWeeklyWeak(v);
  const gsr = $("#goSpeakRec"); if (gsr) gsr.onclick = () => { vaultMode = "speakrec"; go("vault"); };
  v.querySelector("[data-go-saved]").onclick = () => { vaultMode = "saved"; vaultQ = ""; go("vault"); };
  ncBind("homeCheck");
}

// 스피킹
let speakMode = "read", rolePick = "A", revealed = new Set();
const spMore = new Set();   // '더 보기'를 펼쳐 둔 줄(시나리오:번호). 화면을 다시 그려도 그대로
function renderSpeak(v) {
  const sc = todayScenario();
  const doneKey = "speak:" + today() + ":" + sc.id;
  const savedScn = S.scenarios.some((s) => s.id === sc.id) || SCENARIOS.some((s) => s.id === sc.id && S.done["fav:" + sc.id]);
  v.innerHTML = `
    <div class="chips" id="scnChips">
      <button class="chip" id="newScn">＋ 직접 입력</button>
      ${allScenarios().filter((s) => s.kind !== "writing").map((s) => `<button class="chip ${s.id === sc.id ? "on" : ""}" data-id="${esc(s.id)}">${S.done["speak:done:" + s.id] ? "✓ " : ""}${esc(s.title.split(" — ")[0])}</button>`).join("")}
    </div>
    <div class="card scn-head">
      <div class="row spread"><span class="tag">${sc.custom ? "내 시나리오" : "필수 세트"}</span><span class="small muted">A·B 각 6문장</span></div>
      <h2 style="margin-top:8px">${esc(sc.title)}</h2>
      <p class="small muted" style="margin:4px 0 0">${esc(sc.setting || "")}</p>
      <div class="roles"><span class="tag">A ${esc(sc.roles?.A || "")}</span><span class="tag" style="background:var(--b-bubble)">B ${esc(sc.roles?.B || "")}</span></div>
      <div class="seg" id="modeSeg" style="margin-top:12px">
        <button data-m="read">전체 보기</button><button data-m="hide">가리고 말하기</button><button data-m="role">역할 연습</button>
      </div>
      ${speakMode === "role" ? `<div class="row small" style="gap:6px"><span class="muted">내 역할</span><div class="seg" id="roleSeg" style="flex:1;margin:0"><button data-r="A">A ${esc(sc.roles?.A || "")}</button><button data-r="B">B ${esc(sc.roles?.B || "")}</button></div></div>` : ""}
      <p class="small muted" style="margin:6px 0 0">${speakMode === "read" ? "단어를 누르면 뜻·발음을 볼 수 있어요. 노란색은 꼭 익힐 핵심 표현." : speakMode === "hide" ? "한국어를 보고 먼저 영어로 말한 뒤, 문장을 눌러 확인하세요." : "상대 대사는 자동으로 읽어 주고, 내 차례에 🎙로 말해 보세요."}</p>
    </div>
    <div class="card"><div class="row spread"><h3>🎭 AI와 역할극</h3><span class="small muted">말하면 대답해요</span></div>
      <p class="small muted" style="margin:4px 0 8px">대본 없이 실제 대화처럼: AI가 <b>${esc(sc.roles?.B || "상대")}</b> 역할을 맡고, 내가 말한 문장은 바로 고쳐 줘요.</p>
      <div class="row" style="gap:6px;flex-wrap:wrap"><button class="btn primary" id="rpGo">이 상황으로 시작</button><button class="btn" id="rpCustom">다른 상황 입력</button></div></div>
    <div class="card" id="rtnCard">
      <div class="row spread"><h3>🎧 받아쓰기 연습</h3><span class="small muted">듣고 → 쓰고 → 말하고 → 영작</span></div>
      <p class="small muted" style="margin:4px 0 8px">같은 문장을 <b>받아쓰기 → 따라 말하기 → 영작</b> 세 방식으로 꺼내 쓰면 훨씬 오래 남아요. 문장 수를 골라 시작하세요.</p>
      <div class="grid2"><button class="btn primary" data-rtn="4">3단 루틴 · 4문장</button><button class="btn" data-rtn="12">3단 루틴 · 전체 12</button><button class="btn" data-dict="6">받아쓰기만 · 6문장</button><button class="btn" data-dict="12">받아쓰기만 · 전체</button></div>
    </div>
    <div class="dlg" id="dlg"></div>
    <div class="sticky-actions">
      <button class="btn" id="playAll">▶ 전체 듣기</button>
      <button class="btn" id="saveScn">${savedScn ? "★ 보관됨" : "☆ 시나리오 보관"}</button>
      <button class="btn primary" id="doneScn">${S.done[doneKey] ? "✓ 오늘 완료" : "완료 기록"}</button>
    </div>`;
  $("#rpGo").onclick = () => startRoleplay(sc);
  $("#rpCustom").onclick = () => { const t = prompt("어떤 상황인가요? (예: 이웃에게 울타리 수리비 나누자고 말하기)"); if (t && t.trim()) startRoleplay(sc, t.trim().slice(0, 200)); };
  [...$("#modeSeg").children].forEach((b) => b.classList.toggle("on", b.dataset.m === speakMode));
  $("#modeSeg").onclick = (e) => { const b = e.target.closest("button"); if (b) { speakMode = b.dataset.m; revealed.clear(); renderSpeak(v); } };
  if ($("#roleSeg")) { [...$("#roleSeg").children].forEach((b) => b.classList.toggle("on", b.dataset.r === rolePick)); $("#roleSeg").onclick = (e) => { const b = e.target.closest("button"); if (b) { rolePick = b.dataset.r; renderSpeak(v); } }; }
  $("#scnChips").onclick = (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.id === "newScn") return newScenarioSheet();
    S.done["pick:" + today()] = b.dataset.id; save(); revealed.clear(); renderSpeak(v);
  };
  const dlg = $("#dlg");
  const mine = (ln) => speakMode === "role" && ln.sp === rolePick;
  dlg.innerHTML = sc.lines.map((ln, i) => {
    const hide = (speakMode === "hide" || mine(ln)) && !revealed.has(i);
    const o = { en: ln.en, ko: ln.ko, key: ln.key, keyKo: ln.keyKo, src: sc.title }, open = spMore.has(sc.id + ":" + i);
    return `<div class="line ${ln.sp}" data-i="${i}"><div class="av">${ln.sp}</div><div class="bubble">
      ${hide ? `<div class="ko" style="font-size:16px;color:var(--text);margin:0 0 6px">${esc(ln.ko)}</div><div class="en hidden-en" data-reveal="${i}">${esc(ln.en)}</div>`
        : `<div class="en">${tappable(ln.en, ln.key, ln.ko)}</div>${S.settings.showKo ? `<div class="ko">${esc(ln.ko)}</div>` : ""}`}
      ${!hide && ln.key ? `<div class="ln-key"><b>${esc(ln.key)}</b> ${esc(ln.keyKo || "")}</div>` : ""}
      ${!hide && ln.tip ? `<div class="tip">${esc(ln.tip)}</div>` : ""}
      <div class="acts"><button class="act" data-say="${esc(ln.en)}">🔊 듣기</button><button class="act" data-shadow="${i}">🎙 말하기</button><button class="act ln-m" data-more="${i}" aria-expanded="${open}" aria-controls="lm${i}">더 보기${isSaved(ln.en) ? " ★" : ""}</button></div>
      <div class="acts ln-more" id="lm${i}"${open ? "" : " hidden"}>${sayBtns(ln.en)}${starBtn(o)}${!hide && ln.key ? `${ygBtn(ln.key)}${ln.keyKo ? wdBtn(ln.key, ln.keyKo, ln.en, ln.ko) : ""}` : ""}</div>
      <div class="shadow-res" id="sr${i}"></div></div></div>`;
  }).join("");
  dlg.onclick = async (e) => {
    const mo = e.target.closest("[data-more]");
    if (mo) { const k = sc.id + ":" + mo.dataset.more, on = !spMore.has(k); spMore[on ? "add" : "delete"](k); mo.setAttribute("aria-expanded", on); $("#lm" + mo.dataset.more).hidden = !on; return; }
    if (e.target.closest("[data-star]")) { const i = +e.target.closest("[data-i]").dataset.i; setTimeout(() => { const b = $(`[data-more="${i}"]`, dlg); if (b) b.textContent = `더 보기${isSaved(sc.lines[i].en) ? " ★" : ""}`; }); return; }
    const rv = e.target.closest("[data-reveal]");
    if (rv) { revealed.add(+rv.dataset.reveal); renderSpeak(v); speak(sc.lines[+rv.dataset.reveal].en); return; }
    const sh = e.target.closest("[data-shadow]");
    if (sh) {
      const i = +sh.dataset.shadow, out = $("#sr" + i);
      out.innerHTML = '<span class="spinner"></span> 말해 보세요…';
      try {
        const r = await hearSentence(sc.lines[i].en, out); if (!r) return;
        const best = [r.text, r.score], rec = recordSpeak(sc, i, r.score);
        out.innerHTML = `<span class="tag ${r.score >= 80 ? "good" : "bad"}">${r.score}%</span> <span class="small muted">최고 ${rec.best}% · ${rec.n}회</span>${hearHtml(r)}`;
        if (best[1] >= 80) { log("shadow"); if (sc.lines[i].key) exprMark(sc.lines[i].key, sc.lines[i].keyKo, "spoken"); } else toast("복습함에 저장했어요. 천천히 한 단어씩 또박또박 다시 해 보세요");
        shadowResult(sc.lines[i], r, "따라 말하기 · " + sc.title.split(" — ")[0]);
      } catch (err) { out.textContent = err.message; }
    }
  };
  let playing = false;
  $("#playAll").onclick = async () => {
    if (playing) { playing = false; window.speechSynthesis?.cancel(); $("#playAll").textContent = "▶ 전체 듣기"; return; }
    playing = true; $("#playAll").textContent = "■ 멈춤";
    for (let i = 0; i < sc.lines.length && playing; i++) {
      const el = dlg.querySelector(`[data-i="${i}"]`); dlg.querySelectorAll(".line").forEach((l) => l.classList.remove("now")); el.classList.add("now");
      el.scrollIntoView({ block: "center", behavior: "smooth" });
      if (speakMode === "role" && sc.lines[i].sp === rolePick) { await new Promise((r) => setTimeout(r, Math.max(2500, sc.lines[i].en.length * 90))); continue; }
      await speak(sc.lines[i].en, sc.lines[i].sp === "B" && S.settings.accent === "en-US" ? "en-GB" : undefined);
      await new Promise((r) => setTimeout(r, 350));
    }
    playing = false; $("#playAll").textContent = "▶ 전체 듣기"; dlg.querySelectorAll(".line").forEach((l) => l.classList.remove("now"));
  };
  $("#saveScn").onclick = () => {
    if (sc.custom) { toast("내 시나리오는 이미 보관돼 있어요"); return; }
    S.done["fav:" + sc.id] = !S.done["fav:" + sc.id]; save(); renderSpeak(v);
  };
  const startRtn = (n, mode) => {
    const today_ = today();
    let idxs = sc.lines.map((_, i) => i).filter((i) => !S.done[`routine:${today_}:${sc.id}:${i}`]);   // 오늘 루틴을 마치지 않은 문장 먼저
    if (idxs.length < n) idxs = sc.lines.map((_, i) => i);
    idxs = (n >= 12 ? idxs : idxs.sort(() => Math.random() - 0.5).slice(0, n)).sort((a, b) => a - b);
    const items = idxs.map((i) => ({ en: sc.lines[i].en, ko: sc.lines[i].ko, key: sc.lines[i].key, keyKo: sc.lines[i].keyKo, sc, idx: i, rkey: `routine:${today_}:${sc.id}:${i}`, src: (mode === "dict" ? "받아쓰기 " : "루틴 ") + sc.title }));
    $("#dlg").hidden = true; document.querySelector(".sticky-actions").hidden = true;
    const card = $("#rtnCard"); card.innerHTML = "";
    runRoutine(card, items, { mode, onFinish: () => renderSpeak(v) });
    window.scrollTo(0, 0);
  };
  v.querySelectorAll("[data-rtn]").forEach((b) => (b.onclick = () => startRtn(+b.dataset.rtn, "routine")));
  v.querySelectorAll("[data-dict]").forEach((b) => (b.onclick = () => startRtn(+b.dataset.dict, "dict")));
  $("#doneScn").onclick = () => {
    if (S.done[doneKey]) { toast("오늘 이미 기록했어요. 한 번 더 들어도 좋아요!"); return; }
    S.done[doneKey] = 1; S.done["speak:done:" + sc.id] = today(); log("speak", 12); toast("스피킹 12문장 완료! 🔥"); renderSpeak(v);
  };
  game((g) => g.speakView(v, sc));
}

// ── 받아쓰기 · 3단 루틴 (듣고 쓰기 → 따라 말하기 → 영작) ─────────
const FUNC_WORDS = new Set("a an the to of in on at for from with and or but so is are was were be been am do does did have has had will would can could should it its this that these those i you he she we they me him her us them my your his our their there here as if not no".split(" "));
// 받아쓰기 채점: 정답 단어 하나하나가 맞았는지(순서 유지, LCS) 표시
function dictDiff(exp, got) {
  const words = exp.split(/\s+/).filter(Boolean), ref = wordToks(words);
  const hyp = toks(got), m = ref.length, n = hyp.length;
  const L = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) for (let j = n - 1; j >= 0; j--) L[i][j] = sameTok(ref[i].t, hyp[j]) ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  let i = 0, j = 0;
  while (i < m && j < n) { if (sameTok(ref[i].t, hyp[j])) { ref[i].ok = true; i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++; }
  const ok = words.map((_, wi) => ref.every((r) => r.wi !== wi || r.ok));
  let score = words.length ? Math.round((ok.filter(Boolean).length / words.length) * 100) : 0;
  if (ref.some((r) => !r.ok) || hyp.length !== ref.filter((r) => r.ok).length) score = Math.min(score, 89);
  return { words: words.map((w, k) => ({ w, ok: ok[k] })), score };
}
const hintText = (en) => en.split(/\s+/).map((w) => w[0] + "·".repeat(Math.max(0, w.replace(/[^A-Za-z0-9']/g, "").length - 1))).join(" ");

// 한 문장 받아쓰기. onNext(result) 로 다음 단계에 넘김
function dictOne(box, it, head, onNext) {
  let tries = 0, hinted = false;
  box.innerHTML = `${head}
    <div class="dict-top"><button class="btn primary" id="dPlay">🔊 듣기 (10번)</button><button class="btn" id="dSlow">🐢 느리게</button><button class="btn" id="dUk">🇬🇧 영국</button><button class="btn ghost" id="dHint">힌트</button></div>
    <p class="small muted" style="margin:8px 0">들리는 대로 영어로 쓰세요. 마침표·대소문자는 채점에 영향이 없어요.</p>
    <textarea id="dIn" rows="3" placeholder="들은 문장을 쓰세요" autocapitalize="off" autocomplete="off" spellcheck="false"></textarea>
    <div id="dHintOut" class="small muted" style="margin-top:6px"></div>
    <div class="row" style="margin-top:8px"><button class="btn ghost" id="dGive">모르겠어요</button><button class="btn primary" id="dGo" style="flex:1">확인</button></div><div id="dRes"></div>`;
  // 듣기는 기본 10번 반복(사이 1.5초 쉬며 쓰기). 멈춤 버튼·확인·모르겠어요·다음 문제·창 닫기 때만 멈춤
  const LOOP_N = 10, GAP = 1500; let loopGen = 0, looping = false;
  const gone = () => !box.isConnected || box.offsetParent === null;
  const updBtn = (k) => { const b = $("#dPlay", box); if (b) b.textContent = looping ? `■ 멈춤 (${k}/${LOOP_N})` : "🔊 듣기 (10번)"; };
  const stopLoop = () => { if (!looping) return; loopGen++; looping = false; window.speechSynthesis?.cancel(); updBtn(); };
  const play = async (slow, lang) => {
    const my = ++loopGen; looping = true;
    for (let k = 1; k <= LOOP_N; k++) {
      if (my !== loopGen || gone()) { if (my === loopGen) looping = false; return; }
      updBtn(k);
      await speak(it.en, lang, slow ? 0.7 : undefined);
      if (my !== loopGen) return;
      if (k < LOOP_N) await sleep(GAP);
    }
    if (my === loopGen) { looping = false; updBtn(); }
  };
  $("#dPlay", box).onclick = () => (looping ? stopLoop() : play(false)); $("#dSlow", box).onclick = () => play(true); $("#dUk", box).onclick = () => play(false, "en-GB");
  $("#dHint", box).onclick = () => { hinted = true; $("#dHintOut", box).textContent = "힌트: " + hintText(it.en); };
  const inp = $("#dIn", box); inp.focus({ preventScroll: true });
  setTimeout(() => play(false), 300);
  const judge = (giveUp) => {
    const got = giveUp ? "" : inp.value.trim();
    if (!giveUp && !got) return inp.focus();
    stopLoop();
    tries++;
    const d = dictDiff(it.en, got), pass = d.score >= 90 && !giveUp;
    const missed = d.words.filter((x) => !x.ok).map((x) => x.w.replace(/[^A-Za-z0-9']/g, "").toLowerCase());
    const fw = missed.filter((w) => FUNC_WORDS.has(w));
    $("#dRes", box).innerHTML = `<div class="result ${pass ? "ok" : "no"}">
      <div class="row spread"><span class="score">${pass ? "👍" : "🎧"} ${giveUp ? "" : d.score + "%"}</span><span class="tag ${pass ? "good" : "bad"}">${pass ? "통과" : "복습함에 저장"}</span></div>
      <div class="dict-ans en" data-en="${esc(it.en)}" data-ko="${esc(it.ko || "")}">${d.words.map((x) => `<span class="${x.ok ? "dw-ok" : "dw-no"}">${wrapWords(x.w)}</span>`).join(" ")}</div>
      ${got && !pass ? `<div class="small muted" style="margin-top:6px">내가 쓴 것: ${esc(got)}</div>` : ""}
      ${fw.length ? `<p class="small" style="margin:8px 0 0">작은 단어 <b>${esc([...new Set(fw)].join(", "))}</b>는 약하게 들려서 놓치기 쉬워요. 문장 리듬을 타고 들어 보세요.</p>` : ""}
      <div class="ko" style="margin-top:6px">${esc(it.ko || "")}</div>
      <div class="acts">${sayBtns(it.en)}${rvBtn(it.en, it.ko)}</div></div>
      <div class="row" style="margin-top:10px">${!pass && !giveUp && tries < 3 ? `<button class="btn" id="dRetry">다시 써 보기</button>` : ""}<button class="btn primary big" id="dNext">다음 단계 →</button></div>`;
    ["#dGo", "#dGive"].forEach((q) => ($(q, box).disabled = true));
    if ($("#dRetry", box)) $("#dRetry", box).onclick = () => { $("#dRes", box).innerHTML = ""; ["#dGo", "#dGive"].forEach((q) => ($(q, box).disabled = false)); inp.focus(); };
    $("#dNext", box).onclick = () => {
      if (!pass) addWrong({ ko: it.ko || "", en: it.en, src: it.src || "받아쓰기" }, got, { why: giveUp ? "받아쓰기를 건너뜀" : `받아쓰기 ${d.score}% — 놓친 단어: ${missed.join(", ")}`, natural: it.en, types: [] });
      else if (it.key) exprMark(it.key, it.keyKo, "dict");
      log("dictation");
      onNext({ pass, score: d.score, hinted });
    };
  };
  $("#dGo", box).onclick = () => judge(false); $("#dGive", box).onclick = () => judge(true);
  inp.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("#dGo", box).click(); } };
}

// 한 문장 따라 말하기
function shadowOne(box, it, head, sc, idx, onNext) {
  box.innerHTML = `${head}
    <div class="card tight"><div class="en">${tappable(it.en, it.key, it.ko)}</div><div class="ko">${esc(it.ko || "")}</div><div class="acts">${rvBtn(it.en, it.ko)}</div></div>
    <div class="row wrap" style="margin-top:8px"><button class="btn" id="sPlay">🔊 듣기</button><button class="btn" id="sSlow">🐢 느리게</button><button class="btn primary" id="sMic" style="flex:1">🎙 따라 말하기</button></div>
    <div id="sRes" class="shadow-res" style="margin-top:8px"></div>
    <div class="row" style="margin-top:10px"><button class="btn primary big" id="sNext">다음 단계 →</button></div>`;
  let best = 0, bestR = null;
  $("#sPlay", box).onclick = () => speak(it.en); $("#sSlow", box).onclick = () => speak(it.en, undefined, 0.7);
  $("#sMic", box).onclick = async () => {
    const out = $("#sRes", box); out.innerHTML = '<span class="spinner"></span> 말해 보세요…';
    try {
      const r = await hearSentence(it.en, out); if (!r) return;
      const score = r.score; if (score >= best) bestR = r; best = Math.max(best, score);
      out.innerHTML = `<span class="tag ${score >= 80 ? "good" : "bad"}">${score}%</span> ${score >= 80 ? "좋아요! 👏" : "빨간 단어를 들어 보고 다시 해 보세요"}${hearHtml(r)}`;
      if (sc && idx != null) recordSpeak(sc, idx, score);
      if (score >= 80) { log("shadow"); if (it.key) exprMark(it.key, it.keyKo, "spoken"); }
    } catch (e) { out.textContent = e.message; }
  };
  $("#sNext", box).onclick = () => { if (bestR && best < 80) shadowResult(it, bestR, it.src || "루틴 따라 말하기"); onNext({ score: best }); };
}

// 받아쓰기 → 따라 말하기 → 영작 (문장마다 3단계). mode "dict" 이면 받아쓰기만
function runRoutine(box, items, opts = {}) {
  const res = [], total = items.length, dictOnly = opts.mode === "dict";
  const dots = (st) => (dictOnly ? "" : `<div class="steps3">${["① 받아쓰기", "② 따라 말하기", "③ 영작"].map((l, k) => `<span class="${k === st ? "cur" : k < st ? "done" : ""}">${l}</span>`).join("")}</div>`);
  const headOf = (n, st) => `<div class="row spread small muted"><span>${n + 1} / ${total}</span><span>${dictOnly ? "받아쓰기" : "3단 루틴"}</span></div><div class="quiz-prog"><i style="width:${(n / total) * 100}%"></i></div>${dots(st)}`;
  const finish = () => {
    const dp = res.filter((r) => r.dict && r.dict.pass).length, sp = res.filter((r) => r.shadow && r.shadow.score >= 80).length, wp = res.filter((r) => r.write).length;
    log(dictOnly ? "dictation_set" : "routine");
    box.innerHTML = `<div class="result ok" style="text-align:center"><div class="score">🎧 ${dp}/${total}</div><p>받아쓰기 통과 ${dp}/${total}${dictOnly ? "" : ` · 따라 말하기 80%↑ ${sp}/${total} · 영작 통과 ${wp}/${total}`}</p><p class="small muted">틀린 문장은 복습함에 들어갔어요. 간격 복습으로 다시 만나요.</p></div>
      <button class="btn primary big" id="rtnDone" style="margin-top:10px">${opts.doneLabel || "마치기"}</button>`;
    $("#rtnDone", box).onclick = () => opts.onFinish?.();
  };
  const item = (n) => {
    if (n >= total) return finish();
    const it = items[n], r = (res[n] = {});
    dictOne(box, it, headOf(n, 0), (d) => {
      r.dict = d;
      if (dictOnly) return item(n + 1);
      shadowOne(box, it, headOf(n, 1), it.sc, it.idx, (sh) => {
        r.shadow = sh;
        if (!it.ko) { return item(n + 1); }
        box.innerHTML = headOf(n, 2) + '<div id="rqz"></div>';
        quiz($("#rqz", box), [{ ko: it.ko, en: it.en, hint: it.key ? "핵심 표현: " + it.key : "" }], { kind: "routine_w", compact: true, src: it.src || "루틴", noSummary: true, onDone: (ok) => { r.write = ok > 0; if (it.rkey) { S.done[it.rkey] = 1; save(); } item(n + 1); } });
      });
    });
  };
  item(0);
}

function newScenarioSheet() {
  openSheet(`<h2>내 시나리오 만들기</h2>
    <p class="small muted">상황을 자세히 쓸수록 좋아요. AI가 A·B 각 6문장, 핵심 표현과 해석까지 만들어 내 보관함에 저장해요.</p>
    <textarea id="scnIn" rows="3" placeholder="예: 어린이집 하원 때 선생님에게 오늘 아이 특이사항 묻고 가벼운 스몰토크"></textarea>
    <div class="label" style="margin-top:10px">난이도</div>
    <div class="seg" id="lvSeg"><button data-l="easy">쉽게</button><button data-l="intermediate" class="on">보통</button><button data-l="advanced">원어민 수준</button></div>
    <div class="label">추천 상황</div>
    <div class="chips" style="flex-wrap:wrap">${SCENARIO_IDEAS.map((s) => `<button class="chip" data-idea="${esc(s)}">${esc(s)}</button>`).join("")}</div>
    <button class="btn primary big" id="scnGo" style="margin-top:12px">AI로 12문장 만들기</button><div id="scnOut"></div>`);
  let lv = "intermediate";
  $("#lvSeg").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; lv = b.dataset.l; [...$("#lvSeg").children].forEach((x) => x.classList.toggle("on", x === b)); };
  $("#sheetBody").querySelectorAll("[data-idea]").forEach((b) => (b.onclick = () => ($("#scnIn").value = b.dataset.idea)));
  $("#scnGo").onclick = async () => {
    const scenario = $("#scnIn").value.trim(); if (!scenario) return $("#scnIn").focus();
    $("#scnGo").disabled = true; $("#scnOut").innerHTML = `<div class="card"><span class="spinner"></span> 대화 만드는 중… (10~20초)</div>`;
    try {
      const x = await ai("dialogue", { scenario, level: lv });
      const lines = (x.lines || []).filter((l) => l.en).slice(0, 12).map((l, i) => ({ sp: l.sp === "B" ? "B" : l.sp === "A" ? "A" : i % 2 ? "B" : "A", en: l.en, ko: l.ko || "", key: l.key || "", keyKo: l.keyKo || "", tip: l.tip || "" }));
      if (lines.length < 6) throw new Error("대화가 너무 짧게 나왔어요. 다시 시도해 주세요");
      const sc = { id: "c-" + uid(), custom: true, title: x.title || scenario.slice(0, 30), setting: x.setting || scenario, roles: x.roles || { A: "나", B: "상대" }, lines, prompt: scenario, place: /^[a-z]{3,14}$/.test(x.place || "") ? x.place : "", at: new Date().toISOString() };
      S.scenarios.unshift(sc); S.done["pick:" + today()] = sc.id; save();
      closeSheet(); go("speak"); toast("내 시나리오에 저장했어요");
    } catch (e) { $("#scnOut").innerHTML = `<div class="card empty">${esc(e.message)}</div>`; $("#scnGo").disabled = false; }
  };
}

// 영작
function renderWrite(v) {
  const ws = todayWriting();
  const custom = S.scenarios.filter((s) => s.kind === "writing");
  const doneKey = "write:" + today() + ":" + ws.id;
  const progOf = (s) => { const g = S.done["wprog:" + s.id]; return g && typeof g === "object" && ((g.i > 0 && g.i < s.lines.length) || (g.i === 0 && g.draft)) ? g : null; };
  const pk = "wprog:" + ws.id, pg = progOf(ws), n = ws.lines.length;
  v.innerHTML = `
    <div class="chips" id="wsChips"><button class="chip" id="newWs">＋ 새 주제 (AI)</button>
      ${[...WRITING_SETS, ...custom].map((s) => { const g = progOf(s); return `<button class="chip ${s.id === ws.id ? "on" : ""}" data-id="${esc(s.id)}">${S.done["write:done:" + s.id] ? "✓ " : g ? "⏸ " : ""}${esc(s.title)}${g ? ` <small>${g.i}/${s.lines.length}</small>` : ""}</button>`; }).join("")}</div>
    <div class="card"><div class="row spread"><span class="tag">대화형 영작 10문장</span>${S.done[doneKey] ? '<span class="tag good">오늘 완료</span>' : ""}</div>
      <h2 style="margin-top:8px">${esc(ws.title)}</h2>
      <p class="small muted" style="margin:4px 0 0">앞 문장이 쌓이며 대화가 이어져요. 한국어를 보고 말하듯이 써 보세요. AI 코치가 원어민식으로 고쳐 주고, 틀린 문장은 복습함에 자동 저장돼요.</p>
      <div id="wQuiz" style="margin-top:12px">${pg
        ? `<button class="btn primary big" id="wResume" style="width:100%">▶ 이어하기 · ${pg.i + 1}번째 문장부터</button>
           <p class="small muted" style="margin:6px 0 0">${pg.i}/${n}문장 완료${pg.draft && pg.di === pg.i ? " · 쓰던 문장도 그대로 남아 있어요" : ""}</p>
           <button class="btn" id="wStart" style="width:100%;margin-top:8px">처음부터 다시</button>`
        : `<button class="btn primary big" id="wStart">시작하기</button>`}</div></div>`;
  $("#wsChips").onclick = (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.id === "newWs") return newWritingSheet();
    S.done["wpick:" + today()] = b.dataset.id; save(); renderWrite(v);
  };
  let draftT = null;
  const run = (g) => {
    if (!g) { delete S.done[pk]; save(); }
    quiz($("#wQuiz"), ws.lines.map((l) => ({ ...l })), {
      kind: "write", context: true, src: "영작 " + ws.title,
      start: g ? g.i : 0, results: g ? g.r || [] : [], draft: g ? g.draft || "" : "", draftI: g ? g.di : -1,
      onProgress: (i, r) => { clearTimeout(draftT); if (i < n) S.done[pk] = { i, r: r.slice(), at: today() }; save(); },
      onDraft: (t, i) => { const c = S.done[pk] && typeof S.done[pk] === "object" ? S.done[pk] : { i, r: [], at: today() }; S.done[pk] = { ...c, draft: t, di: i }; clearTimeout(draftT); draftT = setTimeout(save, 1500); },
      onDone: () => { clearTimeout(draftT); delete S.done[pk]; S.done[doneKey] = 1; S.done["write:done:" + ws.id] = today(); save(); },
    });
  };
  $("#wStart").onclick = () => run(null);
  if ($("#wResume")) $("#wResume").onclick = () => run(pg);
}
function newWritingSheet() {
  openSheet(`<h2>새 영작 주제</h2><p class="small muted">주제를 쓰면 AI가 10문장 대화(A·B)를 만들어요.</p>
    <input class="text" id="wsIn" placeholder="예: 아이 학교 캠프 준비물 물어보기">
    <button class="btn primary big" id="wsGo" style="margin-top:10px">10문장 만들기</button><div id="wsOut"></div>`);
  $("#wsGo").onclick = async () => {
    const topic = $("#wsIn").value.trim(); if (!topic) return;
    $("#wsGo").disabled = true; $("#wsOut").innerHTML = `<div class="card"><span class="spinner"></span> 만드는 중…</div>`;
    try {
      const x = await ai("writing", { topic });
      const lines = (x.lines || []).filter((l) => l.ko && l.en).slice(0, 10).map((l, i) => ({ sp: l.sp || (i % 2 ? "B" : "A"), ko: l.ko, en: l.en, hint: l.hint || "" }));
      if (lines.length < 5) throw new Error("다시 시도해 주세요");
      const ws = { id: "cw-" + uid(), kind: "writing", custom: true, title: x.title || topic, lines, at: new Date().toISOString() };
      S.scenarios.unshift(ws); S.done["wpick:" + today()] = ws.id; save(); closeSheet(); go("write");
    } catch (e) { $("#wsOut").innerHTML = `<div class="card empty">${esc(e.message)}</div>`; $("#wsGo").disabled = false; }
  };
}

// 훈련: 기본동사 · 5형식 · 시제
let trainMode = "verb", verbPick = null, formPick = null, tensePick = null;
const ROLE = { S: "주어", V: "동사", O: "목적어", C: "보어", IO: "~에게", DO: "~을/를", OC: "목적격 보어" };
function parseParts(p) {
  return (p || "").split("|").map((x) => { const t = x.match(/\(([^)]*)\)\s*$/); return { w: x.replace(/\([^)]*\)\s*$/, "").replace(/[()]/g, "").trim(), tag: t ? t[1] : "" }; }).filter((x) => x.w);
}
// 예문 성분 블록: 단어 덩어리 위, 역할 이름 아래
function partsHtml(p) {
  const segs = parseParts(p); if (!segs.length) return "";
  return `<div class="pblocks">${segs.map((x) => `<span class="pb ${/^(S|V|O|C|IO|DO|OC)$/.test(x.tag) ? x.tag : "X"}"><b>${esc(x.w)}</b><i>${esc(ROLE[x.tag] || x.tag || "")}</i></span>`).join("")}</div>`;
}
// 5형식 구조 그림: 성분 블록 + 관계(=, →)
function formDiagram(n) {
  const B = (t) => `<span class="fb ${t}"><b>${t}</b><i>${ROLE[t]}</i></span>`;
  const rows = {
    1: [B("S") + B("V") + `<span class="fb X"><b>+</b><i>장소·시간</i></span>`, "주어와 동사만으로 문장이 끝나요. 뒤는 꾸밈말이에요."],
    2: [B("S") + B("V") + B("C"), "S = C — 보어가 주어를 설명해요 (You look tired: you = tired)."],
    3: [B("S") + B("V") + B("O"), "동사가 목적어 하나를 받아요 (무엇을)."],
    4: [B("S") + B("V") + B("IO") + `<span class="rel">→</span>` + B("DO"), "누구에게(IO) 무엇을(DO) — 주다·보내다·보여 주다 류 동사."],
    5: [B("S") + B("V") + B("O") + B("OC"), "O = OC — 목적격 보어가 목적어의 상태·행동을 설명해요 (made me happy: me = happy)."],
  }[n];
  return `<div class="fdiag">${rows[0]}</div><p class="small muted" style="margin:6px 0 0">${esc(rows[1])}</p>`;
}
// 기본동사 의미 지도: 핵심 이미지에서 뜻이 가지 치는 그림
function verbMap(set, items) {
  const label = (it) => { const n = it.note || ""; const m = n.match(/:\s*(.+)$/) || n.match(/=\s*(.+)$/); return (m ? m[1] : n).replace(/\(.*?\)/g, "").trim() || it.ko; };
  const head = (it) => { const m = (it.note || "").match(/^([A-Za-z' +.]+?)\s*[:=]/); return m ? m[1].trim() : ""; };
  return `<div class="vmap"><div class="vcenter"><b>${esc(set.v)}</b><span>${esc(set.core)}</span></div>
    <div class="vbranches">${items.map((it, i) => `<a class="vbr" href="#ex-${i}" data-ex="${i}"><b>${esc(label(it))}</b>${head(it) ? `<span>${esc(head(it))}</span>` : ""}</a>`).join("")}</div></div>`;
}
// 시제 타임라인 (0~100, 지금 = 50)
function timelineSvg(tl) {
  const X = (v) => 14 + v * 2.92, Y = 66;
  const bars = (tl.bars || []).map(([a, b, k]) => k === "d"
    ? `<rect x="${X(a)}" y="${Y - 8}" width="${X(b) - X(a)}" height="16" rx="5" fill="none" stroke="var(--warn)" stroke-width="2" stroke-dasharray="5 4"/><text x="${(X(a) + X(b)) / 2}" y="${Y + 4}" text-anchor="middle" font-size="11" fill="var(--warn)" font-weight="700">상상</text>`
    : `<rect x="${X(a)}" y="${Y - 6}" width="${X(b) - X(a)}" height="12" rx="4" fill="${k === "p" ? "url(#stripe)" : "var(--accent)"}" stroke="var(--accent)" stroke-width="1.5"/>${k === "s" ? `<path d="M${X(b) - 2} ${Y - 9} L${X(b) + 6} ${Y} L${X(b) - 2} ${Y + 9}" fill="var(--accent)"/>` : ""}`).join("");
  const dots = (tl.dots || []).map((d) => `<circle cx="${X(d)}" cy="${Y}" r="${(tl.dots || []).length > 2 ? 5 : 7}" fill="var(--accent)" stroke="var(--surface)" stroke-width="2"/>`).join("");
  const refs = (tl.refs || []).map(([x, l]) => `<path d="M${X(x)} ${Y - 26} L${X(x) - 5} ${Y - 34} L${X(x) + 5} ${Y - 34} Z" fill="var(--text)"/><text x="${X(x)}" y="${Y - 38}" text-anchor="middle" font-size="11" fill="var(--text)" font-weight="700">${esc(l)}</text>`).join("");
  return `<svg class="tl" viewBox="0 0 320 100" role="img" aria-label="시제 타임라인">
    <defs><pattern id="stripe" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="var(--accent-soft)"/><rect width="3" height="6" fill="var(--accent)"/></pattern></defs>
    <line x1="10" y1="${Y}" x2="306" y2="${Y}" stroke="var(--line)" stroke-width="3"/><path d="M306 ${Y - 5} L314 ${Y} L306 ${Y + 5} Z" fill="var(--line)"/>
    <line x1="${X(50)}" y1="${Y - 22}" x2="${X(50)}" y2="${Y + 18}" stroke="var(--muted)" stroke-dasharray="3 3"/>
    ${bars}${dots}${refs}
    <text x="${X(12)}" y="97" text-anchor="middle" font-size="11" fill="var(--muted)">과거</text><text x="${X(50)}" y="97" text-anchor="middle" font-size="11" fill="var(--muted)">지금</text><text x="${X(88)}" y="97" text-anchor="middle" font-size="11" fill="var(--muted)">미래</text>
    ${tl.label ? `<text x="10" y="13" font-size="11" fill="var(--muted)">${esc(tl.label)}</text>` : ""}</svg>`;
}
// 숙련도: 훈련 퀴즈 정답률
const trainStat = (key) => S.train[key] || { n: 0, ok: 0 };
function trainChip(key, label, on) {
  const t = trainStat(key), acc = t.n ? Math.round((t.ok / t.n) * 100) : -1;
  return `<button class="chip trc ${on ? "on" : ""} ${t.n >= 3 && acc < 60 ? "weak" : ""}" data-k="${esc(key.split(":")[1])}" title="${t.n ? `정답률 ${acc}% · ${t.n}문장` : "아직 연습 전"}"><span>${esc(label)}</span><i style="--w:${Math.max(0, acc)}%"></i></button>`;
}
function renderTrain(v) {
  { const g = gramToday(); if (g && !renderTrain.init) { renderTrain.init = 1; trainMode = g.kind; if (g.kind === "verb") verbPick = g.id; else if (g.kind === "form") formPick = +g.id; else tensePick = g.id; } }
  verbPick = verbPick || VERBS[dayNum(today()) % VERBS.length].v;
  formPick = formPick || (dayNum(today()) % 5) + 1;
  tensePick = tensePick || TENSES[dayNum(today()) % TENSES.length].id;
  const mode = trainMode, isVerb = mode === "verb", isTense = mode === "tense";
  const set = isVerb ? VERBS.find((x) => x.v === verbPick) : isTense ? TENSES.find((t) => t.id === tensePick) : FORMS.find((f) => f.n === formPick);
  const key = isVerb ? "verb:" + set.v : isTense ? "tense:" + set.id : "form:" + set.n;
  // YouGlish 검색어: 동사는 메모의 숙어("have a word")·없으면 동사 자체, 5형식은 동사+뒤 한 덩어리("made me"), 시제는 시제 부분("I've lived")
  const ygPhraseOf = (it) => {
    if (isTense) return it.hl || it.en;
    if (isVerb) { const m = (it.note || "").match(/^([A-Za-z' ]+?)\s*:/); return m ? m[1].trim() : set.v; }
    const segs = parseParts(it.parts), vi = segs.findIndex((x) => x.tag === "V");
    return vi >= 0 ? [segs[vi].w, segs[vi + 1] ? segs[vi + 1].w : ""].join(" ").trim() : it.en;
  };
  const extraKey = key;
  const FT = { 1: "S,V", 2: "S,V,C", 3: "S,V,O", 4: "S,V,IO,DO", 5: "S,V,O,OC" };
  const extra = (S.done["ai:" + extraKey] || []).filter((it) => mode !== "form" || parseParts(it.parts).map((x) => x.tag.toUpperCase()).filter((t) => /^(S|V|O|C|IO|DO|OC)$/.test(t)).join(",") === FT[set.n]);   // 예전에 형식이 안 맞게 만들어진 AI 문장은 숨김
  const items = [...set.items, ...extra];
  const st = trainStat(key), acc = st.n ? Math.round((st.ok / st.n) * 100) : null;
  const chips = isVerb ? VERBS.map((x) => trainChip("verb:" + x.v, x.v, x.v === verbPick)).join("")
    : isTense ? ["시제", "가정법"].map((g) => `<span class="chip-g">${g}</span>` + TENSES.filter((t) => t.group === g).map((t) => trainChip("tense:" + t.id, t.name, t.id === tensePick)).join("")).join("")
    : FORMS.map((f) => trainChip("form:" + f.n, f.n + "형식", f.n === formPick)).join("");
  const visual = isVerb ? verbMap(set, set.items) : isTense ? `${timelineSvg(set.tl)}<div class="tform"><span class="tag">${esc(set.form)}</span></div><p class="small" style="margin:6px 0 0"><b>언제?</b> ${esc(set.use)}</p><p class="small muted" style="margin:4px 0 0">💡 ${esc(set.tip)}</p>` : formDiagram(set.n);
  v.innerHTML = `
    <div class="seg" id="trSeg"><button data-m="verb">기본동사</button><button data-m="form">5형식</button><button data-m="tense">시제·가정법</button></div>
    <div class="chips trchips ${isTense ? "wrap2" : ""}" id="trChips">${chips}</div>
    <div class="card">
      <div class="row spread"><h2>${esc(isVerb ? set.v : set.name)}</h2>${acc !== null ? `<span class="tag ${acc >= 80 ? "good" : acc < 60 ? "bad" : ""}">정답률 ${acc}% · ${st.n}문장</span>` : `<span class="small muted">아직 연습 전</span>`}</div>
      ${isTense ? (set.ko.replace(/\s/g, "") === set.name.replace(/\s/g, "") ? "" : `<p class="verb-core">${esc(set.ko)}</p>`) : `<p class="verb-core">${esc(isVerb ? "핵심 이미지: " + set.core : set.desc)}</p>`}
      ${isVerb ? `<div class="row wrap" style="margin-top:6px">${sayBtns(set.v)}<a class="act yg" href="${ygUrl(set.v)}" target="_blank" rel="noopener">▶ ${esc(set.v)} 실제 예문</a></div>` : ""}
      ${(() => { const xs = GRAM_LIST.filter((x) => x.gkey === key); if (!xs.length) return ""; const sn = xs.filter((x) => curSt(x.id)).length, tr = xs.filter((x) => (curSt(x.id) || {}).st === "train").length, g = xs[0].gs, cu = (window.CURRICULUM || [])[g.ui];
        return `<p class="small muted" style="margin:6px 0 0">📘 오늘 수업 연동 · ${school((s) => s.gramGrade(key)) ? `${esc(school((s) => s.gramGrade(key)))} 문법 · ` : cu && UNIT_GRAM[cu.id] && UNIT_GRAM[cu.id].includes(key) ? `단원 ${g.ui + 1}(${esc(cu.t)}) 주제와 함께 · ` : ""}${sn}/${xs.length}문장 훈련${tr ? ` · 복습 중 ${tr}` : ""}${gramToday() && gramToday().key === key ? ' · <b>오늘 배우는 문법</b>' : ""}</p>`; })()}
      <div class="visual">${visual}</div>
      <div class="row" style="margin-top:12px"><button class="btn primary" id="trQuiz" style="flex:1">✍️ 영작 퀴즈 ${items.length}문장</button><button class="btn" id="trMore">＋ AI 새 문장</button></div>
      <div id="trQ"></div>
    </div>
    <div class="card" id="trList">${items.map((it, i) => `<div class="item" id="ex-${i}"><div class="en">${tappable(it.en, isTense ? it.hl : "", it.ko)}</div><div class="ko">${esc(it.ko)}</div>
      ${isVerb ? `<div class="small muted" style="margin-top:4px">${esc(it.note || "")}</div>` : isTense ? "" : partsHtml(it.parts)}
      <div class="acts">${sayBtns(it.en)}${ygBtn(ygPhraseOf(it))}${starBtn({ en: it.en, ko: it.ko, key: isVerb ? set.v : isTense ? it.hl || "" : "", keyKo: isTense ? set.ko : it.note || "", src: isVerb ? "동사 " + set.v : set.name })}</div></div>`).join("")}</div>`;
  [...$("#trSeg").children].forEach((b) => b.classList.toggle("on", b.dataset.m === trainMode));
  $("#trSeg").onclick = (e) => { const b = e.target.closest("button"); if (b) { trainMode = b.dataset.m; renderTrain(v); } };
  $("#trChips").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; if (isVerb) verbPick = b.dataset.k; else if (isTense) tensePick = b.dataset.k; else formPick = +b.dataset.k; renderTrain(v); };
  v.querySelectorAll("[data-ex]").forEach((a) => (a.onclick = (e) => { e.preventDefault(); const el = $("#ex-" + a.dataset.ex); if (el) { el.scrollIntoView({ behavior: "smooth", block: "center" }); el.classList.add("flash"); setTimeout(() => el.classList.remove("flash"), 1200); } }));
  const hint = isVerb ? set.v + " 사용" : isTense ? `${set.name} (${set.form})` : set.name;
  $("#trQuiz").onclick = () => {
    $("#trList").hidden = true;
    quiz($("#trQ"), items.map((it) => ({ ko: it.ko, en: it.en, hint })), {
      kind: "drill", src: isVerb ? "동사 " + set.v : set.name, target: isVerb ? `the basic verb "${set.v}"` : isTense ? `${set.name} (${set.form})` : `English sentence pattern ${set.name}`,
      onEach: (_, ok) => { const t = { ...trainStat(key) }; t.n++; if (ok) t.ok++; t.at = today(); S.train[key] = t; save(); },
      onDone: () => renderTrain(v),
    });
  };
  $("#trMore").onclick = async () => {
    const b = $("#trMore"); b.disabled = true; b.innerHTML = '<span class="spinner"></span>';
    try {
      const x = await ai("drill", { kind: mode, item: isVerb ? set.v : isTense ? `${set.ko} — ${set.form}` : `${set.n}형식` });
      const add = (x.items || []).filter((i) => i.en && i.ko).map((i) => ({ en: i.en, ko: i.ko, note: i.note || "", parts: i.parts || "", hl: i.hl || "" }));
      S.done["ai:" + extraKey] = [...add, ...extra].slice(0, 30); save(); renderTrain(v); toast(`새 문장 ${add.length}개 추가`);
    } catch (e) { toast(e.message); b.disabled = false; b.textContent = "＋ AI 새 문장"; }
  };
}

// 복습·보관함
/** 저장 문장 한 줄 아래에 붙는 복습 상태: 다음 복습일·정답 횟수 / 복습 제외 */
function svRvLine(sv) {
  if (!String(sv.ko || "").trim()) return `<div class="small muted">뜻이 없어 복습에는 안 나와요</div>`;
  const w = savedReviewOf(sv);
  if (!w) return `<div class="row small muted" style="gap:6px">복습 제외 중 <button class="act" data-svrv="${sv.id}" data-on="1">복습에 다시 넣기</button></div>`;
  const st = rvStats(w), when = w.due <= today() ? "오늘" : w.due;
  return `<div class="row small muted" style="gap:6px">🔁 다음 복습 ${esc(when)} · ${st.reps ? `정답 ${st.okc}/${st.reps}회` : "아직 복습 전"} <button class="act" data-svrv="${sv.id}" data-on="0">복습 제외</button></div>`;
}
// ── 단어 복습: 담을 때 본 문장에 빈칸을 뚫어 묻고, 맞힐수록 간격을 늘림(내일 → 3 → 7 → 14 → 30 → 60일 → 다 외움). AI 없이 채점 ──
const WORD_CAP = 10;
const wdNext = (w) => w.due || addDays((w.at || "2026-01-01").slice(0, 10), 1);   // 간격 복습이 생기기 전에 담은 단어는 담은 다음 날부터
/** 오늘 물어볼 단어(뜻이 있는 것만). 지난번에 틀린 것 → 오래 밀린 것 순서 */
const wordsDue = () => S.words.filter((w) => w.ko && !w.mastered && wdNext(w) <= today()).sort((a, b) => (b.lastOk === false) - (a.lastOk === false) || wdNext(a).localeCompare(wdNext(b)) || (b.at || "").localeCompare(a.at || ""));
const wordItems = () => wordsDue().slice(0, Math.max(0, WORD_CAP - (todayH().wordq || 0)));
/** 예문 속에서 그 단어가 쓰인 자리 [{ i 시작, t 쓰인 꼴 }]. 담은 꼴이 없으면 같은 낱말의 다른 꼴(reckon → reckons)을 찾음 */
function wordHits(w) {
  const en = String(w.ex || ""), out = []; if (!en) return out;
  const fs = [...new Set([w.w, ...(w.f || []), w.w.replace(/^(be|to) /, "")].map((k) => k.replace(/[^a-z' -]/g, "").trim()))].filter((k) => k.length > 1 || k === "i" || k === "a").sort((a, b) => b.length - a.length); if (!fs.length) return out;
  const re = new RegExp("(^|[^A-Za-z'’-])(" + fs.map((k) => k.replace(/'/g, "['’]").replace(/[ -]+/g, "[ -]+")).join("|") + ")(?![A-Za-z-])", "gi");
  for (let m; (m = re.exec(en)); ) { out.push({ i: m.index + m[1].length, t: m[2] }); re.lastIndex = m.index + m[1].length + m[2].length; }
  if (!out.length && !/\s/.test(w.w)) for (const m of en.matchAll(WORD_RE)) if (bases(m[0].toLowerCase()).has(w.w)) out.push({ i: m.index, t: m[0] });
  return out;
}
/** 문제 하나: 예문에 그 단어가 딱 한 번 나오면 빈칸, 아니면 뜻만 보고 쓰기. 뜻 안에 답이 영어로 적혀 있으면 가림 */
function wordAsk(w) {
  const h = wordHits(w), one = h.length === 1, ans = one ? h[0].t : w.w, hide = (t) => [ans, w.w].filter((k) => k.length > 2).reduce((x, k) => x.replace(new RegExp(k.replace(/[^A-Za-z' -]/g, ".").replace(/'/g, "."), "gi"), "○○"), String(t || ""));
  return { id: w.id, w: w.w, f: w.f || [], ans, ko: hide(w.ko), en: one ? w.ex : "", exKo: one ? hide(w.exKo) : "", i: one ? h[0].i : 0 };
}
/** 글자 하나 차이(빠짐·더 있음·바뀜·자리 바꿈)인지 */
function oneOff(a, b) {
  if (a === b || Math.abs(a.length - b.length) > 1) return false; let i = 0; while (i < a.length && a[i] === b[i]) i++;
  const x = a.slice(i), y = b.slice(i); return x.slice(1) === y || x === y.slice(1) || x.slice(1) === y.slice(1) || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}
/** 쓴 답 보기: "ok" 맞음 · "form" 같은 낱말인데 이 자리에 맞는 꼴이 아님 · "typo" 철자 하나 차이 · "" 틀림 */
function wordCheck(q, got) {
  const a = norm(q.ans), g = norm(got); if (!g) return ""; if (a === g || similarity(a, g) === 100) return "ok";
  const A = a.split(" "), G = g.split(" "); if ([q.w, ...q.f].some((k) => norm(k) === g)) return q.en ? "form" : "ok";
  if (A.length === G.length && A.every((t, i) => t === G[i] || [...bases(t)].some((x) => bases(G[i]).has(x)))) return "form";
  return a.replace(/'/g, "") === g.replace(/'/g, "") || (a.length >= 5 && oneOff(a, g)) ? "typo" : "";
}
/** 결과 저장. step 0 = 힌트를 봤거나 다시 써서 맞힘 → 같은 간격으로 한 번 더 */
function wordResult(id, ok, step = 1) {
  const w = S.words.find((x) => x.id === id); if (!w) return null;   // 동기화로 목록이 바뀌어도 id 로 다시 찾음
  Object.assign(w, { reps: (w.reps || 0) + 1, okc: (w.okc || 0) + (ok ? 1 : 0), streak: ok ? (w.streak || 0) + 1 : 0, last: today(), lastOk: ok, box: ok ? (w.box || 0) + step : 0, upd: nowIso() });
  if (w.box >= SRS.length) { w.mastered = true; w.due = "9999-12-31"; } else w.due = addDays(today(), SRS[w.box]);
  log("wordq"); if (ok) log("wordq_ok"); save(); return w;
}
const wdWhen = (w) => (!w.ko ? "뜻을 찾는 중" : w.mastered ? "다 외움 ✓" : wdNext(w) <= today() ? "오늘" : whenTxt(wdNext(w)));
/** 단어 복습 창. more: 하루 몫을 넘겨 10개 더 */
function wordQuiz(more) {
  const list = (more ? wordsDue().slice(0, WORD_CAP) : wordItems()).map(wordAsk); if (!list.length) return toast("오늘 물어볼 단어가 없어요");
  const n = list.length, bad = []; let i = 0, okN = 0;
  openSheet(`<h2>단어 복습</h2><div id="wqBox"></div>`); sheetDone = wordDone;
  const gap = (q, open) => `<span class="wq-gap" role="img" aria-label="빈칸">${q.ans.split(/(\s+)/).map((t) => (/\S/.test(t) ? `<span>${[...t].map((c, k) => (k < Math.max(1, open ? Math.ceil(t.length / 2) : 1) || !/[A-Za-z]/.test(c) ? esc(c) : "_")).join("")}</span>` : " ")).join("")}</span>`;
  const ask = () => {
    const box = $("#wqBox"); if (!box) return; const q = list[i]; let hint = false, tries = 0;
    const sent = () => (q.en ? wrapWords(q.en.slice(0, q.i)) + gap(q, hint) + wrapWords(q.en.slice(q.i + q.ans.length)) : gap(q, hint));
    box.innerHTML = `<div class="row spread small muted"><span>${q.again ? "틀린 단어 한 번 더" : `${i + 1} / ${n}`}</span><span>${okN ? `맞힘 ${okN}` : ""}</span></div><div class="quiz-prog"><i style="width:${(Math.min(i, n) / n) * 100}%"></i></div>
      <div class="card wq"><div class="wq-k">${esc(q.ko)}</div><div class="en wq-s" id="wqS"${q.en ? ` data-en="${esc(q.en)}" data-ko="${esc(q.exKo)}" data-mask="${q.i},${q.ans.length}"` : ""}>${sent()}</div>${q.exKo ? `<div class="ko">${esc(q.exKo)}</div>` : ""}
      <form id="wqF"><input class="text en" id="wqIn" lang="en" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done" aria-label="빈칸에 들어갈 영어" placeholder="빈칸에 들어갈 영어"><button class="btn primary">확인</button></form>
      <p class="small" id="wqMsg" role="status"></p><div class="acts"><button type="button" class="act" id="wqHint">힌트</button><button type="button" class="act" id="wqSkip">모르겠어요</button></div></div>`;
    const inp = $("#wqIn"); inp.focus({ preventScroll: true });
    $("#wqHint").onclick = () => { hint = true; $("#wqS").innerHTML = sent(); $("#wqHint").disabled = true; inp.focus({ preventScroll: true }); };
    $("#wqSkip").onclick = () => done(q, false, "", 0);
    $("#wqF").onsubmit = (e) => {
      e.preventDefault(); const t = inp.value.trim(), msg = $("#wqMsg"); if (!t) return; if (isKo(t)) { msg.textContent = "영어로 써 주세요."; return; }
      const r = wordCheck(q, t); if (r === "ok") return done(q, true, t, hint || tries ? 0 : 1);
      if (r && !tries) { tries = 1; msg.textContent = r === "typo" ? "거의 맞았어요. 철자 하나를 다시 보세요." : `단어는 맞아요. ${q.en ? "이 자리에 맞는 꼴로" : "기본 꼴로"} 다시 써 보세요.`; inp.focus({ preventScroll: true }); return; }
      done(q, false, t, 0);
    };
  };
  const done = (q, ok, got, step) => {
    const w = q.again ? S.words.find((x) => x.id === q.id) : wordResult(q.id, ok, step); if (ok && !q.again) okN++; if (!ok) { if (!q.again) bad.push(q); if (!q.again) list.push({ ...q, again: true }); }
    const box = $("#wqBox"); if (!box) return; const last = i + 1 >= list.length;
    $(".wq", box).innerHTML = `<div class="row spread"><b class="wq-r ${ok ? "ok" : "no"}">${ok ? "맞았어요" : "다시 볼 단어예요"}</b>${w && !q.again ? `<span class="tag ${ok ? "good" : "bad"}">${w.mastered ? "다 외웠어요" : `${wdWhen(w)} 다시`}</span>` : ""}</div>
      <div class="wq-a"><b class="en">${esc(q.w)}</b> <span>${esc(w?.ko || q.ko)}</span></div>
      ${q.en ? `<div class="en wq-s" data-en="${esc(q.en)}" data-ko="${esc(w?.exKo || "")}">${wrapWords(q.en.slice(0, q.i))}<mark class="key">${wrapWords(q.ans)}</mark>${wrapWords(q.en.slice(q.i + q.ans.length))}</div>${w?.exKo ? `<div class="ko">${esc(w.exKo)}</div>` : ""}` : ""}
      ${!ok && got ? `<p class="small fx-old" style="margin:6px 0 0"><span class="muted">내 답</span> <del class="dw-miss">${esc(got)}</del></p>` : ""}${ok && !step && !q.again ? '<p class="small muted" style="margin:6px 0 0">힌트를 보거나 다시 써서 맞힌 단어는 같은 간격으로 한 번 더 나와요.</p>' : ""}
      <div class="acts"><button type="button" class="act" data-say="${esc(q.en || q.w)}">🔊 듣기</button><button type="button" class="act" data-say="${esc(q.en || q.w)}" data-slow="1">🐢 천천히</button>${w && !w.mastered ? '<button type="button" class="act" id="wqStop" style="margin-left:auto">이제 그만 묻기</button>' : ""}</div>
      <button type="button" class="btn primary big" id="wqNext" style="margin-top:12px">${last ? "결과 보기" : "다음"}</button>`;
    if ($("#wqStop")) $("#wqStop").onclick = () => { const r = S.words.find((x) => x.id === q.id); if (r) { Object.assign(r, { mastered: true, due: "9999-12-31", upd: nowIso() }); save(); } for (let k = list.length - 1; k > i; k--) if (list[k].id === q.id) list.splice(k, 1); $("#wqStop").outerHTML = '<span class="small muted" style="margin-left:auto">앞으로 묻지 않을게요</span>'; };
    $("#wqNext").onclick = () => { i++; i < list.length ? ask() : end(); }; $("#wqNext").focus({ preventScroll: true });
    if (ok) speak(q.en || q.w);
  };
  const end = () => {
    const rest = wordsDue().length, box = $("#wqBox"); if (!box) return;
    box.innerHTML = `<div class="card" style="text-align:center"><div class="wq-end">${n}개 중 <b>${okN}개</b> 맞혔어요</div>${bad.length ? `<p class="small muted" style="margin:4px 0 8px">틀린 단어는 내일 다시 나와요.</p><div class="wq-bad">${bad.map((q) => `<div><b class="en">${esc(q.w)}</b> <span class="small muted">${esc(q.ko)}</span></div>`).join("")}</div>` : `<p class="small muted" style="margin:4px 0 0">맞힌 단어는 점점 더 뜸하게 나와요.</p>`}</div>
      <div class="row">${rest ? `<button class="btn" id="wqMore" style="flex:1">${Math.min(rest, WORD_CAP)}개 더</button>` : ""}<button class="btn primary" data-close style="flex:1">닫기</button></div>`;
    if ($("#wqMore")) $("#wqMore").onclick = () => wordQuiz(true);
  };
  ask();
}
/** 단어 복습 창을 닫은 뒤: 뒤 화면의 숫자를 새로. 복습 문장을 푸는 중이면 그 문제는 건드리지 않음 */
function wordDone() {
  if ($("#rvQ") && !$("#rvGo")) { const r = $(".wq-row"); if (r) r.outerHTML = wordRowHtml(); dueBadge(); return; }
  const y = window.scrollY; render(); window.scrollTo(0, y);
}
/** 단어 탭 맨 위: 오늘 단어 수, 시작 단추, 단계별 막대 */
function wordTopHtml() {
  const ko = S.words.filter((w) => w.ko); if (!ko.length) return ""; const now = wordItems().length, over = wordsDue().length, did = todayH().wordq || 0;
  const labels = ["1일", "3일", "7일", "14일", "30일", "60일", "외움 ✓"], cnt = labels.map((_, b) => ko.filter((w) => (b === SRS.length ? w.mastered : !w.mastered && (w.box || 0) === b)).length), mx = Math.max(1, ...cnt);
  return `<div class="card"><div class="row spread"><h3>${now ? `오늘 단어 ${now}개` : did ? `오늘 단어 ${did}개 완료` : "오늘 물어볼 단어가 없어요"}</h3><span class="small muted">하루 ${WORD_CAP}개</span></div>
    <p class="small muted" style="margin:4px 0 10px">담을 때 본 문장에 빈칸을 뚫어 물어요. 맞힐수록 뜸하게, 틀리면 내일 다시 나와요.</p>
    ${now ? `<button class="btn primary big" data-wq>단어 복습 시작</button>` : over ? `<button class="btn" style="width:100%" data-wq="more">${Math.min(over, WORD_CAP)}개 더 하기</button>` : ""}
    ${ko.some((w) => w.reps) ? `<div class="bars7 wd-st" role="img" aria-label="간격별 단어 수: ${labels.map((l, b) => `${l} ${cnt[b]}개`).join(", ")}">${cnt.map((c, b) => `<div${b === SRS.length ? ' class="ok"' : ""}><b class="small">${c}</b><i style="height:${(c / mx) * 44 + 3}px"></i><span>${labels[b]}</span></div>`).join("")}</div><p class="small muted" style="margin:4px 0 0">다음에 물어볼 때까지의 간격별 단어 수</p>` : ""}</div>`;
}
/** 복습 탭: 오늘 단어 한 줄 */
const wordRowHtml = () => { const n = wordItems().length; return n ? `<div class="card row spread wq-row"><div><h3>오늘 단어 ${n}개</h3><div class="small muted">빈칸에 맞는 영어 쓰기</div></div><button class="btn primary" data-wq>시작</button></div>` : ""; };

// ── 복습 문장 표시(오늘 복습·전체 목록이 같이 씀) ──
const rvBad = (w) => { const st = rvStats(w); return st.miss >= 2 && st.miss > st.okc; };
const rvTag = (w) => { const st = rvStats(w); return w.mastered ? `<span class="rvtag good">다 익힘 ✓</span>` : st.reps === 0 ? `<span class="rvtag new">처음</span>` : rvBad(w) ? `<span class="rvtag bad">자주 틀림</span>` : st.streak >= 3 ? `<span class="rvtag good">연속 ${st.streak}번 정답</span>` : ""; };
const whenTxt = (d) => { const n = dayNum(d) - dayNum(today()); return n <= 0 ? "오늘" : n === 1 ? "내일" : n < 7 ? `${n}일 뒤` : mmdd(d); };

// ── 복습 문장 목록: 찾기·거르기, 짧은 줄을 누르면 펼쳐짐 ──
const RV = { q: "", f: "all", n: 20, open: new Set() };
const byDue = (a, b) => a.due.localeCompare(b.due) || rvPriority(b) - rvPriority(a), byNew = (a, b) => (b.at || "").localeCompare(a.at || "");
const RV_F = [["all", "전체", (w) => !w.mastered, byDue], ["bad", "자주 틀림", (w) => !w.mastered && rvBad(w), (a, b) => rvStats(b).miss - rvStats(a).miss || byDue(a, b)], ["new", "처음", (w) => !w.mastered && !rvStats(w).reps, byNew],
  ["check", NC_SRC, (w) => !w.mastered && w.src === NC_SRC, byNew], ["saved", "저장", (w) => !w.mastered && w.saved, byDue], ["done", "다 익힘", (w) => w.mastered, (a, b) => (b.last || "").localeCompare(a.last || "")]];
function rvListHtml() {
  const all = S.wrong.filter((w) => !w.del); if (!all.length) return "";
  const cnt = Object.fromEntries(RV_F.map(([k, , fit]) => [k, all.filter(fit).length])); if (!cnt[RV.f]) RV.f = "all";
  return `<div class="card" id="rvAll"><div class="row spread"><h3>복습 문장 ${cnt.all}</h3><button class="act" id="rvNote">실수 노트</button></div>
    <input class="text" id="rvFind" type="search" enterkeyhint="search" autocomplete="off" placeholder="영어나 한국어로 찾기" aria-label="복습 문장 찾기" value="${esc(RV.q)}">
    <div class="chips" id="rvChips">${RV_F.filter(([k]) => k === "all" || cnt[k]).map(([k, t]) => `<button type="button" class="chip" data-rf="${k}">${t} <small>${cnt[k]}</small></button>`).join("")}</div>
    <div id="rvRows"></div></div>`;
}
const rvRowHtml = (w) => { const now = !w.mastered && w.due <= today() && hasKo(w);   // 오늘 풀 문장의 영어는 눌러야 보이게(정답이 먼저 보이지 않게)
  return `<details class="rvi" data-rvi="${esc(w.id)}"${RV.open.has(w.id) ? " open" : ""}><summary><span class="rvi-t"><span class="rvi-ko">${hasKo(w) ? `<span data-wko="${esc(w.id)}">${esc(w.ko)}</span>` : '<span class="muted">뜻을 찾는 중이에요</span>'}</span><span class="rvi-en${now ? "" : " en"}">${now ? "영어는 누르면 보여요" : esc(w.en)}</span></span><span class="rvi-r">${w.mastered ? "" : `<b>${whenTxt(w.due)}</b>`}${rvTag(w) || (w.saved ? '<span class="rvtag">☆ 저장</span>' : "")}</span></summary><div class="rvi-b">${RV.open.has(w.id) ? rvMoreHtml(w) : ""}</div></details>`; };
/** 펼친 줄: 문장 전체, 내 답(고칠 말 표시), 이유, 기록, 빼기 */
function rvMoreHtml(w) {
  const st = rvStats(w), m = String(w.mine || "").trim(), to = w.fix || [w.natural, w.en].filter(Boolean).sort((a, b) => similarity(b, m) - similarity(a, m))[0] || w.en, mine = m && !(similarity(m, w.en) === 100);
  return `<div class="en">${tappable(w.en, "", w.ko)}</div>${mine ? `<div class="small rvi-m"><span class="muted">${w.manual ? "처음 쓴 문장" : "내 답"}</span> <span class="en fx-old" data-en="${esc(isKo(m) ? w.en : to)}" data-ko="${esc(w.ko)}">${isKo(m) ? esc(m) : fixMarks(m, to).old}</span></div>` : ""}
    ${w.why && !looksBroken(w.why) ? `<div class="small rvi-m">💡 ${esc(w.why)}</div>` : ""}
    <div class="small muted rvi-m">${st.reps ? `정답 ${st.okc}/${st.reps}회` : "아직 복습 전"}${w.at ? ` · ${mmdd(w.at.slice(0, 10))}에 넣음` : ""}${w.src ? ` · ${esc(w.src)}` : ""}</div>
    <div class="acts"><button class="act" data-say="${esc(w.en)}">🔊 듣기</button><button class="act" data-say="${esc(w.en)}" data-slow="1">🐢 천천히</button><button class="act" style="margin-left:auto" data-delw="${esc(w.id)}">${w.saved ? "복습에서 빼기" : "삭제"}</button></div>`;
}
/** 목록만 다시 그림(찾는 칸은 그대로 두어 한글 입력이 끊기지 않게) */
function rvRows() {
  const box = $("#rvRows"); if (!box) return;
  const [, , fit, sort] = RV_F.find(([k]) => k === RV.f), q = norm(RV.q), k = RV.q.replace(/\s+/g, ""), find = (w) => (q && norm(w.en).includes(q)) || (isKo(k) && String(w.ko || "").replace(/\s+/g, "").includes(k));
  const list = S.wrong.filter((w) => !w.del && (fit(w) || (k && RV.f === "all")) && (!k || find(w))).sort((a, b) => !!a.mastered - !!b.mastered || sort(a, b));   // '전체'에서 찾을 때는 다 익힌 문장도 함께
  for (const c of $("#rvChips").children) { const on = c.dataset.rf === RV.f; c.classList.toggle("on", on); c.setAttribute("aria-pressed", on); }
  box.innerHTML = (k ? `<p class="small muted" role="status" style="margin:2px 0">${list.length ? `${list.length}문장 찾았어요` : "찾는 문장이 없어요"}</p>` : "") + list.slice(0, RV.n).map(rvRowHtml).join("") + (list.length > RV.n ? `<button class="btn" id="rvMore" style="width:100%;margin-top:10px">더 보기 (${list.length - RV.n})</button>` : "");
  if ($("#rvMore")) $("#rvMore").onclick = () => { const at = RV.n; RV.n += 30; rvRows(); $$("#rvRows summary")[at]?.focus({ preventScroll: true }); };
}
function rvListBind(v) {
  if (!$("#rvAll")) return; rvRows(); $("#rvNote").onclick = () => mistakeSheet();
  $("#rvFind").oninput = (e) => { RV.q = e.target.value.trim(); RV.n = 20; rvRows(); };
  $("#rvChips").onclick = (e) => { const b = e.target.closest("[data-rf]"); if (b) { RV.f = b.dataset.rf; RV.n = 20; rvRows(); } };
  const box = $("#rvRows");
  box.addEventListener("toggle", (e) => { const d = e.target, id = d.dataset?.rvi, w = id && S.wrong.find((x) => x.id === id); if (!w) return; if (d.open) { RV.open.add(id); const b = $(".rvi-b", d); if (!b.innerHTML) b.innerHTML = rvMoreHtml(w); } else RV.open.delete(id); }, true);
  box.onclick = (e) => {
    const b = e.target.closest("[data-delw]"); if (!b) return; const w = S.wrong.find((x) => x.id === b.dataset.delw);
    if (w?.saved) for (const sv of S.saved) if (norm(sv.en) === norm(w.en)) { sv.noRv = true; sv.upd = nowIso(); }   // 저장은 두고 복습에서만 뺌
    S.wrong = S.wrong.filter((x) => x.id !== b.dataset.delw); RV.open.delete(b.dataset.delw); save(); toast(w?.saved ? "복습에서 뺐어요 (저장은 그대로)" : "복습 문장을 지웠어요");
    if ($("#rvQ") && !$("#rvGo")) rvRows(); else { const y = scrollY; renderVault(v); scrollTo(0, y); }   // 푸는 중이면 문제는 그대로 둠
  };
}

// ── 복습 예보(앞으로 2주)와 주별 정답률 ──
/** 하루 목표까지 하고 남으면 다음 날로 밀림. [{ d, n 그날 새로 나올 문장, from 밀려온 문장, act 하는 몫, left 남는 몫 }] */
function rvForecast(days = 14) {
  const t0 = today(), by = {}; let from = 0;
  for (const w of S.wrong) if (!w.del && !w.mastered && hasKo(w)) { const d = w.due <= t0 ? t0 : w.due; by[d] = (by[d] || 0) + 1; }
  return [...Array(days)].map((_, k) => { const d = addDays(t0, k), n = by[d] || 0, act = Math.min(k ? REVIEW_DAILY_CAP : reviewLeftToday(), from + n), r = { d, n, from, act, left: from + n - act }; from = r.left; return r; });
}
const WDAY = ["일", "월", "화", "수", "목", "금", "토"], wday = (d) => WDAY[new Date(d + "T12:00:00Z").getUTCDay()];
/** 최근 8주(월요일 시작) 복습 정답률. 정답 수는 2026-11-25부터 기록. 5문장 미만인 주는 r = null */
function accWeeks() {
  const t0 = today(), mon = weekStart(), xs = [...Array(8)].map((_, k) => {
    const m = addDays(mon, (k - 7) * 7), days = [...Array(7)].map((_, j) => addDays(m, j)).filter((d) => d >= "2026-11-25" && d <= t0), sum = (f) => days.reduce((a, d) => a + ((S.history[d] || {})[f] || 0), 0), n = sum("review"), ok = Math.min(n, sum("review_ok"));
    return { m, end: addDays(m, 6) < t0 ? addDays(m, 6) : t0, n, ok, r: n >= WT_MIN ? Math.round((ok / n) * 100) : null };
  });
  const a = xs.findIndex((x) => x.r != null); return a < 0 ? [] : xs.slice(Math.min(a, 4));
}
const FC = { d: 0, w: -1 };
function fcHtml() {
  const f = rvForecast(), all = f.reduce((a, x) => a + x.n, 0), wk = accWeeks(), got = wk.filter((x) => x.r != null); if (!all && got.length < 2) return "";
  const max = Math.max(REVIEW_DAILY_CAP, ...f.map((x) => x.act + x.left)), late = f.filter((x) => x.left), last = late[late.length - 1], H = (n) => (n / max) * 100, md = (d) => `${+d.slice(5, 7)}/${+d.slice(8)}`;
  const say = !all ? "앞으로 2주 안에 잡힌 복습이 없어요." : !last ? "앞으로 2주 동안 밀리는 날이 없어요." : last.d === f[f.length - 1].d ? `하루 ${REVIEW_DAILY_CAP}문장씩 해도 2주 뒤에 <b>${last.left}문장</b>이 남아요.` : `하루 ${REVIEW_DAILY_CAP}문장씩 하면 <b>${mmdd(addDays(last.d, 1))}</b>에 밀린 문장이 없어져요.`;
  const xy = wk.map((x, i) => [((i + 0.5) / wk.length) * 100, x.r]), runs = []; for (const [x, y] of xy) { if (y == null) runs.push([]); else (runs[runs.length - 1] || (runs.push([]), runs[0])).push(`${x.toFixed(2)},${(100 - y).toFixed(1)}`); }
  return `<div class="card" id="fcCard"><div class="row spread"><h3>복습 예보</h3><span class="small muted fc-k"><i class="fc-act"></i>하는 몫 <i class="fc-left"></i>밀리는 몫</span></div>
    <p class="small" style="margin:4px 0 0">${say}</p>
    <div class="fc" id="fcBars"><span class="fc-cap" style="bottom:${H(REVIEW_DAILY_CAP)}%"><small>${REVIEW_DAILY_CAP}</small></span>${f.map((x, i) => `<button type="button" data-fc="${i}" aria-label="${mmdd(x.d)} ${wday(x.d)}요일, 하는 몫 ${x.act}문장, 밀리는 몫 ${x.left}문장"><span class="fc-b">${x.left ? `<i class="fc-left" style="height:${H(x.left)}%"></i>` : ""}<i class="fc-act" style="height:${H(x.act)}%"></i></span></button>`).join("")}</div>
    <div class="fc-x" aria-hidden="true">${f.map((x, i) => `<em>${i ? wday(x.d) : "오늘"}</em>`).join("")}</div>
    <p class="small fc-d" id="fcD" aria-live="polite"></p>
    <p class="small muted" style="margin:2px 0 0">지금 정해진 날짜로 센 거예요. 그사이 틀려서 다시 나올 문장은 빠져 있어요.</p>
    ${got.length > 1 ? `<div class="fc-w"><b class="small">주별 복습 정답률</b><div class="ac" id="acPlot" role="group" aria-label="주별 복습 정답률"><span class="ac-g" style="bottom:100%"><small>100%</small></span><span class="ac-g" style="bottom:50%"><small>50%</small></span><span class="ac-g" style="bottom:0"></span>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${runs.filter((r) => r.length > 1).map((r) => `<polyline points="${r.join(" ")}"/>`).join("")}</svg>
      ${wk.map((x, i) => (x.r == null ? "" : `<button type="button" data-ac="${i}" style="left:${xy[i][0]}%;bottom:${x.r}%" aria-label="${md(x.m)}부터 ${md(x.end)}까지 ${x.n}문장 중 ${x.ok}문장 정답, ${x.r}%"><i></i></button>`)).join("")}</div>
      <div class="fc-x ac-x" aria-hidden="true">${wk.map((x, i) => `<em>${i === wk.length - 1 ? "이번 주" : i % 2 === (wk.length - 1) % 2 ? md(x.m) : ""}</em>`).join("")}</div>
      <p class="small fc-d one" id="acD" aria-live="polite"></p></div>` : ""}</div>`;
}
function fcBind() {
  if (!$("#fcCard")) return; const f = rvForecast(), wk = accWeeks(), md = (d) => `${+d.slice(5, 7)}/${+d.slice(8)}`;
  const day = (i) => { FC.d = i; const x = f[i]; $$("#fcBars [data-fc]").forEach((b, k) => b.classList.toggle("on", k === i));
    $("#fcD").innerHTML = `<b>${i ? `${mmdd(x.d)} (${wday(x.d)})` : "오늘"}</b> ${x.n + x.from ? `${i ? "새로 나올" : "할"} ${x.n}문장${x.from ? ` + 밀려온 ${x.from}문장` : ""}${!i && !x.act && x.left ? " → 오늘 목표는 끝, 더 안 하면 다음 날로" : x.left ? ` → ${x.act}문장 하고 <b>${x.left}문장</b>은 다음 날로` : x.from || !i ? " → 모두 할 수 있어요" : ""}` : i ? "나올 문장이 없어요" : "할 문장이 없어요"}`; };
  const week = (i) => { const x = wk[i]; if (!x || x.r == null) return; FC.w = i; $$("#acPlot [data-ac]").forEach((b) => b.classList.toggle("on", +b.dataset.ac === i)); $("#acD").innerHTML = `<b>${md(x.m)}~${md(x.end)}</b> ${x.n}문장 중 ${x.ok}문장 정답 <b>${x.r}%</b>`; };
  const on = (sel, key, fn) => { const el = $(sel); if (!el) return; const go = (e) => { const b = e.target.closest(`[data-${key}]`); if (b) fn(+b.dataset[key]); }; el.onclick = go; el.onpointerover = (e) => e.pointerType === "mouse" && go(e); el.addEventListener("focusin", go); };
  on("#fcBars", "fc", day); on("#acPlot", "ac", week); day(0); let k = wk.length - 1; while (k >= 0 && wk[k].r == null) k--; if ($("#acD")) week(k);
}

let vaultMode = "due", vaultQ = "";
/** 단어장 줄의 예문 안에서 그 단어가 실제로 쓰인 꼴(형광펜 자리) */
const wordIn = (w) => [w.w, ...(w.f || [])].map((k) => (new RegExp(`(^|[^a-z'])(${k.replace(/[^a-z' -]/g, "")})(?![a-z])`, "i").exec(w.ex) || [])[2]).find(Boolean) || "";
function renderVault(v) {
  const due = dueItems();
  const scns = [...S.scenarios.filter((s) => !s.del), ...SCENARIOS.filter((s) => S.done["fav:" + s.id])];
  const q = norm(vaultQ);
  const f = (arr, keys) => !q ? arr : arr.filter((x) => keys.some((k) => norm(x[k]).includes(q) || String(x[k] || "").includes(vaultQ)));
  v.innerHTML = `
    <div class="seg scroll" id="vSeg"><button data-m="due">복습 ${due.length ? `(${due.length})` : ""}</button><button data-m="saved">저장 문장</button><button data-m="expr">표현</button><button data-m="speakrec">발음</button><button data-m="scn">시나리오</button><button data-m="mono">독백</button><button data-m="words">단어${wordItems().length ? ` (${wordItems().length})` : ""}</button></div>
    ${vaultMode !== "due" && vaultMode !== "speakrec" ? `<input class="text" id="vSearch" placeholder="검색" value="${esc(vaultQ)}" style="margin:4px 0 8px">` : ""}
    <div id="vBody"></div>`;
  [...$("#vSeg").children].forEach((b) => b.classList.toggle("on", b.dataset.m === vaultMode));
  { const sg = $("#vSeg"), on = $(".on", sg); if (on) sg.scrollLeft = on.offsetLeft - sg.offsetLeft - (sg.clientWidth - on.offsetWidth) / 2; }   // 고른 칸이 늘 보이게
  $("#vSeg").onclick = (e) => { const b = e.target.closest("button"); if (b) { vaultMode = b.dataset.m; renderVault(v); } };
  if ($("#vSearch")) $("#vSearch").oninput = (e) => { vaultQ = e.target.value; clearTimeout(renderVault._t); renderVault._t = setTimeout(() => { renderVault(v); const s = $("#vSearch"); s.focus(); s.setSelectionRange(s.value.length, s.value.length); }, 250); };
  const body = $("#vBody");
  if (vaultMode === "due") {
    const total = allDue().length, doneToday = todayH().review || 0;
    const pushed = Math.max(0, total - due.length);
    const tag = (w) => (w.saved ? `<span class="rvtag">☆ 저장</span> ` : "") + rvTag(w);
    body.innerHTML = `<div class="card">${due.length ? `<div class="row spread"><h3>오늘 복습 ${due.length}문장</h3><span class="small muted">하루 목표 ${REVIEW_DAILY_CAP}문장</span></div>
        <p class="small muted" style="margin:4px 0 0">자주 틀린 문장 → 처음 보는 문장 → 오래 안 본 문장 순서로 나와요. 많이 맞힌 문장일수록 뒤로 가고 다음 복습까지 간격도 길어져요.${pushed ? ` 나머지 <b>${pushed}</b>문장은 끝낸 뒤 더 하거나 내일 이어서 해요.` : ""}</p>
        <div class="rvlist">${due.slice(0, 5).map((w) => `<div class="small">${tag(w)} <span data-wko="${esc(w.id)}">${esc(w.ko)}</span></div>`).join("")}${due.length > 5 ? `<div class="small muted">… 외 ${due.length - 5}문장</div>` : ""}</div>
        <div id="rvQ" style="margin-top:10px"><button class="btn primary big" id="rvGo">복습 시작</button></div>`
      : total ? `<h3>✅ 오늘 복습 ${doneToday}문장 완료!</h3><p class="small muted" style="margin:4px 0 0">하루 목표 ${REVIEW_DAILY_CAP}문장을 채웠어요. 남은 <b>${total}</b>문장은 지금 더 해도 되고, 그만하면 내일 이어서 나와요.</p>
        <div id="rvQ" class="row" style="margin-top:10px"><button class="btn primary big" id="rvGo" data-more="${REVIEW_DAILY_CAP}" style="flex:1;width:auto">${Math.min(total, REVIEW_DAILY_CAP)}문장 더 하기</button>${total > 5 ? `<button class="btn" data-more="5">5문장만</button>` : ""}</div>`
      : `<div class="empty">🎉 오늘 복습할 문장이 없어요.<br><span class="small">영작·퀴즈에서 틀린 문장, 저장한 문장(☆), 문장 옆 ‘＋ 복습’을 누른 문장, 문장 체크에 쓴 문장이 여기로 들어와요.</span></div>`}</div>
      ${wordRowHtml()}
      ${fcHtml()}
      ${S.wrong.some(koRough) || koJob ? `<div class="card" id="koCard"></div>` : ""}
      <div class="card">${ncBar("rvCheck")}<details id="rvAddBox"><summary><b>영어 문장 여러 개를 골라서 넣기</b></summary>
        <p class="small muted" style="margin:8px 0 6px">한 줄에 한 문장씩, 최대 10문장. AI가 뜻·문법·자연스러움을 검토하면 내 문장과 고친 문장 중에서 골라 넣어요.</p>
        <textarea class="text" id="rvAddIn" rows="4" placeholder="e.g. I'm keen to catch up sometime next week.&#10;Could you give me a hand with this?"></textarea>
        <div class="row" style="gap:6px;margin-top:6px"><button class="btn primary" id="rvAddGo">검토하기</button><span class="small muted" id="rvAddMsg"></span></div>
        <div id="rvAddOut"></div></details></div>
      ${rvListHtml()}`;
    if ($("#rvGo")) $("#rvQ").onclick = (e) => {   // 시작, 또는 목표를 채운 뒤 더 하기(data-more: 몇 문장)
      const b = e.target.closest("#rvGo, [data-more]"); if (!b) return;
      const box = $("#rvQ"), list = b.dataset.more ? allDue().slice(0, +b.dataset.more) : due; box.onclick = null; box.className = "";
      quiz(box, list.map((w) => ({ ko: w.ko, en: w.en, _ref: w })), { kind: "review", onDone: () => render() });
    };
    fcBind(); rvListBind(v);
    $("#rvAddGo").onclick = () => reviewAddCheck(v); ncBind("rvCheck");
    koPaint();
  } else if (vaultMode === "saved") {
    const list = f(S.saved, ["en", "ko", "src"]);
    body.innerHTML = list.length ? `<div class="row spread small muted" style="margin:0 2px"><span>${list.length}문장</span><span class="row" style="gap:6px"><button class="btn sm" id="svDict">🎧 받아쓰기</button><button class="btn sm" id="svQuiz">퀴즈</button></span></div><div id="svQ"></div><div class="card">${list.map((s) => `<div class="item"><div class="en">${tappable(s.en, s.key, s.ko)}</div><div class="ko">${esc(s.ko)}</div>${s.keyKo ? `<div class="keybox"><b>${esc(s.key)}</b> — ${esc(s.keyKo)} ${ygBtn(s.key)}${wdBtn(s.key, s.keyKo, s.en, s.ko)}</div>` : ""}<div class="acts">${sayBtns(s.en)}<span class="small muted" style="margin-left:auto">${esc(s.src || "")}</span><button class="act" data-dels="${s.id}">삭제</button></div>${svRvLine(s)}</div>`).join("")}</div>`
      : `<div class="card empty">☆ 저장·복습 버튼을 누른 문장이 여기에 모여요.</div>`;
    body.querySelectorAll("[data-dels]").forEach((b) => (b.onclick = () => {
      const sv = S.saved.find((s) => s.id === b.dataset.dels), w = sv && savedReviewOf(sv);
      if (w) { if (w.id === "sv:" + sv.id) S.wrong = S.wrong.filter((x) => x.id !== w.id); else { w.saved = false; w.upd = new Date().toISOString(); } }   // 틀려서 들어온 복습 문장은 남김
      S.saved = S.saved.filter((s) => s.id !== b.dataset.dels); save(); renderVault(v);
    }));
    body.querySelectorAll("[data-svrv]").forEach((b) => (b.onclick = () => {
      const sv = S.saved.find((s) => s.id === b.dataset.svrv); if (!sv) return;
      const w = savedReviewOf(sv), now = new Date().toISOString();
      if (b.dataset.on === "0") { if (w) { if (w.id === "sv:" + sv.id) S.wrong = S.wrong.filter((x) => x.id !== w.id); else { w.saved = false; w.upd = now; } } sv.noRv = true; toast("복습에서 뺐어요 (저장은 그대로)"); }
      else { sv.noRv = false; syncSavedReview(0); toast("복습에 다시 넣었어요"); }
      sv.upd = now; save(); renderVault(v);
    }));
    if ($("#svDict")) $("#svDict").onclick = () => {
      const pick = list.sort(() => Math.random() - 0.5).slice(0, 5);
      if (!pick.length) return toast("저장한 문장이 없어요");
      openSheet(`<h2>저장 문장 받아쓰기</h2><div id="svDQ"></div>`);
      runRoutine($("#svDQ"), pick.map((x) => ({ en: x.en, ko: x.ko, key: x.key, keyKo: x.keyKo, src: "받아쓰기 저장 문장" })), { mode: "dict", doneLabel: "닫기", onFinish: () => { closeSheet(); renderVault(v); } });
    };
    if ($("#svQuiz")) $("#svQuiz").onclick = () => { const pick = list.filter((s) => s.ko).sort(() => Math.random() - 0.5).slice(0, 10); if (!pick.length) return toast("한국어 해석이 있는 문장이 없어요"); $("#svQuiz").remove(); quiz($("#svQ"), pick.map((s) => ({ ko: s.ko, en: s.en })), { kind: "review_saved", src: "저장 문장" }); };
  } else if (vaultMode === "expr") {
    const list = f(Object.values(S.expr).map((e) => ({ ...e })), ["k", "ko"]).sort((a, b) => exprDone(a) - exprDone(b) || (b.seen || "").localeCompare(a.seen || ""));
    const done = list.filter((e) => exprDone(e) === STAGES.length).length;
    body.innerHTML = list.length ? `<div class="small muted" style="margin:0 2px 6px">저장한 핵심 표현 ${list.length}개 · 완전히 익힘 ${done}개 · 덜 익힌 표현이 위에 있어요. 듣고 받아쓰고, 따라 말하고, 영작에서 직접 쓰고, 복습을 통과하면 단계가 올라가요.</div><div class="card">${list.map((e) => `<div class="item"><div class="row spread"><b>${esc(e.k)}</b>${ygBtn(e.k)}</div><div class="ko">${esc(e.ko || "")}</div><div class="steps">${STAGES.map(([k, l]) => `<span class="step ${e[k] ? "on" : ""}">${l}</span>`).join("")}</div><div class="acts">${sayBtns(e.k)}</div></div>`).join("")}</div>`
      : `<div class="card empty">☆ 저장한 문장의 핵심 표현이 여기에 모여요.<br><span class="small">단계가 올라가는 걸 확인하며 '쓸 수 있는 표현'으로 만들어 보세요.</span></div>`;
  } else if (vaultMode === "speakrec") {
    const recs = Object.entries(S.speak).map(([k, r]) => ({ k, ...r }));
    if (!recs.length) { body.innerHTML = `<div class="card empty">스피킹에서 🎙 따라 말하기를 하면 문장별 일치율이 여기에 기록돼요.</div>`; }
    else {
      const bySc = {}; for (const r of recs) (bySc[r.sc] = bySc[r.sc] || { t: r.t, a: [] }).a.push(r);
      const low = recs.filter((r) => r.last < 70).sort((a, b) => a.last - b.last);
      body.innerHTML = `<div class="card"><h3>시나리오별 평균</h3>${Object.values(bySc).map((g) => { const avg = Math.round(g.a.reduce((x, r) => x + r.last, 0) / g.a.length), gain = Math.round(g.a.reduce((x, r) => x + r.last - r.first, 0) / g.a.length); return `<div class="wk" style="margin-top:8px"><div style="flex:1"><div class="row spread"><b class="small">${esc(g.t)}</b><span class="small muted">${avg}% · 첫 시도 대비 ${gain >= 0 ? "+" : ""}${gain}p · ${g.a.length}문장</span></div><div class="wk-bar"><i style="width:${avg}%"></i></div></div></div>`; }).join("")}</div>
        <div class="card"><h3>발음 다시 연습 <small class="muted">70% 미만 ${low.length}문장</small></h3>${low.length ? low.map((r) => `<div class="item"><div class="en">${tappable(r.en)}</div><div class="small muted" id="pr-${esc(r.k)}">최근 ${r.last}% · 최고 ${r.best}% · ${r.n}회</div><div class="acts">${sayBtns(r.en)}${rvBtn(r.en)}<button class="act" data-pr="${esc(r.k)}">🎙 다시 말하기</button></div></div>`).join("") : `<div class="empty">🎉 70% 미만인 문장이 없어요.</div>`}</div>`;
      body.onclick = async (e) => {
        const b = e.target.closest("[data-pr]"); if (!b) return;
        const r = S.speak[b.dataset.pr], out = document.getElementById("pr-" + b.dataset.pr); if (!r) return;
        out.innerHTML = '<span class="spinner"></span> 말해 보세요…';
        try {
          const h = await hearSentence(r.en, out); if (!h) return;
          const sc = allScenarios().find((x) => x.id === r.sc), i = r.i, best = h.score;
          shadowResult({ en: r.en, ko: sc && sc.lines[i] ? sc.lines[i].ko : "" }, h, "발음 연습 · " + (r.t || "").split(" — ")[0]);
          if (sc && sc.lines[i]) { const rec = recordSpeak(sc, i, best); out.innerHTML = `<span class="tag ${best >= 80 ? "good" : "bad"}">${best}%</span> 최고 ${rec.best}% · ${rec.n}회${hearHtml(h)}`; if (best >= 80) log("shadow"); }
          else out.innerHTML = `<span class="tag">${best}%</span>${hearHtml(h)}`;
        } catch (err) { out.textContent = err.message; }
      };
    }
  } else if (vaultMode === "scn") {
    const list = f(scns, ["title", "setting", "prompt"]);
    body.innerHTML = list.length ? `<div class="card">${list.map((s) => `<div class="item"><div class="row spread"><b>${esc(s.title)}</b><span class="tag">${s.kind === "writing" ? "영작" : s.custom ? "내 시나리오" : "필수"}</span></div><div class="small muted">${esc(s.setting || "")} · ${s.lines.length}문장${s.at ? " · " + esc(s.at.slice(0, 10)) : ""}</div><div class="acts"><button class="act" data-open="${esc(s.id)}" data-k="${s.kind || ""}">열기</button><button class="act" data-copy="${esc(s.id)}">전체 문장 복사</button>${s.custom ? `<button class="act" data-delc="${esc(s.id)}">삭제</button>` : `<button class="act" data-unfav="${esc(s.id)}">보관 해제</button>`}</div></div>`).join("")}</div>`
      : `<div class="card empty">스피킹 화면에서 '☆ 시나리오 보관' 또는 '＋ 직접 입력'으로 만든 시나리오가 여기에 보관돼요.</div>`;
    body.onclick = (e) => {
      const o = e.target.closest("[data-open]"), c = e.target.closest("[data-copy]"), d = e.target.closest("[data-delc]"), u = e.target.closest("[data-unfav]");
      if (o) { if (o.dataset.k === "writing") { S.done["wpick:" + today()] = o.dataset.open; save(); go("write"); } else { S.done["pick:" + today()] = o.dataset.open; save(); go("speak"); } }
      if (c) { const s = scns.find((x) => x.id === c.dataset.copy); const txt = s.title + "\n\n" + s.lines.map((l) => `${l.sp}: ${l.en}\n   ${l.ko}`).join("\n"); navigator.clipboard?.writeText(txt).then(() => toast("복사했어요"), () => toast("복사 실패")); }
      if (d && confirm("이 시나리오를 삭제할까요?")) { S.scenarios = S.scenarios.filter((x) => x.id !== d.dataset.delc); save(); renderVault(v); }
      if (u) { S.done["fav:" + u.dataset.unfav] = false; save(); renderVault(v); }
    };
  } else if (vaultMode === "mono") {
    const monos = savedMonos(), list = f(monos, ["title", "cue", "topic"]);
    const recs = (id) => S.monoLog.filter((x) => x.m === id), best = (id) => Math.max(0, ...recs(id).map((x) => x.acc || 0));
    body.innerHTML = list.length ? `<div class="card">${list.map((m) => `<div class="item"><div class="row spread"><b>${esc(m.title)}</b><span class="tag">${m.custom ? "내 이야기" : esc(m.topic || "필수")}</span></div>
        <div class="small muted">${esc(m.cue || "")}</div>
        <div class="small muted">${m.lines.length}문장${m.at ? " · " + esc(m.at.slice(0, 10)) : ""}${recs(m.id).length ? ` · 낭독 ${recs(m.id).length}회${best(m.id) ? ` · 최고 완독 ${best(m.id)}%` : ""}` : ""}</div>
        <div class="acts"><button class="act" data-mopen="${esc(m.id)}">열기</button><button class="act" data-msay="${esc(m.id)}">🔊 듣기</button><button class="act" data-mcopy="${esc(m.id)}">전체 문장 복사</button>${m.custom ? `<button class="act" data-mdel="${esc(m.id)}">삭제</button>` : `<button class="act" data-munfav="${esc(m.id)}">보관 해제</button>`}</div></div>`).join("")}</div>`
      : `<div class="card empty">독백 화면에서 '☆ 독백 보관'을 누르거나 '＋ 내 이야기로'로 만든 독백이 여기에 보관돼요.</div>`;
    let playingM = false;
    body.onclick = async (e) => {
      const o = e.target.closest("[data-mopen]"), c = e.target.closest("[data-mcopy]"), d = e.target.closest("[data-mdel]"), u = e.target.closest("[data-munfav]"), sy = e.target.closest("[data-msay]");
      if (o) { S.done["mpick:" + today()] = o.dataset.mopen; monoLast = null; save(); go("mono"); }
      if (c) { const m = monos.find((x) => x.id === c.dataset.mcopy); const txt = m.title + "\n\n" + m.lines.map((l) => `${monoText(l.en)}\n   ${l.ko}`).join("\n"); navigator.clipboard?.writeText(txt).then(() => toast("복사했어요"), () => toast("복사 실패")); }
      if (d && confirm("이 독백을 삭제할까요? (녹음은 기기에 남아요)")) { S.monos = S.monos.filter((x) => x.id !== d.dataset.mdel); save(); renderVault(v); }
      if (u) { S.done["mfav:" + u.dataset.munfav] = false; save(); renderVault(v); }
      if (sy) {
        if (playingM) { playingM = false; window.speechSynthesis?.cancel(); sy.textContent = "🔊 듣기"; return; }
        const m = monos.find((x) => x.id === sy.dataset.msay); playingM = true; sy.textContent = "■ 멈춤";
        for (const l of m.lines) { if (!playingM) break; await speak(monoText(l.en)); await sleep(250); }
        playingM = false; sy.textContent = "🔊 듣기";
      }
    };
  } else {
    const list = f(S.words, ["w", "ko"]);
    body.innerHTML = list.length ? `${vaultQ ? "" : wordTopHtml()}<div class="card">${list.map((w) => `<div class="item"><div class="row spread"><div><b class="w" data-w="${esc(w.w)}" data-full style="cursor:pointer">${esc(w.w.replace(/^i(?=$|')/, "I"))}</b><div class="ko">${w.ko ? esc(w.ko) : "뜻을 찾는 중이에요"}</div></div><div class="row wd-b"><button class="act" data-say="${esc(w.w)}" data-lang="en-US">🔊 US</button><button class="act" data-say="${esc(w.w)}" data-lang="en-GB">🔊 UK</button><button class="act" data-delword="${esc(w.id)}">삭제</button></div></div>
        ${w.ko ? `<div class="wd-n small muted"><span class="wd-dots" aria-hidden="true">${SRS.map((_, k) => `<i${w.mastered || k < (w.box || 0) ? ' class="on"' : ""}></i>`).join("")}</span>${w.mastered ? "다 외움 ✓" : `다음 ${wdWhen(w)}`}${w.reps ? ` · 정답 ${w.okc || 0}/${w.reps}` : ""}</div>` : ""}
        ${w.ex ? `<div class="wex"><div class="en">${tappable(w.ex, wordIn(w), w.exKo)}</div>${w.exKo ? `<div class="ko">${esc(w.exKo)}</div>` : ""}</div>` : ""}</div>`).join("")}</div>`
      : `<div class="card empty">문장 속 단어를 눌러 담거나 🔍 검색에서 저장한 단어가 모여요. 담을 때 본 문장도 같이 남아요.</div>`;
    body.querySelectorAll("[data-delword]").forEach((b) => (b.onclick = () => { S.words = S.words.filter((w) => w.id !== b.dataset.delword); save(); renderVault(v); }));
  }
}

// ── 장면 게임(game.js)에 넘겨주는 것: 상태는 동기화 때 통째로 바뀌므로 항상 S 를 다시 읽게 한다 ──
game((g) => g.init({ get S() { return S; }, save, log, today, addDays, norm, esc, toast, speak, streak, daySent, dueCount: () => dueItems().length, addWrong, shadowResult, exprMark, recordSpeak, hearSentence, hearHtml, wordDiff, orders, similarity, hintText, tappable, wrapWords, rvBtn, wdBtn, tapTip, todayScenario, openSheet, closeSheet, startRoleplay, newScenarioSheet, curSession, go, render }));
// ── 원어민 학교(school.js)에 넘겨주는 것 ──
school((s) => s.init({ get S() { return S; }, aiAccept, save, log, today, addDays, norm, toks, wordToks, editOk, oneOff, slip, justMoved, wordDiff, esc, toast, speak, tappable, wrapWords, rvBtn, wdBtn, tapTip, closeQuick, quickOpen: () => !!Q, sayBtns, hearSentence, openSheet, closeSheet, startRoleplay, curSession, curMark, curTest, curMap, gramOpen, hint: curHint, more: curMoreToday, go, render, tab: () => TAB,
  todayLeft: () => ({ ...curTodayLeft(), doneNew: Math.min(curNewToday(), curQuota()), quota: curQuota(), doneGram: Math.min(gramNewToday(), gramQuota()), gramQuota: gramQuota(), test: !!curTestDue() }),
  gramInfo: (key) => { const g = GRAM_SETS.find((x) => x.key === key), xs = GRAM_LIST.filter((x) => x.gkey === key); return g && { name: g.name, seen: xs.filter((x) => curSt(x.id)).length, n: xs.length }; },
  openMono: (id) => { S.done["mpick:" + today()] = id; monoStep = "listen"; monoLast = null; save(); go("mono"); } }));

// ── 시작 ────────────────────────────────────────────────
window.addEventListener("hashchange", () => { if (!S) return; closeQuick(); if (!$("#sheet").hidden) closeSheet(); go(location.hash.slice(1)); });   // 뒤로 가기를 누르면 열린 창도 닫음
$("#loginForm").onsubmit = (e) => {
  e.preventDefault();
  const c = $("#codeInput").value.trim();
  if (!/^[A-Za-z0-9가-힣_-]{4,24}$/.test(c)) { toast("코드는 4~24자 (영문·숫자·한글·-_)"); return; }
  login(c);
};
// 채용 레이더 '영어 면접 연습'(?interview=직무&co=회사&desc=요점): 로그인 뒤 면접 연습 창을 채워 열기
(() => {
  const q = new URLSearchParams(location.search), t = (q.get("interview") || "").trim();
  if (!t) return;
  try { sessionStorage.setItem("et:pendingInterview", JSON.stringify({ title: t.slice(0, 80), co: (q.get("co") || "").slice(0, 80), desc: (q.get("desc") || "").slice(0, 900) })); } catch {}
  history.replaceState(null, "", location.pathname);
})();
// 데일리 브리프 '영어로 익히기'에서 보낸 문장(?add=…&from=news&ko=…): 로그인 뒤 복습 '직접 추가'에 채워 바로 검토
(() => {
  const q = new URLSearchParams(location.search), add = (q.get("add") || "").trim();
  if (!add) return;
  try { sessionStorage.setItem("et:pendingAdd", JSON.stringify({ text: add.slice(0, 600), from: (q.get("from") || "").slice(0, 20), ko: (q.get("ko") || "").slice(0, 200) })); } catch {}
  history.replaceState(null, "", location.pathname + "#vault");
})();
const remembered = lsGet("et:code");
if (remembered) login(remembered); else { $("#login").hidden = false; $("#codeInput").focus(); }
})();
