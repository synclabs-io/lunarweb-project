import os
import base64
import hashlib
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

os.environ.setdefault("WEBHOOK_TOKEN", "test-token-" + "x" * 40)

import httpx

from src.app.main import app
from src.config.kafka_broker import BackendSettings
from src.infrastructure.backend.backend_service import BackendProtocolError, BackendService
from src.infrastructure.file.file_service import OneCProtocolError, OneCService
from src.infrastructure.kafka.kafka_service import KafkaProducer
from src.infrastructure.storage.assignment_store import AssignmentStore
from src.schemas.events import Assignment, EmployeeProvision

PREFIX = "/integrations/1c/v1"
AUTH = {"Authorization": "Bearer " + os.environ["WEBHOOK_TOKEN"]}
ASSIGNMENT = {
    "externalId": "4e8d1c48-6d51-49d5-960c-018f875df1cf",
    "employeeNumber": "000001",
    "documentId": "f47fb8ab-7a0d-41c8-8a86-1fcb1d83c2a2",
    "revisionId": "10685c72-9961-45ab-b5ac-9fe561ff4b60",
    "revision": "1", "title": "Инструкция по охране труда",
    "body": "Материал редакции\nВторая строка", "dueDate": "2026-12-20",
}


def confirmation(assignment=ASSIGNMENT):
    return {
        "externalId": assignment["externalId"], "status": "signed",
        "confirmationId": "confirmation-1", "thumbprint": "a" * 40,
        "signatureBase64": "c2lnbmF0dXJl", "signedAt": "2026-12-10T12:00:00+03:00",
        "signedContent": "Я ознакомлен" + Assignment(**assignment).signed_suffix(),
    }


def pdf_assignment(data=b"%PDF-1.7\nfixture\n%%EOF"):
    return ASSIGNMENT | {"pdf": {
        "name": "Инструкция.pdf",
        "base64": base64.b64encode(data).decode(),
        "sha256": hashlib.sha256(data).hexdigest().upper(),
    }}


class RoutesTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.storage = AssignmentStore(str(Path(self.temp.name) / "assignments.db"))
        self.storage.start()
        self.store_patch = patch("src.app.main.store", return_value=self.storage)
        self.store_patch.start()
        self.send = AsyncMock()
        self.kafka_patch = patch("src.app.main.kafka.send", self.send)
        self.kafka_patch.start()
        self.client = httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://gateway")

    async def asyncTearDown(self):
        await self.client.aclose()
        self.kafka_patch.stop()
        self.store_patch.stop()
        self.temp.cleanup()

    async def post_assignment(self, data=ASSIGNMENT):
        return await self.client.post(PREFIX + "/assignments", headers=AUTH, json=data)

    async def submit(self, data=None):
        data = data or confirmation()
        return await self.client.post(PREFIX + f"/assignments/{data['externalId']}/confirmation", headers=AUTH, json=data)

    async def status(self):
        return await self.client.get(PREFIX + f"/assignments/{ASSIGNMENT['externalId']}", headers=AUTH)

    async def test_auth_required(self):
        result = await self.client.post(PREFIX + "/assignments", json=ASSIGNMENT)
        self.assertEqual(result.status_code, 401)
        self.send.assert_not_awaited()

    async def test_actual_assignment_json_goes_to_kafka(self):
        self.assertEqual((await self.post_assignment()).status_code, 202)
        self.assertEqual(self.send.call_args.args[0].model_dump(mode="json", exclude_none=True), ASSIGNMENT)
        self.assertEqual(self.send.call_args.kwargs["key"], ASSIGNMENT["externalId"])
        self.assertEqual(self.send.call_args.kwargs["topic"], "signing_requests")

    async def test_same_assignment_retry_does_not_republish(self):
        await self.post_assignment()
        self.assertEqual((await self.post_assignment()).status_code, 202)
        self.send.assert_awaited_once()

    async def test_changed_assignment_conflicts(self):
        await self.post_assignment()
        self.assertEqual((await self.post_assignment(ASSIGNMENT | {"body": "changed"})).status_code, 409)
        self.send.assert_awaited_once()

    async def test_pdf_reaches_kafka_and_signature_matches_onec(self):
        data = pdf_assignment()
        self.assertEqual((await self.post_assignment(data)).status_code, 202)
        self.assertEqual(self.send.call_args.args[0].model_dump(mode="json", exclude_none=True), data)
        proof = confirmation(data)
        self.assertTrue(proof["signedContent"].endswith("\nPDF: Инструкция.pdf\nSHA-256: " + data["pdf"]["sha256"]))
        self.assertEqual((await self.submit(proof)).status_code, 200)
        self.assertEqual((await self.status()).json()["signedContent"], proof["signedContent"])

    async def test_pdf_signature_must_include_exact_pdf_hash(self):
        await self.post_assignment(pdf_assignment())
        self.assertEqual((await self.submit(confirmation())).status_code, 409)
        data = pdf_assignment(b"%PDF-1.7\ndifferent file\n%%EOF")
        self.assertEqual((await self.submit(confirmation(data))).status_code, 409)

    async def test_pdf_validation_rejects_bad_base64_hash_and_file_type(self):
        for overrides in ({"base64": "invalid!"}, {"sha256": "0" * 64}, {"name": ""},
                          {"base64": base64.b64encode(b"not a PDF").decode()}):
            data = pdf_assignment()
            data["pdf"].update(overrides)
            with self.subTest(overrides=overrides):
                self.assertEqual((await self.post_assignment(data)).status_code, 422)
        self.send.assert_not_awaited()

    async def test_same_document_with_different_pdf_is_conflict(self):
        await self.post_assignment(pdf_assignment())
        self.assertEqual((await self.post_assignment(pdf_assignment(b"%PDF-1.7\nchanged\n%%EOF"))).status_code, 409)
        self.send.assert_awaited_once()

    async def test_preexisting_text_assignment_survives_pdf_schema_update(self):
        import json
        with self.storage.connect() as db:
            db.execute("INSERT INTO assignments(id, payload, delivered) VALUES (?, ?, 1)",
                       (ASSIGNMENT["externalId"], json.dumps(ASSIGNMENT, ensure_ascii=False, separators=(",", ":"))))
        self.assertEqual((await self.post_assignment()).status_code, 202)
        self.send.assert_not_awaited()

    async def test_failed_publish_can_be_retried(self):
        self.send.side_effect = TimeoutError
        self.assertEqual((await self.post_assignment()).status_code, 503)
        self.send.side_effect = None
        self.assertEqual((await self.post_assignment()).status_code, 202)
        self.assertEqual(self.send.await_count, 2)

    async def test_onec_poll_before_and_after_signature(self):
        await self.post_assignment()
        self.assertEqual((await self.status()).json(), {"externalId": ASSIGNMENT["externalId"], "status": "pending"})
        self.assertEqual((await self.submit()).status_code, 200)
        result = await self.status()
        body = result.json()
        self.assertEqual(result.headers["cache-control"], "no-store")
        self.assertEqual(body["status"], "signed")
        self.assertEqual(body["signedAt"], "2026-12-10T09:00:00Z")
        self.assertEqual(body["signedContent"], confirmation()["signedContent"])
        self.assertEqual(set(body), {"externalId", "status", "confirmationId", "thumbprint", "signatureBase64", "signedContent", "signedAt"})

    async def test_signature_cannot_be_overwritten(self):
        await self.post_assignment()
        await self.submit()
        self.assertEqual((await self.submit()).status_code, 200)
        self.assertEqual((await self.submit(confirmation() | {"confirmationId": "other"})).status_code, 409)

    async def test_wrong_document_content_rejected(self):
        await self.post_assignment()
        self.assertEqual((await self.submit(confirmation() | {"signedContent": "other"})).status_code, 409)
        self.assertEqual((await self.status()).json()["status"], "pending")

    async def test_wrong_assignment_id_rejected(self):
        await self.post_assignment()
        result = await self.client.post(PREFIX + f"/assignments/{ASSIGNMENT['documentId']}/confirmation", headers=AUTH, json=confirmation())
        self.assertEqual(result.status_code, 409)

    async def test_unknown_assignment_is_404(self):
        self.assertEqual((await self.status()).status_code, 404)
        self.assertEqual((await self.submit()).status_code, 404)

    async def test_evidence_matches_onec_restrictions(self):
        await self.post_assignment()
        for overrides in ({"thumbprint": "a" * 64}, {"signatureBase64": "invalid!"}, {"signedAt": "2026-12-10T12:00:00"}, {"confirmationId": "x" * 81}):
            with self.subTest(overrides=overrides):
                self.assertEqual((await self.submit(confirmation() | overrides)).status_code, 422)

    async def test_data_survives_reopen(self):
        await self.post_assignment()
        await self.submit()
        reopened = AssignmentStore(self.storage.path)
        reopened.start()
        assignment, signed = reopened.get(ASSIGNMENT["externalId"])
        self.assertEqual(assignment.employeeNumber, "000001")
        self.assertEqual(signed.confirmationId, "confirmation-1")
        self.assertTrue(reopened.accept(Assignment(**ASSIGNMENT)))

    async def test_confirmation_id_unique_across_assignments(self):
        await self.post_assignment()
        await self.submit()
        other = ASSIGNMENT | {"externalId": ASSIGNMENT["documentId"]}
        await self.post_assignment(other)
        self.assertEqual((await self.submit(confirmation(other))).status_code, 409)

    async def test_lookup_requires_live_onec(self):
        result = await self.client.post(PREFIX + "/employees/lookup", headers=AUTH, json={"employee_id": "000001"})
        self.assertEqual(result.status_code, 503)

    async def test_employee_creation_requires_configured_backend(self):
        data = {"name": "Сотрудник", "employeeNumber": "000001", "email": "employee@example.test", "password": "initial-password"}
        result = await self.client.post(PREFIX + "/employees", headers=AUTH, json=data)
        self.assertEqual(result.status_code, 503)

    async def test_employee_provision_statuses_match_onec(self):
        data = {"name": "Сотрудник", "employeeNumber": "000001", "email": "employee@example.test", "password": "initial-password"}
        for code in (200, 201, 400, 409, 422):
            with self.subTest(code=code), patch("src.app.main.backend.provision_employee", new=AsyncMock(return_value=code)):
                result = await self.client.post(PREFIX + "/employees", headers=AUTH, json=data)
                self.assertEqual(result.status_code, code)
                self.assertNotIn(data["password"], result.text)

    async def test_provision_validation_does_not_echo_password(self):
        data = {"name": "Сотрудник", "employeeNumber": "000001", "email": "employee@example.test", "password": "pw123"}
        result = await self.client.post(PREFIX + "/employees", headers=AUTH, json=data)
        self.assertEqual(result.status_code, 422)
        self.assertNotIn('"input"', result.text)
        self.assertNotIn('pw123', result.text)

    async def test_storage_failure_is_retryable(self):
        import sqlite3
        with patch.object(self.storage, "accept", side_effect=sqlite3.OperationalError("locked")):
            self.assertEqual((await self.post_assignment()).status_code, 503)
        self.send.assert_not_awaited()

    async def test_lookup_upstream_errors_are_not_absence(self):
        request = httpx.Request("GET", "https://onec.example")
        for exc, code in ((httpx.ConnectError("offline"), 503), (httpx.ReadTimeout("slow"), 504),
                          (httpx.HTTPStatusError("denied", request=request, response=httpx.Response(403)), 502)):
            with self.subTest(code=code), patch("src.app.main.files.lookup_employee", new=AsyncMock(side_effect=exc)):
                result = await self.client.post(PREFIX + "/employees/lookup", headers=AUTH, json={"employee_id": "000001"})
                self.assertEqual(result.status_code, code)

    async def test_exact_bsl_signed_suffix(self):
        expected = ("\nНазначение 1С: " + ASSIGNMENT["externalId"] + "\nДокумент 1С: " + ASSIGNMENT["documentId"]
                    + "\nРедакция: 1 (" + ASSIGNMENT["revisionId"] + ")\n\nИнструкция по охране труда\n\nМатериал редакции\nВторая строка")
        self.assertEqual(Assignment(**ASSIGNMENT).signed_suffix(), expected)


class AccountExchangeTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.backend = BackendService()
        self.backend_patch = patch("src.app.main.backend", self.backend)
        self.backend_patch.start()
        self.client = httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://gateway")
        self.calls = []

    async def asyncTearDown(self):
        await self.client.aclose()
        await self.backend.close()
        self.backend_patch.stop()

    async def connect(self, handler):
        await self.backend.close()
        def capture(request):
            self.calls.append(request)
            return handler(request)
        self.backend._client = httpx.AsyncClient(
            base_url="https://backend.example/", transport=httpx.MockTransport(capture)
        )

    async def lookup(self, employee_number="000001", headers=AUTH):
        return await self.client.get(PREFIX + "/employees/" + employee_number, headers=headers)

    async def test_onec_recovers_login_without_receiving_password(self):
        await self.connect(lambda r: httpx.Response(200, json={
            "employeeNumber": "000001", "email": "employee@example.test",
            "password": "must-not-be-returned", "passwordHash": "must-not-be-returned",
            "name": "Сотрудник",
        }))
        response = await self.lookup()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"employeeNumber": "000001", "email": "employee@example.test"})
        self.assertEqual(response.headers["cache-control"], "no-store")
        self.assertEqual(self.calls[0].method, "GET")
        self.assertEqual(self.calls[0].url.path, PREFIX + "/employees/000001")

    async def test_missing_account_is_404(self):
        await self.connect(lambda r: httpx.Response(404))
        self.assertEqual((await self.lookup()).status_code, 404)

    async def test_account_lookup_requires_configured_backend(self):
        self.assertEqual((await self.lookup()).status_code, 503)

    async def test_lookup_requires_auth_before_contacting_backend(self):
        await self.connect(lambda r: httpx.Response(404))
        self.assertEqual((await self.lookup(headers={})).status_code, 401)
        self.assertEqual(self.calls, [])

    async def test_lookup_rejects_mismatched_and_malformed_accounts(self):
        for body in (
            {"employeeNumber": "other", "email": "employee@example.test"},
            {"employeeNumber": 1, "email": "employee@example.test"},
            {"employeeNumber": "000001", "email": ""},
            {"employeeNumber": "000001"}, [], None,
        ):
            with self.subTest(body=body):
                await self.connect(lambda r: httpx.Response(200, json=body))
                self.assertEqual((await self.lookup()).status_code, 502)

    async def test_lookup_upstream_failures_do_not_mean_account_missing(self):
        for status in (204, 301, 401, 403, 429, 500):
            with self.subTest(status=status):
                await self.connect(lambda r: httpx.Response(status))
                self.assertEqual((await self.lookup()).status_code, 502)

    async def test_lookup_does_not_use_stale_login(self):
        login = {"employeeNumber": "000001", "email": "first@example.test"}
        await self.connect(lambda r: httpx.Response(200, json=login))
        self.assertEqual((await self.lookup()).json()["email"], "first@example.test")
        login["email"] = "second@example.test"
        self.assertEqual((await self.lookup()).json()["email"], "second@example.test")
        self.assertEqual(len(self.calls), 2)

    async def test_backend_connection_and_timeout_errors_are_sanitized(self):
        employee = {"name": "Сотрудник", "employeeNumber": "000001", "email": "employee@example.test", "password": "initial-password"}
        for error, code in ((httpx.ConnectError, 503), (httpx.ReadTimeout, 504)):
            with self.subTest(error=error):
                def fail(request):
                    raise error("initial-password private upstream details", request=request)
                await self.connect(fail)
                for response in (
                    await self.lookup(),
                    await self.client.post(PREFIX + "/employees", headers=AUTH, json=employee),
                ):
                    self.assertEqual(response.status_code, code)
                    self.assertNotIn("initial-password", response.text)

    async def test_provision_response_codes_pass_through_without_backend_body(self):
        employee = {"name": "Сотрудник", "employeeNumber": "000001", "email": "employee@example.test", "password": "initial-password"}
        for status in (200, 201, 400, 409, 422):
            with self.subTest(status=status):
                await self.connect(lambda r: httpx.Response(status, json={"password": "initial-password"}))
                response = await self.client.post(PREFIX + "/employees", headers=AUTH, json=employee)
                self.assertEqual(response.status_code, status)
                self.assertNotIn("initial-password", response.text)

    async def test_employee_number_cannot_escape_upstream_route(self):
        await self.connect(lambda r: httpx.Response(404))
        for employee_number in (".", ".."):
            with self.subTest(employee_number=employee_number), self.assertRaises(BackendProtocolError):
                await self.backend.lookup_employee(employee_number)
        self.assertEqual(self.calls, [])
        await self.backend.lookup_employee("a?b#c")
        self.assertEqual(self.calls[0].url.raw_path, b"/integrations/1c/v1/employees/a%3Fb%23c")


