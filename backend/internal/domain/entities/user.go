package entities

import "time"

type User struct {
	ID           string
	EmployeeID   string
	Login        string
	Name         string
	Department   string
	Position     string
	PasswordHash string `json:"-"`
	CreatedAt    time.Time
}
