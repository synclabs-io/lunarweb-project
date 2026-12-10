package params_repository

import "time"

type SaveSessionParams struct {
	UserID     string
	EmployeeID string
	Role       string
	UserAgent  string
	IP         string
}

type SessionParams struct {
	UserID     string    `json:"user_id"`
	EmployeeID string    `json:"employee_id"`
	Role       string    `json:"role"`
	UserAgent  string    `json:"user_agent"`
	IP         string    `json:"ip"`
	CreatedAt  time.Time `json:"created_at"`
	ExpiresAt  time.Time `json:"-"`
}
