package domain_errors

import "errors"

var (
	ErrUserNotFound       = errors.New("employee not found")
	ErrUserInactive       = errors.New("employee is inactive")
	ErrInvalidCredentials = errors.New("invalid credentials")
	ErrAccountConflict    = errors.New("account already exists with different credentials")
)
