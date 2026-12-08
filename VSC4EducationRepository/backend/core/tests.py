import json
import hashlib
import zipfile
from io import BytesIO

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client, TestCase

from core.models import ActivityVersion, Course, CourseGroup, ImportWarning, Submission
from core.services.activity_import import ActivityZipImportService
from core.services.event_receipts import verify_payload_signature
from core.services.safe_zip import ZipValidationError
from core.services.submission_import import SubmissionZipImportService


def zip_upload(name, entries):
    buffer = BytesIO()
    with zipfile.ZipFile(buffer, "w") as zf:
        for path, value in entries.items():
            if isinstance(value, (dict, list)):
                value = json.dumps(value)
            zf.writestr(path, value)
    return SimpleUploadedFile(name, buffer.getvalue(), content_type="application/zip")


def manifest(version="1.0.0"):
    return {
        "id": "poo-basico-01",
        "title": "POO basico",
        "description": "Actividad de objetos",
        "version": version,
        "tasks": [
            {"id": "encapsulation", "title": "Encapsulamiento", "file": "tasks/encapsulation.md"},
            {"id": "behavior", "title": "Comportamiento", "file": "tasks/behavior.md"},
        ],
    }


def hashed_events(rows):
    previous_hash = None
    result = []
    for row in rows:
        event = {**row, "previousHash": previous_hash}
        event_hash = hashlib.sha256(
            f"{previous_hash or ''}{json.dumps(event, sort_keys=True, separators=(',', ':'), ensure_ascii=False)}".encode("utf-8")
        ).hexdigest()
        event["hash"] = event_hash
        previous_hash = event_hash
        result.append(event)
    return result


def activity_zip(version="1.0.0", container=False):
    root = "activity/" if container else ""
    return zip_upload(
        f"activity-{version}.zip",
        {
            root + "manifest.json": manifest(version),
            root + "agent/instructions.md": "Trabaja con cuidado.",
            root + "starter/proyecto-base/package.json": "{}",
            root + "tasks/encapsulation.md": "# Tarea",
        },
    )


def submission_zip(with_git=False, with_agent=True, invalid_jsonl=False, student_id="ana-001"):
    events = [
        json.dumps({"timestamp": "2026-06-11T10:00:00Z", "event": "task_started", "taskId": "encapsulation"}),
        json.dumps({"timestamp": "2026-06-11T10:10:00Z", "event": "task_finished", "taskId": "encapsulation"}),
        json.dumps({"timestamp": "2026-06-11T10:11:00Z", "event": "submission_exported"}),
    ]
    if invalid_jsonl:
        events.append("{broken")

    entries = {
        ".vsc4education/activity-manifest.json": manifest(),
        ".vsc4education/activity-configuration.json": {"loadedAt": "2026-06-11T09:00:00Z"},
        f".vsc4education/contributions/{student_id}/profile.json": {
            "firstName": "Ana",
            "lastName": "Garcia",
            "institutionalId": student_id,
        },
        f".vsc4education/contributions/{student_id}/state.json": {
            "tasks": {"encapsulation": {"status": "completed"}, "behavior": {"status": "pending"}},
        },
        f".vsc4education/contributions/{student_id}/events.jsonl": "\n".join(events),
        f".vsc4education/contributions/{student_id}/task-metadata/encapsulation.json": {
            "durationSeconds": 600,
            "saveCount": 3,
            "modifiedFiles": ["src/Animal.ts"],
        },
        "src/Animal.ts": "export class Animal {}",
    }
    if with_agent:
        entries[f".vsc4education/contributions/{student_id}/agent-interactions.jsonl"] = "\n".join(
            [
                json.dumps({"timestamp": "2026-06-11T10:01:00Z", "actor": "student", "message": "Ayuda"}),
                json.dumps({"timestamp": "2026-06-11T10:02:00Z", "actor": "agent", "agent": "chatGPT", "message": "Piensa en atributos privados"}),
            ]
        )
    if with_git:
        entries[".git/HEAD"] = "ref: refs/heads/main"
    return zip_upload("submission.zip", entries)


