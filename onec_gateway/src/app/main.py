import hmac
import logging
from contextlib import asynccontextmanager
from uuid import UUID

import httpx
from fastapi import FastAPI, Header, HTTPException, Response, status

from src.config.kafka_broker import get_webhook_settings
from src.infrastructure.file.file_service import files
from src.infrastructure.kafka.kafka_service import kafka
from src.schemas.events import AcknowledgmentEvent

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)
log = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    await kafka.start()
    yield
    await kafka.stop()
    await files.close()


app = FastAPI(title="1C Integration Service", lifespan=lifespan)


def check_token(authorization: str | None):
    expected = get_webhook_settings().WEBHOOK_TOKEN
    if len(expected) < 32:
        raise HTTPException(500, "misconfigured webhook token")
    supplied = (
        authorization[7:]
        if authorization and authorization.startswith("Bearer ")
        else ""
    )
    if not hmac.compare_digest(supplied, expected):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "unauthorized")


@app.post("/integrations/1c/v1/acknowledgments", status_code=202)
async def receive_acknowledgment(
    event: AcknowledgmentEvent,
    authorization: str | None = Header(None),
):
    """Принимаем факт ознакомления от 1С → отправляем в Kafka."""
    check_token(authorization)
    try:
        await kafka.send(event, key=str(event.external_document_id))
    except RuntimeError:
        raise HTTPException(503, "kafka producer not started")
    except Exception as e:
        log.error("kafka send failed: %s", e)
        raise HTTPException(503, "kafka unavailable")
    return {"status": "accepted"}


@app.get("/integrations/1c/v1/documents/{external_id}/versions/{version}/file")
async def get_document_file(
    external_id: str,
    version: str,
    authorization: str | None = Header(None),
):
    """Отдаём файл документа, скачанный из 1С по требованию."""
    check_token(authorization)

    try:
        doc_uuid = UUID(external_id)
    except ValueError:
        raise HTTPException(400, "invalid document id")

    try:
        data = await files.download(doc_uuid, version)
    except httpx.HTTPStatusError as e:
        log.warning("1c returned %s for %s v%s", e.response.status_code, doc_uuid, version)
        raise HTTPException(404, f"file not found in 1c ({e.response.status_code})")
    except httpx.RequestError as e:
        log.error("1c request failed: %s", e)
        raise HTTPException(503, "1c unavailable")

    return Response(
        content=data,
        media_type="application/pdf",
        headers={"cache-control": "private, max-age=3600"},
    )


@app.get("/health")
async def health():
    return {"status": "ok"}
