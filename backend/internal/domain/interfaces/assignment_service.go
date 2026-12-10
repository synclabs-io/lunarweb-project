package interfaces

import (
	"context"
	"github.com/synclabs-io/lunarweb-project/internal/domain/entities"
	params_service "github.com/synclabs-io/lunarweb-project/internal/services/params"
)

type AssignmentService interface {
	List(context.Context, params_service.RequestActor) ([]entities.Assignment, error)
	Users(context.Context, params_service.RequestActor) ([]entities.User, error)
	Get(context.Context, params_service.RequestActor, string) (entities.Assignment, error)
	CanSign(string) bool
	Challenge(context.Context, params_service.RequestActor, string) (entities.SigningChallenge, error)
	Sign(context.Context, params_service.RequestActor, string, params_service.SignatureProof) (params_service.SigningReceipt, error)
}
