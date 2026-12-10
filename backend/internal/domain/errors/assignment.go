package domain_errors

import "errors"

var (
	ErrAssignmentNotFound   = errors.New("assignment not found")
	ErrAssignmentConflict   = errors.New("assignment or revision already exists with different data")
	ErrInvalidSignature     = errors.New("invalid signature")
	ErrSignatureUnavailable = errors.New("signature verification unavailable")
	ErrChallengeExpired     = errors.New("signing challenge is invalid or expired")
)
