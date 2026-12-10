package interfaces

import (
	"context"
	params_kafka "github.com/synclabs-io/lunarweb-project/internal/consumers/kafka/params"
)

type AssignmentImporter interface {
	Import(context.Context, params_kafka.Record) error
}
