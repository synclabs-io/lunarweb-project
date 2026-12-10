import asyncio
import json
import logging

from aiokafka import AIOKafkaProducer
from pydantic import BaseModel

from src.config.kafka_broker import get_kafka_settings

log = logging.getLogger(__name__)


class KafkaProducer:
    def __init__(self):
        self._producer: AIOKafkaProducer | None = None

    @property
    def started(self) -> bool:
        return self._producer is not None

    async def start(self):
        if self._producer is not None:
            return
        cfg = get_kafka_settings()
        producer = AIOKafkaProducer(
            bootstrap_servers=cfg.BROKER_URL,
            value_serializer=lambda v: json.dumps(v, ensure_ascii=False).encode("utf-8"),
            acks="all",
            enable_idempotence=True,
            max_request_size=16 * 1024 * 1024,
        )
        try:
            await producer.start()
        except BaseException:
            await producer.stop()
            raise
        self._producer = producer
        log.info("Kafka producer started")

    async def stop(self):
        producer, self._producer = self._producer, None
        if producer is not None:
            await producer.stop()

    async def send(self, event: BaseModel, key: str, *, topic: str | None = None):
        if self._producer is None:
            raise RuntimeError("Kafka producer is not started")
        cfg = get_kafka_settings()
        async with asyncio.timeout(cfg.KAFKA_SEND_TIMEOUT):
            await self._producer.send_and_wait(
                topic or cfg.KAFKA_TOPIC_SIGNING_REQUESTS,
                value=event.model_dump(mode="json", exclude_none=True),
                key=key.encode("utf-8"),
            )


kafka = KafkaProducer()
