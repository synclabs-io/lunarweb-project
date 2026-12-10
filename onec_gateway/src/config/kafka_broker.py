from functools import lru_cache

from pydantic import Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class _Base(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")


class KafkaBrokerSettings(_Base):
    BROKER_URL: str = "localhost:9092"
    KAFKA_TOPIC_SIGNING_REQUESTS: str = "signing_requests"
    KAFKA_SEND_TIMEOUT: float = Field(default=2, gt=0)


class OneCSettings(_Base):
    ONEC_BASE_URL: str | None = None
    ONEC_USERNAME: str = ""
    ONEC_PASSWORD: SecretStr = SecretStr("")
    ONEC_TIMEOUT: float = Field(default=30, gt=0)

    @field_validator("ONEC_BASE_URL")
    @classmethod
    def valid_url(cls, value: str | None) -> str | None:
        if value is None:
            return None
        from urllib.parse import urlsplit
        url = urlsplit(value)
        if url.scheme not in {"http", "https"} or not url.netloc or url.query or url.fragment or url.username:
            raise ValueError("ONEC_BASE_URL must be an HTTP(S) URL without credentials, query or fragment")
        return value.rstrip("/")


class BackendSettings(_Base):
    BACKEND_BASE_URL: str | None = None
    BACKEND_TOKEN: SecretStr = SecretStr("")
    BACKEND_TIMEOUT: float = Field(default=2, gt=0, le=2.5)

    @field_validator("BACKEND_BASE_URL")
    @classmethod
    def valid_url(cls, value: str | None) -> str | None:
        return OneCSettings.valid_url(value or None)

    @model_validator(mode="after")
    def token_required(self):
        if self.BACKEND_BASE_URL and len(self.BACKEND_TOKEN.get_secret_value()) < 32:
            raise ValueError("BACKEND_TOKEN must contain at least 32 characters")
        return self


class StorageSettings(_Base):
    ASSIGNMENTS_DB: str = ".data/assignments.sqlite3"


class WebhookSettings(_Base):
    WEBHOOK_TOKEN: SecretStr = Field(min_length=32)


@lru_cache()
def get_kafka_settings() -> KafkaBrokerSettings:
    return KafkaBrokerSettings()


@lru_cache()
def get_onec_settings() -> OneCSettings:
    return OneCSettings()


@lru_cache()
def get_webhook_settings() -> WebhookSettings:
    return WebhookSettings()


@lru_cache()
def get_storage_settings() -> StorageSettings:
    return StorageSettings()


@lru_cache()
def get_backend_settings() -> BackendSettings:
    return BackendSettings()
