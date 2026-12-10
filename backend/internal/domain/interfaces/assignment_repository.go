package interfaces

import (
	"context"
	params_kafka "github.com/synclabs-io/lunarweb-project/internal/consumers/kafka/params"
	"github.com/synclabs-io/lunarweb-project/internal/domain/entities"
)

type AssignmentRepository interface {
	Import(context.Context, entities.Assignment) error
	RecordError(context.Context, params_kafka.Record, string) error
	Get(context.Context, string) (entities.Assignment, error)
	List(context.Context, string, bool) ([]entities.Assignment, error)
	ListUsers(context.Context, string, bool) ([]entities.User, error)
	CreateChallenge(context.Context, entities.SigningChallenge) error
	GetChallenge(context.Context, string) (entities.SigningChallenge, error)
	GetConfirmation(context.Context, string) (entities.Confirmation, error)
	SaveConfirmation(context.Context, entities.Confirmation) (entities.Confirmation, error)
	PendingConfirmations(context.Context) ([]entities.Confirmation, error)
	MarkDelivered(context.Context, string) error
	MarkFailed(context.Context, string, string) error
}
