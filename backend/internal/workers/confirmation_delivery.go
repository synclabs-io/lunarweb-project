package workers

import (
	"context"
	"encoding/base64"
	"log/slog"
	"time"

	params_client "github.com/synclabs-io/lunarweb-project/internal/clients/onec/params"
	"github.com/synclabs-io/lunarweb-project/internal/domain/interfaces"
)

type ConfirmationDelivery struct {
	assignments interfaces.AssignmentRepository
	sender      interfaces.ConfirmationSender
	logger      *slog.Logger
}

func NewConfirmationDelivery(repo interfaces.AssignmentRepository, sender interfaces.ConfirmationSender, logger *slog.Logger) *ConfirmationDelivery {
	if logger == nil {
		logger = slog.Default()
	}
	return &ConfirmationDelivery{assignments: repo, sender: sender, logger: logger.With("worker", "confirmation_delivery")}
}

func (w *ConfirmationDelivery) Run(ctx context.Context) {
	ticker := time.NewTicker(5 * time.Second)
	defer ticker.Stop()
	for {
		operation, cancel := context.WithTimeout(ctx, 10*time.Second)
		items, err := w.assignments.PendingConfirmations(operation)
		cancel()
		if err != nil && ctx.Err() == nil {
			w.logger.ErrorContext(ctx, "Load pending confirmations failed", "error", err)
		}
		for _, c := range items {
			if ctx.Err() != nil {
				return
			}
			operation, cancel = context.WithTimeout(ctx, 15*time.Second)
			err := w.sender.SendConfirmation(operation, params_client.ConfirmationParams{
				ExternalID: c.ExternalID, Status: "signed", ConfirmationID: c.ID, Thumbprint: c.Thumbprint,
				SignatureBase64: base64.StdEncoding.EncodeToString(c.Signature), SignedContent: c.SignedContent, SignedAt: c.SignedAt.UTC(),
			})
			cancel()
			operation, cancel = context.WithTimeout(ctx, 5*time.Second)
			if err == nil {
				err = w.assignments.MarkDelivered(operation, c.ExternalID)
				if err == nil {
					w.logger.InfoContext(ctx, "Confirmation delivered", "external_id", c.ExternalID)
				}
			} else {
				w.logger.ErrorContext(ctx, "Confirmation delivery will be retried", "external_id", c.ExternalID, "error", err)
				err = w.assignments.MarkFailed(operation, c.ExternalID, err.Error())
			}
			cancel()
			if err != nil && ctx.Err() == nil {
				w.logger.ErrorContext(ctx, "Update confirmation delivery state failed", "external_id", c.ExternalID, "error", err)
			}
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}
