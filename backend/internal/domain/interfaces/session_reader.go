package interfaces

import (
	"context"

	params_repository "github.com/synclabs-io/lunarweb-project/internal/repositories/cache/params"
)

type SessionReader interface {
	Get(ctx context.Context, token string) (params_repository.SessionParams, error)
}
