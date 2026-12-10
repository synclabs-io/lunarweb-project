import httpx
from pydantic import ValidationError
from urllib.parse import quote

from src.config.kafka_broker import get_backend_settings
from src.schemas.events import EmployeeAccount, EmployeeProvision


class BackendNotConfigured(Exception):
    pass


class BackendProtocolError(Exception):
    pass


class BackendService:
    def __init__(self):
        self._client: httpx.AsyncClient | None = None

    def start(self):
        cfg = get_backend_settings()
        if cfg.BACKEND_BASE_URL is None:
            return
        self._client = httpx.AsyncClient(
            base_url=cfg.BACKEND_BASE_URL + "/",
            headers={
                "Authorization": "Bearer " + cfg.BACKEND_TOKEN.get_secret_value(),
                "Cache-Control": "no-store",
            },
            timeout=cfg.BACKEND_TIMEOUT,
            follow_redirects=False,
        )

    async def close(self):
        if self._client is not None:
            await self._client.aclose()
            self._client = None

    async def provision_employee(self, employee: EmployeeProvision) -> int:
        if self._client is None:
            raise BackendNotConfigured()
        payload = employee.model_dump(mode="json", exclude={"password"}, exclude_none=True)
        payload["password"] = employee.password.get_secret_value()
        response = await self._client.post("integrations/1c/v1/employees", json=payload)
        if response.status_code in (400, 409, 422):
            return response.status_code
        response.raise_for_status()
        if response.status_code not in (200, 201):
            raise BackendProtocolError("backend did not confirm account provisioning")
        if response.content:
            try:
                if not isinstance(response.json(), dict):
                    raise ValueError()
            except ValueError as exc:
                raise BackendProtocolError("invalid account provisioning response") from exc
        return response.status_code

    async def lookup_employee(self, employee_number: str) -> EmployeeAccount | None:
        if self._client is None:
            raise BackendNotConfigured()
        if employee_number in (".", ".."):
            raise BackendProtocolError("invalid employee number")
        response = await self._client.get(
            "integrations/1c/v1/employees/" + quote(employee_number, safe="")
        )
        if response.status_code == 404:
            return None
        response.raise_for_status()
        if response.status_code != 200:
            raise BackendProtocolError("backend did not return an employee account")
        try:
            payload = response.json()
            account = EmployeeAccount(
                employeeNumber=payload["employeeNumber"], email=payload["email"]
            )
        except (ValueError, KeyError, TypeError, ValidationError) as exc:
            raise BackendProtocolError("invalid employee account response") from exc
        if account.employeeNumber != employee_number:
            raise BackendProtocolError("employee number mismatch")
        return account


backend = BackendService()
