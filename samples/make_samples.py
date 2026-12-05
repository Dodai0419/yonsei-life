"""Writes one example input per tool into samples/<tool>.json (run: python samples/make_samples.py).

The examples are invented (가상 학생), shaped exactly like the skill scripts expect, so the app can show them as
templates and the tests can run every tool end to end.
"""
import json
from pathlib import Path

NOW = "2026-12-05T09:00:00+09:00"
COURSES_RAW = [
    {"학정번호": "YCA1001", "분반": "01", "교과목명": "글쓰기", "학점": 3, "강의시간": "월수 10:30-11:45 @신촌", "캠퍼스": "신촌", "담당교수": "김연세"},
    {"학정번호": "YCA1001", "분반": "02", "교과목명": "글쓰기", "학점": 3, "강의시간": "화목 13:00-14:15 @신촌", "담당교수": "이연세"},
    {"학정번호": "POL2101", "분반": "01", "교과목명": "비교정치론", "학점": 3, "강의시간": "화목 10:30-11:45 @신촌", "담당교수": "박연세"},
    {"학정번호": "ECO1001", "분반": "01", "교과목명": "경제학입문", "학점": 3, "강의시간": "월수 13:00-14:15 @신촌", "담당교수": "최연세"},
    {"학정번호": "ECO1001", "분반": "02", "교과목명": "경제학입문", "학점": 3, "강의시간": "금 09:00-11:45 @신촌", "담당교수": "정연세"},
    {"학정번호": "STA1001", "분반": "01", "교과목명": "통계학입문", "학점": 3, "강의시간": "화목 15:00-16:15 @신촌", "담당교수": "한연세"},
]


def m(day, start, end, campus="sinchon", location="위당관 101"):
    return {"day": day, "start": start, "end": end, "campus": campus, "location": location}


COURSES = [
    {"id": "YCA1001-01", "course_code": "YCA1001", "title": "글쓰기", "credits": 3, "meetings": [m("mon", "10:30", "11:45"), m("wed", "10:30", "11:45")]},
    {"id": "YCA1001-02", "course_code": "YCA1001", "title": "글쓰기", "credits": 3, "meetings": [m("tue", "13:00", "14:15"), m("thu", "13:00", "14:15")]},
    {"id": "POL2101-01", "course_code": "POL2101", "title": "비교정치론", "credits": 3, "meetings": [m("tue", "10:30", "11:45"), m("thu", "10:30", "11:45")]},
    {"id": "ECO1001-01", "course_code": "ECO1001", "title": "경제학입문", "credits": 3, "meetings": [m("mon", "13:00", "14:15"), m("wed", "13:00", "14:15")]},
    {"id": "ECO1001-02", "course_code": "ECO1001", "title": "경제학입문", "credits": 3, "meetings": [m("fri", "09:00", "11:45")]},
    {"id": "STA1001-01", "course_code": "STA1001", "title": "통계학입문", "credits": 3, "meetings": [m("tue", "15:00", "16:15"), m("thu", "15:00", "16:15")]},
]
PLAN = [c for c in COURSES if c["id"] in ("YCA1001-01", "POL2101-01", "ECO1001-02", "STA1001-01")]

