package interfaces

import (
	"context"

	"github.com/synclabs-io/lunarweb-project/internal/domain/entities"
	params_repository "github.com/synclabs-io/lunarweb-project/internal/repositories/cache/params"
)

type RequestRepository interface {
	Create(ctx context.Context, request entities.Request) error
	List(ctx context.Context, params params_repository.ListRequestsParams) ([]entities.Request, error)
	Complete(ctx context.Context, params params_repository.CompleteRequestParams) (entities.Request, error)
}
