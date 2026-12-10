package cache_repository

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"

	"github.com/redis/go-redis/v9"
	"github.com/synclabs-io/lunarweb-project/internal/cache"
	domain_errors "github.com/synclabs-io/lunarweb-project/internal/domain/errors"
	"github.com/synclabs-io/lunarweb-project/internal/domain/value_objects"
	params_repository "github.com/synclabs-io/lunarweb-project/internal/repositories/cache/params"
)

type SessionOpts struct {
	SessionTTL time.Duration
}

type SessionRepository struct {
	client *cache.RedisClient
	opts   *SessionOpts
}

func NewSessionRepository(client *cache.RedisClient, opts *SessionOpts) *SessionRepository {
	return &SessionRepository{client: client, opts: opts}
}

func (r *SessionRepository) Save(ctx context.Context, params *params_repository.SaveSessionParams) (string, error) {
	if r.opts == nil || r.opts.SessionTTL <= 0 {
		return "", fmt.Errorf("session TTL must be positive")
	}

	token, err := value_objects.GenerateRawToken()
	if err != nil {
		return "", err
	}

	key := fmt.Sprintf("session:%s", token.Hash())

	sessionParams := params_repository.SessionParams{
		UserID:     params.UserID,
		EmployeeID: params.EmployeeID,
		Role:       params.Role,
		UserAgent:  params.UserAgent,
		IP:         params.IP,
		CreatedAt:  time.Now().UTC(),
	}

	data, err := json.Marshal(sessionParams)
	if err != nil {
		return "", fmt.Errorf("session params json marshal: %w", err)
	}

	saved, err := r.client.Unwrap().SetNX(ctx, key, data, r.opts.SessionTTL).Result()
	if err != nil {
		return "", fmt.Errorf("client setnx: %w", err)
	}
	if !saved {
		return "", fmt.Errorf("session key already exists")
	}

	return token.String(), nil
}

func (r *SessionRepository) Get(ctx context.Context, token string) (params_repository.SessionParams, error) {
	if token == "" {
		return params_repository.SessionParams{}, domain_errors.ErrUnauthenticated
	}
	key := "session:" + value_objects.FromRawToken(token).Hash()
	pipe := r.client.Unwrap().Pipeline()
	data := pipe.Get(ctx, key)
	ttl := pipe.PTTL(ctx, key)
	// Start the clock before the round trip so the connection cannot outlive the session.
	startedAt := time.Now()
	if _, err := pipe.Exec(ctx); err != nil {
		if errors.Is(err, redis.Nil) {
			return params_repository.SessionParams{}, domain_errors.ErrUnauthenticated
		}
		return params_repository.SessionParams{}, fmt.Errorf("get session: %w", err)
	}
	if ttl.Val() <= 0 {
		return params_repository.SessionParams{}, domain_errors.ErrUnauthenticated
	}

	var session params_repository.SessionParams
	if err := json.Unmarshal([]byte(data.Val()), &session); err != nil {
		return params_repository.SessionParams{}, fmt.Errorf("decode session: %w", err)
	}
	if session.Role == "" {
		session.Role = "user"
	}
	if session.UserID == "" || (session.Role != "user" && session.Role != "admin") {
		return params_repository.SessionParams{}, domain_errors.ErrUnauthenticated
	}
	if id, err := uuid.Parse(session.UserID); err != nil || id == uuid.Nil {
		return params_repository.SessionParams{}, domain_errors.ErrUnauthenticated
	}
	session.ExpiresAt = startedAt.Add(ttl.Val())
	return session, nil
}

func (r *SessionRepository) Delete(ctx context.Context, token string) error {
	key := "session:" + value_objects.FromRawToken(token).Hash()
	if err := r.client.Unwrap().Del(ctx, key).Err(); err != nil {
		return fmt.Errorf("delete session: %w", err)
	}
	return nil
}
