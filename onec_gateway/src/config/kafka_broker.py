from functools import lru_cache

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class _Base(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")


class KafkaBrokerSettings(_Base):
    BROKER_URL: str = "localhost:9092"
    KAFKA_TOPIC_ACKNOWLEDGMENTS: str = "acknowledgments"
    KAFKA_TOPIC_SIGNING_REQUESTS: str = "signing_requests"
    KAFKA_SEND_TIMEOUT: float = Field(default=15, gt=0)


class OneCSettings(_Base):
    ONEC_BASE_URL: str
    ONEC_USERNAME: str
    ONEC_PASSWORD: SecretStr
    ONEC_TIMEOUT: float = Field(default=30, gt=0)
    ONEC_MAX_FILE_BYTES: int = Field(default=20 * 1024 * 1024, gt=0)

    @field_validator("ONEC_BASE_URL")
    @classmethod
    def valid_url(cls, value: str) -> str:
        from urllib.parse import urlsplit
        url = urlsplit(value)
        if url.scheme not in {"http", "https"} or not url.netloc or url.query or url.fragment or url.username:
            raise ValueError("ONEC_BASE_URL must be an HTTP(S) URL without credentials, query or fragment")
        return value.rstrip("/")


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
