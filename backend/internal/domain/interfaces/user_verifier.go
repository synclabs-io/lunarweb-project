package interfaces

import (
	"context"

	params_client "github.com/synclabs-io/lunarweb-project/internal/clients/onec/params"
)

type UserVerifier interface {
	VerifyUser(ctx context.Context, params params_client.VerifyUserParams) (params_client.VerifyUserResult, error)
}
