package params_repository

import "time"

type ListRequestsParams struct {
	UserID string
	All    bool
}

type CompleteRequestParams struct {
	ID          string
	CompletedBy string
	CompletedAt time.Time
}
