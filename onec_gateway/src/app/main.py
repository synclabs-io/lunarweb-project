import hmac
import logging
import sqlite3
from contextlib import asynccontextmanager
from typing import Annotated
from uuid import UUID

import httpx
from fastapi import Depends, FastAPI, Header, HTTPException, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from src.config.kafka_broker import get_kafka_settings, get_storage_settings, get_webhook_settings
from src.infrastructure.backend.backend_service import BackendNotConfigured, BackendProtocolError, backend
from src.infrastructure.file.file_service import OneCNotConfigured, OneCProtocolError, files
from src.infrastructure.kafka.kafka_service import kafka
from src.infrastructure.storage.assignment_store import AssignmentStore, Conflict
from src.schemas.events import Assignment, Confirmation, EmployeeAccount, EmployeeLookup, EmployeeNumber, EmployeeStatus, EmployeeProvision

log = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    get_webhook_settings()
    store().start()
    try:
        files.start()
        backend.start()
        await kafka.start()
        yield
    finally:
        try:
            await kafka.stop()
        finally:
            try:
                await files.close()
            finally:
                await backend.close()


app = FastAPI(title="1C Integration Service", lifespan=lifespan)


def store() -> AssignmentStore:
    return AssignmentStore(get_storage_settings().ASSIGNMENTS_DB)


async def check_token(authorization: Annotated[str | None, Header()] = None):
    expected = get_webhook_settings().WEBHOOK_TOKEN.get_secret_value()
    supplied = authorization[7:] if authorization and authorization.startswith("Bearer ") else ""
    if not hmac.compare_digest(supplied.encode(), expected.encode()):
        raise HTTPException(401, "unauthorized", headers={"WWW-Authenticate": "Bearer"})


protected = [Depends(check_token)]
prefix = "/integrations/1c/v1"


@app.exception_handler(RequestValidationError)
async def validation_error(request, exc):
    details = [{key: error[key] for key in ("loc", "msg", "type")} for error in exc.errors()]
    return JSONResponse(status_code=422, content={"detail": details}, headers={"Cache-Control": "no-store"})


@app.exception_handler(sqlite3.Error)
async def storage_error(request, exc):
    return JSONResponse(status_code=503, content={"detail": "assignment storage unavailable"})


@app.post(prefix + "/assignments", status_code=202, dependencies=protected)
async def receive_assignment(event: Assignment):
    try:
        delivered = store().accept(event)
    except Conflict as exc:
        raise HTTPException(409, str(exc)) from None
    if not delivered:
        try:
            await kafka.send(event, key=str(event.externalId), topic=get_kafka_settings().KAFKA_TOPIC_SIGNING_REQUESTS)
        except Exception:
            log.warning("Kafka delivery unconfirmed")
            raise HTTPException(503, "kafka delivery unconfirmed; retry the same assignment") from None
        store().delivered(str(event.externalId))
    return {"externalId": str(event.externalId), "status": "pending"}


@app.get(prefix + "/assignments/{external_id}", dependencies=protected)
async def assignment_status(external_id: UUID, response: Response):
    response.headers["Cache-Control"] = "no-store"
    record = store().get(str(external_id))
    if record is None:
        raise HTTPException(404, "assignment not found")
    assignment, confirmation = record
    if confirmation is not None:
        return confirmation.model_dump(mode="json")
    return {"externalId": str(assignment.externalId), "status": "pending"}


@app.post(prefix + "/assignments/{external_id}/confirmation", dependencies=protected)
async def confirm_assignment(external_id: UUID, event: Confirmation):
    if external_id != event.externalId:
        raise HTTPException(409, "assignment id mismatch")
    record = store().get(str(external_id))
    if record is None:
        raise HTTPException(404, "assignment not found")
    assignment, _ = record
    if not event.signedContent.endswith(assignment.signed_suffix()):
        raise HTTPException(409, "signed content does not match the assigned document revision")
    try:
        store().confirm(event)
    except Conflict as exc:
        raise HTTPException(409, str(exc)) from None
    return {"status": "saved", "externalId": str(external_id)}


@app.post(prefix + "/employees/lookup", response_model=EmployeeStatus, dependencies=protected)
async def lookup_employee(query: EmployeeLookup, response: Response):
    response.headers["Cache-Control"] = "no-store"
    try:
        return await files.lookup_employee(query.employee_id)
    except OneCNotConfigured:
        raise HTTPException(503, "1c OData access is not configured") from None
    except httpx.TimeoutException:
        raise HTTPException(504, "1c timeout") from None
    except httpx.HTTPStatusError:
        raise HTTPException(502, "1c returned an unsuccessful response") from None
    except httpx.RequestError:
        raise HTTPException(503, "1c unavailable") from None
    except OneCProtocolError:
        raise HTTPException(502, "invalid or ambiguous employee response from 1c") from None


@app.post(prefix + "/employees", dependencies=protected)
async def provision_employee(employee: EmployeeProvision):
    try:
        code = await backend.provision_employee(employee)
    except BackendNotConfigured:
        raise HTTPException(503, "backend account provisioning is not configured") from None
    except httpx.TimeoutException:
        raise HTTPException(504, "backend timeout; account creation is unconfirmed") from None
    except httpx.HTTPStatusError:
        raise HTTPException(502, "backend returned an unsuccessful response") from None
    except httpx.RequestError:
        raise HTTPException(503, "backend unavailable") from None
    except BackendProtocolError:
        raise HTTPException(502, "backend did not confirm account creation") from None
    if code == 409:
        raise HTTPException(409, "employee number or login already belongs to another account")
    if code in (400, 422):
        raise HTTPException(code, "backend rejected employee data")
    return Response(status_code=code, headers={"Cache-Control": "no-store"})


@app.get(prefix + "/employees/{employee_number}", response_model=EmployeeAccount, dependencies=protected)
async def employee_account(employee_number: EmployeeNumber, response: Response):
    if employee_number in (".", ".."):
        raise HTTPException(422, "invalid employee number")
    response.headers["Cache-Control"] = "no-store"
    try:
        account = await backend.lookup_employee(employee_number)
    except BackendNotConfigured:
        raise HTTPException(503, "backend account lookup is not configured") from None
    except httpx.TimeoutException:
        raise HTTPException(504, "backend account lookup timeout") from None
    except httpx.HTTPStatusError:
        raise HTTPException(502, "backend returned an unsuccessful response") from None
    except httpx.RequestError:
        raise HTTPException(503, "backend unavailable") from None
    except BackendProtocolError:
        raise HTTPException(502, "invalid employee account response from backend") from None
    if account is None:
        raise HTTPException(404, "employee account not found", headers={"Cache-Control": "no-store"})
    return account


@app.get("/health")
async def health():
    return {"status": "ok"}
