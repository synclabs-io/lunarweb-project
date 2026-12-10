from urllib.parse import quote
from uuid import UUID

import httpx
from pydantic import ValidationError

from src.config.kafka_broker import get_onec_settings
from src.schemas.events import AcknowledgmentEvent, EmployeeStatus


class OneCProtocolError(Exception):
    pass


class OneCService:
    def __init__(self):
        self._client: httpx.AsyncClient | None = None

    def start(self):
        cfg = get_onec_settings()
        self._client = httpx.AsyncClient(
            base_url=cfg.ONEC_BASE_URL + "/",
            auth=(cfg.ONEC_USERNAME, cfg.ONEC_PASSWORD.get_secret_value()),
            timeout=cfg.ONEC_TIMEOUT,
            follow_redirects=False,
        )

    def client(self) -> httpx.AsyncClient:
        if self._client is None:
            raise RuntimeError("1C client is not started")
        return self._client

    async def close(self):
        if self._client is not None:
            await self._client.aclose()
            self._client = None

    async def download(self, document_id: UUID, version: str) -> tuple[bytes, str]:
        path = f"documents/{document_id}/versions/{quote(version, safe='')}/file"
        async with self.client().stream("GET", path) as response:
            response.raise_for_status()
            media_type = response.headers.get("content-type", "").split(";")[0].lower()
            if media_type not in {"application/pdf", "application/octet-stream"}:
                raise OneCProtocolError("unexpected file content type")
            chunks = []
            size = 0
            async for chunk in response.aiter_bytes():
                size += len(chunk)
                if size > get_onec_settings().ONEC_MAX_FILE_BYTES:
                    raise OneCProtocolError("file exceeds configured limit")
                chunks.append(chunk)
            if size == 0:
                raise OneCProtocolError("empty document")
            return b"".join(chunks), media_type

    async def lookup_employee(self, employee_id: str) -> EmployeeStatus:
        response = await self.client().post("employees/lookup", json={"employee_id": employee_id})
        response.raise_for_status()
        try:
            result = EmployeeStatus.model_validate(response.json())
        except (ValueError, ValidationError) as exc:
            raise OneCProtocolError("invalid employee response") from exc
        if result.employee_id != employee_id or (result.active and not result.exists):
            raise OneCProtocolError("inconsistent employee response")
        return result

    async def submit_acknowledgment(self, event: AcknowledgmentEvent):
        response = await self.client().post("acknowledgments", json=event.model_dump(mode="json"))
        response.raise_for_status()
        try:
            if response.json() != {"status": "saved"}:
                raise OneCProtocolError("1C did not confirm persistence")
        except ValueError as exc:
            raise OneCProtocolError("invalid acknowledgment receipt") from exc


files = OneCService()
