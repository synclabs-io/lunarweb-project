package entities

import "time"

const (
	RequestPending   = "pending"
	RequestCompleted = "completed"
)

type Request struct {
	ID          string    `json:"id"`
	UserID      string    `json:"user_id"`
	EmployeeID  string    `json:"employee_id"`
	Title       string    `json:"title"`
	Description string    `json:"description"`
	Status      string    `json:"status"`
	CreatedAt   time.Time `json:"created_at"`
	UpdatedAt   time.Time `json:"updated_at"`
	CompletedBy string    `json:"completed_by,omitempty"`
}
