package services

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"unicode/utf8"

	params_client "github.com/synclabs-io/lunarweb-project/internal/clients/onec/params"
	domain_errors "github.com/synclabs-io/lunarweb-project/internal/domain/errors"
	"github.com/synclabs-io/lunarweb-project/internal/domain/interfaces"
	"github.com/synclabs-io/lunarweb-project/internal/domain/value_objects"
	params_session "github.com/synclabs-io/lunarweb-project/internal/repositories/cache/params"
	params_user "github.com/synclabs-io/lunarweb-project/internal/repositories/postgres/params"
	params_service "github.com/synclabs-io/lunarweb-project/internal/services/params"
	"golang.org/x/crypto/bcrypt"
)

type UserService struct {
	verifier          interfaces.UserVerifier
	sessions          interfaces.SessionRepository
	users             interfaces.UserRepository
	logger            *slog.Logger
	checkEmployee     bool
	adminEnabled      bool
	adminLoginHash    [sha256.Size]byte
	adminPasswordHash [sha256.Size]byte
}

func NewUserService(verifier interfaces.UserVerifier, sessions interfaces.SessionRepository, users interfaces.UserRepository, opts params_service.UserServiceOptions, logger *slog.Logger) *UserService {
	if logger == nil {
		logger = slog.Default()
	}
	return &UserService{
		verifier:          verifier,
		sessions:          sessions,
		users:             users,
		logger:            logger.With("service", "user"),
		checkEmployee:     opts.CheckEmployee,
		adminEnabled:      opts.Admin.Login != "" && opts.Admin.Password != "",
		adminLoginHash:    sha256.Sum256([]byte(opts.Admin.Login)),
		adminPasswordHash: sha256.Sum256([]byte(opts.Admin.Password)),
	}
}

func (s *UserService) Login(ctx context.Context, params params_service.LoginParams) (params_service.LoginResult, error) {
	params.Login = strings.TrimSpace(params.Login)
	if params.Login == "" || params.Password == "" {
		s.logger.WarnContext(ctx, "Login rejected", "reason", "invalid credentials")
		return params_service.LoginResult{}, domain_errors.ErrInvalidCredentials
	}
	loginHash := sha256.Sum256([]byte(params.Login))
	passwordHash := sha256.Sum256([]byte(params.Password))
	loginMatches := subtle.ConstantTimeCompare(loginHash[:], s.adminLoginHash[:])
	passwordMatches := subtle.ConstantTimeCompare(passwordHash[:], s.adminPasswordHash[:])
	if s.adminEnabled && loginMatches == 1 {
		if passwordMatches != 1 {
			s.logger.WarnContext(ctx, "Admin login rejected")
			return params_service.LoginResult{}, domain_errors.ErrInvalidCredentials
		}
		hash, err := bcrypt.GenerateFromPassword([]byte(params.Password), bcrypt.DefaultCost)
		if err != nil {
			return params_service.LoginResult{}, fmt.Errorf("hash administrator password: %w", err)
		}
		id, err := s.users.EnsureAdmin(ctx, params.Login, string(hash))
		if err != nil {
			return params_service.LoginResult{}, fmt.Errorf("persist administrator: %w", err)
		}
		return s.createSession(ctx, &params_session.SaveSessionParams{
			UserID:    id,
			Role:      "admin",
			UserAgent: params.UserAgent,
			IP:        params.IP,
		})
	}

	if len(params.Password) > 72 {
		return params_service.LoginResult{}, domain_errors.ErrInvalidCredentials
	}
	user, err := s.users.GetByLogin(ctx, params.Login)
	if errors.Is(err, domain_errors.ErrUserNotFound) {
		s.logger.WarnContext(ctx, "Login rejected")
		return params_service.LoginResult{}, domain_errors.ErrInvalidCredentials
	}
	if err != nil {
		s.logger.ErrorContext(ctx, "User lookup failed", "error", err)
		return params_service.LoginResult{}, fmt.Errorf("get user: %w", err)
	}
	if err := bcrypt.CompareHashAndPassword([]byte(user.PasswordHash), []byte(params.Password)); err != nil {
		if errors.Is(err, bcrypt.ErrMismatchedHashAndPassword) {
			s.logger.WarnContext(ctx, "Login rejected")
			return params_service.LoginResult{}, domain_errors.ErrInvalidCredentials
		}
		s.logger.ErrorContext(ctx, "Stored password verification failed", "user_id", user.ID)
		return params_service.LoginResult{}, fmt.Errorf("verify password: %w", err)
	}

	if s.checkEmployee {
		employee, err := s.verifier.VerifyUser(ctx, params_client.VerifyUserParams{EmployeeID: user.EmployeeID})
		if err != nil {
			s.logger.ErrorContext(ctx, "Employee status lookup failed", "error", err)
			return params_service.LoginResult{}, fmt.Errorf("check employee: %w", err)
		}
		if !employee.Exists {
			s.logger.WarnContext(ctx, "Login rejected", "reason", "employee not found")
			return params_service.LoginResult{}, domain_errors.ErrUserNotFound
		}
		if !employee.Active {
			s.logger.WarnContext(ctx, "Login rejected", "reason", "employee inactive")
			return params_service.LoginResult{}, domain_errors.ErrUserInactive
		}
	}

	return s.createSession(ctx, &params_session.SaveSessionParams{
		UserID:     user.ID,
		EmployeeID: user.EmployeeID,
		Role:       "user",
		UserAgent:  params.UserAgent,
		IP:         params.IP,
	})
}

