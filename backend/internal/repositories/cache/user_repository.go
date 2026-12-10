package cache_repository

import (
	"context"
	"fmt"

	"github.com/synclabs-io/lunarweb-project/internal/cache"
	params_repository "github.com/synclabs-io/lunarweb-project/internal/repositories/cache/params"
)

type UserRepository struct {
	client *cache.RedisClient
}

func NewUserRepository(client *cache.RedisClient) *UserRepository {
	return &UserRepository{client: client}
}

// GetOrCreate keeps a permanent employee-to-user mapping across session expirations.
func (r *UserRepository) GetOrCreate(ctx context.Context, params *params_repository.GetOrCreateUserParams) (string, error) {
	key := "user:employee:" + params.EmployeeID
	created, err := r.client.Unwrap().SetNX(ctx, key, params.UserID, 0).Result()
	if err != nil {
		return "", fmt.Errorf("create user mapping: %w", err)
	}
	if created {
		return params.UserID, nil
	}

	userID, err := r.client.Unwrap().Get(ctx, key).Result()
	if err != nil {
		return "", fmt.Errorf("get user mapping: %w", err)
	}
	return userID, nil
}
