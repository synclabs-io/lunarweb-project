package interfaces

import (
	"context"

	"github.com/synclabs-io/lunarweb-project/internal/domain/entities"
	params_service "github.com/synclabs-io/lunarweb-project/internal/services/params"
)

type RequestService interface {
	Create(ctx context.Context, params params_service.CreateRequestParams) (entities.Request, error)
	List(ctx context.Context, actor params_service.RequestActor) ([]entities.Request, error)
	Complete(ctx context.Context, params params_service.CompleteRequestParams) (entities.Request, error)
}
