from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class _Base(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )


class KafkaBrokerSettings(_Base):
    BROKER_URL: str = "localhost:9092"
    KAFKA_TOPIC_ACKNOWLEDGMENTS: str = "acknowledgments"


class OneCSettings(_Base):
    ONEC_BASE_URL: str = "http://localhost:8080/base/hs"
    ONEC_USERNAME: str = "integration"
    ONEC_PASSWORD: str = "secret"
    ONEC_TIMEOUT: float = 30.0


class WebhookSettings(_Base):
    WEBHOOK_TOKEN: str = "change_me_to_32_chars_minimum_xxxxx"


@lru_cache()
def get_kafka_settings() -> KafkaBrokerSettings:
    return KafkaBrokerSettings()


@lru_cache()
def get_onec_settings() -> OneCSettings:
    return OneCSettings()



@lru_cache()
def get_webhook_settings() -> WebhookSettings:
    return WebhookSettings()
