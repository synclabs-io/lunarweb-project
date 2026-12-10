package handlers

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/synclabs-io/lunarweb-project/internal/domain/entities"
	domain_errors "github.com/synclabs-io/lunarweb-project/internal/domain/errors"
	"github.com/synclabs-io/lunarweb-project/internal/domain/interfaces"
	"github.com/synclabs-io/lunarweb-project/internal/services"
	params_service "github.com/synclabs-io/lunarweb-project/internal/services/params"
)

type accountRepository struct {
	interfaces.UserRepository
	requested []string
	err       error
}

func (r *accountRepository) GetByEmployeeID(_ context.Context, employeeID string) (entities.User, error) {
	r.requested = append(r.requested, employeeID)
	return entities.User{EmployeeID: employeeID, Login: "employee@example.test", PasswordHash: "must-not-be-returned"}, r.err
}

func accountRoutes(repo *accountRepository, token string) http.Handler {
	router := chi.NewRouter()
	service := services.NewUserService(nil, nil, repo, params_service.UserServiceOptions{}, nil)
	NewIntegrationHandler(service, token).RegisterRoutes(router)
	return router
}

func TestEmployeeAccountLookupReturnsExactGatewayContract(t *testing.T) {
	for _, employeeID := range []string{"000001", "Т-01"} {
		t.Run(employeeID, func(t *testing.T) {
			repo := &accountRepository{}
			req := httptest.NewRequest(http.MethodGet, "/integrations/1c/v1/employees/"+employeeID, nil)
			req.Header.Set("Authorization", "Bearer "+strings.Repeat("t", 32))
			response := httptest.NewRecorder()
			accountRoutes(repo, strings.Repeat("t", 32)).ServeHTTP(response, req)
			if response.Code != http.StatusOK {
				t.Fatalf("lookup: %d %s", response.Code, response.Body.String())
			}
			var account map[string]string
			if err := json.Unmarshal(response.Body.Bytes(), &account); err != nil {
				t.Fatal(err)
			}
			if len(account) != 2 || account["employeeNumber"] != employeeID || account["email"] != "employee@example.test" {
				t.Fatalf("wrong contract: %+v", account)
			}
			if len(repo.requested) != 1 || repo.requested[0] != employeeID || response.Header().Get("Cache-Control") != "no-store" {
				t.Fatal("wrong employee number or cache headers")
			}
		})
	}
}

func TestIntegrationRoutesRequireBearerTokenBeforeReadingAccounts(t *testing.T) {
	for _, method := range []string{http.MethodGet, http.MethodPost} {
		for _, auth := range []string{"", "Bearer wrong", "Basic " + strings.Repeat("t", 32)} {
			repo := &accountRepository{}
			path := "/integrations/1c/v1/employees"
			if method == http.MethodGet {
				path += "/000001"
			}
			req := httptest.NewRequest(method, path, nil)
			req.Header.Set("Authorization", auth)
			response := httptest.NewRecorder()
			accountRoutes(repo, strings.Repeat("t", 32)).ServeHTTP(response, req)
			if response.Code != http.StatusUnauthorized || response.Header().Get("WWW-Authenticate") != "Bearer" || len(repo.requested) != 0 {
				t.Fatalf("unauthorized %s: %d", method, response.Code)
			}
		}
	}
	req := httptest.NewRequest(http.MethodGet, "/integrations/1c/v1/employees/000001", nil)
	req.Header.Set("Authorization", "Bearer ")
	response := httptest.NewRecorder()
	accountRoutes(&accountRepository{}, "").ServeHTTP(response, req)
	if response.Code != http.StatusUnauthorized {
		t.Fatal("empty integration token was accepted")
	}
}

func TestEmployeeLookupDistinguishesAbsenceFromBackendFailures(t *testing.T) {
	for _, test := range []struct {
		err  error
		code int
	}{
		{domain_errors.ErrUserNotFound, http.StatusNotFound},
		{context.DeadlineExceeded, http.StatusGatewayTimeout},
		{errors.New("private database details"), http.StatusInternalServerError},
	} {
		repo := &accountRepository{err: test.err}
		req := httptest.NewRequest(http.MethodGet, "/integrations/1c/v1/employees/000001", nil)
		req.Header.Set("Authorization", "Bearer "+strings.Repeat("t", 32))
		response := httptest.NewRecorder()
		accountRoutes(repo, strings.Repeat("t", 32)).ServeHTTP(response, req)
		if response.Code != test.code || strings.Contains(response.Body.String(), "private") {
			t.Fatalf("incorrect error: %d %s", response.Code, response.Body.String())
		}
	}
}

func TestEmployeeLookupRejectsInvalidEmployeeNumbers(t *testing.T) {
	for _, employeeID := range []string{strings.Repeat("1", 21), "%20000001", "000001%20", "%00"} {
		repo := &accountRepository{}
		req := httptest.NewRequest(http.MethodGet, "/integrations/1c/v1/employees/"+employeeID, nil)
		req.Header.Set("Authorization", "Bearer "+strings.Repeat("t", 32))
		response := httptest.NewRecorder()
		accountRoutes(repo, strings.Repeat("t", 32)).ServeHTTP(response, req)
		if response.Code != http.StatusBadRequest || len(repo.requested) != 0 {
			t.Fatalf("invalid number accepted: %q %d", employeeID, response.Code)
		}
	}
}