SAMPLES = {
    "normalize_courses": {"courses": COURSES_RAW},
    "build_timetable": {
        "courses": COURSES,
        "requirements": [
            {"id": "writing", "course_ids": ["YCA1001-01", "YCA1001-02"], "required": True},
            {"id": "econ", "course_ids": ["ECO1001-01", "ECO1001-02"], "required": True},
            {"id": "pol", "course_ids": ["POL2101-01"], "required": True},
            {"id": "stat", "course_ids": ["STA1001-01"], "required": False},
        ],
        "fixed_course_ids": [],
        "constraints": {"min_credits": 9, "max_credits": 18, "days_off": ["fri"]},
        "preferences": {"course_weights": {"YCA1001-02": 2}},
        "max_solutions": 5,
    },
    "check_schedule": {"courses": PLAN, "blocked_times": [{"day": "wed", "start": "18:00", "end": "21:00", "label": "아르바이트"}]},
    "audit_course_plan": {"courses": PLAN, "constraints": {"min_credits": 12, "max_credits": 18, "days_off": ["fri"], "earliest_start": "09:00", "required_course_codes": ["YCA1001"]}},
    "plan_mileage_strategy": {
        "total_mileage": 72,
        "courses": [
            {"course_id": "POL2101-01", "course_code": "POL2101", "title": "비교정치론", "credits": 3, "capacity": 40, "applicants": 62, "past_cutoff": 24, "mileage_cap": 36, "importance": 5, "required_for_graduation": True, "alternatives": [], "history_as_of": "2026-1"},
            {"course_id": "ECO1001-02", "course_code": "ECO1001", "title": "경제학입문", "credits": 3, "capacity": 80, "applicants": 70, "importance": 3, "required_for_graduation": False, "alternatives": ["ECO1001-01"]},
            {"course_id": "STA1001-01", "course_code": "STA1001", "title": "통계학입문", "credits": 3, "capacity": 60, "applicants": 90, "past_cutoff": 18, "importance": 4, "required_for_graduation": False, "alternatives": [], "history_as_of": "2026-1"},
        ],
        "underwood_history": [],
    },
    "list_classes": {"captured_at": NOW, "term": "2026-2", "classes": [
        {"id": "POL2101-01", "course_code": "POL2101", "title": "비교정치론", "credits": 3, "meetings": [m("tue", "10:30", "11:45", location="연희관 201"), m("fri", "10:30", "11:45", location="연희관 201")]},
        {"id": "YCA1001-01", "course_code": "YCA1001", "title": "글쓰기", "credits": 3, "meetings": [m("mon", "10:30", "11:45"), m("wed", "10:30", "11:45")]},
    ]},
    "check_enrollment": {"captured_at": NOW, "term": "2026-2", "enrollment": {"status": "재학", "registered_for_term": True, "program": "학부", "college": "사회과학대학", "major": "정치외교학과", "year_level": 3, "expected_graduation": "2028-02"}},
    "summarize_grades": {"captured_at": NOW, "term": "2026-1", "displayed_gpa": 3.82, "grades": [
        {"id": "g1", "course_code": "POL1001", "title": "정치학개론", "credits": 3, "grade": "A+", "grade_points": 4.3, "included_in_gpa": True},
        {"id": "g2", "course_code": "YCA1002", "title": "채플", "credits": 0.5, "grade": "P", "included_in_gpa": False},
        {"id": "g3", "course_code": "ECO2001", "title": "미시경제학", "credits": 3, "grade": "B+", "grade_points": 3.3, "included_in_gpa": True},
    ]},
    "summarize_attendance": {"captured_at": NOW, "records": [
        {"id": "a1", "course_code": "POL2101", "course_title": "비교정치론", "class_date": "2026-11-28", "status": "present"},
        {"id": "a2", "course_code": "POL2101", "course_title": "비교정치론", "class_date": "2026-12-03", "status": "late"},
        {"id": "a3", "course_code": "YCA1001", "course_title": "글쓰기", "class_date": "2026-12-01", "status": "absent"},
    ]},
    "find_discrepancies": {"captured_at": NOW, "records": [
        {"id": "a3", "course_code": "YCA1001", "course_title": "글쓰기", "class_date": "2026-12-01", "status": "absent", "user_disputed": True, "expected_status": "present", "reason": "수업에 출석했고 전자출결 앱 오류가 있었음", "evidence": ["강의실 사진(10:31)"]},
    ]},
    "draft_correction": {"captured_at": NOW, "correction": {"course_code": "YCA1001", "course_title": "글쓰기", "class_date": "2026-12-01", "recorded_status": "absent", "requested_status": "present", "reason": "수업에 출석했고 전자출결 앱 오류가 있었음", "evidence": ["강의실 사진(10:31)"], "recipient": "김연세 교수님"}},
    "calculate_graduation_progress": {
        "profile": {"campus": "sinchon", "college": "사회과학대학", "major": "정치외교학과", "admission_year": "2023"},
        "sources": [{"id": "rule2023", "url": "https://www.yonsei.ac.kr/sc/376/subview.do", "checked_on": "2026-12-01", "title": "2023학번 졸업요건"}],
        "courses": [
            {"course_code": "POL1001", "title": "정치학개론", "credits": 3, "status": "completed", "categories": ["major_core"]},
            {"course_code": "POL2101", "title": "비교정치론", "credits": 3, "status": "in_progress", "categories": ["major_core"]},
            {"course_code": "YCA1001", "title": "글쓰기", "credits": 3, "status": "completed", "categories": ["general"]},
        ],
        "facts": {"english_certified": False},
        "requirements": [
            {"id": "total", "label": "졸업 학점", "type": "total_credits", "minimum": 126, "source_id": "rule2023"},
            {"id": "major", "label": "전공 학점", "type": "category_credits", "category": "major_core", "minimum": 48, "source_id": "rule2023"},
            {"id": "writing", "label": "글쓰기 이수", "type": "course_set", "course_codes": ["YCA1001"], "minimum_count": 1, "source_id": "rule2023"},
            {"id": "english", "label": "영어 인증", "type": "fact", "key": "english_certified", "expected": True, "source_id": "rule2023"},
        ],
        "official_progress": [],
    },
    "calculate_teaching_credential": {"profile": {"major": "정치외교학과"}, "requirements": [
        {"name": "교직 이론", "required": 12, "completed": 6, "status": "in_progress", "source": "교직과정 안내"},
        {"name": "교육봉사", "required": 1, "completed": 0, "status": "missing", "deadline": "2027-06-30", "source": "교직과정 안내"},
    ]},
    "summarize_shuttle": {"filters": {"date": "2026-12-08", "depart_after": "07:00", "depart_before": "10:00", "minimum_remaining_seats": 1}, "options": [
        {"trip_id": "T1", "origin": "신촌", "destination": "국제캠퍼스", "date": "2026-12-08", "departure_time": "07:30", "remaining_seats": 5},
        {"trip_id": "T2", "origin": "신촌", "destination": "국제캠퍼스", "date": "2026-12-08", "departure_time": "08:30", "remaining_seats": 0},
    ]},
    "check_shuttle_seats": {"trip": {"trip_id": "T1", "departure_time": "07:30", "remaining_seats": 5, "reservation_allowed": True, "waitlist_allowed": False, "observed_at": NOW}},
    "prepare_shuttle_booking": {"query": {"origin": "신촌", "destination": "국제캠퍼스", "date": "2026-12-08", "depart_after": "07:00", "depart_before": "10:00", "preferred_time": "07:30"}, "trips": [
        {"departure_time": "07:30", "arrival_time": "08:40", "remaining_seats": 5, "reservation_allowed": True, "waitlist_allowed": False, "bus_name": "1호차", "route": "신촌→국제", "date": "2026-12-08", "areaDivCd": "신촌", "busCd": "B01"},
    ]},
    "search_spaces": {"query": {"date": "2026-12-10", "start": "18:00", "end": "20:00", "minimum_capacity": 10, "required_equipment": ["빔프로젝터"]}, "spaces": [
        {"id": "S1", "name": "세미나실 A", "building": "학생회관", "date": "2026-12-10", "available_start": "17:00", "available_end": "22:00", "capacity": 20, "equipment": ["빔프로젝터", "화이트보드"], "available": True},
        {"id": "S2", "name": "스터디룸 3", "building": "중앙도서관", "date": "2026-12-10", "available_start": "18:00", "available_end": "19:00", "capacity": 6, "equipment": [], "available": True},
    ]},
    "check_space_rules": {"applicant_type": "student", "requested_on": NOW, "date": "2026-12-10", "start": "18:00", "end": "20:00", "bookings_in_same_7_day_window": 0, "restricted_period": False},
    "prepare_space_request": {"applicant_type": "student", "organizer": "정치외교학과 스터디", "contact": "010-0000-0000", "date": "2026-12-10", "start": "18:00", "end": "20:00", "headcount": 12, "purpose": "학회 스터디", "equipment": ["빔프로젝터"]},
    "rank_scholarships": {"now": NOW, "scholarships": [
        {"name": "연세 성적우수장학", "eligible": True, "deadline": "2026-12-20T23:59:00+09:00", "benefit": "등록금 50%", "amount": 3000000, "required_documents": ["신청서"], "missing_documents": [], "application_status": "not_started", "source": "https://www.yonsei.ac.kr/sc/292/subview.do"},
        {"name": "외부 재단 장학", "eligible": "unknown", "deadline": "2026-12-06T18:00:00+09:00", "benefit": "200만원", "required_documents": ["추천서", "성적증명서"], "missing_documents": ["추천서"], "application_status": "not_started", "source": "https://www.yonsei.ac.kr/sc/58/subview.do"},
    ]},
    "track_exchange_journey": {"route": "교환학생(2027-2)", "stages": [
        {"stage": "yonsei_application", "status": "done", "source": "국제처 공지"},
        {"stage": "nomination", "status": "in_progress", "deadline": "2027-01-15T17:00:00+09:00", "owner": "국제처", "missing_documents": [], "source": "국제처 공지"},
        {"stage": "host_application", "status": "not_started", "deadline": "2027-03-01T17:00:00+09:00", "owner": "학생", "missing_documents": ["여권 사본"], "source": "상대교 안내"},
    ]},
    "prepare_dorm_action": {"campus": "sinchon", "dorm": "우정원", "action": "repair", "official_status": "입사 중"},
    "build_application_radar": {"now": NOW, "applications": [
        {"name": "복수전공 신청", "category": "major", "opens_at": "2026-12-08T09:00:00+09:00", "closes_at": "2026-12-12T17:00:00+09:00", "status": "not_started", "eligible": True, "missing_items": ["학업계획서"], "source": "https://www.yonsei.ac.kr/bbs/sc/58/944806/artclView.do", "next_action": "학업계획서 작성"},
    ]},
    "prepare_certificate_issue": {"certificate_type": "enrollment", "language": "ko", "copies": 1, "purpose": "제출용", "output": "pdf", "login_state": "connected", "platform": "windows"},
    "prepare_student_document": {"document_type": "tuition_payment", "language": "ko", "purpose": "연말정산", "output_format": "pdf"},
    "build_daily_briefing": {"items": [
        {"title": "비교정치론 (연희관 201)", "category": "class", "due_at": "2026-12-05T10:30:00+09:00", "source": "학사정보시스템", "status": "scheduled"},
        {"title": "글쓰기 과제 3", "category": "deadline", "due_at": "2026-12-05T23:59:00+09:00", "source": "LearnUs", "status": "open"},
        {"title": "세아해암장학생 추천 마감", "category": "notice", "due_at": "2026-12-06T18:00:00+09:00", "source": "연세대 공지", "status": "open"},
    ]},
}


GRAD_PATH = {
    "terms": ["2027-1", "2027-2"],
    "max_credits_per_term": 18,
    "completed_course_codes": ["POL1001", "YCA1001"],
    "courses": [
        {"course_code": "POL3101", "title": "국제정치경제", "credits": 3, "requirement_ids": ["major", "total"], "prerequisites": ["POL2101"], "priority": 4},
        {"course_code": "POL2101", "title": "비교정치론", "credits": 3, "requirement_ids": ["major", "total"]},
        {"course_code": "POL3201", "title": "정치사상", "credits": 3, "requirement_ids": ["major", "total"], "offered_terms": ["2027-2"]},
    ],
}


def main():
    import sys
    out = Path(__file__).parent
    sys.path.insert(0, str(out.parent))
    from yl import tools  # progress must be real calculate_graduation_progress output
    SAMPLES["plan_graduation_path"] = {"progress": tools.run("calculate_graduation_progress", SAMPLES["calculate_graduation_progress"]), **GRAD_PATH}
    for name, data in SAMPLES.items():
        (out / f"{name}.json").write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"wrote {len(SAMPLES)} samples")


if __name__ == "__main__":
    main()
