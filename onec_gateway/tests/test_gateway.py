import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

os.environ.setdefault("WEBHOOK_TOKEN", "test-token-" + "x" * 40)

import httpx

from src.app.main import app
from src.infrastructure.file.file_service import OneCProtocolError, OneCService
from src.infrastructure.kafka.kafka_service import KafkaProducer
from src.infrastructure.storage.assignment_store import AssignmentStore
from src.schemas.events import Assignment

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
        self.assertEqual(self.send.call_args.args[0].model_dump(mode="json"), ASSIGNMENT)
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

    async def test_employee_creation_never_falsely_succeeds(self):
        result = await self.client.post(PREFIX + "/employees", headers=AUTH, json={"name": "Тест", "password": "secret"})
        self.assertEqual(result.status_code, 501)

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


class ClientTest(unittest.IsolatedAsyncioTestCase):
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
