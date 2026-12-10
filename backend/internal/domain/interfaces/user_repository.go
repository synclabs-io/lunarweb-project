package interfaces

import (
	"context"

	"github.com/synclabs-io/lunarweb-project/internal/domain/entities"
	params_repository "github.com/synclabs-io/lunarweb-project/internal/repositories/postgres/params"
)

type UserRepository interface {
	Create(ctx context.Context, params params_repository.CreateUserParams) (entities.User, error)
	GetByLogin(ctx context.Context, login string) (entities.User, error)
	GetByEmployeeID(ctx context.Context, employeeID string) (entities.User, error)
	EnsureAdmin(ctx context.Context, login, passwordHash string) (string, error)
	UpdateProfile(ctx context.Context, params params_repository.UpdateUserProfileParams) (entities.User, error)
}
