package services

import (
	"context"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/synclabs-io/lunarweb-project/internal/domain/entities"
	domain_errors "github.com/synclabs-io/lunarweb-project/internal/domain/errors"
	"github.com/synclabs-io/lunarweb-project/internal/domain/interfaces"
	"github.com/synclabs-io/lunarweb-project/internal/domain/value_objects"
	params_repository "github.com/synclabs-io/lunarweb-project/internal/repositories/cache/params"
	params_service "github.com/synclabs-io/lunarweb-project/internal/services/params"
)

type RequestService struct {
	requests interfaces.RequestRepository
	logger   *slog.Logger
}

func NewRequestService(requests interfaces.RequestRepository, logger *slog.Logger) *RequestService {
	if logger == nil {
		logger = slog.Default()
	}
	return &RequestService{requests: requests, logger: logger.With("service", "request")}
}

func (s *RequestService) Create(ctx context.Context, params params_service.CreateRequestParams) (entities.Request, error) {
	if params.Actor.Role != "user" || params.Actor.UserID == "" {
		s.logger.WarnContext(ctx, "Request creation denied", "user_id", params.Actor.UserID)
		return entities.Request{}, domain_errors.ErrForbidden
	}
	if strings.TrimSpace(params.Title) == "" {
		return entities.Request{}, domain_errors.ErrInvalidRequest
	}
	now := time.Now().UTC()
	request := entities.Request{
		ID:          value_objects.GenerateIDv7().String(),
		UserID:      params.Actor.UserID,
		EmployeeID:  params.Actor.EmployeeID,
		Title:       strings.TrimSpace(params.Title),
		Description: params.Description,
		Status:      entities.RequestPending,
		CreatedAt:   now,
		UpdatedAt:   now,
	}
	if err := s.requests.Create(ctx, request); err != nil {
		s.logger.ErrorContext(ctx, "Request creation failed", "error", err)
		return entities.Request{}, fmt.Errorf("create request: %w", err)
	}
	s.logger.InfoContext(ctx, "Request created", "request_id", request.ID, "user_id", request.UserID)
	return request, nil
}

func (s *RequestService) List(ctx context.Context, actor params_service.RequestActor) ([]entities.Request, error) {
	if actor.UserID == "" || (actor.Role != "user" && actor.Role != "admin") {
		return nil, domain_errors.ErrForbidden
	}
	requests, err := s.requests.List(ctx, params_repository.ListRequestsParams{
		UserID: actor.UserID,
		All:    actor.Role == "admin",
	})
	if err != nil {
		s.logger.ErrorContext(ctx, "Request listing failed", "error", err)
		return nil, fmt.Errorf("list requests: %w", err)
	}
	return requests, nil
}

func (s *RequestService) Complete(ctx context.Context, params params_service.CompleteRequestParams) (entities.Request, error) {
	if params.Actor.Role != "admin" || params.Actor.UserID == "" {
		s.logger.WarnContext(ctx, "Request completion denied", "user_id", params.Actor.UserID)
		return entities.Request{}, domain_errors.ErrForbidden
	}
	if strings.TrimSpace(params.ID) == "" {
		return entities.Request{}, domain_errors.ErrInvalidRequest
	}
	request, err := s.requests.Complete(ctx, params_repository.CompleteRequestParams{
		ID:          params.ID,
		CompletedBy: params.Actor.UserID,
		CompletedAt: time.Now().UTC(),
	})
	if err != nil {
		s.logger.ErrorContext(ctx, "Request completion failed", "request_id", params.ID, "error", err)
		return entities.Request{}, fmt.Errorf("complete request: %w", err)
	}
	s.logger.InfoContext(ctx, "Request completed", "request_id", request.ID, "user_id", params.Actor.UserID)
	return request, nil
}
