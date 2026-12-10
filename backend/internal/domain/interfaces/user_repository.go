package interfaces

import (
	"context"

	params_repository "github.com/synclabs-io/lunarweb-project/internal/repositories/cache/params"
)

type UserRepository interface {
	GetOrCreate(ctx context.Context, params *params_repository.GetOrCreateUserParams) (string, error)
}
