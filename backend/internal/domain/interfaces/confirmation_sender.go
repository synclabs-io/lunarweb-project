package interfaces

import (
	"context"
	params_client "github.com/synclabs-io/lunarweb-project/internal/clients/onec/params"
)

type ConfirmationSender interface {
	SendConfirmation(context.Context, params_client.ConfirmationParams) error
}
