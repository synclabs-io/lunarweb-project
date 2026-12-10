import json
import logging

from aiokafka import AIOKafkaProducer
from pydantic import BaseModel

from config import get_kafka_settings

log = logging.getLogger(__name__)


class KafkaProducer:
    def __init__(self):
        self._producer: AIOKafkaProducer | None = None

    async def start(self):
        cfg = get_kafka_settings()
        self._producer = AIOKafkaProducer(
            bootstrap_servers=cfg.BROKER_URL,
            value_serializer=lambda v: json.dumps(v, default=str).encode("utf-8"),
            acks="all",
            enable_idempotence=True,
        )
        await self._producer.start()
        log.info("Kafka producer started (%s)", cfg.BROKER_URL)

    async def stop(self):
        if self._producer:
            await self._producer.stop()
            log.info("Kafka producer stopped")

    async def send(self, topic: str, event: BaseModel, key: str):
        if not self._producer:
            raise RuntimeError("Kafka producer is not started")
        cfg = get_kafka_settings()
        topic = topic or cfg.KAFKA_TOPIC_ACKNOWLEDGMENTS
        await self._producer.send_and_wait(
            topic,
            value=event.model_dump(mode="json"),
            key=key.encode("utf-8"),
        )


kafka = KafkaProducer()
