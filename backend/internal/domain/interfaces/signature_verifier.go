package interfaces

import (
	"context"
	params_service "github.com/synclabs-io/lunarweb-project/internal/services/params"
)

type SignatureVerifier interface {
	Available(signerID string) bool
	Verify(context.Context, params_service.SignatureVerifyParams) error
}