func (s *UserService) Provision(ctx context.Context, params params_service.ProvisionUserParams) (params_service.ProvisionUserResult, error) {
	params.Login = strings.TrimSpace(params.Login)
	params.EmployeeID = strings.TrimSpace(params.EmployeeID)
	if params.Login == "" || len(params.Login) > 256 || params.EmployeeID == "" || len(params.EmployeeID) > 20 || params.Password == "" || len(params.Password) > 72 {
		return params_service.ProvisionUserResult{}, domain_errors.ErrInvalidRequest
	}
	for _, field := range []struct {
		value      **string
		allowEmpty bool
	}{{&params.Name, false}, {&params.Department, true}, {&params.Position, true}} {
		if *field.value == nil {
			continue
		}
		value := strings.TrimSpace(**field.value)
		if utf8.RuneCountInString(value) > 150 || strings.ContainsRune(value, 0) || (!field.allowEmpty && value == "") {
			return params_service.ProvisionUserResult{}, domain_errors.ErrInvalidRequest
		}
		*field.value = &value
	}
	loginHash := sha256.Sum256([]byte(params.Login))
	if s.adminEnabled && subtle.ConstantTimeCompare(loginHash[:], s.adminLoginHash[:]) == 1 {
		s.logger.WarnContext(ctx, "Account provisioning rejected", "reason", "reserved admin login")
		return params_service.ProvisionUserResult{}, domain_errors.ErrAccountConflict
	}
	passwordHash, err := bcrypt.GenerateFromPassword([]byte(params.Password), bcrypt.DefaultCost)
	if err != nil {
		s.logger.ErrorContext(ctx, "Password hashing failed", "error", err)
		return params_service.ProvisionUserResult{}, fmt.Errorf("hash password: %w", err)
	}
	user, err := s.users.Create(ctx, params_user.CreateUserParams{
		ID:           value_objects.GenerateIDv7().String(),
		EmployeeID:   params.EmployeeID,
		Login:        params.Login,
		PasswordHash: string(passwordHash),
		Name:         params.Name,
		Department:   params.Department,
		Position:     params.Position,
	})
	created := true
	if errors.Is(err, domain_errors.ErrAccountConflict) {
		created = false
		user, err = s.users.GetByLogin(ctx, params.Login)
		if errors.Is(err, domain_errors.ErrUserNotFound) {
			return params_service.ProvisionUserResult{}, domain_errors.ErrAccountConflict
		}
		if err == nil && user.EmployeeID != params.EmployeeID {
			s.logger.WarnContext(ctx, "Account provisioning conflict")
			return params_service.ProvisionUserResult{}, domain_errors.ErrAccountConflict
		}
		if err == nil && (params.Name != nil || params.Department != nil || params.Position != nil) {
			user, err = s.users.UpdateProfile(ctx, params_user.UpdateUserProfileParams{
				ID: user.ID, EmployeeID: params.EmployeeID, Login: params.Login,
				Name: params.Name, Department: params.Department, Position: params.Position,
			})
		}
	}
	if err != nil {
		s.logger.ErrorContext(ctx, "Account provisioning failed", "error", err)
		return params_service.ProvisionUserResult{}, fmt.Errorf("provision user: %w", err)
	}
	s.logger.InfoContext(ctx, "Account provisioned", "user_id", user.ID, "created", created)
	return params_service.ProvisionUserResult{
		UserID:     user.ID,
		EmployeeID: user.EmployeeID,
		Login:      user.Login,
		Created:    created,
	}, nil
}

func (s *UserService) LookupEmployeeAccount(ctx context.Context, employeeNumber string) (params_service.EmployeeAccount, error) {
	if employeeNumber == "" || utf8.RuneCountInString(employeeNumber) > 20 || strings.TrimSpace(employeeNumber) != employeeNumber || strings.ContainsRune(employeeNumber, 0) {
		return params_service.EmployeeAccount{}, domain_errors.ErrInvalidRequest
	}
	user, err := s.users.GetByEmployeeID(ctx, employeeNumber)
	if err != nil {
		return params_service.EmployeeAccount{}, fmt.Errorf("lookup employee account: %w", err)
	}
	return params_service.EmployeeAccount{EmployeeNumber: user.EmployeeID, Email: user.Login}, nil
}

func (s *UserService) createSession(ctx context.Context, params *params_session.SaveSessionParams) (params_service.LoginResult, error) {
	token, err := s.sessions.Save(ctx, params)
	if err != nil {
		s.logger.ErrorContext(ctx, "Session save failed", "user_id", params.UserID, "role", params.Role, "error", err)
		return params_service.LoginResult{}, fmt.Errorf("save user session: %w", err)
	}
	s.logger.InfoContext(ctx, "Login succeeded", "user_id", params.UserID, "role", params.Role)
	return params_service.LoginResult{UserID: params.UserID, Token: token, Role: params.Role}, nil
}