def terminal_command_events():
    # Shape produced by the Student extension from version 0.0.11.
    command = {"executionId": "exec-1", "terminal": "zsh", "commandLine": "python3 ./src/main.py", "commandLineConfidence": "high"}
    return [
        {"timestamp": "2026-06-11T10:06:00Z", "event": "terminal_shell_integration_activated", "taskId": "encapsulation", "data": {"terminal": "zsh"}},
        {"timestamp": "2026-06-11T10:07:00Z", "event": "terminal_command_started", "taskId": "encapsulation", "data": {**command, "cwd": "."}},
        {
            "timestamp": "2026-06-11T10:07:02Z",
            "event": "terminal_command_finished",
            "taskId": "encapsulation",
            "data": {
                **command,
                "exitCode": 1,
                "durationMs": 2000,
                "outputTail": 'Traceback (most recent call last):\n  File "./src/main.py", line 3\nZeroDivisionError: division by zero',
                "outputTailLines": 3,
                "outputTailTruncated": False,
            },
        },
    ]


def review_submission_zip(tampered=False, with_terminal=False):
    events = hashed_events(
        [
            {"timestamp": "2026-06-11T10:00:00Z", "event": "task_started", "taskId": "encapsulation"},
            {
                "timestamp": "2026-06-11T10:03:00Z",
                "event": "file_changed",
                "taskId": "encapsulation",
                "data": {"file": "src/Animal.ts", "changeCount": 2, "lines": [{"start": 1, "end": 3}]},
            },
            {"timestamp": "2026-06-11T10:05:00Z", "event": "file_saved", "taskId": "encapsulation", "data": {"file": "src/Animal.ts"}},
            *(terminal_command_events() if with_terminal else []),
            {"timestamp": "2026-06-11T10:10:00Z", "event": "task_finished", "taskId": "encapsulation"},
            {"timestamp": "2026-06-11T10:11:00Z", "event": "submission_exported"},
        ]
    )
    if tampered:
        events[1]["data"]["changeCount"] = 99
    return zip_upload(
        "review-submission.zip",
        {
            ".vsc4education/activity-manifest.json": manifest(),
            ".vsc4education/activity-configuration.json": {"loadedAt": "2026-06-11T09:00:00Z"},
            ".vsc4education/contributions/ana-001/profile.json": {"firstName": "Ana", "lastName": "Garcia"},
            ".vsc4education/contributions/ana-001/state.json": {"tasks": {"encapsulation": {"status": "completed"}}},
            ".vsc4education/contributions/ana-001/events.jsonl": "\n".join(json.dumps(event) for event in events),
            ".vsc4education/contributions/ana-001/agent-interactions.jsonl": "\n".join(
                [
                    json.dumps({"timestamp": "2026-06-11T10:01:00Z", "actor": "student", "message": "Ayuda", "taskId": "encapsulation"}),
                    json.dumps({"timestamp": "2026-06-11T10:02:00Z", "actor": "agent", "agent": "chatGPT", "message": "Piensa en atributos privados", "taskId": "encapsulation"}),
                ]
            ),
            "src/Animal.ts": "export class Animal {}",
        },
    )


