package error_mapper

import (
	"context"
	"errors"
	"net/http"

	"github.com/synclabs-io/lunarweb-project/internal/clients/onec"
	domain_errors "github.com/synclabs-io/lunarweb-project/internal/domain/errors"
	"github.com/synclabs-io/lunarweb-project/internal/handlers/response"
)

// Map returns status zero when the request was canceled and needs no response.
func Map(err error) (int, string) {
	var apiError *onec.APIError
	switch {
	case errors.Is(err, domain_errors.ErrUnauthenticated):
		return http.StatusUnauthorized, "session is missing or expired"
	case errors.Is(err, domain_errors.ErrForbidden):
		return http.StatusForbidden, "access denied"
	case errors.Is(err, domain_errors.ErrInvalidRequest):
		return http.StatusBadRequest, "invalid request"
	case errors.Is(err, domain_errors.ErrRequestNotFound):
		return http.StatusNotFound, "request not found"
	case errors.Is(err, onec.ErrInvalidCredentials), errors.Is(err, domain_errors.ErrUserNotFound):
		return http.StatusUnauthorized, "invalid credentials"
	case errors.Is(err, domain_errors.ErrUserInactive):
		return http.StatusForbidden, "employee is inactive"
	case errors.Is(err, context.DeadlineExceeded):
		return http.StatusGatewayTimeout, "operation timed out"
	case errors.Is(err, context.Canceled):
		return 0, ""
	case errors.As(err, &apiError):
		return http.StatusBadGateway, "authentication service unavailable"
	default:
		return http.StatusInternalServerError, "internal server error"
	}
}

func SendError(w http.ResponseWriter, err error) {
	status, message := Map(err)
	if status != 0 {
		response.SendError(w, status, message)
	}
}

func SendRequestError(w http.ResponseWriter, err error) {
	var sizeError *http.MaxBytesError
	if errors.As(err, &sizeError) {
		response.SendError(w, http.StatusRequestEntityTooLarge, "request body too large")
		return
	}
	response.SendError(w, http.StatusBadRequest, "invalid JSON body")
}
