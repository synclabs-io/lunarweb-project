import base64
import binascii
from datetime import date, datetime, timezone
from typing import Annotated, Literal
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, field_validator

Text = Annotated[str, Field(min_length=1, max_length=256, pattern=r".*\S.*")]
EmployeeNumber = Annotated[str, Field(min_length=1, max_length=20, pattern=r"^\S(?:.*\S)?$")]


class Contract(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Assignment(Contract):
    externalId: UUID
    employeeNumber: EmployeeNumber
    documentId: UUID
    revisionId: UUID
    revision: Text
    title: Text
    body: str = Field(min_length=1, max_length=200_000)
    dueDate: date

    def signed_suffix(self) -> str:
        return (
            f"\nНазначение 1С: {self.externalId}"
            f"\nДокумент 1С: {self.documentId}"
            f"\nРедакция: {self.revision} ({self.revisionId})"
            f"\n\n{self.title}\n\n{self.body}"
        )


class Confirmation(Contract):
    externalId: UUID
    status: Literal["signed"]
    confirmationId: str = Field(min_length=1, max_length=80, pattern=r".*\S.*")
    thumbprint: str = Field(pattern=r"^[0-9a-fA-F]{40}$")
    signatureBase64: str = Field(min_length=4, max_length=350_000)
    signedContent: str = Field(min_length=1, max_length=210_000)
    signedAt: AwareDatetime

    @field_validator("signatureBase64")
    @classmethod
    def valid_signature(cls, value: str) -> str:
        try:
            if not base64.b64decode(value, validate=True):
                raise ValueError("empty signature")
        except (binascii.Error, ValueError) as exc:
            raise ValueError("signature must be valid, nonempty Base64") from exc
        return value

    @field_validator("signedAt")
    @classmethod
    def utc(cls, value: datetime) -> datetime:
        return value.astimezone(timezone.utc)


class EmployeeLookup(Contract):
    employee_id: EmployeeNumber


class EmployeeStatus(Contract):
    employee_id: EmployeeNumber
    exists: bool
    active: bool
