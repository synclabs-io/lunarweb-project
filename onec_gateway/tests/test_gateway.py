import asyncio
import os
import unittest
from unittest.mock import AsyncMock, patch
from uuid import UUID

os.environ.setdefault("WEBHOOK_TOKEN", "test-token-" + "x" * 40)
os.environ.setdefault("ONEC_BASE_URL", "https://onec.example/base/hs/pwa/v1")
os.environ.setdefault("ONEC_USERNAME", "integration")
os.environ.setdefault("ONEC_PASSWORD", "test")

import httpx
from pydantic import ValidationError

from src.app.main import app
from src.config.kafka_broker import get_webhook_settings
from src.infrastructure.file.file_service import OneCProtocolError, OneCService
from src.infrastructure.kafka.kafka_service import KafkaProducer
from src.schemas.events import AcknowledgmentEvent

PREFIX = "/integrations/1c/v1"
AUTH = {"Authorization": "Bearer " + os.environ["WEBHOOK_TOKEN"]}
EVENT = {
    "external_document_id": "4e8d1c48-6d51-49d5-960c-018f875df1cf",
    "document_version": "1",
    "employee_id": "000001",
    "acknowledged_at": "2026-12-10T12:00:00+03:00",
    "signature_base64": "c2lnbmF0dXJl",
    "thumbprint": "a" * 40,
    "signed_content": "  exact signed text\n",
}


class RoutesTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.client = httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://gateway")

    async def asyncTearDown(self):
        await self.client.aclose()

    async def test_auth_required(self):
        response = await self.client.post(PREFIX + "/acknowledgments", json=EVENT)
        self.assertEqual(response.status_code, 401)

    async def test_unicode_token_is_unauthorized(self):
        from src.app.main import check_token
        from fastapi import HTTPException
        with self.assertRaises(HTTPException):
            await check_token("Bearer неверный")

    async def test_publish_waits_and_preserves_contract(self):
        with patch("src.app.main.kafka.send", new_callable=AsyncMock) as send:
            response = await self.client.post(PREFIX + "/acknowledgments", headers=AUTH, json=EVENT)
        self.assertEqual(response.status_code, 202)
        send.assert_awaited_once()
        event = send.call_args.args[0]
        self.assertEqual(event.signed_content, EVENT["signed_content"])
        self.assertEqual(event.acknowledged_at.hour, 9)
        self.assertEqual(send.call_args.kwargs["key"], EVENT["external_document_id"])

    async def test_kafka_failure_is_retryable(self):
        with patch("src.app.main.kafka.send", new=AsyncMock(side_effect=TimeoutError)):
            self.assertEqual((await self.client.post(PREFIX + "/acknowledgments", headers=AUTH, json=EVENT)).status_code, 503)

    async def test_invalid_evidence_never_published(self):
        for overrides in ({"signature_base64": "!!"}, {"thumbprint": "bad"},
                          {"acknowledged_at": "2026-12-10T12:00:00"}, {"employee_id": " "}):
            with self.subTest(overrides=overrides), patch("src.app.main.kafka.send", new_callable=AsyncMock) as send:
                self.assertEqual((await self.client.post(PREFIX + "/acknowledgments", headers=AUTH, json=EVENT | overrides)).status_code, 422)
                send.assert_not_awaited()

    async def test_assignment_topic(self):
        event = {k: EVENT[k] for k in ("external_document_id", "document_version", "employee_id")}
        event.update(title="Инструкция", requested_at="2026-12-10T09:00:00Z")
        with patch("src.app.main.kafka.send", new_callable=AsyncMock) as send:
            self.assertEqual((await self.client.post(PREFIX + "/signing-requests", headers=AUTH, json=event)).status_code, 202)
            self.assertEqual(send.call_args.kwargs["topic"], "signing_requests")

    async def test_employee_lookup(self):
        value = {"employee_id": "000001", "exists": True, "active": True}
        with patch("src.app.main.files.lookup_employee", new=AsyncMock(return_value=value)) as lookup:
            result = await self.client.post(PREFIX + "/employees/lookup", headers=AUTH, json={"employee_id": "000001"})
            lookup.assert_awaited_once_with("000001")
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.json(), value)
        self.assertEqual(result.headers["cache-control"], "no-store")

    async def test_onec_outage_does_not_mean_employee_absent(self):
        with patch("src.app.main.files.lookup_employee", new=AsyncMock(side_effect=httpx.ConnectError("offline"))):
            result = await self.client.post(PREFIX + "/employees/lookup", headers=AUTH, json={"employee_id": "000001"})
        self.assertEqual(result.status_code, 503)

    async def test_file_upstream_status_mapping(self):
        for upstream, expected in ((404, 404), (401, 502), (500, 502)):
            error = httpx.HTTPStatusError("error", request=httpx.Request("GET", "https://onec.example"), response=httpx.Response(upstream))
            with self.subTest(upstream=upstream), patch("src.app.main.files.download", new=AsyncMock(side_effect=error)):
                result = await self.client.get(PREFIX + f"/documents/{EVENT['external_document_id']}/versions/1/file", headers=AUTH)
                self.assertEqual(result.status_code, expected)

    async def test_submit_does_not_publish_uncommitted_event(self):
        with patch("src.app.main.files.submit_acknowledgment", new_callable=AsyncMock) as submit, patch("src.app.main.kafka.send", new_callable=AsyncMock) as send:
            result = await self.client.post(PREFIX + "/acknowledgments/submit", headers=AUTH, json=EVENT)
            self.assertEqual(result.status_code, 200)
            submit.assert_awaited_once()
            send.assert_not_awaited()


