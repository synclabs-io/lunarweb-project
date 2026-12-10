import base64
import binascii
import hashlib
from datetime import date, datetime, timezone
from typing import Annotated, Literal
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, SecretStr, field_validator, model_validator

Text = Annotated[str, Field(min_length=1, max_length=256, pattern=r".*\S.*")]
EmployeeNumber = Annotated[str, Field(min_length=1, max_length=20, pattern=r"^\S(?:.*\S)?$")]


class Contract(BaseModel):
    model_config = ConfigDict(extra="forbid")


class PDFDocument(Contract):
    name: str = Field(min_length=1, max_length=160, pattern=r".*\S.*")
    base64: str = Field(min_length=8, max_length=4 * ((10 * 1024 * 1024 + 2) // 3))
    sha256: str = Field(pattern=r"^[0-9A-F]{64}$")

    @model_validator(mode="after")
    def valid_pdf(self):
        try:
            data = base64.b64decode(self.base64, validate=True)
        except (binascii.Error, ValueError) as exc:
            raise ValueError("PDF must be valid Base64") from exc
        if len(data) > 10 * 1024 * 1024 or not data.startswith(b"%PDF-"):
            raise ValueError("invalid PDF or PDF exceeds 10 MiB")
        if hashlib.sha256(data).hexdigest().upper() != self.sha256:
            raise ValueError("PDF SHA-256 mismatch")
        return self


class Assignment(Contract):
    externalId: UUID
    employeeNumber: EmployeeNumber
    documentId: UUID
    revisionId: UUID
    revision: Text
    title: Text
    body: str = Field(min_length=1, max_length=200_000)
    dueDate: date
    pdf: PDFDocument | None = None

    def signed_suffix(self) -> str:
        suffix = (
            f"\nНазначение 1С: {self.externalId}"
            f"\nДокумент 1С: {self.documentId}"
            f"\nРедакция: {self.revision} ({self.revisionId})"
            f"\n\n{self.title}\n\n{self.body}"
        )
        if self.pdf is not None:
            suffix += f"\nPDF: {self.pdf.name}\nSHA-256: {self.pdf.sha256}"
        return suffix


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


class EmployeeAccount(Contract):
    employeeNumber: EmployeeNumber
    email: str = Field(min_length=3, max_length=254, pattern=r"^[^\s@]+@[^\s@]+$")


class EmployeeProvision(EmployeeAccount):
    name: str = Field(min_length=1, max_length=150, pattern=r".*\S.*")
    password: SecretStr = Field(min_length=8, max_length=128)
    department: str | None = Field(default=None, max_length=150)
    position: str | None = Field(default=None, max_length=150)
