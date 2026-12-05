"""Registry of the skill's deterministic scripts and a runner that feeds them JSON.

Every tool reads `--input file.json` and prints JSON. The app never edits the skill scripts; it only calls them.
"""
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SKILL = ROOT / "skill" / "workflows"
SAMPLES = ROOT / "samples"

# name: (workflow folder, script, area, Korean label, public)  public=False means it needs logged-in data
TOOLS = {
    "normalize_courses": ("normalize-yonsei-courses", "normalize_courses.py", "plan", "강의 목록 정리", True),
    "build_timetable": ("build-yonsei-timetable", "build_timetable.py", "plan", "시간표 후보 만들기", True),
    "check_schedule": ("check-yonsei-schedule", "check_schedule.py", "plan", "시간 겹침 검사", True),
    "audit_course_plan": ("audit-yonsei-course-plan", "audit_course_plan.py", "plan", "수강 계획 점검", True),
    "plan_mileage_strategy": ("plan-yonsei-mileage-strategy", "plan_mileage_strategy.py", "plan", "마일리지 배분", True),
    "list_classes": ("list-yonsei-classes", "list_classes.py", "plan", "내 수업 목록", False),
    "check_enrollment": ("check-yonsei-enrollment", "check_enrollment.py", "grad", "학적·수강 상태", False),
    "summarize_grades": ("summarize-yonsei-grades", "summarize_grades.py", "grad", "성적 요약", False),
    "calculate_graduation_progress": ("calculate-yonsei-graduation-progress", "calculate_graduation_progress.py", "grad", "졸업요건 진행률", True),
    "plan_graduation_path": ("plan-yonsei-graduation-path", "plan_graduation_path.py", "grad", "남은 학기 계획", True),
    "calculate_teaching_credential": ("manage-yonsei-teaching-credential", "calculate_teaching_credential.py", "grad", "교직 이수 현황", True),
    "summarize_attendance": ("summarize-yonsei-attendance", "summarize_attendance.py", "attend", "출결 요약", False),
    "find_discrepancies": ("find-yonsei-attendance-discrepancies", "find_discrepancies.py", "attend", "잘못 찍힌 출결 찾기", False),
    "draft_correction": ("draft-yonsei-attendance-correction", "draft_correction.py", "attend", "출결 정정 요청 초안", False),
    "summarize_shuttle": ("list-yonsei-shuttle-options", "list_shuttle_options.py", "campus", "셔틀 시간표 거르기", True),
    "check_shuttle_seats": ("check-yonsei-shuttle-seats", "check_shuttle_seats.py", "campus", "셔틀 남은 좌석", True),
    "prepare_shuttle_booking": ("book-yonsei-shuttle", "prepare_shuttle_booking.py", "campus", "셔틀 예약 준비", False),
    "search_spaces": ("search-yonsei-spaces", "search_spaces.py", "campus", "빈 공간 찾기", True),
    "check_space_rules": ("check-yonsei-space-rules", "check_space_rules.py", "campus", "공간 대관 규정 검사", True),
    "prepare_space_request": ("prepare-yonsei-space-request", "prepare_space_request.py", "campus", "공간 신청서 초안", True),
    "rank_scholarships": ("manage-yonsei-scholarships", "rank_scholarships.py", "life", "장학금 우선순위", True),
    "track_exchange_journey": ("manage-yonsei-exchange-journey", "track_exchange_journey.py", "life", "교환학생 진행", True),
    "prepare_dorm_action": ("manage-yonsei-dorm-life", "prepare_dorm_action.py", "life", "생활관 업무 안내", True),
    "build_application_radar": ("track-yonsei-academic-applications", "build_application_radar.py", "life", "학사 신청 레이더", True),
    "prepare_certificate_issue": ("issue-yonsei-certificate", "prepare_certificate_issue.py", "life", "증명서 발급 준비", True),
    "prepare_student_document": ("issue-yonsei-student-activity-documents", "prepare_student_document.py", "life", "활동·납부 확인서 안내", True),
    "build_daily_briefing": ("summarize-yonsei-today", "build_daily_briefing.py", "today", "오늘 브리핑", True),
}
# LearnUs parsers read saved HTML, not JSON.
HTML_TOOLS = {
    "learnus_courses": ("list-learnus-courses", "list_courses.py", "LearnUs 강의실 목록"),
    "learnus_deadlines": ("list-learnus-deadlines", "list_deadlines.py", "LearnUs 마감"),
    "learnus_materials": ("list-learnus-materials", "list_materials.py", "LearnUs 강의 자료"),
}
TIMEOUT = 30


class ToolError(Exception):
    pass


def catalog(public_only=False):
    out = []
    for name, (wf, _, area, label, public) in TOOLS.items():
        if public_only and not public:
            continue
        out.append({"name": name, "workflow": wf, "area": area, "label": label, "public": public, "sample": sample(name)})
    return out


def sample(name):
    p = SAMPLES / f"{name}.json"
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else {}


# The packaged .exe runs a skill script when given its path (see app.py), so the same command works frozen or not.
PY = [sys.executable] if getattr(sys, "frozen", False) else [sys.executable, "-X", "utf8"]
ENV = dict(os.environ, PYTHONIOENCODING="utf-8", PYTHONUTF8="1")


def _run(args):
    try:
        p = subprocess.run([*PY, *args], capture_output=True, text=True, encoding="utf-8", timeout=TIMEOUT, env=ENV)
    except subprocess.TimeoutExpired:
        raise ToolError("도구가 30초 안에 끝나지 않았습니다.")
    out = p.stdout.strip()
    try:
        data = json.loads(out) if out else None
    except json.JSONDecodeError:
        data = None
    if data is None:
        raise ToolError((p.stderr or out or f"exit {p.returncode}").strip()[-1500:])
    return data  # scripts report their own validation errors inside the JSON


def run(name, payload, extra_args=()):
    if name not in TOOLS:
        raise ToolError(f"모르는 도구: {name}")
    wf, script, *_ = TOOLS[name]
    with tempfile.TemporaryDirectory() as d:
        f = Path(d) / "input.json"
        f.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
        return _run([str(SKILL / wf / "scripts" / script), "--input", str(f), *extra_args])


def run_html(name, html, base_url):
    if name not in HTML_TOOLS:
        raise ToolError(f"모르는 도구: {name}")
    wf, script, _ = HTML_TOOLS[name]
    with tempfile.TemporaryDirectory() as d:
        src, dst = Path(d) / "page.html", Path(d) / "out.json"
        src.write_text(html, encoding="utf-8")
        env = dict(os.environ, PYTHONIOENCODING="utf-8")
        p = subprocess.run([sys.executable, "-X", "utf8", str(SKILL / wf / "scripts" / script), "--html", str(src), "--base-url", base_url, "--output", str(dst)],
                           capture_output=True, text=True, encoding="utf-8", timeout=TIMEOUT, env=env)
        if not dst.exists():
            raise ToolError((p.stderr or p.stdout).strip()[-1500:] or "LearnUs 페이지를 읽지 못했습니다.")
        return json.loads(dst.read_text(encoding="utf-8"))


def find_service(query, campus="sinchon"):
    return _run([str(SKILL / "open-yonsei-service" / "scripts" / "resolve_portal_service.py"), query, "--campus", campus])
