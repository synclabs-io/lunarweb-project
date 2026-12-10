from datetime import datetime
from uuid import UUID
from pydantic import BaseModel


class AcknowledgmentEvent(BaseModel):
    external_document_id: UUID   # ID документа в 1С:ЕАСУФХД (GUID), для связки с источником
    document_version: str        # Версия/редакция документа, с которой ознакомился сотрудник
    employee_id: str             # id сотрудника, подтвердившего ознакомление
    acknowledged_at: datetime    # Дата и время ознакомления (UTC, время сервера)
    signature_base64: str        # Электронная подпись в Base64 (доказательство подписи)
    thumbprint: str              # Отпечаток сертификата, которым поставлена подпись (SHA-1/256)
    signed_content: str          # Канонический подписанный контент — для проверки целостности подписи
