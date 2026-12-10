package services

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"errors"
	"fmt"
	"log/slog"
	"strings"

	"github.com/synclabs-io/lunarweb-project/internal/clients/onec"
	params_client "github.com/synclabs-io/lunarweb-project/internal/clients/onec/params"
	domain_errors "github.com/synclabs-io/lunarweb-project/internal/domain/errors"
	"github.com/synclabs-io/lunarweb-project/internal/domain/interfaces"
	"github.com/synclabs-io/lunarweb-project/internal/domain/value_objects"
	params_repository "github.com/synclabs-io/lunarweb-project/internal/repositories/cache/params"
	params_service "github.com/synclabs-io/lunarweb-project/internal/services/params"
)

type UserService struct {
	verifier          interfaces.UserVerifier
	sessions          interfaces.SessionRepository
	users             interfaces.UserRepository
	logger            *slog.Logger
	adminEnabled      bool
	adminLoginHash    [sha256.Size]byte
	adminPasswordHash [sha256.Size]byte
}

func NewUserService(verifier interfaces.UserVerifier, sessions interfaces.SessionRepository, users interfaces.UserRepository, admin params_service.AdminCredentials, logger *slog.Logger) *UserService {
	if logger == nil {
		logger = slog.Default()
	}
	return &UserService{
		verifier:          verifier,
		sessions:          sessions,
		users:             users,
		logger:            logger.With("service", "user"),
		adminEnabled:      admin.Login != "" && admin.Password != "",
		adminLoginHash:    sha256.Sum256([]byte(admin.Login)),
		adminPasswordHash: sha256.Sum256([]byte(admin.Password)),
	}
}

func (s *UserService) Login(ctx context.Context, params params_service.LoginParams) (params_service.LoginResult, error) {
	if strings.TrimSpace(params.Login) == "" || params.Password == "" {
		s.logger.WarnContext(ctx, "Login rejected", "reason", "missing credentials")
		return params_service.LoginResult{}, onec.ErrInvalidCredentials
	}
	loginHash := sha256.Sum256([]byte(params.Login))
	passwordHash := sha256.Sum256([]byte(params.Password))
	loginMatches := subtle.ConstantTimeCompare(loginHash[:], s.adminLoginHash[:])
	passwordMatches := subtle.ConstantTimeCompare(passwordHash[:], s.adminPasswordHash[:])
	if s.adminEnabled && loginMatches == 1 {
		if passwordMatches != 1 {
			s.logger.WarnContext(ctx, "Admin login rejected")
			return params_service.LoginResult{}, onec.ErrInvalidCredentials
		}
		return s.createSession(ctx, &params_repository.SaveSessionParams{
			UserID:    "0",
			Role:      "admin",
			UserAgent: params.UserAgent,
			IP:        params.IP,
		})
	}

	user, err := s.verifier.VerifyUser(ctx, params_client.VerifyUserParams{
		Login:    params.Login,
		Password: params.Password,
	})
	if err != nil {
		switch {
		case errors.Is(err, onec.ErrInvalidCredentials):
			s.logger.WarnContext(ctx, "Login rejected")
		case errors.Is(err, context.Canceled):
			s.logger.DebugContext(ctx, "Login canceled")
		default:
			s.logger.ErrorContext(ctx, "User verification failed", "error", err)
		}
		return params_service.LoginResult{}, fmt.Errorf("verify user: %w", err)
	}
	if !user.Exists {
		s.logger.WarnContext(ctx, "Login rejected", "reason", "employee not found")
		return params_service.LoginResult{}, domain_errors.ErrUserNotFound
	}
	if !user.Active {
		s.logger.WarnContext(ctx, "Login rejected", "reason", "employee inactive")
		return params_service.LoginResult{}, domain_errors.ErrUserInactive
	}

	userID, err := s.users.GetOrCreate(ctx, &params_repository.GetOrCreateUserParams{
		UserID:     value_objects.GenerateIDv7().String(),
		EmployeeID: user.EmployeeID,
	})
	if err != nil {
		s.logger.ErrorContext(ctx, "User mapping failed", "error", err)
		return params_service.LoginResult{}, fmt.Errorf("get or create user: %w", err)
	}

	return s.createSession(ctx, &params_repository.SaveSessionParams{
		UserID:     userID,
		EmployeeID: user.EmployeeID,
		Role:       "user",
		UserAgent:  params.UserAgent,
		IP:         params.IP,
	})
}

func (s *UserService) createSession(ctx context.Context, params *params_repository.SaveSessionParams) (params_service.LoginResult, error) {
	token, err := s.sessions.Save(ctx, params)
	if err != nil {
		s.logger.ErrorContext(ctx, "Session save failed", "user_id", params.UserID, "role", params.Role, "error", err)
		return params_service.LoginResult{}, fmt.Errorf("save user session: %w", err)
	}

	s.logger.InfoContext(ctx, "Login succeeded", "user_id", params.UserID, "role", params.Role)

	return params_service.LoginResult{UserID: params.UserID, Token: token, Role: params.Role}, nil
}
