package params_handler

import "time"

type UserHandlerOptions struct {
	SessionTTL   time.Duration
	CookieSecure bool
}

type LoginRequest struct {
	Login    string `json:"login"`
	Password string `json:"password"`
}

type LoginResponse struct {
	UserID string `json:"user_id"`
	Role   string `json:"role"`
}

type ErrorResponse struct {
	Error string `json:"error"`
}
