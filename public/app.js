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
  const parts = [`<h2>둘러보기</h2>`, `<a href="#/today">오늘</a>`, `<a href="#/notices">공지·마감</a>`, `<a href="#/service">포털 바로가기</a>`,
    `<h2>신청·발급</h2>`, `<a href="#/do/certificate">증명서 발급</a>`, `<a href="#/do/space">공간 대관</a>`, `<a href="#/do/shuttle">셔틀 예약</a>`];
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
  today: pageToday, notices: pageNotices, service: pageService, tool: pageTool, do: (a) => ({ certificate: pageCertificate, space: pageSpace, shuttle: pageShuttle }[a] || pageCertificate)(), learnus: pageLearnus, connect: pageConnect, data: pageData,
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

// ---------- generic tool page: a real form built from each tool's input shape ----------
const CHAINS = {
  normalize_courses: [["build_timetable", "시간표 후보 만들기로", (r, cur) => ({ ...cur, courses: r.courses })]],
  calculate_graduation_progress: [["plan_graduation_path", "남은 학기 계획으로", (r, cur) => ({ ...cur, progress: r })]],
  find_discrepancies: [["draft_correction", "정정 요청 초안 쓰기로", (r, cur) => { const x = (r.discrepancies || [])[0] || {}; return { ...cur, correction: { ...(cur.correction || {}), course_code: x.course_code, course_title: x.course_title, class_date: x.class_date, recorded_status: x.recorded_status || x.status, requested_status: x.expected_status, reason: x.reason } }; }]],
  search_spaces: [["check_space_rules", "규정 검사로", (r, cur) => cur]],
  check_space_rules: [["prepare_space_request", "신청서 초안으로", (r, cur) => ({ ...cur, rule_report: r })]],
};
const handoff = {};
let CURRENT = null; // the tool input being edited

const F = {
  action: "요청 종류", actual: "실제", admission_year: "입학년도", advisory_only: "참고용만", all_requirements_satisfied: "모든 요건 충족", allow_overlap: "겹침 허용",
  alternatives: "대안", amount: "금액", applicant_type: "신청자 구분", applicants: "신청자", application_status: "신청 상태", applications: "신청 목록",
  areaDivCd: "출발 지역", arrival_time: "도착 시각", available: "이용 가능", available_end: "이용 가능 끝", available_start: "이용 가능 시작", benefit: "혜택",
  blocked_times: "피하고 싶은 시간", bookings_in_same_7_day_window: "최근 7일 안 예약 수", building: "건물", busCd: "차량 코드", bus_name: "차량", campus: "캠퍼스",
  capacity: "정원", captured_at: "읽은 시각", categories: "영역", category: "분류", certificate_type: "증명서 종류", checked_on: "확인한 날", class_date: "수업 날짜",
  classes: "수업", closes_at: "마감", college: "단과대학", complete: "완료", completed: "이수함", completed_count: "이수한 수", completed_course_codes: "이수한 과목 코드",
  completed_courses: "이수한 과목", constraints: "조건", contact: "연락처", copies: "부수", correction: "정정 요청", course_code: "과목 코드", course_codes: "과목 코드",
  course_id: "강의", course_ids: "강의", course_title: "과목명", course_weights: "과목별 중요도", courses: "강의", credits: "학점", date: "날짜", day: "요일",
  days_off: "공강 요일", deadline: "마감", depart_after: "이 시각 이후 출발", depart_before: "이 시각 이전 출발", departure_time: "출발 시각", destination: "도착지",
  displayed_gpa: "화면에 나온 평점", document_type: "서류 종류", dorm: "생활관", due_at: "마감 일시", earliest_start: "가장 이른 수업 시작", eligible: "자격 있음", end: "끝",
  english_certified: "영어 인증", enrollment: "학적", equipment: "장비", evidence: "근거", expected: "예상", expected_graduation: "졸업 예정", expected_status: "원래 맞는 출결",
  facts: "확인된 사실", filters: "조건", fixed_course_ids: "꼭 넣을 강의", grade: "성적", grade_points: "평점", grades: "성적 목록", headcount: "인원", history_as_of: "기준일",
  id: "강의 번호", importance: "중요도", in_progress: "수강 중", in_progress_count: "수강 중인 수", in_progress_courses: "수강 중인 과목", included_in_gpa: "평점에 포함",
  items: "항목", key: "키", known: "알려진 값", label: "이름", language: "언어", location: "장소", login_state: "로그인 상태", major: "전공",
  matched_completed_courses: "맞춘 이수 과목", max_credits: "최대 학점", max_credits_per_term: "학기당 최대 학점", max_solutions: "보여 줄 후보 수", meetings: "수업 시간",
  mileage_cap: "과목당 최대 마일리지", min_credits: "최소 학점", minimum: "최소", minimum_capacity: "최소 정원", minimum_count: "최소 개수", minimum_remaining_seats: "최소 남은 좌석",
  missing_courses: "빠진 과목", missing_documents: "빠진 서류", missing_items: "빠진 항목", name: "이름", next_action: "다음 할 일", now: "기준 시각", observed_at: "확인 시각",
  offered_terms: "개설 학기", official_audit: "공식 졸업사정", official_caveat: "공식 안내", official_progress: "공식 진행률", official_progress_snapshot: "공식 진행 현황",
  official_progress_total_remaining: "공식 남은 학점", official_self_diagnosis_triggered: "공식 자가진단 함", official_status: "공식 상태", opens_at: "시작", options: "선택지",
  organizer: "신청 단체·이름", origin: "출발지", output: "받는 방식", output_format: "받는 방식", owner: "담당", past_cutoff: "마감 지남", platform: "운영체제", preferences: "원하는 조건",
  preferred_time: "원하는 시각", prerequisites: "선수과목", priority: "우선순위", profile: "내 정보", program: "프로그램", progress: "진행 현황", projected_remaining: "예상 남은 것",
  projected_remaining_count: "예상 남은 수", purpose: "사용 목적", query: "검색어", reason: "사유", recipient: "받는 곳", recorded_status: "기록된 출결", records: "기록",
  registered_for_term: "이번 학기 등록", remaining: "남음", remaining_count: "남은 수", remaining_seats: "남은 좌석", requested_on: "신청 시각", requested_status: "바꿔 달라는 출결",
  required: "필요", required_course_codes: "필수 과목 코드", required_documents: "필요한 서류", required_equipment: "필요한 장비", required_for_graduation: "졸업에 필요",
  requirement_ids: "요건", requirements: "요건", reservation_allowed: "예약 가능", restricted_period: "제한 기간", route: "노선", satisfied: "충족", scholarships: "장학금",
  source: "출처", source_id: "출처 번호", source_verified: "출처 확인함", sources: "출처", spaces: "공간", stage: "단계", stages: "단계", start: "시작", status: "상태",
  term: "학기", terms: "학기", title: "과목명·제목", total_mileage: "총 마일리지", trip: "운행편", trip_id: "운행편 번호", trips: "운행편", type: "종류",
  underwood_history: "언더우드 기록", unknowns: "모르는 부분", url: "주소", user_disputed: "이의 있음", waitlist_allowed: "대기 신청 가능", year_level: "학년",
};
const ENUM = {
  day: { mon: "월", tue: "화", wed: "수", thu: "목", fri: "금", sat: "토", sun: "일" },
  campus: { sinchon: "신촌", international: "국제(송도)", mirae: "미래(원주)" },
  language: { ko: "한국어", en: "영어" },
  certificate_type: { enrollment: "재학증명서", transcript: "성적증명서", graduation: "졸업증명서", expected_graduation: "졸업예정증명서", leave: "휴학증명서", completion: "수료증명서" },
  output: { pdf: "PDF로 저장", physical_print: "프린터로 인쇄" },
  applicant_type: { student: "학생", club: "동아리", staff: "교직원" },
  platform: { windows: "Windows", macos: "macOS", linux: "Linux" },
};
ENUM.output_format = ENUM.output;
ENUM.recorded_status = ENUM.requested_status = ENUM.expected_status = { present: "출석", late: "지각", absent: "결석", excused: "공결" };
const HIDDEN = new Set(["schema", "login_state", "platform"]);
const LONG = new Set(["purpose", "reason", "body", "message", "note", "notes", "description"]);
const fieldLabel = (k) => F[k] || k;

