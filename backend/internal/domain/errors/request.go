package domain_errors

import "errors"

var (
	ErrUnauthenticated = errors.New("session is missing or expired")
	ErrForbidden       = errors.New("access denied")
	ErrInvalidRequest  = errors.New("invalid request")
	ErrRequestNotFound = errors.New("request not found")
)
