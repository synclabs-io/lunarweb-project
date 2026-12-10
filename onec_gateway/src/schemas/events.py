import base64
import binascii
from datetime import datetime, timezone
from typing import Annotated
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, field_validator

Text = Annotated[str, Field(min_length=1, max_length=256, pattern=r".*\S.*")]


class Contract(BaseModel):
    model_config = ConfigDict(extra="forbid")


class AcknowledgmentEvent(Contract):
    external_document_id: UUID
    document_version: Text
    employee_id: Text
    acknowledged_at: AwareDatetime
    signature_base64: str = Field(min_length=4, max_length=350_000)
    thumbprint: str = Field(pattern=r"^(?:[0-9a-fA-F]{40}|[0-9a-fA-F]{64})$")
    signed_content: str = Field(min_length=1, max_length=50_000)

    @field_validator("signature_base64")
    @classmethod
    def valid_signature(cls, value: str) -> str:
        try:
            if not base64.b64decode(value, validate=True):
                raise ValueError("empty signature")
        except (binascii.Error, ValueError) as exc:
            raise ValueError("signature must be valid, nonempty Base64") from exc
        return value

    @field_validator("acknowledged_at")
    @classmethod
    def utc(cls, value: datetime) -> datetime:
        return value.astimezone(timezone.utc)


class SigningRequestEvent(Contract):
    external_document_id: UUID
    document_version: Text
    employee_id: Text
    requested_at: AwareDatetime
    title: Text
    due_at: AwareDatetime | None = None


class EmployeeLookup(Contract):
    employee_id: Text


class EmployeeStatus(Contract):
    employee_id: Text
    exists: bool = Field(strict=True)
    active: bool = Field(strict=True)
