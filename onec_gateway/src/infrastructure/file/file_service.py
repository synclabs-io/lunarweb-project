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
            acks="all",              # ждём подтверждения от всех in-sync реплик
            enable_idempotence=True, # брокер отбросит дубли при ретраях
        )
        await self._producer.start()
        log.info("Kafka producer started (%s)", cfg.BROKER_URL)

    async def stop(self):
        if self._producer:
            await self._producer.stop()
            self._producer = None
            log.info("Kafka producer stopped")

    async def send(self, event: BaseModel, key: str):
        if not self._producer:
            raise RuntimeError("Kafka producer is not started")
        cfg = get_kafka_settings()
        await self._producer.send_and_wait(
            cfg.KAFKA_TOPIC_ACKNOWLEDGMENTS,
            value=event.model_dump(mode="json"),
            key=key.encode("utf-8"),
        )
        log.info(
            "sent to %s: key=%s type=%s",
            cfg.KAFKA_TOPIC_ACKNOWLEDGMENTS, key, type(event).__name__,
        )


kafka = KafkaProducer()
