package postgres_repository

import (
	"context"
	"errors"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/synclabs-io/lunarweb-project/internal/database/sqlc"
	"github.com/synclabs-io/lunarweb-project/internal/domain/entities"
	domain_errors "github.com/synclabs-io/lunarweb-project/internal/domain/errors"
	"github.com/synclabs-io/lunarweb-project/internal/domain/value_objects"
	params_repository "github.com/synclabs-io/lunarweb-project/internal/repositories/postgres/params"
)

type UserRepository struct {
	queries *sqlc.Queries
}

func NewUserRepository(pool *pgxpool.Pool) *UserRepository {
	return &UserRepository{queries: sqlc.New(pool)}
}

func (r *UserRepository) Create(ctx context.Context, params params_repository.CreateUserParams) (entities.User, error) {
	id, err := uuid.Parse(params.ID)
	if err != nil {
		return entities.User{}, fmt.Errorf("parse user ID: %w", err)
	}
	user, err := r.queries.CreateUser(ctx, sqlc.CreateUserParams{
		ID:           id,
		EmployeeID:   pgtype.Text{String: params.EmployeeID, Valid: true},
		Login:        params.Login,
		PasswordHash: params.PasswordHash,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return entities.User{}, domain_errors.ErrAccountConflict
	}
	if err != nil {
		return entities.User{}, fmt.Errorf("create user: %w", err)
	}
	return toUser(user), nil
}

func (r *UserRepository) GetByLogin(ctx context.Context, login string) (entities.User, error) {
	user, err := r.queries.GetUserByLogin(ctx, login)
	if errors.Is(err, pgx.ErrNoRows) {
		return entities.User{}, domain_errors.ErrUserNotFound
	}
	if err != nil {
		return entities.User{}, fmt.Errorf("get user: %w", err)
	}
	return toUser(user), nil
}

func (r *UserRepository) GetByEmployeeID(ctx context.Context, employeeID string) (entities.User, error) {
	user, err := r.queries.GetUserByEmployeeID(ctx, pgtype.Text{String: employeeID, Valid: true})
	if errors.Is(err, pgx.ErrNoRows) {
		return entities.User{}, domain_errors.ErrUserNotFound
	}
	if err != nil {
		return entities.User{}, fmt.Errorf("get employee account: %w", err)
	}
	return entities.User{ID: user.ID.String(), EmployeeID: user.EmployeeID.String, Login: user.Login}, nil
}

func (r *UserRepository) EnsureAdmin(ctx context.Context, login, passwordHash string) (string, error) {
	id, err := r.queries.EnsureAdmin(ctx, sqlc.EnsureAdminParams{
		ID: value_objects.GenerateIDv7().UUID(), Login: login, PasswordHash: passwordHash,
	})
	if err != nil {
		return "", fmt.Errorf("ensure administrator: %w", err)
	}
	return id.String(), nil
}

func toUser(user sqlc.User) entities.User {
	return entities.User{
		ID:           user.ID.String(),
		EmployeeID:   user.EmployeeID.String,
		Login:        user.Login,
		PasswordHash: user.PasswordHash,
		CreatedAt:    user.CreatedAt.Time,
	}
}
