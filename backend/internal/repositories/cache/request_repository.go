package cache_repository

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"time"

	"github.com/redis/go-redis/v9"
	"github.com/synclabs-io/lunarweb-project/internal/cache"
	"github.com/synclabs-io/lunarweb-project/internal/domain/entities"
	domain_errors "github.com/synclabs-io/lunarweb-project/internal/domain/errors"
	params_repository "github.com/synclabs-io/lunarweb-project/internal/repositories/cache/params"
)

const requestsKey = "requests:items"

// Updating the stored JSON in one Redis operation makes repeated completion idempotent.
var completeRequestScript = redis.NewScript(`
local data = redis.call('HGET', KEYS[1], ARGV[1])
if not data then return nil end
local request = cjson.decode(data)
if request.status == 'pending' then
    request.status = 'completed'
    request.completed_by = ARGV[2]
    request.updated_at = ARGV[3]
    data = cjson.encode(request)
    redis.call('HSET', KEYS[1], ARGV[1], data)
end
return data
`)

type RequestRepository struct {
	client *cache.RedisClient
}

func NewRequestRepository(client *cache.RedisClient) *RequestRepository {
	return &RequestRepository{client: client}
}

func (r *RequestRepository) Create(ctx context.Context, request entities.Request) error {
	data, err := json.Marshal(request)
	if err != nil {
		return fmt.Errorf("marshal request: %w", err)
	}
	created, err := r.client.Unwrap().HSetNX(ctx, requestsKey, request.ID, data).Result()
	if err != nil {
		return fmt.Errorf("create request: %w", err)
	}
	if !created {
		return fmt.Errorf("request ID already exists")
	}
	return nil
}

func (r *RequestRepository) List(ctx context.Context, params params_repository.ListRequestsParams) ([]entities.Request, error) {
	items, err := r.client.Unwrap().HGetAll(ctx, requestsKey).Result()
	if err != nil {
		return nil, fmt.Errorf("list requests: %w", err)
	}
	requests := make([]entities.Request, 0, len(items))
	for _, data := range items {
		var request entities.Request
		if err := json.Unmarshal([]byte(data), &request); err != nil {
			return nil, fmt.Errorf("decode request: %w", err)
		}
		if params.All || request.UserID == params.UserID {
			requests = append(requests, request)
		}
	}
	sort.Slice(requests, func(i, j int) bool {
		return requests[i].CreatedAt.Before(requests[j].CreatedAt)
	})
	return requests, nil
}

func (r *RequestRepository) Complete(ctx context.Context, params params_repository.CompleteRequestParams) (entities.Request, error) {
	data, err := completeRequestScript.Run(ctx, r.client.Unwrap(), []string{requestsKey},
		params.ID, params.CompletedBy, params.CompletedAt.UTC().Format(time.RFC3339Nano)).Text()
	if errors.Is(err, redis.Nil) {
		return entities.Request{}, domain_errors.ErrRequestNotFound
	}
	if err != nil {
		return entities.Request{}, fmt.Errorf("complete request: %w", err)
	}
	var request entities.Request
	if err := json.Unmarshal([]byte(data), &request); err != nil {
		return entities.Request{}, fmt.Errorf("decode completed request: %w", err)
	}
	return request, nil
}
