import hmac
import logging
from contextlib import asynccontextmanager
from typing import Annotated
from uuid import UUID

import httpx
from fastapi import Depends, FastAPI, Header, HTTPException, Response

from src.config.kafka_broker import get_kafka_settings, get_onec_settings, get_webhook_settings
from src.infrastructure.file.file_service import OneCProtocolError, files
from src.infrastructure.kafka.kafka_service import kafka
from src.schemas.events import AcknowledgmentEvent, EmployeeLookup, EmployeeStatus, SigningRequestEvent

log = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    get_webhook_settings()
    get_onec_settings()
    files.start()
    try:
        await kafka.start()
        yield
    finally:
        try:
            await kafka.stop()
        finally:
            await files.close()


app = FastAPI(title="1C Integration Service", lifespan=lifespan)


async def check_token(authorization: Annotated[str | None, Header()] = None):
    expected = get_webhook_settings().WEBHOOK_TOKEN.get_secret_value()
    supplied = authorization[7:] if authorization and authorization.startswith("Bearer ") else ""
    if not hmac.compare_digest(supplied.encode(), expected.encode()):
        raise HTTPException(401, "unauthorized", headers={"WWW-Authenticate": "Bearer"})


protected = [Depends(check_token)]
prefix = "/integrations/1c/v1"


async def publish(event, topic: str):
    try:
        await kafka.send(event, key=str(event.external_document_id), topic=topic)
    except Exception:
        log.warning("Kafka delivery failed", exc_info=False)
        raise HTTPException(503, "kafka delivery unconfirmed; retry the same event") from None
    return {"status": "accepted"}


@app.post(prefix + "/acknowledgments", status_code=202, dependencies=protected)
async def receive_acknowledgment(event: AcknowledgmentEvent):
    return await publish(event, get_kafka_settings().KAFKA_TOPIC_ACKNOWLEDGMENTS)


@app.post(prefix + "/signing-requests", status_code=202, dependencies=protected)
async def receive_signing_request(event: SigningRequestEvent):
    return await publish(event, get_kafka_settings().KAFKA_TOPIC_SIGNING_REQUESTS)


def upstream_error(exc: Exception, *, allow_not_found: bool = False):
    if isinstance(exc, httpx.HTTPStatusError):
        if allow_not_found and exc.response.status_code == 404:
            return HTTPException(404, "document version not found")
        return HTTPException(502, "1c returned an unsuccessful response")
    if isinstance(exc, httpx.TimeoutException):
        return HTTPException(504, "1c timeout")
    if isinstance(exc, httpx.RequestError):
        return HTTPException(503, "1c unavailable")
    return HTTPException(502, "invalid response from 1c")


@app.post(prefix + "/employees/lookup", response_model=EmployeeStatus, dependencies=protected)
async def lookup_employee(query: EmployeeLookup, response: Response):
    response.headers["Cache-Control"] = "no-store"
    try:
        return await files.lookup_employee(query.employee_id)
    except (httpx.HTTPError, OneCProtocolError) as exc:
        raise upstream_error(exc) from None


@app.post(prefix + "/acknowledgments/submit", dependencies=protected)
async def submit_acknowledgment(event: AcknowledgmentEvent):
    try:
        await files.submit_acknowledgment(event)
    except (httpx.HTTPError, OneCProtocolError) as exc:
        raise upstream_error(exc) from None
    return {"status": "saved"}


@app.get(prefix + "/documents/{external_id}/versions/{version}/file", dependencies=protected)
async def get_document_file(external_id: UUID, version: str):
    if not version.strip() or len(version) > 256 or any(c in version for c in "/\\\x00") or version in {".", ".."}:
        raise HTTPException(422, "invalid document version")
    try:
        data, media_type = await files.download(external_id, version)
    except (httpx.HTTPError, OneCProtocolError) as exc:
        raise upstream_error(exc, allow_not_found=True) from None
    return Response(content=data, media_type=media_type, headers={"Cache-Control": "no-store"})


@app.get("/health")
async def health():
    return {"status": "ok"}
