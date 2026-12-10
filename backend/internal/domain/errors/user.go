package domain_errors

import "errors"

var (
	ErrUserNotFound = errors.New("employee not found")
	ErrUserInactive = errors.New("employee is inactive")
)
