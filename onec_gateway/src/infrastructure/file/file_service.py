from uuid import UUID

import httpx

from src.config.kafka_broker import get_onec_settings
from src.schemas.events import EmployeeStatus


class OneCProtocolError(Exception):
    pass


class OneCNotConfigured(Exception):
    pass


class OneCService:
    def __init__(self):
        self._client: httpx.AsyncClient | None = None

    def start(self):
        cfg = get_onec_settings()
        if cfg.ONEC_BASE_URL is None:
            return
        self._client = httpx.AsyncClient(
            base_url=cfg.ONEC_BASE_URL + "/",
            auth=(cfg.ONEC_USERNAME, cfg.ONEC_PASSWORD.get_secret_value()),
            timeout=cfg.ONEC_TIMEOUT,
            follow_redirects=False,
        )

    async def close(self):
        if self._client is not None:
            await self._client.aclose()
            self._client = None

    async def lookup_employee(self, employee_id: str) -> EmployeeStatus:
        if self._client is None:
            raise OneCNotConfigured()
        escaped = employee_id.replace("'", "''")
        response = await self._client.get("Catalog_Сотрудники", params={
            "$format": "json", "$select": "Ref_Key,ТабельныйНомер,DeletionMark",
            "$filter": f"ТабельныйНомер eq '{escaped}'", "$top": "2",
        })
        response.raise_for_status()
        try:
            data = response.json()
            rows = data["value"]
            if not isinstance(rows, list) or len(rows) > 1 or "odata.nextLink" in data or "@odata.nextLink" in data:
                raise ValueError()
            if not rows:
                return EmployeeStatus(employee_id=employee_id, exists=False, active=False)
            row = rows[0]
            if row["ТабельныйНомер"] != employee_id or type(row["DeletionMark"]) is not bool:
                raise ValueError()
            UUID(row["Ref_Key"])
            return EmployeeStatus(employee_id=employee_id, exists=True, active=not row["DeletionMark"])
        except (KeyError, TypeError, ValueError) as exc:
            raise OneCProtocolError("invalid or ambiguous employee response") from exc


files = OneCService()
