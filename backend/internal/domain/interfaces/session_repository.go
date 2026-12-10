package interfaces

import (
	"context"

	params_repository "github.com/synclabs-io/lunarweb-project/internal/repositories/cache/params"
)

type SessionRepository interface {
	Save(ctx context.Context, params *params_repository.SaveSessionParams) (string, error)
}
