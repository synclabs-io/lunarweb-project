package kafka

import (
	"context"
	"log/slog"
	"time"

	params_kafka "github.com/synclabs-io/lunarweb-project/internal/consumers/kafka/params"
	"github.com/synclabs-io/lunarweb-project/internal/domain/interfaces"
	"github.com/twmb/franz-go/pkg/kgo"
)

type AssignmentConsumer struct {
	client   *kgo.Client
	importer interfaces.AssignmentImporter
	logger   *slog.Logger
}

func NewAssignmentConsumer(opts params_kafka.Options, importer interfaces.AssignmentImporter, logger *slog.Logger) (*AssignmentConsumer, error) {
	if logger == nil {
		logger = slog.Default()
	}
	client, err := kgo.NewClient(kgo.SeedBrokers(opts.Brokers...), kgo.ConsumeTopics(opts.Topic), kgo.ConsumerGroup(opts.Group),
		kgo.DisableAutoCommit(), kgo.BlockRebalanceOnPoll(), kgo.ConsumeResetOffset(kgo.NewOffset().AtStart()),
		kgo.FetchMaxBytes(opts.MaxBytes), kgo.FetchMaxPartitionBytes(opts.MaxBytes), kgo.BrokerMaxReadBytes(opts.MaxBytes+(1<<20)))
	if err != nil {
		return nil, err
	}
	return &AssignmentConsumer{client: client, importer: importer, logger: logger.With("component", "kafka_consumer")}, nil
}

func (c *AssignmentConsumer) Close() { c.client.Close() }

func (c *AssignmentConsumer) Run(ctx context.Context) {
	for ctx.Err() == nil {
		fetches := c.client.PollRecords(ctx, 1)
		retry := len(fetches.Errors()) > 0
		for _, failure := range fetches.Errors() {
			if ctx.Err() == nil {
				c.logger.ErrorContext(ctx, "Kafka fetch failed", "error", failure.Err)
			}
		}
		for _, record := range fetches.Records() {
			operation, cancel := context.WithTimeout(ctx, 30*time.Second)
			err := c.importer.Import(operation, params_kafka.Record{Topic: record.Topic, Partition: record.Partition, Offset: record.Offset, Key: record.Key, Value: record.Value})
			cancel()
			if err == nil {
				operation, cancel = context.WithTimeout(ctx, 10*time.Second)
				err = c.client.CommitRecords(operation, record)
				cancel()
			}
			if err != nil && ctx.Err() == nil {
				retry = true
				c.logger.ErrorContext(ctx, "Kafka record will be retried", "topic", record.Topic, "partition", record.Partition, "offset", record.Offset, "error", err)
				c.client.SetOffsets(map[string]map[int32]kgo.EpochOffset{
					record.Topic: {record.Partition: {Epoch: record.LeaderEpoch, Offset: record.Offset}},
				})
			}
		}
		// Release ownership promptly even during a database outage.
		c.client.AllowRebalance()
		if retry {
			select {
			case <-ctx.Done():
			case <-time.After(time.Second):
			}
		}
	}
}