const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
const flat = (o) => isObj(o) && Object.values(o).every((x) => x === null || typeof x !== "object" || (Array.isArray(x) && x.every((y) => typeof y !== "object")));
const getAt = (root, path) => path.reduce((o, k) => (o == null ? undefined : o[k]), root);
function setAt(root, path, val) { const p = path.slice(0, -1).reduce((o, k) => o[k], root); p[path[path.length - 1]] = val; }
function blank(v) { // an empty copy of a sample item, for "add row"
  if (Array.isArray(v)) return [];
  if (isObj(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === "day" || k === "campus" ? x : blank(x)]));
  return typeof v === "boolean" ? false : typeof v === "number" ? null : "";
}
// The sample's item for an array path (indices replaced by 0), so empty lists still know their row shape.
function templateFor(sample, path) {
  let cur = sample;
  for (const k of path) { if (cur == null) return null; cur = Array.isArray(cur) ? cur[0] : cur[k]; }
  return Array.isArray(cur) ? cur[0] : null;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/, TIME = /^\d{1,2}:\d{2}$/, DT = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:\d{2})?$/;
let uid = 0;
function inputFor(key, v, path, bare) {
  const id = "f" + uid++, p = esc(JSON.stringify(path)) + (bare ? `" aria-label="${esc(fieldLabel(key))}` : "");
  const lab = bare ? "" : `<label for="${id}">${esc(fieldLabel(key))}</label>`;
  if (typeof v === "boolean") return `<div class="fld"><label class="check"><input type="checkbox" id="${id}" data-p="${p}" data-t="bool" ${v ? "checked" : ""}> ${bare ? "" : esc(fieldLabel(key))}</label></div>`;
  const enumv = ENUM[key];
  if (enumv) {
    const opts = { ...enumv }; if (v && !(v in opts)) opts[v] = v;
    return `<div class="fld">${lab}<select id="${id}" data-p="${p}" data-t="str">${v ? "" : '<option value="">선택</option>'}${Object.entries(opts).map(([k, t]) => `<option value="${esc(k)}" ${k === v ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></div>`;
  }
  if (typeof v === "number" || (v === null && /count|credits|capacity|headcount|seats|mileage|amount|copies|year|minimum|max_|min_/.test(key)))
    return `<div class="fld num">${lab}<input type="number" step="any" id="${id}" data-p="${p}" data-t="num" value="${v ?? ""}"></div>`;
  if (Array.isArray(v)) return `<div class="fld wide">${lab}<input type="text" id="${id}" data-p="${p}" data-t="list" value="${esc(v.join(", "))}" placeholder="쉼표로 구분"></div>`;
  const s = v ?? "";
  if (DATE.test(s)) return `<div class="fld">${lab}<input type="date" id="${id}" data-p="${p}" data-t="str" value="${esc(s)}"></div>`;
  if (TIME.test(s)) return `<div class="fld">${lab}<input type="time" id="${id}" data-p="${p}" data-t="str" value="${esc(s.padStart(5, "0"))}"></div>`;
  const m = DT.exec(s);
  if (m) return `<div class="fld">${lab}<input type="datetime-local" id="${id}" data-p="${p}" data-t="dt" data-tz="${esc(m[5] || "+09:00")}" value="${esc(m[1] + "T" + m[2])}"></div>`;
  if (LONG.has(key) || s.length > 60) return `<div class="fld wide">${lab}<textarea class="plain short" id="${id}" data-p="${p}" data-t="str">${esc(s)}</textarea></div>`;
  return `<div class="fld">${lab}<input type="text" id="${id}" data-p="${p}" data-t="${v === null ? "nullable" : "str"}" value="${esc(s)}"></div>`;
}

function formFor(v, path, sample, key) {
  if (isObj(v)) {
    const prim = [], nested = [];
    for (const [k, x] of Object.entries(v)) {
      if (HIDDEN.has(k)) continue;
      const nest = isObj(x) || (Array.isArray(x) && isObj(x[0] ?? templateFor(sample, [...path, k])));
      (nest ? nested : prim).push([k, x]);
    }
    return `<div class="fgrid">${prim.map(([k, x]) => inputFor(k, x, [...path, k])).join("")}</div>${nested.map(([k, x]) => `<fieldset><legend>${esc(fieldLabel(k))}</legend>${formFor(x, [...path, k], sample, k)}</fieldset>`).join("")}`;
  }
  if (Array.isArray(v)) {
    const tpl = v[0] ?? templateFor(sample, path);
    const add = `<button type="button" class="small-btn" data-add="${esc(JSON.stringify(path))}">+ ${esc(fieldLabel(key))} 추가</button>`;
    if (!isObj(tpl)) return inputFor(key, v, path);
    if (flat(tpl)) { // compact editable table
      const cols = [...new Set([tpl, ...v].flatMap((r) => Object.keys(r)))].filter((c) => !HIDDEN.has(c));
      const rows = v.map((r, i) => `<tr>${cols.map((c) => `<td>${inputFor(c, r[c] ?? blank(tpl[c] ?? ""), [...path, i, c], true)}</td>`).join("")}<td><button type="button" class="x" data-del="${esc(JSON.stringify([...path, i]))}" aria-label="${i + 1}번째 줄 지우기">×</button></td></tr>`).join("");
      return `<div class="tbl-wrap"><table class="edit"><thead><tr>${cols.map((c) => `<th>${esc(fieldLabel(c))}</th>`).join("")}<th></th></tr></thead><tbody>${rows || `<tr><td colspan="${cols.length + 1}" class="muted">아직 없습니다.</td></tr>`}</tbody></table></div>${add}`;
    }
    return v.map((x, i) => `<div class="card"><div class="card-head"><b>${esc(fieldLabel(key))} ${i + 1}${x.title || x.name ? " · " + esc(x.title || x.name) : ""}</b><button type="button" class="x" data-del="${esc(JSON.stringify([...path, i]))}" aria-label="${i + 1}번째 지우기">지우기</button></div>${formFor(x, [...path, i], sample, key)}</div>`).join("") + add;
  }
  return inputFor(key, v, path);
}

function mountForm(box, t) {
  uid = 0;
  box.innerHTML = formFor(CURRENT, [], t.sample, "");
  box.oninput = box.onchange = (ev) => {
    const el = ev.target; if (!el.dataset.p) return;
    const path = JSON.parse(el.dataset.p), ty = el.dataset.t;
    let val = el.value;
    if (ty === "bool") val = el.checked;
    else if (ty === "num") val = el.value === "" ? null : Number(el.value);
    else if (ty === "list") val = el.value.split(",").map((s) => s.trim()).filter(Boolean);
    else if (ty === "dt") val = el.value ? `${el.value}:00${el.dataset.tz}` : null;
    else if (ty === "nullable") val = el.value === "" ? null : el.value;
    setAt(CURRENT, path, val);
  };
  box.onclick = (ev) => {
    const b = ev.target.closest("[data-add],[data-del]"); if (!b) return;
    if (b.dataset.add) { const path = JSON.parse(b.dataset.add); const arr = getAt(CURRENT, path); arr.push(blank(arr[0] ?? templateFor(t.sample, path) ?? "")); }
    else { const path = JSON.parse(b.dataset.del); getAt(CURRENT, path.slice(0, -1)).splice(path[path.length - 1], 1); }
    mountForm(box, t);
  };
}

async function pageTool(name) {
  const t = META.tools.find((x) => x.name === name);
  if (!t) { main.innerHTML = `<div class="note bad">이 도구는 ${local() ? "없습니다" : "내 PC 앱에서만 쓸 수 있습니다 (로그인 정보가 필요)"}.</div>`; return; }
  let saved = null;
  if (local()) { try { saved = await api("data/" + name); } catch { saved = null; } }
  const handoffUsed = !!handoff[name];
  const initial = handoff[name] || saved?.data || t.sample;
  delete handoff[name];
  CURRENT = structuredClone(initial);
  main.innerHTML = `<h1>${esc(t.label)}</h1>
  <p class="lead">${t.public ? '<span class="badge ok">공개 정보로 가능</span>' : '<span class="badge warn">내 학교 정보 필요</span>'}
   ${saved ? `저장한 내용을 불러왔습니다 (${esc(saved.saved_at.slice(0, 16).replace("T", " "))}).` : initial === t.sample ? "처음에는 가상 학생의 예시가 채워져 있습니다. 내 정보로 고친 뒤 실행하세요." : ""}</p>
  ${local() ? `<div class="panel fill-from"><b>내 정보 채우기</b>
    <button type="button" id="cap">전용 브라우저 화면에서 가져오기</button>
    <button type="button" id="pasteBtn">복사한 글 붙여넣기</button>
    <span id="capmsg" class="small muted"></span>
    <div id="pasteBox" hidden><label for="paste">학교 화면에서 Ctrl+A, Ctrl+C 한 내용</label><textarea id="paste" class="plain"></textarea>
      <button type="button" id="ai" ${META.ai ? "" : "disabled"}>AI로 칸 채우기</button>
      <span class="small muted">${META.ai ? "글에 없는 값은 비워 둡니다." : "AI 채우기는 <code>pip install anthropic</code> 후 <code>ant auth login</code>을 하면 켜집니다."}</span></div></div>` : ""}
  <form id="tf" class="panel" novalidate><div id="form"></div>
    <div class="row actions"><button class="primary" id="run" type="submit">실행</button>
      <button type="button" id="reset">예시로 되돌리기</button>
      ${local() ? '<label class="check"><input type="checkbox" id="save" checked> 이 PC에 저장</label>' : '<span class="small muted">공개 사이트는 아무것도 저장하지 않습니다.</span>'}</div>
    <details class="adv"><summary>고급: 데이터 직접 보기·고치기</summary><textarea id="json" spellcheck="false"></textarea><button type="button" id="applyJson">이 내용으로 칸 다시 채우기</button></details>
  </form>
  <div id="out" aria-live="polite"></div>`;
  const box = $("#form"), ta = $("#json"), out = $("#out");
  const remount = () => mountForm(box, t);
  remount();
  $("details.adv").ontoggle = (e) => { if (e.target.open) ta.value = JSON.stringify(CURRENT, null, 1); };
  $("#applyJson").onclick = () => { try { CURRENT = JSON.parse(ta.value); remount(); } catch (e) { alert("형식 오류: " + e.message); } };
  $("#reset").onclick = () => { CURRENT = structuredClone(t.sample); remount(); };
  if (saved?.result && !handoffUsed) out.innerHTML = renderResult(name, saved.result);
  let source = saved?.source || "manual";
  const busy = async (btn, fn) => { btn.disabled = true; try { await fn(); } catch (e) { out.innerHTML = errorBox(e); } finally { btn.disabled = false; } };
  $("#tf").onsubmit = (ev) => { ev.preventDefault(); busy($("#run"), async () => {
    out.innerHTML = skeleton(4);
    const input = CURRENT;
    const d = await api("run/" + name, { input, save: local() && $("#save").checked, source });
    out.innerHTML = renderResult(name, d.result);
    for (const [target, label, fn] of CHAINS[name] || []) {
      if (!META.tools.find((x) => x.name === target)) continue;
      const b = document.createElement("button");
      b.className = "primary"; b.textContent = label + " →";
      b.onclick = async () => {
        let cur = META.tools.find((x) => x.name === target).sample;
        if (local()) { try { cur = (await api("data/" + target))?.data || cur; } catch { /* keep sample */ } }
        handoff[target] = fn(d.result, cur, input);
        location.hash = "#/tool/" + target;
      };
      out.prepend(b);
    }
    out.scrollIntoView({ behavior: "smooth", block: "start" });
  }); };
  if (local()) {
    $("#pasteBtn").onclick = () => { $("#pasteBox").hidden = !$("#pasteBox").hidden; };
    const aiBtn = $("#ai");
    aiBtn.onclick = () => busy(aiBtn, async () => {
      aiBtn.textContent = "채우는 중…";
      try {
        const d = await api("extract", { tool: name, text: $("#paste").value, source });
        CURRENT = d.data; remount();
        source = source === "browser" ? "browser+ai" : "paste+ai";
        out.innerHTML = `<div class="note ok">칸을 채웠습니다. 틀린 값이 없는지 확인한 뒤 실행하세요.</div>`;
      } finally { aiBtn.textContent = "AI로 칸 채우기"; }
    });
    $("#cap").onclick = () => busy($("#cap"), async () => {
      const d = await api("browser/capture", {});
      $("#paste").value = d.text; $("#pasteBox").hidden = false;
      source = "browser";
      $("#capmsg").textContent = `읽음: ${d.title} (${d.text.length.toLocaleString()}자)` + (d.maybe_login_page ? " · 로그인 화면 같습니다. 전용 브라우저에서 로그인한 뒤 다시 읽으세요." : " · ‘AI로 칸 채우기’를 누르세요.");
    });
  }
}

// ---------- result rendering ----------
const KEY_KO = {
  error: "오류", errors: "오류", warnings: "주의", missing_fields: "빠진 항목", invalid_fields: "잘못된 항목", unknowns: "모르는 부분", violations: "규정 위반",
  next_step: "다음 단계", next_action: "다음 할 일", assumptions: "전제", conflicts: "겹침", solutions: "후보", feasible: "가능", ok: "정상", complete: "완전함",
  official_route: "공식 경로", draft: "초안", schema: "형식", calculated_gpa: "계산한 평점", displayed_gpa: "화면 평점", total_credits: "총 학점",
  requirements: "요건", remaining: "남음", satisfied: "충족", allocations: "배분", candidates: "후보", options: "선택지", spaces: "공간", deadline: "마감", source: "출처", policy_as_of: "규정 기준일", lead_days: "사용일까지 남은 날", duration_minutes: "사용 시간(분)", workflow_reminders: "남은 절차", submission_performed: "제출함", eligible: "신청 가능",
};
const label = (k) => esc(KEY_KO[k] || F[k] || k);
function renderValue(v, depth = 0) {
  if (v === null || v === undefined) return '<span class="muted">—</span>';
  if (typeof v === "boolean") return v ? '<span class="badge ok">예</span>' : '<span class="badge">아니오</span>';
  if (typeof v !== "object") return safeUrl(String(v)) ? link(v, v) : esc(v);
  if (Array.isArray(v)) {
    if (!v.length) return '<span class="muted">없음</span>';
    if (v.every((x) => x && typeof x === "object" && !Array.isArray(x)) && depth < 3) {
      const cols = [...new Set(v.flatMap((x) => Object.keys(x)))].slice(0, 9);
      return `<div class="tbl-wrap"><table><thead><tr>${cols.map((c) => `<th>${label(c)}</th>`).join("")}</tr></thead><tbody>${v.map((r) => `<tr>${cols.map((c) => `<td>${renderValue(r[c], depth + 2)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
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
const coursesFor = (ids) => ((CURRENT && CURRENT.courses) || []).filter((c) => ids.includes(c.id));
const lastInputCourses = (r) => r.classes || (CURRENT && CURRENT.courses) || null;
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

// ---------- 신청·발급: real actions in the PC app ----------
const APP_DOWNLOAD = "https://github.com/Dodai0419/yonsei-life/releases/latest";
const pcOnly = (what, official) => `<div class="panel"><h2 style="margin-top:0">${what}은(는) 내 PC 앱에서 됩니다</h2>
  <p>실제 ${what}은(는) 학생 본인이 로그인한 학교 화면 안에서 이뤄집니다. 이 공개 사이트가 대신하려면 연세포털 비밀번호를 받아야 하는데, 그건 하지 않습니다.
  내 PC 앱은 비밀번호 없이, 내가 직접 로그인한 전용 창 안에서 처리합니다.</p>
  <div class="row"><a class="btn primary-link" href="${APP_DOWNLOAD}" target="_blank" rel="noopener">PC 앱 받기 (Windows)</a>
  ${official ? `<a class="btn" href="${esc(official)}" target="_blank" rel="noopener">학교 공식 화면으로 가기</a>` : ""}</div></div>`;
const step = (n, title, body, state = "") => `<section class="step ${state}"><div class="num">${n}</div><div class="body"><h2>${title}</h2>${body}</div></section>`;
let poller = null;
const stopPoll = () => { clearInterval(poller); poller = null; };
window.addEventListener("hashchange", stopPoll);

async function loginBadge(el) {
  try {
    const d = await api("act/login");
    el.innerHTML = d.logged_in ? '<span class="badge ok">로그인됨</span>' : '<span class="badge warn">로그인 안 됨</span> <button type="button" id="openPortal" class="small-btn">전용 창 열기</button>';
    const b = $("#openPortal", el); if (b) b.onclick = () => api("browser/open", {}).then(() => setTimeout(() => loginBadge(el), 3000));
    return d.logged_in;
  } catch (e) { el.innerHTML = `<span class="badge warn">${esc(e.message)}</span>`; return false; }
}

const CERT_STATE = {
  intake_and_login: "준비 시작", prewarmed: "준비 완료", prewarm_failed: "준비 실패",
  armed_and_waiting_for_one_official_print_click: "대기 중", completed: "발급 완료",
  timeout_unknown_do_not_retry: "시간 초과", job_failed: "발급 실패", pdf_export_failed: "PDF 저장 실패",
  startup_failed: "시작 실패", invalid_request: "입력 오류", intake_incomplete: "입력 부족", login_required: "로그인 필요",
};

async function pageCertificate() {
  main.innerHTML = `<h1>증명서 발급</h1><p class="lead">학교 ‘인터넷즉시발급(무료)’으로 증명서를 받아 <b>PDF로 저장</b>합니다. 유료 전자증명서가 아닙니다.</p>`;
  if (!local()) { main.innerHTML += pcOnly("증명서 발급", "https://portal.yonsei.ac.kr/"); return; }
  main.innerHTML += `
  ${step(1, "로그인", `<p>전용 창에서 연세포털에 <b>직접</b> 로그인하세요. 앱은 비밀번호를 묻지도 읽지도 않습니다. <span id="login"></span></p>`)}
  ${step(2, "발급 준비", `<p>학교 증명서 출력 프로그램과 호환되는 PDF 저장기를 이 PC에서 켭니다. 처음 한 번은 학교 공식 파일을 받느라 1~2분 걸립니다. <span id="prep" class="badge">확인 중</span></p>`)}
  ${step(3, "증명서 고르기", `<form id="cf" class="fgrid">
      <div class="fld"><label for="ctype">증명서 종류</label><select id="ctype">${Object.entries(ENUM.certificate_type).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></div>
      <div class="fld"><label for="clang">언어</label><select id="clang"><option value="ko">국문</option><option value="en">영문</option></select></div>
      <div class="fld" data-tr hidden><label class="check"><input type="checkbox" id="crank"> 석차 넣기</label></div>
      <div class="fld" data-tr hidden><label class="check"><input type="checkbox" id="cconv"> 환산점수(4.5) 넣기</label></div>
    </form><p class="small muted">1부만 발급합니다. 앱은 증명서 내용을 만들거나 고치지 않습니다.</p>
    <button type="button" id="openCert">학교 발급 화면 열기</button>
    <p class="small">열린 학교 창에서 <b>인터넷즉시발급</b>으로 가서 위와 같은 증명서·언어를 고르고, <b>‘프린터 출력’ 버튼이 보이는 데</b>까지 가 두세요. 아직 누르지 마세요.</p>`)}
  ${step(4, "발급", `<button type="button" class="primary" id="issue">발급하기</button>
    <div id="issueOut" aria-live="polite"></div>`)}
  <p class="small muted">PDF는 <code>문서\\연세 증명서</code> 폴더에 저장됩니다. 학교의 원본대조 확인은 따로입니다.</p>`;
  const tr = () => { for (const el of document.querySelectorAll("[data-tr]")) el.hidden = $("#ctype").value !== "transcript"; };
  $("#ctype").onchange = tr;
  loginBadge($("#login"));
  const prep = $("#prep");
  const showPrep = (s) => {
    prep.textContent = s.state === "native_reportx_running" ? "학교 출력 프로그램이 켜져 있음" : CERT_STATE[s.state] || (s.done ? "준비 안 됨" : "준비 중…");
    prep.className = "badge " + (s.state === "prewarmed" ? "ok" : s.done ? "warn" : "");
    const box = $("#prepMore"); box.innerHTML = "";
    if (s.state === "prewarm_failed") box.innerHTML = `<div class="note bad">${esc(s.last.error || "")}</div>`;
    if (s.state === "native_reportx_running") {
      box.innerHTML = `<div class="note warn">이 PC에 학교 공식 출력 프로그램(ReportX)이 켜져 있어서 PDF 저장기를 켤 수 없습니다. 둘이 같은 자리(127.0.0.1:65432)를 씁니다.
        PDF로 받으려면 학교 프로그램을 <b>잠시</b> 끄세요. 발급 뒤 아래 ‘다시 켜기’를 누르거나 PC를 다시 시작하면 돌아옵니다.</div>
        <button type="button" id="nativeStop">학교 출력 프로그램 잠시 끄기</button>`;
      $("#nativeStop").onclick = async () => {
        if (!confirm("학교 출력 프로그램(REPORTXSvc)을 잠시 끕니다. 종이 인쇄가 필요하면 나중에 ‘다시 켜기’를 누르세요.")) return;
        try { await api("act/native-stop", {}); nativeStopped = true; startPrep(); } catch (e) { alert(e.message); }
      };
    }
  };
  let nativeStopped = false;
  const startPrep = async () => {
    let s = await api("act/status/cert_prepare");
    if (s.state !== "prewarmed") s = await api("act/cert-prepare", {});
    showPrep(s);
    if (!s.done) { const t = setInterval(async () => { const x = await api("act/status/cert_prepare"); showPrep(x); if (x.done) clearInterval(t); }, 1500); }
  };
  prep.insertAdjacentHTML("afterend", '<div id="prepMore"></div>');
  await startPrep();
  $("#openCert").onclick = () => api("act/open", { name: "certificate" }).then(() => ($("#openCert").textContent = "열었습니다 (전용 창 확인)"), (e) => alert(e.message));
  const out = $("#issueOut");
  const form = () => ({ certificate_type: $("#ctype").value, language: $("#clang").value, include_rank: $("#crank").checked, include_conversion: $("#cconv").checked });
  const watch = () => {
    stopPoll();
    poller = setInterval(async () => {
      const x = await api("act/status/cert_issue");
      const st = x.state, last = x.last || {};
      if (st === "armed_and_waiting_for_one_official_print_click") {
        const left = Math.max(0, Math.round((last.job_tracking?.timeout_seconds || 55) - x.elapsed));
        out.innerHTML = `<div class="note warn big">지금 학교 창에서 <b>‘프린터 출력’</b>을 <b>한 번</b> 누르세요. 남은 시간 ${left}초</div>`;
      } else if (st === "completed") {
        stopPoll();
        out.innerHTML = `<div class="note ok"><b>발급했습니다.</b> PDF 저장: <code>${esc(last.pdf?.path)}</code></div><button type="button" class="primary" id="openPdf">PDF 열기</button>`;
        $("#openPdf").onclick = () => api("act/open-pdf", { path: last.pdf.path }).catch((e) => alert(e.message));
        if (nativeStopped) {
          out.insertAdjacentHTML("beforeend", ' <button type="button" id="nativeStart">학교 출력 프로그램 다시 켜기</button>');
          $("#nativeStart").onclick = () => api("act/native-start", {}).then(() => ($("#nativeStart").textContent = "다시 켰습니다"), (e) => alert(e.message));
        }
        $("#issue").disabled = false;
      } else if (x.done) {
        stopPoll();
        const why = st === "timeout_unknown_do_not_retry" ? "시간 안에 출력 신호를 받지 못했습니다. <b>다시 누르기 전에</b> 학교 화면의 ‘신청증명서함’에서 이미 발급됐는지 꼭 확인하세요 (문서번호가 중복으로 잡힐 수 있습니다)."
          : esc(last.error || JSON.stringify(last.missing_user_fields || "") || st);
        out.innerHTML = `<div class="note bad"><b>${esc(CERT_STATE[st] || st)}</b> · ${why}</div>`;
        $("#issue").disabled = false;
      }
    }, 1000);
  };
  $("#issue").onclick = async () => {
    const f = form();
    const name = `${ENUM.certificate_type[f.certificate_type]}(${f.language === "en" ? "영문" : "국문"})`;
    if (!confirm(`${name} 1부를 발급합니다.\n학교에서 문서번호가 하나 매겨지고 되돌릴 수 없습니다.\n\n확인을 누른 뒤 55초 안에 학교 창의 ‘프린터 출력’을 한 번 누르세요.`)) return;
    $("#issue").disabled = true;
    try { await api("act/cert-issue", f); watch(); } catch (e) { out.innerHTML = errorBox(e); $("#issue").disabled = false; }
  };
}

async function pageSpace() {
  const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  const later = new Date(Date.now() + (9 + 24 * 7) * 3600e3).toISOString().slice(0, 10);
  main.innerHTML = `<h1>공간 대관</h1><p class="lead">강의실·세미나실을 빌리기 전에 학교 규정(며칠 전 신청, 사용 시간, 제한 기간)을 먼저 확인하고, 신청 내용을 정리한 뒤 학교 공간대관시스템에서 신청합니다.</p>
  <form id="sf" class="panel"><div class="fgrid">
    <div class="fld"><label for="sd">날짜</label><input type="date" id="sd" required min="${today}" value="${later}"></div>
    <div class="fld"><label for="ss">시작</label><input type="time" id="ss" required value="18:00"></div>
    <div class="fld"><label for="se">끝</label><input type="time" id="se" required value="20:00"></div>
    <div class="fld"><label for="sh">인원</label><input type="number" id="sh" min="1" required value="10"></div>
    <div class="fld"><label for="sa">신청자 구분</label><select id="sa">${Object.entries(ENUM.applicant_type).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></div>
    <div class="fld"><label for="sb">최근 7일 안에 이미 한 예약 수</label><input type="number" id="sb" min="0" value="0"></div>
    <div class="fld"><label for="so">신청 단체·이름</label><input type="text" id="so" required placeholder="예: 정치외교학과 스터디"></div>
    <div class="fld"><label for="sc">연락처</label><input type="text" id="sc" required placeholder="010-0000-0000" inputmode="tel"></div>
    <div class="fld wide"><label for="sp">사용 목적</label><input type="text" id="sp" required placeholder="예: 학회 정기 스터디"></div>
    <div class="fld wide"><label for="sq">필요한 장비 (쉼표로 구분)</label><input type="text" id="sq" placeholder="예: 빔프로젝터, 화이트보드"></div>
    <div class="fld wide"><label class="check"><input type="checkbox" id="sr"> 시험 기간 등 학교가 정한 제한 기간이다</label></div>
  </div><div class="row actions"><button class="primary" type="submit">규정 확인하고 신청 내용 정리</button></div></form>
  <div id="out" aria-live="polite"></div>`;
  $("#sf").onsubmit = async (ev) => {
    ev.preventDefault();
    const out = $("#out"); out.innerHTML = skeleton(4);
    const base = { applicant_type: $("#sa").value, date: $("#sd").value, start: $("#ss").value, end: $("#se").value };
    const rules = { ...base, requested_on: new Date().toISOString().replace(/\.\d+Z$/, "Z"), bookings_in_same_7_day_window: +$("#sb").value || 0, restricted_period: $("#sr").checked };
    const draft = { ...base, organizer: $("#so").value.trim(), contact: $("#sc").value.trim(), headcount: +$("#sh").value, purpose: $("#sp").value.trim(),
      equipment: $("#sq").value.split(",").map((x) => x.trim()).filter(Boolean) };
    try {
      const R = (await api("run/check_space_rules", { input: rules })).result;
      const D = (await api("run/prepare_space_request", { input: { ...draft, rule_report: R } })).result;
      const missing = (D.missing_fields || []).filter((f) => !/^space_/.test(f)).map(fieldLabel); // the room itself is picked on the school screen
      const ok = R.eligible === true;
      const list = (xs) => (xs || []).map((v) => `<li>${esc(v.message || v.code || v)}</li>`).join("");
      out.innerHTML = `<div class="note ${ok ? "ok" : "bad"}"><b>${ok ? "규정상 신청할 수 있습니다." : "이대로는 신청할 수 없습니다."}</b>
        ${R.lead_days != null ? ` 사용일까지 ${esc(R.lead_days)}일, 사용 ${esc(R.duration_minutes)}분.` : ""}${ok ? "" : `<ul>${list(R.violations)}</ul>`}</div>
        ${(R.unknowns || []).length ? `<div class="note warn">확인 필요: <ul>${list(R.unknowns)}</ul></div>` : ""}
        <div class="panel"><h2 style="margin-top:0">학교 화면에 넣을 내용</h2><dl class="kv">
          <dt>날짜·시간</dt><dd>${esc(draft.date)} ${esc(draft.start)}–${esc(draft.end)}</dd><dt>인원</dt><dd>${esc(draft.headcount)}명</dd>
          <dt>신청 단체·이름</dt><dd>${esc(draft.organizer)}</dd><dt>연락처</dt><dd>${esc(draft.contact)}</dd><dt>사용 목적</dt><dd>${esc(draft.purpose)}</dd>
          <dt>필요한 장비</dt><dd>${esc(draft.equipment.join(", ") || "없음")}</dd></dl>
          ${missing.length ? `<div class="note warn">빠진 항목: ${esc(missing.join(", "))}</div>` : ""}
          <p class="small muted">신청 뒤에도 담당자 승인 → (유료 공간이면) 결제 → 승인 문자·허가증 확인을 거쳐야 쓸 수 있습니다.</p>
          ${local() ? `<button type="button" class="primary" id="openSpace" ${ok ? "" : "disabled"}>학교 공간대관시스템 열기</button> <span class="small muted">전용 창에서 열립니다. 위 내용으로 빈 공간을 골라 신청하세요.</span>`
            : `<a class="btn" href="https://space.yonsei.ac.kr/" target="_blank" rel="noopener">학교 공간대관시스템으로 가기</a>`}</div>`;
      const b = $("#openSpace"); if (b) b.onclick = () => api("act/open", { name: "space" }).then(() => (b.textContent = "열었습니다 (전용 창 확인)"), (e) => alert(e.message));
    } catch (e) { out.innerHTML = errorBox(e); }
  };
}

async function pageShuttle() {
  main.innerHTML = `<h1>셔틀 예약</h1><p class="lead">신촌 ↔ 국제캠퍼스 셔틀. 하루에 왕복 1회까지, 출발 20분 전까지 취소·변경할 수 있습니다.</p>
  <div class="cols">
    <a class="tool-link" href="#/tool/summarize_shuttle">셔틀 시간 찾기<span>출발지·시간대로 운행편 거르기</span></a>
    <a class="tool-link" href="#/tool/check_shuttle_seats">남은 좌석 보기<span>좌석·대기 가능 여부</span></a>
  </div>
  ${local() ? `<div class="panel" style="margin-top:var(--s4)"><h2 style="margin-top:0">예약하기</h2>
    <p>전용 창에서 학교 셔틀 예약 화면을 엽니다. 처음이면 그 창에서 로그인하세요. 학교 화면이 접속 대기열과 일회용 확인값을 쓰기 때문에, 예약 버튼은 학교 화면에서 누릅니다.</p>
    <button type="button" class="primary" id="openShuttle">학교 셔틀 예약 화면 열기</button> <span id="login"></span></div>`
    : pcOnly("셔틀 예약", "https://underwood1.yonsei.ac.kr/com/lgin/SsoCtr/initExtPageWork.do?link=shuttle")}`;
  if (local()) {
    loginBadge($("#login"));
    $("#openShuttle").onclick = () => api("act/open", { name: "shuttle" }).then(() => ($("#openShuttle").textContent = "열었습니다 (전용 창 확인)"), (e) => alert(e.message));
  }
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
