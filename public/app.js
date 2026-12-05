"use strict";
// 연세 학교생활: hash-routed single page. All text from servers/school pages goes through esc().

const $ = (s, el = document) => el.querySelector(s);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const main = $("#main");
let META = null;

async function api(path, body, method) {
  const res = await fetch("/api/" + path, {
    method: method || (body === undefined ? "GET" : "POST"),
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data;
  try { data = await res.json(); } catch { data = { error: `응답을 읽지 못했습니다 (${res.status})` }; }
  if (!res.ok) throw new Error(data.error || `오류 ${res.status}`);
  return data;
}
const local = () => META && META.mode === "local";
const safeUrl = (u) => (/^https:\/\//.test(u || "") ? u : null);
const link = (u, text) => (safeUrl(u) ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(text)}</a>` : esc(text));
const fmtDue = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d)) return esc(iso);
  const day = "일월화수목금토"[d.getDay()];
  const t = iso.length > 10 && !/T23:59/.test(iso) ? ` ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}` : "";
  return `${d.getMonth() + 1}/${d.getDate()}(${day})${t}`;
};
const skeleton = (n = 4) => Array.from({ length: n }, () => '<div class="skeleton"></div>').join("");
const errorBox = (e) => `<div class="note bad" role="alert">${esc(e.message || e)}</div>`;

// ---------- navigation ----------
const AREAS = [
  ["today", "오늘"], ["notices", "공지"], ["plan", "수강·시간표"], ["grad", "성적·졸업"], ["attend", "출결"],
  ["campus", "셔틀·공간"], ["life", "장학·교환·생활"], ["learnus", "LearnUs"], ["service", "포털 바로가기"], ["connect", "학교 계정 연결"],
];
function renderNav() {
  const byArea = {};
  for (const t of META.tools) (byArea[t.area] = byArea[t.area] || []).push(t);
  const parts = [`<h2>둘러보기</h2>`, `<a href="#/today">오늘</a>`, `<a href="#/notices">공지·마감</a>`, `<a href="#/service">포털 바로가기</a>`];
  const groups = { plan: "수강·시간표", grad: "성적·졸업", attend: "출결", campus: "셔틀·공간", life: "장학·교환·생활", today: null };
  for (const [area, title] of Object.entries(groups)) {
    if (!title || !byArea[area]) continue;
    parts.push(`<h2>${title}</h2>`);
    for (const t of byArea[area]) parts.push(`<a href="#/tool/${t.name}">${esc(t.label)}${t.public ? "" : '<span class="lock">로그인 정보</span>'}</a>`);
  }
  if (local()) parts.push(`<h2>내 PC 앱</h2>`, `<a href="#/learnus">LearnUs</a>`, `<a href="#/connect">학교 계정 연결</a>`, `<a href="#/data">저장한 데이터</a>`);
  $("#nav").innerHTML = parts.join("");
}
function markNav() {
  for (const a of document.querySelectorAll("#nav a")) a.toggleAttribute("aria-current", a.getAttribute("href") === location.hash);
  for (const a of document.querySelectorAll("#nav a[aria-current]")) a.setAttribute("aria-current", "page");
}
$("#menu").addEventListener("click", () => {
  const open = $("#nav").classList.toggle("open");
  $("#menu").setAttribute("aria-expanded", open);
});

// ---------- pages ----------
const routes = {
  today: pageToday, notices: pageNotices, service: pageService, tool: pageTool, learnus: pageLearnus, connect: pageConnect, data: pageData,
};
async function route() {
  const [name, arg] = (location.hash.replace(/^#\//, "") || "today").split("/");
  const fn = routes[name] || pageToday;
  $("#nav").classList.remove("open");
  markNav();
  main.innerHTML = skeleton();
  try { await fn(arg); } catch (e) { main.innerHTML = errorBox(e); }
  main.focus({ preventScroll: true });
}

async function pageToday() {
  main.innerHTML = `<h1>오늘</h1><p class="lead">수업, LearnUs 마감, 학사 신청, 장학, 학교 공지의 마감일을 한곳에 모았습니다.</p><div id="t">${skeleton(6)}</div>`;
  const d = await api("today");
  const sec = d.briefing.sections || {};
  const order = ["지금", "오늘", "7일 안", "진행 중", "확인 필요"];
  const li = (i) => `<li><span class="when">${fmtDue(i.due_at)}</span> <span class="badge">${esc(i.category || i.source)}</span>
      <div class="item-title">${link(i.url, i.title)}</div>${i.context ? `<div class="ctx">“${esc(i.context)}”</div>` : ""}</li>`;
  let html = order.filter((k) => sec[k]).map((k) => `<div class="panel"><h2 style="margin-top:0">${k}</h2><ul class="list">${sec[k].map(li).join("")}</ul></div>`).join("");
  if (!html) html = `<div class="note">앞으로 7일 안에 잡힌 일이 없습니다.</div>`;
  if (d.later.length) html += `<div class="panel"><h2 style="margin-top:0">그 뒤 마감</h2><ul class="list">${d.later.map(li).join("")}</ul></div>`;
  const tips = [];
  if (local() && !d.sources.includes("내 수업")) tips.push(`<a href="#/tool/list_classes">내 수업 목록</a>을 저장하면 오늘 수업이 여기에 나옵니다.`);
  if (local() && !d.sources.includes("LearnUs")) tips.push(`<a href="#/learnus">LearnUs 마감</a>을 가져오면 과제 마감이 함께 나옵니다.`);
  if (!local()) tips.push(`내 PC 앱으로 실행하면 내 수업·LearnUs 과제까지 합쳐서 보여 줍니다. <a href="https://github.com/Dodai0419/yonsei-life#readme">설치 방법</a>`);
  html += `<p class="small muted">모은 곳: ${esc(d.sources.join(", ") || "없음")} · 기준 ${esc(d.now.slice(0, 16).replace("T", " "))}. 공지 마감은 본문에서 날짜를 뽑아낸 것이라 꼭 원문을 확인하세요.</p>`;
  if (tips.length) html += `<div class="note">${tips.join("<br>")}</div>`;
  if (d.errors.length) html += `<div class="note warn">일부를 불러오지 못했습니다: ${esc(d.errors.map((e) => e.error).join("; "))}</div>`;
  $("#t").innerHTML = html;
}

async function pageNotices() {
  main.innerHTML = `<h1>공지·마감</h1><p class="lead">연세대 공식 공지 게시판(최근 100건)을 검색하고, 본문에서 신청·마감 날짜를 뽑아 줍니다.</p>
  <form id="f" class="panel"><div class="row">
    <div class="grow"><label for="q">검색어 (띄어 쓰면 모두 포함)</label><input id="q" type="search" placeholder="예: 장학, 복수전공, 기숙사"></div>
    <div><label for="src">게시판</label><select id="src"><option value="all">전체</option><option value="university">공지사항</option><option value="external">외부 공지</option></select></div>
    <div><label for="from">게시일 부터</label><input id="from" type="date"></div>
    <div><label for="to">까지</label><input id="to" type="date"></div>
  </div><div class="row" style="margin-top:var(--s3)">
    <button class="primary" type="submit">검색</button>
    <button type="button" id="dl">마감일 뽑기 (최대 15건)</button>
    ${local() ? '<button type="button" id="watch">새 공지 확인</button>' : ""}
  </div></form><div id="out" aria-live="polite"></div>`;
  const params = () => new URLSearchParams({ q: $("#q").value, source: $("#src").value, from: $("#from").value, to: $("#to").value, limit: "50" });
  const out = $("#out");
  const noticeLi = (n) => `<li><div class="item-title">${link(n.url, n.title)}</div><div class="item-meta">${esc(n.published)} · ${esc(n.author)} · ${esc(n.board)}</div>${n.summary ? `<div class="ctx">${esc(n.summary.slice(0, 160))}…</div>` : ""}</li>`;
  const run = async (fn) => { out.innerHTML = skeleton(5); try { out.innerHTML = await fn(); } catch (e) { out.innerHTML = errorBox(e); } };
  $("#f").addEventListener("submit", (ev) => { ev.preventDefault(); run(async () => {
    const d = await api("notices?" + params());
    return `<p class="small muted">${d.count}건 (검색 범위 ${d.window_count}건)</p>${d.count ? `<ul class="list panel">${d.notices.map(noticeLi).join("")}</ul>` : '<div class="note">맞는 공지가 없습니다.</div>'}${partial(d)}`;
  }); });
  $("#dl").addEventListener("click", () => run(async () => {
    const p = params(); p.set("limit", "15");
    const d = await api("deadlines?" + p);
    const rows = d.notices.map((n) => `<li><div class="item-title">${link(n.url, n.title)}</div><div class="item-meta">${esc(n.published)} · 본문 ${n.detail_status === "fetched" ? "읽음" : "못 읽음"}</div>
      ${n.mentions.length ? `<ul class="list">${n.mentions.map((m) => `<li><span class="when">${esc(m.date.slice(5).replace("-", "/"))}${m.time ? " " + esc(m.time) : ""}</span>
        <span class="badge ${m.status === "upcoming" ? "ok" : ""}">${m.range_role === "start" ? "시작" : m.range_role === "end" ? "마감" : "날짜"} · ${m.status === "upcoming" ? "다가옴" : "지남"}</span><div class="ctx">“${esc(m.context)}”</div></li>`).join("")}</ul>` : '<div class="ctx">마감 날짜를 찾지 못했습니다.</div>'}</li>`).join("");
    return `<div class="note">본문에서 뽑아낸 날짜입니다. 공식 일정표가 아니니 원문을 꼭 확인하세요.</div><ul class="list panel">${rows}</ul>${partial(d)}`;
  }));
  if (local()) $("#watch").addEventListener("click", () => run(async () => {
    const d = await api("watch", { q: $("#q").value, source: $("#src").value });
    if (d.initialized) return `<div class="note ok">기준을 저장했습니다 (${d.current_count}건). 다음에 누르면 그 뒤로 새로 올라오거나 바뀐 공지만 보여 줍니다.</div>`;
    return `<h2>새 공지 ${d.added.length}건</h2>${d.added.length ? `<ul class="list panel">${d.added.map(noticeLi).join("")}</ul>` : '<div class="note">새 공지가 없습니다.</div>'}
      ${d.updated.length ? `<h2>바뀐 공지 ${d.updated.length}건</h2><ul class="list panel">${d.updated.map(noticeLi).join("")}</ul>` : ""}`;
  }));
  $("#f").requestSubmit();
}
const partial = (d) => (d.errors && d.errors.length ? `<div class="note warn">일부 게시판·본문을 읽지 못했습니다: ${esc(d.errors.map((e) => e.error).join("; "))}</div>` : "");

async function pageService() {
  main.innerHTML = `<h1>포털 바로가기</h1><p class="lead">연세포털의 수백 개 메뉴 중 원하는 곳을 말로 찾습니다. 예: “성적 조회”, “휴학 신청”, “셔틀”.</p>
  <form id="f" class="panel row"><div class="grow"><label for="q">무엇을 찾나요?</label><input id="q" type="search" required></div>
  <div><label for="campus">캠퍼스</label><select id="campus"><option value="sinchon">신촌</option><option value="international">국제</option><option value="mirae">미래</option></select></div>
  <div style="align-self:flex-end"><button class="primary">찾기</button></div></form><div id="out" aria-live="polite"></div>`;
  $("#f").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const out = $("#out"); out.innerHTML = skeleton(3);
    try {
      const d = await api(`service?q=${encodeURIComponent($("#q").value)}&campus=${$("#campus").value}`);
      const m = d.matches || [];
      out.innerHTML = m.length ? `<ul class="list panel">${m.map((x) => `<li><div class="item-title">${esc(x.label)}</div><div class="item-meta">포털 메뉴 ${esc(x.portal_key)} · ${esc(x.campus || "")}${x.aliases ? " · 다른 이름: " + esc(x.aliases.join(", ")) : ""}</div></li>`).join("")}</ul>
        <p>${link(d.portal, "연세포털 열기")} 후 위 메뉴 이름을 찾으세요.${local() ? ' 또는 <button type="button" id="ob">전용 브라우저로 열기</button>' : ""}</p>`
        : `<div class="note">맞는 메뉴를 찾지 못했습니다${d.state ? ` (${esc(d.state)})` : ""}. 다른 말로 찾아보세요.</div>`;
      const ob = $("#ob"); if (ob) ob.onclick = () => api("browser/open", { url: d.portal }).then(() => (ob.textContent = "열었습니다"), (e) => alert(e.message));
    } catch (e) { out.innerHTML = errorBox(e); }
  });
}

// ---------- generic tool page ----------
const CHAINS = {
  normalize_courses: [["build_timetable", "시간표 후보 만들기로", (r, cur) => ({ ...cur, courses: r.courses })]],
  calculate_graduation_progress: [["plan_graduation_path", "남은 학기 계획으로", (r, cur) => ({ ...cur, progress: r })]],
  find_discrepancies: [["draft_correction", "정정 요청 초안 쓰기로", (r, cur) => { const x = (r.discrepancies || [])[0] || {}; return { ...cur, correction: { ...(cur.correction || {}), course_code: x.course_code, course_title: x.course_title, class_date: x.class_date, recorded_status: x.recorded_status || x.status, requested_status: x.expected_status, reason: x.reason } }; }]],
  search_spaces: [["check_space_rules", "규정 검사로", (r, cur) => cur]],
  check_space_rules: [["prepare_space_request", "신청서 초안으로", (r, cur) => ({ ...cur, rule_report: r })]],
};
const handoff = {};

async function pageTool(name) {
  const t = META.tools.find((x) => x.name === name);
  if (!t) { main.innerHTML = `<div class="note bad">이 도구는 ${local() ? "없습니다" : "내 PC 앱에서만 쓸 수 있습니다 (로그인 정보가 필요)"}.</div>`; return; }
  let saved = null;
  if (local()) { try { saved = await api("data/" + name); } catch { saved = null; } }
  const handoffUsed = !!handoff[name];
  const initial = handoff[name] || saved?.data || t.sample;
  delete handoff[name];
  main.innerHTML = `<h1>${esc(t.label)}</h1>
  <p class="lead">스킬 워크플로 <code>${esc(t.workflow)}</code> ${t.public ? '<span class="badge ok">공개 정보로 가능</span>' : '<span class="badge warn">내 학교 정보 필요</span>'}</p>
  ${saved ? `<div class="note">저장한 데이터를 불러왔습니다 (${esc(saved.saved_at.slice(0, 16).replace("T", " "))}, ${esc(saved.source)}).</div>` : initial === t.sample ? '<div class="note">처음에는 가상 학생의 예시가 들어 있습니다. 내 정보로 바꿔서 실행하세요.</div>' : ""}
  <div class="panel">
    <div class="tabs" role="tablist">
      <button role="tab" aria-selected="true" data-tab="json">직접 입력</button>
      ${local() ? '<button role="tab" aria-selected="false" data-tab="paste">붙여넣기 → AI 정리</button><button role="tab" aria-selected="false" data-tab="browser">전용 브라우저에서 가져오기</button>' : ""}
    </div>
    <div data-pane="json"><label for="json">입력 데이터 (JSON)</label><textarea id="json" spellcheck="false"></textarea>
      <div class="row" style="margin-top:var(--s2)"><button type="button" id="sample">예시로 되돌리기</button><button type="button" id="fmt">정렬</button></div></div>
    <div data-pane="paste" hidden><label for="paste">학교 화면의 내용을 복사해 붙여넣으세요</label><textarea id="paste" class="plain" placeholder="예: 학사정보시스템 성적 조회 화면에서 Ctrl+A, Ctrl+C 후 여기에 Ctrl+V"></textarea>
      <div class="row" style="margin-top:var(--s2)"><button type="button" id="ai" ${META.ai ? "" : "disabled"}>AI로 입력 데이터 만들기</button>
      <span class="small muted">${META.ai ? "Claude가 위 형식에 맞게 정리합니다. 글에 없는 값은 비워 둡니다." : "AI 정리는 <code>pip install anthropic</code> 후 <code>ant auth login</code>을 하면 켜집니다."}</span></div></div>
    <div data-pane="browser" hidden><p class="small">‘학교 계정 연결’에서 연 전용 브라우저에 지금 띄워 둔 학교 화면을 읽어 옵니다. 비밀번호나 쿠키는 읽지 않습니다.</p>
      <button type="button" id="cap">지금 열린 학교 화면 읽기</button> <span id="capmsg" class="small muted"></span></div>
    <div class="row" style="margin-top:var(--s4)"><button class="primary" id="run">실행</button>
      ${local() ? '<label class="check"><input type="checkbox" id="save" checked> 입력과 결과를 이 PC에 저장</label>' : '<span class="small muted">공개 사이트는 아무것도 저장하지 않습니다.</span>'}</div>
  </div>
  <div id="out" aria-live="polite"></div>`;
  const ta = $("#json");
  ta.value = JSON.stringify(initial, null, 1);
  if (saved?.result && !handoffUsed) $("#out").innerHTML = renderResult(name, saved.result);
  for (const b of document.querySelectorAll("[data-tab]")) b.onclick = () => {
    for (const x of document.querySelectorAll("[data-tab]")) x.setAttribute("aria-selected", x === b);
    for (const p of document.querySelectorAll("[data-pane]")) p.hidden = p.dataset.pane !== b.dataset.tab;
  };
  $("#sample").onclick = () => (ta.value = JSON.stringify(t.sample, null, 1));
  $("#fmt").onclick = () => { try { ta.value = JSON.stringify(JSON.parse(ta.value), null, 1); } catch (e) { alert("JSON 형식 오류: " + e.message); } };
  const out = $("#out");
  let source = saved?.source || "manual";
  const busy = async (btn, fn) => { btn.disabled = true; try { await fn(); } catch (e) { out.innerHTML = errorBox(e); } finally { btn.disabled = false; } };
  $("#run").onclick = () => busy($("#run"), async () => {
    let input;
    try { input = JSON.parse(ta.value); } catch (e) { throw new Error("입력 데이터가 JSON 형식이 아닙니다: " + e.message); }
    out.innerHTML = skeleton(4);
    const d = await api("run/" + name, { input, save: local() && $("#save").checked, source });
    out.innerHTML = renderResult(name, d.result);
    for (const [target, label, fn] of CHAINS[name] || []) {
      if (!META.tools.find((x) => x.name === target)) continue;
      const b = document.createElement("button");
      b.textContent = label + " →";
      b.onclick = async () => {
        let cur = META.tools.find((x) => x.name === target).sample;
        if (local()) { try { cur = (await api("data/" + target))?.data || cur; } catch { /* keep sample */ } }
        handoff[target] = fn(d.result, cur, input);
        location.hash = "#/tool/" + target;
      };
      out.prepend(b);
    }
  });
  if (local()) {
    const aiBtn = $("#ai");
    aiBtn.onclick = () => busy(aiBtn, async () => {
      aiBtn.textContent = "정리하는 중…";
      try {
        const d = await api("extract", { tool: name, text: $("#paste").value, source });
        ta.value = JSON.stringify(d.data, null, 1);
        source = source === "browser" ? "browser+ai" : "paste+ai";
        document.querySelector('[data-tab="json"]').click();
        out.innerHTML = `<div class="note ok">AI가 입력 데이터를 만들었습니다. 틀린 값이 없는지 확인한 뒤 실행하세요.</div>`;
      } finally { aiBtn.textContent = "AI로 입력 데이터 만들기"; }
    });
    $("#cap").onclick = () => busy($("#cap"), async () => {
      const d = await api("browser/capture", {});
      $("#paste").value = d.text;
      source = "browser";
      $("#capmsg").textContent = `읽음: ${d.title} (${d.text.length.toLocaleString()}자)` + (d.maybe_login_page ? " · 로그인 화면 같습니다. 전용 브라우저에서 로그인한 뒤 다시 읽으세요." : "");
      document.querySelector('[data-tab="paste"]').click();
    });
  }
}

// ---------- result rendering ----------
const KEY_KO = {
  error: "오류", errors: "오류", warnings: "주의", missing_fields: "빠진 항목", invalid_fields: "잘못된 항목", unknowns: "모르는 부분", violations: "규정 위반",
  next_step: "다음 단계", next_action: "다음 할 일", assumptions: "전제", conflicts: "겹침", solutions: "후보", feasible: "가능", ok: "정상", complete: "완전함",
  official_route: "공식 경로", draft: "초안", schema: "형식", calculated_gpa: "계산한 평점", displayed_gpa: "화면 평점", total_credits: "총 학점",
  requirements: "요건", remaining: "남음", satisfied: "충족", allocations: "배분", candidates: "후보", options: "선택지", spaces: "공간", deadline: "마감", source: "출처",
};
const label = (k) => (KEY_KO[k] ? `${KEY_KO[k]} <span class="muted small">${esc(k)}</span>` : esc(k));
function renderValue(v, depth = 0) {
  if (v === null || v === undefined) return '<span class="muted">—</span>';
  if (typeof v === "boolean") return v ? '<span class="badge ok">예</span>' : '<span class="badge">아니오</span>';
  if (typeof v !== "object") return safeUrl(String(v)) ? link(v, v) : esc(v);
  if (Array.isArray(v)) {
    if (!v.length) return '<span class="muted">없음</span>';
    if (v.every((x) => x && typeof x === "object" && !Array.isArray(x)) && depth < 3) {
      const cols = [...new Set(v.flatMap((x) => Object.keys(x)))].slice(0, 9);
      return `<div class="tbl-wrap"><table><thead><tr>${cols.map((c) => `<th>${esc(KEY_KO[c] || c)}</th>`).join("")}</tr></thead><tbody>${v.map((r) => `<tr>${cols.map((c) => `<td>${renderValue(r[c], depth + 2)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
    }
    return v.map((x) => renderValue(x, depth + 1)).join(", ");
  }
  if (depth > 3) return `<code>${esc(JSON.stringify(v))}</code>`;
  return `<dl class="kv">${Object.entries(v).map(([k, x]) => `<dt>${label(k)}</dt><dd>${renderValue(x, depth + 1)}</dd>`).join("")}</dl>`;
}
function renderResult(name, r) {
  const top = [];
  if (r.error) top.push(`<div class="note bad" role="alert"><b>입력을 확인하세요.</b> ${esc(r.error.message || r.error)}${r.error.path ? ` <code>${esc(r.error.path)}</code>` : ""}</div>`);
  if (r.missing_fields && r.missing_fields.length) top.push(`<div class="note warn">빠진 항목: ${esc(r.missing_fields.join(", "))}</div>`);
  if (r.warnings && r.warnings.length) top.push(`<div class="note warn">주의: ${esc(r.warnings.map((w) => w.message || w.code || JSON.stringify(w)).join(" / "))}</div>`);
  for (const k of ["action_performed", "application_performed", "issuance_performed", "registration_mutation"]) if (k in r) { top.push(`<div class="note">이 도구는 준비만 합니다. 실제 신청·예약·발급은 학교 공식 화면에서 직접 하세요.</div>`); break; }
  let special = "";
  if (name === "build_timetable" && r.solutions) special = r.solutions.map((s, i) => `<div class="sol"><h3>후보 ${i + 1} · ${esc(s.total_credits ?? "")}학점${s.ranking ? ` · 학교 가는 날 ${esc(s.ranking.active_days)}일 · 수업 사이 빈 시간 ${esc(s.ranking.gap_minutes)}분` : ""}</h3>${timetable(coursesFor(s.course_ids))}</div>`).join("") || '<div class="note warn">조건을 모두 맞추는 시간표가 없습니다. 공강·학점 조건을 줄여 보세요.</div>';
  if ((name === "check_schedule" || name === "audit_course_plan" || name === "list_classes") && lastInputCourses(r)) special = timetable(lastInputCourses(r));
  if (name === "draft_correction" && r.draft) special = `<h3>보내지 않은 초안</h3><pre>${esc(r.draft.body || r.draft.message || JSON.stringify(r.draft, null, 1))}</pre><p class="small muted">앱은 이 글을 보내지 않습니다. 확인 후 직접 보내세요.</p>`;
  return `${top.join("")}${special}<div class="panel"><h2 style="margin-top:0">결과</h2>${renderValue(r)}<details><summary>원본 JSON 보기</summary><pre>${esc(JSON.stringify(r, null, 1))}</pre></details></div>`;
}
function coursesFor(ids) {
  let input = {};
  try { input = JSON.parse($("#json").value); } catch { /* ignore */ }
  return (input.courses || []).filter((c) => ids.includes(c.id));
}
function lastInputCourses(r) {
  if (r.classes) return r.classes;
  try { return JSON.parse($("#json").value).courses || null; } catch { return null; }
}
const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"], DAY_KO = { mon: "월", tue: "화", wed: "수", thu: "목", fri: "금", sat: "토", sun: "일" };
const toMin = (m, k) => (m[k + "_minute"] ?? (typeof m[k] === "string" && /^\d{1,2}:\d{2}$/.test(m[k]) ? +m[k].split(":")[0] * 60 + +m[k].split(":")[1] : null));
function timetable(courses) {
  const blocks = [];
  for (const c of courses || []) for (const m of c.meetings || []) {
    const s = toMin(m, "start"), e = toMin(m, "end");
    if (DAYS.includes(m.day) && s != null && e > s) blocks.push({ c, m, s, e });
  }
  if (!blocks.length) return '<div class="note">시간 정보가 있는 수업이 없어 시간표를 그리지 못했습니다.</div>';
  const used = DAYS.filter((d, i) => i < 5 || blocks.some((b) => b.m.day === d));
  const h0 = Math.min(9, Math.floor(Math.min(...blocks.map((b) => b.s)) / 60)), h1 = Math.max(18, Math.ceil(Math.max(...blocks.map((b) => b.e)) / 60));
  const rowH = 2.6, hours = Array.from({ length: h1 - h0 }, (_, i) => h0 + i);
  const cols = used.map((d) => `<div class="col" style="height:${hours.length * rowH}rem">${blocks.filter((b) => b.m.day === d).map((b) =>
    `<div class="blk" style="top:${((b.s - h0 * 60) / 60) * rowH}rem;height:${((b.e - b.s) / 60) * rowH}rem"><b>${esc(b.c.title || b.c.course_code)}</b>${esc(b.m.start || "")}–${esc(b.m.end || "")}${b.m.location ? "<br>" + esc(b.m.location) : ""}</div>`).join("")}</div>`).join("");
  return `<div class="tt" style="--days:${used.length}" role="img" aria-label="주간 시간표: ${esc(blocks.map((b) => `${DAY_KO[b.m.day]} ${b.m.start || ""} ${b.c.title || ""}`).join(", "))}">
    <div class="hd"></div>${used.map((d) => `<div class="hd">${DAY_KO[d]}</div>`).join("")}
    <div>${hours.map((h) => `<div class="hour">${h}</div>`).join("")}</div>${cols}</div>`;
}

// ---------- local-only pages ----------
async function pageConnect() {
  if (!local()) { main.innerHTML = `<h1>학교 계정 연결</h1><div class="note">이 기능은 내 PC에서 실행한 앱에서만 됩니다.</div>`; return; }
  main.innerHTML = `<h1>학교 계정 연결</h1><p class="lead">이 앱 전용 Chrome(또는 Edge) 창을 열고, 거기서 <b>직접</b> 연세포털·LearnUs에 로그인하세요.
  앱은 비밀번호·쿠키를 묻거나 읽지 않고, 학교 사이트 화면의 글자만 읽어 옵니다.</p>
  <div class="panel row"><button class="primary" id="open">전용 브라우저 열기 (연세포털)</button><button id="openl">LearnUs 열기</button><button id="ref">상태 새로고침</button></div>
  <div id="st" aria-live="polite">${skeleton(2)}</div>
  <div class="note">순서: ① 전용 브라우저 열기 → ② 그 창에서 로그인 → ③ 필요한 화면(성적, 출결, 수업 목록 등)으로 이동 → ④ 이 앱의 각 도구에서 ‘전용 브라우저에서 가져오기’.</div>
  <p class="small muted">전용 창은 따로 만든 프로필(<code>~/.yonsei-life/browser</code>)을 써서 평소 쓰는 브라우저와 섞이지 않습니다. 그 창이 열려 있는 동안에는 이 PC 안의 프로그램이 그 창을 조작할 수 있으니, 다 쓰면 닫으세요.</p>`;
  const show = async () => {
    try {
      const s = await api("browser");
      $("#st").innerHTML = s.running ? `<div class="panel"><h2 style="margin-top:0">열린 탭</h2><ul class="list">${s.pages.map((p) => `<li><div class="item-title">${esc(p.title || "(제목 없음)")}</div><div class="item-meta">${esc(p.url)} ${p.readable ? '<span class="badge ok">읽기 가능</span>' : '<span class="badge">학교 사이트 아님</span>'}</div></li>`).join("") || "<li>탭 없음</li>"}</ul></div>` : '<div class="note">전용 브라우저가 닫혀 있습니다.</div>';
    } catch (e) { $("#st").innerHTML = errorBox(e); }
  };
  const open = (url) => api("browser/open", url ? { url } : {}).then(() => setTimeout(show, 2500), (e) => ($("#st").innerHTML = errorBox(e)));
  $("#open").onclick = () => open();
  $("#openl").onclick = () => open("https://ys.learnus.org/");
  $("#ref").onclick = show;
  show();
}

async function pageLearnus() {
  if (!local()) { main.innerHTML = `<h1>LearnUs</h1><div class="note">LearnUs는 로그인이 필요해서 내 PC 앱에서만 됩니다.</div>`; return; }
  main.innerHTML = `<h1>LearnUs</h1><p class="lead">전용 브라우저에서 LearnUs 화면을 열어 두고 읽어 오면, 강의실·마감·자료를 정리합니다. 마감은 ‘오늘’ 화면에도 나옵니다.</p>
  <div class="panel"><div class="row">
    ${META.html_tools.map((t) => `<button data-t="${esc(t.name)}">${esc(t.label)} 읽기</button>`).join("")}
  </div><p class="small muted">강의실 목록은 LearnUs 첫 화면(대시보드), 마감·자료는 해당 강의실 화면을 띄워 두고 누르세요.</p></div><div id="out" aria-live="polite"></div>`;
  for (const b of document.querySelectorAll("[data-t]")) b.onclick = async () => {
    b.disabled = true; $("#out").innerHTML = skeleton(4);
    try {
      const cap = await api("browser/capture", {});
      const d = await api("learnus", { tool: b.dataset.t, html: cap.html, base_url: cap.url, source: "browser" });
      $("#out").innerHTML = renderResult(b.dataset.t, d.result);
    } catch (e) { $("#out").innerHTML = errorBox(e); } finally { b.disabled = false; }
  };
}

async function pageData() {
  if (!local()) { main.innerHTML = '<div class="note">공개 사이트는 데이터를 저장하지 않습니다.</div>'; return; }
  const d = await api("data");
  const names = Object.keys(d);
  const labelOf = (n) => (META.tools.find((t) => t.name === n) || META.html_tools.find((t) => t.name === n) || { label: n }).label;
  main.innerHTML = `<h1>저장한 데이터</h1><p class="lead">이 PC의 <code>~/.yonsei-life/data.json</code>에만 있습니다. 어디에도 올리지 않습니다.</p>
  ${names.length ? `<ul class="list panel">${names.map((n) => `<li class="row"><div class="grow"><div class="item-title">${META.tools.some((t) => t.name === n) ? `<a href="#/tool/${esc(n)}">${esc(labelOf(n))}</a>` : esc(labelOf(n))}</div><div class="item-meta">${esc(d[n].saved_at.slice(0, 16).replace("T", " "))} · ${esc(d[n].source)}</div></div><button data-del="${esc(n)}">지우기</button></li>`).join("")}</ul>` : '<div class="note">아직 저장한 데이터가 없습니다.</div>'}`;
  for (const b of document.querySelectorAll("[data-del]")) b.onclick = async () => {
    if (!confirm(`‘${labelOf(b.dataset.del)}’ 데이터를 지울까요? 되돌릴 수 없습니다.`)) return;
    await api("data/" + b.dataset.del, undefined, "DELETE");
    pageData();
  };
}

// ---------- boot ----------
(async () => {
  try {
    META = await api("meta");
  } catch (e) { main.innerHTML = errorBox(e); return; }
  $("#mode").textContent = local() ? "내 PC 앱" : "공개 사이트";
  renderNav();
  window.addEventListener("hashchange", route);
  route();
})();