class ClientTest(unittest.IsolatedAsyncioTestCase):
    async def exercise(self, handler, action):
        service = OneCService()
        service._client = httpx.AsyncClient(base_url="https://onec.example/base/hs/pwa/v1/", transport=httpx.MockTransport(handler))
        try:
            return await action(service)
        finally:
            await service.close()

    async def test_real_request_path(self):
        def handler(request):
            self.assertEqual(request.url.path, "/base/hs/pwa/v1/employees/lookup")
            self.assertEqual(request.method, "POST")
            return httpx.Response(200, json={"employee_id": "000001", "exists": False, "active": False})
        result = await self.exercise(handler, lambda s: s.lookup_employee("000001"))
        self.assertFalse(result.exists)

    async def test_invalid_employee_response(self):
        for body in ({"employee_id": "other", "exists": True, "active": True},
                     {"employee_id": "000001", "exists": False, "active": True},
                     {"employee_id": "000001", "exists": "false", "active": False}):
            with self.subTest(body=body), self.assertRaises(OneCProtocolError):
                await self.exercise(lambda r: httpx.Response(200, json=body), lambda s: s.lookup_employee("000001"))

    async def test_html_is_not_a_file(self):
        with self.assertRaises(OneCProtocolError):
            await self.exercise(lambda r: httpx.Response(200, text="login page"), lambda s: s.download(UUID(EVENT["external_document_id"]), "1"))

    async def test_file_size_limit(self):
        from src.config.kafka_broker import get_onec_settings
        cfg = get_onec_settings().model_copy(update={"ONEC_MAX_FILE_BYTES": 3})
        with patch("src.infrastructure.file.file_service.get_onec_settings", return_value=cfg):
            with self.assertRaises(OneCProtocolError):
                await self.exercise(lambda r: httpx.Response(200, content=b"large", headers={"Content-Type": "application/pdf"}), lambda s: s.download(UUID(EVENT["external_document_id"]), "1"))

    async def test_confirmed_save(self):
        await self.exercise(lambda r: httpx.Response(200, json={"status": "saved"}), lambda s: s.submit_acknowledgment(AcknowledgmentEvent(**EVENT)))

    async def test_unconfirmed_save_rejected(self):
        with self.assertRaises(OneCProtocolError):
            await self.exercise(lambda r: httpx.Response(200, text="login page"), lambda s: s.submit_acknowledgment(AcknowledgmentEvent(**EVENT)))

    async def test_producer_serializes_and_sets_key(self):
        producer = KafkaProducer()
        producer._producer = AsyncMock()
        await producer.send(AcknowledgmentEvent(**EVENT), key="doc")
        kwargs = producer._producer.send_and_wait.call_args.kwargs
        self.assertEqual(kwargs["key"], b"doc")
        self.assertEqual(kwargs["value"]["external_document_id"], EVENT["external_document_id"])

    async def test_start_failure_cleans_producer(self):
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
