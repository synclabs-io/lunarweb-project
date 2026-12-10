package entities

import "time"

type User struct {
	ID           string
	EmployeeID   string
	Login        string
	PasswordHash string `json:"-"`
	CreatedAt    time.Time
}
