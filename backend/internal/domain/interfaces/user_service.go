package interfaces

import (
	"context"

	params_service "github.com/synclabs-io/lunarweb-project/internal/services/params"
)

type UserService interface {
	Login(ctx context.Context, params params_service.LoginParams) (params_service.LoginResult, error)
}
