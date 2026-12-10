package handlers

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	domain_errors "github.com/synclabs-io/lunarweb-project/internal/domain/errors"
	"github.com/synclabs-io/lunarweb-project/internal/domain/interfaces"
	"github.com/synclabs-io/lunarweb-project/internal/handlers/error_mapper"
	params_handler "github.com/synclabs-io/lunarweb-project/internal/handlers/params"
	"github.com/synclabs-io/lunarweb-project/internal/handlers/response"
	params_service "github.com/synclabs-io/lunarweb-project/internal/services/params"
)

type IntegrationHandler struct {
	users     interfaces.UserProvisioner
	tokenHash [sha256.Size]byte
	enabled   bool
}

func NewIntegrationHandler(users interfaces.UserProvisioner, token string) *IntegrationHandler {
	return &IntegrationHandler{users: users, tokenHash: sha256.Sum256([]byte(token)), enabled: token != ""}
}

func (h *IntegrationHandler) RegisterRoutes(router chi.Router) {
	router.Post("/integrations/1c/v1/employees", h.ProvisionUser)
	router.Get("/integrations/1c/v1/employees/{employeeNumber}", h.LookupEmployeeAccount)
}

func (h *IntegrationHandler) authorize(w http.ResponseWriter, r *http.Request) bool {
	w.Header().Set("Cache-Control", "no-store")
	token, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	tokenHash := sha256.Sum256([]byte(token))
	if !h.enabled || !ok || subtle.ConstantTimeCompare(tokenHash[:], h.tokenHash[:]) != 1 {
		w.Header().Set("WWW-Authenticate", "Bearer")
		response.SendError(w, http.StatusUnauthorized, "unauthorized")
		return false
	}
	return true
}

func (h *IntegrationHandler) LookupEmployeeAccount(w http.ResponseWriter, r *http.Request) {
	if !h.authorize(w, r) {
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
	defer cancel()
	account, err := h.users.LookupEmployeeAccount(ctx, chi.URLParam(r, "employeeNumber"))
	if errors.Is(err, domain_errors.ErrUserNotFound) {
		response.SendError(w, http.StatusNotFound, "employee account not found")
		return
	}
	if err != nil {
		error_mapper.SendError(w, err)
		return
	}
	response.SendJSON(w, http.StatusOK, params_handler.EmployeeAccountResponse{
		EmployeeNumber: account.EmployeeNumber, Email: account.Email,
	})
}

func (h *IntegrationHandler) ProvisionUser(w http.ResponseWriter, r *http.Request) {
	if !h.authorize(w, r) {
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 64<<10)
	defer r.Body.Close()
	var params params_handler.ProvisionUserRequest
	if err := json.NewDecoder(r.Body).Decode(&params); err != nil {
		error_mapper.SendRequestError(w, err)
		return
	}
	login := params.Login
	if strings.TrimSpace(login) == "" {
		login = params.Email
	}
	ctx, cancel := context.WithTimeout(r.Context(), 10*time.Second)
	defer cancel()
	user, err := h.users.Provision(ctx, params_service.ProvisionUserParams{
		EmployeeID: params.EmployeeNumber,
		Login:      login,
		Password:   params.Password,
		Name:       params.Name,
		Department: params.Department,
		Position:   params.Position,
	})
	if err != nil {
		error_mapper.SendError(w, err)
		return
	}
	status := http.StatusOK
	if user.Created {
		status = http.StatusCreated
	}
	response.SendJSON(w, status, params_handler.ProvisionUserResponse{
		ID:         user.UserID,
		EmployeeID: user.EmployeeID,
		Login:      user.Login,
	})
}