class ImportServicesTests(TestCase):
    def test_import_activity_zip(self):
        activity_version = ActivityZipImportService().import_zip(activity_zip())

        self.assertEqual(activity_version.activity.activity_id, "poo-basico-01")
        self.assertEqual(activity_version.version, "1.0.0")
        self.assertEqual(activity_version.tasks.count(), 2)

    def test_import_activity_zip_with_single_container(self):
        activity_version = ActivityZipImportService().import_zip(activity_zip(container=True))

        self.assertEqual(activity_version.activity.activity_id, "poo-basico-01")

    def test_import_two_versions_of_same_activity(self):
        ActivityZipImportService().import_zip(activity_zip("1.0.0"))
        ActivityZipImportService().import_zip(activity_zip("1.1.0"))

        self.assertEqual(ActivityVersion.objects.count(), 2)

    def test_register_activity_draft_endpoint(self):
        course = Course.objects.create(name="Programacion I", code="PI")
        group = CourseGroup.objects.create(course=course, name="1", term="2026")

        response = Client().post(
            "/api/activities/register-draft/",
            data=json.dumps({
                "activityId": "poo-basico-01",
                "version": "1.0.0",
                "title": "POO basico",
                "description": "Draft activity",
                "courseGroupId": group.id,
            }),
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 201)
        activity_version = ActivityVersion.objects.get()
        self.assertEqual(activity_version.status, ActivityVersion.STATUS_DRAFT)
        self.assertFalse(activity_version.original_zip)
        self.assertIsNone(activity_version.checksum_sha256)
        self.assertEqual(activity_version.course_groups.get().id, group.id)

    def test_import_activity_zip_completes_matching_draft(self):
        activity_response = Client().post(
            "/api/activities/register-draft/",
            data=json.dumps({
                "activityId": "poo-basico-01",
                "version": "1.0.0",
                "title": "Draft title",
            }),
            content_type="application/json",
        )
        draft_id = activity_response.json()["id"]

        activity_version = ActivityZipImportService().import_zip(activity_zip())

        self.assertEqual(activity_version.id, draft_id)
        self.assertEqual(activity_version.status, ActivityVersion.STATUS_IMPORTED)
        self.assertTrue(activity_version.original_zip)
        self.assertIsNotNone(activity_version.checksum_sha256)
        self.assertEqual(activity_version.tasks.count(), 2)

    def test_event_server_config_survives_draft_completion(self):
        client = Client()
        activity_response = client.post(
            "/api/activities/register-draft/",
            data=json.dumps({
                "activityId": "poo-basico-01",
                "version": "1.0.0",
                "title": "Draft title",
            }),
            content_type="application/json",
        )
        draft_id = activity_response.json()["id"]
        token_response = client.post(
            f"/api/activity-versions/{draft_id}/event-ingestion-token/",
            data=json.dumps({"name": "Teacher panel"}),
            content_type="application/json",
        )

        self.assertEqual(token_response.status_code, 201)
        draft = ActivityVersion.objects.get(id=draft_id)
        draft_event_server = draft.manifest["repository"]["eventServer"]
        self.assertEqual(draft_event_server["ingestionToken"], token_response.json()["token"])

        activity_version = ActivityZipImportService().import_zip(activity_zip())

        self.assertEqual(activity_version.id, draft_id)
        self.assertEqual(activity_version.status, ActivityVersion.STATUS_IMPORTED)
        event_server = activity_version.manifest["repository"]["eventServer"]
        self.assertEqual(event_server["ingestionToken"], token_response.json()["token"])
        self.assertEqual(event_server["activityVersionId"], draft_id)

    def test_import_submission_without_git_or_agent_interactions(self):
        activity_version = ActivityZipImportService().import_zip(activity_zip())
        submission = SubmissionZipImportService().import_zip(submission_zip(with_git=False, with_agent=False), activity_version)

        self.assertFalse(submission.has_git)
        self.assertEqual(submission.agent_interaction_count, 0)
        self.assertEqual(submission.task_states.count(), 2)
        self.assertTrue(ImportWarning.objects.filter(submission=submission, code="missing_agent_interactions").exists())

    def test_import_submission_with_git_and_agent_interactions(self):
        activity_version = ActivityZipImportService().import_zip(activity_zip())
        submission = SubmissionZipImportService().import_zip(submission_zip(with_git=True, with_agent=True), activity_version)

        self.assertTrue(submission.has_git)
        self.assertEqual(submission.agent_interaction_count, 2)
        self.assertEqual(submission.agent_summary.providers, ["chatGPT"])

    def test_import_submission_stores_repository_name(self):
        activity_version = ActivityZipImportService().import_zip(activity_zip())
        submission = SubmissionZipImportService().import_zip(submission_zip(), activity_version, name="Grupo A")

        self.assertEqual(submission.name, "Grupo A")

    def test_import_submission_with_partially_invalid_jsonl(self):
        activity_version = ActivityZipImportService().import_zip(activity_zip())
        submission = SubmissionZipImportService().import_zip(submission_zip(invalid_jsonl=True), activity_version)

        self.assertEqual(submission.event_count, 3)
        self.assertTrue(ImportWarning.objects.filter(submission=submission, code="invalid_events_jsonl_lines").exists())

    def test_reject_required_corrupt_json(self):
        activity_version = ActivityZipImportService().import_zip(activity_zip())
        broken = zip_upload(
            "broken.zip",
            {
                ".vsc4education/activity-manifest.json": "{broken",
                ".vsc4education/activity-configuration.json": {},
                ".vsc4education/contributions/ana-001/profile.json": {},
                ".vsc4education/contributions/ana-001/state.json": {},
                ".vsc4education/contributions/ana-001/events.jsonl": "",
            },
        )

        with self.assertRaises(ZipValidationError):
            SubmissionZipImportService().import_zip(broken, activity_version)

    def test_reject_path_traversal(self):
        unsafe = zip_upload("unsafe.zip", {"../manifest.json": manifest()})

        with self.assertRaises(ZipValidationError):
            ActivityZipImportService().import_zip(unsafe)

    def test_duplicate_same_zip_returns_existing_activity_version(self):
        first = ActivityZipImportService().import_zip(activity_zip())
        second = ActivityZipImportService().import_zip(activity_zip())

        self.assertEqual(first.id, second.id)
        self.assertEqual(ActivityVersion.objects.count(), 1)

    def test_submission_checksum_duplicate_returns_existing_submission(self):
        activity_version = ActivityZipImportService().import_zip(activity_zip())
        first_upload = submission_zip()
        second_upload = SimpleUploadedFile("submission.zip", first_upload.read(), content_type="application/zip")
        first = SubmissionZipImportService().import_zip(first_upload, activity_version)
        second = SubmissionZipImportService().import_zip(second_upload, activity_version)

        self.assertEqual(first.id, second.id)
        self.assertEqual(Submission.objects.count(), 1)

    def test_course_activity_versions_endpoint(self):
        course = Course.objects.create(name="Programacion I", code="PI")
        group = CourseGroup.objects.create(course=course, name="1", term="2026")
        activity_version = ActivityZipImportService().import_zip(activity_zip(), course_group=group)

        response = Client().get(f"/api/courses/{course.id}/activity-versions/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()[0]["id"], activity_version.id)
        self.assertEqual(response.json()[0]["courseGroups"][0]["id"], group.id)

    def test_student_event_server_issues_signed_receipt(self):
        activity_version = ActivityZipImportService().import_zip(activity_zip())
        client = Client()

        token_response = client.post(
            f"/api/activity-versions/{activity_version.id}/event-ingestion-token/",
            data=json.dumps({"name": "Lab group"}),
            content_type="application/json",
        )
        self.assertEqual(token_response.status_code, 201)
        token_data = token_response.json()

        session_response = client.post(
            "/api/integration/student/event-sessions/",
            data=json.dumps({
                "activityId": "poo-basico-01",
                "version": "1.0.0",
                "studentId": "ana-001",
                "contributionId": "ana-001",
                "clientSessionId": "client-session-1",
            }),
            content_type="application/json",
            HTTP_X_VSC4E_INGESTION_TOKEN=token_data["token"],
        )
        self.assertEqual(session_response.status_code, 201)
        session_data = session_response.json()

        receipt_response = client.post(
            f"/api/integration/student/event-sessions/{session_data['sessionId']}/receipts/",
            data=json.dumps({
                "events": [{
                    "id": "event-1",
                    "timestamp": "2026-06-11T10:00:00Z",
                    "previousHash": None,
                    "hash": "a" * 64,
                    "envelopeSha256": "b" * 64,
                }]
            }),
            content_type="application/json",
            HTTP_X_VSC4E_SESSION_TOKEN=session_data["sessionToken"],
        )
        self.assertEqual(receipt_response.status_code, 201)
        receipt = receipt_response.json()["receipts"][0]
        self.assertTrue(verify_payload_signature(
            token_data["publicSigningKey"],
            receipt["payload"],
            receipt["signature"],
        ))
        self.assertEqual(receipt["eventHash"], "a" * 64)

    def test_submission_event_sessions_endpoint_matches_live_session(self):
        activity_version = ActivityZipImportService().import_zip(activity_zip())
        client = Client()

        token_response = client.post(
            f"/api/activity-versions/{activity_version.id}/event-ingestion-token/",
            data=json.dumps({"name": "Lab group"}),
            content_type="application/json",
        )
        token_data = token_response.json()

        session_response = client.post(
            "/api/integration/student/event-sessions/",
            data=json.dumps({
                "activityId": "poo-basico-01",
                "version": "1.0.0",
                "studentId": "ana-001",
                "contributionId": "ana-001",
                "clientSessionId": "client-session-1",
            }),
            content_type="application/json",
            HTTP_X_VSC4E_INGESTION_TOKEN=token_data["token"],
        )
        session_data = session_response.json()

        client.post(
            f"/api/integration/student/event-sessions/{session_data['sessionId']}/receipts/",
            data=json.dumps({
                "events": [{
                    "id": "event-1",
                    "timestamp": "2026-06-11T10:00:00Z",
                    "previousHash": None,
                    "hash": "a" * 64,
                    "envelopeSha256": "b" * 64,
                }]
            }),
            content_type="application/json",
            HTTP_X_VSC4E_SESSION_TOKEN=session_data["sessionToken"],
        )

        submission = SubmissionZipImportService().import_zip(submission_zip(student_id="ana-001"), activity_version)

        response = client.get(f"/api/submissions/{submission.id}/event-sessions/")
        data = response.json()

        self.assertEqual(response.status_code, 200)
        self.assertEqual(data["sessionCount"], 1)
        self.assertEqual(data["sessions"][0]["clientSessionId"], "client-session-1")
        self.assertEqual(data["sessions"][0]["receiptCount"], 1)
        self.assertEqual(data["sessions"][0]["lastEventHash"], "a" * 64)

    def test_activity_metrics_can_be_filtered_by_course(self):
        course_a = Course.objects.create(name="Programacion I", code="PI")
        course_b = Course.objects.create(name="Programacion II", code="PII")
        group_a = CourseGroup.objects.create(course=course_a, name="1", term="2026")
        group_b = CourseGroup.objects.create(course=course_b, name="1", term="2026")
        activity_version = ActivityZipImportService().import_zip(activity_zip(), course_group=group_a)
        activity_version.course_groups.add(group_b)
        SubmissionZipImportService().import_zip(submission_zip(student_id="ana-001"), activity_version, course_group=group_a)
        SubmissionZipImportService().import_zip(submission_zip(student_id="bea-002"), activity_version, course_group=group_b)

        response = Client().get(f"/api/activity-versions/{activity_version.id}/metrics/?courseId={course_a.id}")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["submissions"], 1)
        self.assertEqual(response.json()["uniqueStudents"], 1)

    def test_submission_review_endpoint_returns_teacher_like_sections(self):
        activity_version = ActivityZipImportService().import_zip(activity_zip())
        submission = SubmissionZipImportService().import_zip(review_submission_zip(), activity_version, name="Solucion oficial")

        response = Client().get(f"/api/submissions/{submission.id}/review/")
        data = response.json()

        self.assertEqual(response.status_code, 200)
        self.assertEqual(data["integrity"]["status"], "valid")
        self.assertEqual(data["summary"]["filesModified"], 1)
        self.assertEqual(data["summary"]["agentInteractions"], 2)
        self.assertEqual(data["agentInteractions"][0]["actor"], "student")
        self.assertTrue(data["agencyMetrics"]["groups"])
        self.assertIn("observableAgency", data["agencyMetrics"])
        self.assertGreaterEqual(data["agencyMetrics"]["observableAgency"]["score"], 0)
        self.assertLessEqual(data["agencyMetrics"]["observableAgency"]["score"], 100)
        self.assertTrue(data["agencyMetrics"]["observableAgency"]["dimensions"])
        metric_names = [metric["name"] for group in data["agencyMetrics"]["groups"] for metric in group["metrics"]]
        self.assertIn("Integridad de la cadena hash", metric_names)

    def test_submission_review_endpoint_detects_hash_mismatch(self):
        activity_version = ActivityZipImportService().import_zip(activity_zip())
        submission = SubmissionZipImportService().import_zip(review_submission_zip(tampered=True), activity_version)

        response = Client().get(f"/api/submissions/{submission.id}/review/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["integrity"]["status"], "invalid")

    def test_submission_review_keeps_terminal_command_events(self):
        activity_version = ActivityZipImportService().import_zip(activity_zip())
        baseline = SubmissionZipImportService().import_zip(review_submission_zip(), activity_version)
        submission = SubmissionZipImportService().import_zip(review_submission_zip(with_terminal=True), activity_version)

        counts = {summary.event_type: summary.count for summary in submission.event_summaries.all()}
        self.assertEqual(counts["terminal_command_started"], 1)
        self.assertEqual(counts["terminal_command_finished"], 1)

        data = Client().get(f"/api/submissions/{submission.id}/review/").json()
        baseline_data = Client().get(f"/api/submissions/{baseline.id}/review/").json()
        self.assertEqual(data["integrity"]["status"], "valid")
        self.assertEqual(data["summary"]["filesModified"], baseline_data["summary"]["filesModified"])
        finished = next(event for event in data["events"] if event["event"] == "terminal_command_finished")
        self.assertEqual(finished["data"]["exitCode"], 1)
        self.assertIn("ZeroDivisionError", finished["data"]["outputTail"])
        self.assertEqual(Client().get(f"/api/submissions/{submission.id}/review-v2/").status_code, 200)

    def test_activity_review_dashboard_aggregates_submission_reviews(self):
        activity_version = ActivityZipImportService().import_zip(activity_zip())
        SubmissionZipImportService().import_zip(review_submission_zip(), activity_version)
        SubmissionZipImportService().import_zip(review_submission_zip(tampered=True), activity_version)

        response = Client().get(f"/api/activity-versions/{activity_version.id}/review-dashboard/")
        data = response.json()

        self.assertEqual(response.status_code, 200)
        self.assertEqual(data["submissionCount"], 2)
        self.assertEqual(data["reviewedSubmissionCount"], 2)
        self.assertEqual(data["summary"]["agentInteractions"]["avg"], 2)
        self.assertEqual(data["summary"]["uniqueLinesTouched"]["min"], 3)
        self.assertGreaterEqual(data["agency"]["score"]["max"], 0)
        self.assertLessEqual(data["agency"]["score"]["max"], 100)
        self.assertEqual(data["integrity"]["valid"], 1)
        self.assertEqual(data["integrity"]["invalid"], 1)
        self.assertTrue(data["metricGroups"])

    def test_submission_analysis_returns_values_by_submission(self):
        activity_version = ActivityZipImportService().import_zip(activity_zip())
        submission = SubmissionZipImportService().import_zip(review_submission_zip(), activity_version, name="Solucion oficial")

        response = Client().get(f"/api/activity-versions/{activity_version.id}/submission-analysis/")
        data = response.json()

        self.assertEqual(response.status_code, 200)
        self.assertEqual(data["reviewedSubmissionCount"], 1)
        self.assertEqual(data["submissions"][0]["submissionId"], submission.id)
        self.assertEqual(data["submissions"][0]["submissionName"], "Solucion oficial")
        self.assertEqual(data["submissions"][0]["summary"]["activeMinutes"], 11)
        self.assertGreaterEqual(data["submissions"][0]["agencyScore"], 0)
        self.assertLessEqual(data["submissions"][0]["agencyScore"], 100)
        self.assertTrue(data["submissions"][0]["agencyMetrics"])

    def test_activity_review_dashboard_v2_aggregates_submission_reviews(self):
        activity_version = ActivityZipImportService().import_zip(activity_zip())
        SubmissionZipImportService().import_zip(review_submission_zip(), activity_version)
        SubmissionZipImportService().import_zip(review_submission_zip(tampered=True), activity_version)

        response = Client().get(f"/api/activity-versions/{activity_version.id}/review-dashboard-v2/")
        data = response.json()

        self.assertEqual(response.status_code, 200)
        self.assertEqual(data["metricsSchemaVersion"], "2.0.0")
        self.assertEqual(data["submissionCount"], 2)
        self.assertEqual(data["reviewedSubmissionCount"], 2)
        for key in ("traceability", "engagement", "authorship", "agentSupport"):
            self.assertGreaterEqual(data[key]["score"]["max"], 0)
            self.assertLessEqual(data[key]["score"]["max"], 100)
        self.assertGreaterEqual(data["summary"]["score"]["max"], 0)
        self.assertLessEqual(data["summary"]["score"]["max"], 100)

    def test_submission_analysis_v2_returns_four_indices_by_submission(self):
        activity_version = ActivityZipImportService().import_zip(activity_zip())
        submission = SubmissionZipImportService().import_zip(review_submission_zip(), activity_version, name="Solucion oficial")

        response = Client().get(f"/api/activity-versions/{activity_version.id}/submission-analysis-v2/")
        data = response.json()

        self.assertEqual(response.status_code, 200)
        self.assertEqual(data["reviewedSubmissionCount"], 1)
        row = data["submissions"][0]
        self.assertEqual(row["submissionId"], submission.id)
        self.assertEqual(row["submissionName"], "Solucion oficial")
        for key in ("traceabilityScore", "engagementScore", "authorshipScore", "agentSupportScore", "summaryScore"):
            self.assertGreaterEqual(row[key], 0)
            self.assertLessEqual(row[key], 100)
        self.assertIn(row["summaryLevel"], {"muy alta", "alta", "media", "baja", "insuficiente"})
        self.assertTrue(row["atoms"])
        self.assertIn("T1", row["atoms"])
        self.assertIn("A1", row["atoms"])
        self.assertIn("S1", row["atoms"])

    def test_submission_review_v2_endpoint_returns_four_indices(self):
        activity_version = ActivityZipImportService().import_zip(activity_zip())
        submission = SubmissionZipImportService().import_zip(review_submission_zip(), activity_version, name="Solucion oficial")

        response = Client().get(f"/api/submissions/{submission.id}/review-v2/")
        data = response.json()

        self.assertEqual(response.status_code, 200)
        self.assertEqual(data["submissionId"], submission.id)
        self.assertEqual(data["metricsSchemaVersion"], "2.0.0")
        for key in ("traceability", "engagement", "authorship", "agentSupport"):
            self.assertGreaterEqual(data[key]["score"], 0)
            self.assertLessEqual(data[key]["score"], 100)
            self.assertIn(data[key]["confidence"], {"alta", "media", "limitada"})
        self.assertEqual(set(data["engagement"]["subdimensions"].keys()), {"presencia", "intensidad", "alineacion", "gestionProceso", "validacion"})
        self.assertIn(data["summary"]["level"], {"muy alta", "alta", "media", "baja", "insuficiente"})
        self.assertTrue(data["atoms"])