class ClientTest(unittest.IsolatedAsyncioTestCase):
    async def test_backend_start_uses_separate_token_and_disables_redirects(self):
        cfg = BackendSettings(
            BACKEND_BASE_URL="https://backend.example/api/", BACKEND_TOKEN="b" * 32,
            BACKEND_TIMEOUT=2,
        )
        service = BackendService()
        with patch("src.infrastructure.backend.backend_service.get_backend_settings", return_value=cfg):
            service.start()
        try:
            self.assertEqual(service._client.headers["Authorization"], "Bearer " + "b" * 32)
            self.assertEqual(service._client.headers["Cache-Control"], "no-store")
            self.assertFalse(service._client.follow_redirects)
            self.assertEqual(service._client.timeout.read, 2)
        finally:
            await service.close()

    async def test_maximum_onec_pdf_fits_gateway_and_kafka_limit(self):
        import json
        data = b"%PDF-" + b"x" * (10 * 1024 * 1024 - 5)
        event = Assignment(**pdf_assignment(data))
        payload = json.dumps(event.model_dump(mode="json", exclude_none=True), ensure_ascii=False).encode()
        instance = AsyncMock()
        with patch("src.infrastructure.kafka.kafka_service.AIOKafkaProducer", return_value=instance) as factory:
            producer = KafkaProducer()
            await producer.start()
            try:
                self.assertLess(len(payload) + 1024, factory.call_args.kwargs["max_request_size"])
            finally:
                await producer.stop()
        with self.assertRaises(ValueError):
            Assignment(**pdf_assignment(data + b"x"))

    async def lookup(self, body, employee_id="000001"):
        service = OneCService()
        def handler(request):
            self.assertEqual(request.url.path, "/base/odata/standard.odata/Catalog_Сотрудники")
            self.assertEqual(request.url.params["$filter"], "ТабельныйНомер eq '" + employee_id.replace("'", "''") + "'")
            return httpx.Response(200, json=body)
        service._client = httpx.AsyncClient(base_url="https://onec.example/base/odata/standard.odata/", transport=httpx.MockTransport(handler))
        try:
            return await service.lookup_employee(employee_id)
        finally:
            await service.close()

    async def test_employee_found(self):
        result = await self.lookup({"value": [{"Ref_Key": ASSIGNMENT["externalId"], "ТабельныйНомер": "000001", "DeletionMark": False}]})
        self.assertTrue(result.exists)
        self.assertTrue(result.active)

    async def test_deleted_employee_is_inactive(self):
        result = await self.lookup({"value": [{"Ref_Key": ASSIGNMENT["externalId"], "ТабельныйНомер": "000001", "DeletionMark": True}]})
        self.assertTrue(result.exists)
        self.assertFalse(result.active)

    async def test_missing_employee(self):
        self.assertFalse((await self.lookup({"value": []})).exists)

    async def test_odata_filter_escaped(self):
        self.assertFalse((await self.lookup({"value": []}, "x' or true")).exists)

    async def test_invalid_or_ambiguous_employee_response(self):
        row = {"Ref_Key": ASSIGNMENT["externalId"], "ТабельныйНомер": "000001", "DeletionMark": False}
        for body in ({"value": [row, row]}, {"value": "bad"}, {"value": [row | {"DeletionMark": "false"}]}, {"value": [row | {"ТабельныйНомер": "other"}]}, {"value": [], "odata.nextLink": "next"}):
            with self.subTest(body=body), self.assertRaises(OneCProtocolError):
                await self.lookup(body)

    async def test_provision_forwards_exact_onec_payload_without_storing_password(self):
        data = {"name": "Сотрудник", "employeeNumber": "000001", "email": "employee@example.test", "password": "initial-password", "department": "Отдел", "position": "Инженер"}
        def handler(request):
            import json
            self.assertEqual(request.method, "POST")
            self.assertEqual(request.url.path, "/integrations/1c/v1/employees")
            self.assertEqual(json.loads(request.content), data)
            return httpx.Response(201, json={"status": "created"})
        service = BackendService()
        service._client = httpx.AsyncClient(base_url="https://backend.example/", transport=httpx.MockTransport(handler))
        try:
            event = EmployeeProvision(**data)
            self.assertNotIn(data["password"], repr(event))
            self.assertEqual(await service.provision_employee(event), 201)
        finally:
            await service.close()

    async def test_backend_never_confirms_queued_or_html_provisioning(self):
        data = EmployeeProvision(name="Сотрудник", employeeNumber="000001", email="employee@example.test", password="initial-password")
        for status, body in ((202, {"status": "queued"}), (200, "<html>login</html>")):
            service = BackendService()
            response = httpx.Response(status, json=body) if isinstance(body, dict) else httpx.Response(status, text=body)
            service._client = httpx.AsyncClient(base_url="https://backend.example/", transport=httpx.MockTransport(lambda r: response))
            try:
                with self.assertRaises(BackendProtocolError):
                    await service.provision_employee(data)
            finally:
                await service.close()

    async def test_kafka_serialization(self):
        producer = KafkaProducer()
        producer._producer = AsyncMock()
        await producer.send(Assignment(**ASSIGNMENT), key=ASSIGNMENT["externalId"])
        kwargs = producer._producer.send_and_wait.call_args.kwargs
        self.assertEqual(kwargs["key"], ASSIGNMENT["externalId"].encode())
        self.assertEqual(kwargs["value"], ASSIGNMENT)

    async def test_kafka_start_failure_closes_resources(self):
        instance = AsyncMock()
        instance.start.side_effect = RuntimeError("offline")
        with patch("src.infrastructure.kafka.kafka_service.AIOKafkaProducer", return_value=instance):
            producer = KafkaProducer()
            with self.assertRaises(RuntimeError):
                await producer.start()
            instance.stop.assert_awaited_once()
            self.assertFalse(producer.started)


if __name__ == "__main__":
    unittest.main()
