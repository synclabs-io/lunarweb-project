package interfaces

import (
	"context"

	params_service "github.com/synclabs-io/lunarweb-project/internal/services/params"
)

type UserProvisioner interface {
	Provision(ctx context.Context, params params_service.ProvisionUserParams) (params_service.ProvisionUserResult, error)
}
