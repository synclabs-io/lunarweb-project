package postgres_repository

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/synclabs-io/lunarweb-project/internal/handlers"
	"github.com/synclabs-io/lunarweb-project/internal/services"
	params_service "github.com/synclabs-io/lunarweb-project/internal/services/params"
	"golang.org/x/crypto/bcrypt"
)

func TestOneCProvisionRetryKeepsExistingPassword(t *testing.T) {
	ctx := context.Background()
	users := NewUserRepository(administratorTestDatabase(t))
	service := services.NewUserService(nil, nil, users, params_service.UserServiceOptions{}, nil)
	router := chi.NewRouter()
	token := strings.Repeat("t", 32)
	handlers.NewIntegrationHandler(service, token).RegisterRoutes(router)
	post := func(employeeNumber, email, password string) *httptest.ResponseRecorder {
		t.Helper()
		payload, err := json.Marshal(map[string]string{"employeeNumber": employeeNumber, "email": email, "password": password})
		if err != nil {
			t.Fatal(err)
		}
		req := httptest.NewRequest(http.MethodPost, "/integrations/1c/v1/employees", strings.NewReader(string(payload)))
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set("Content-Type", "application/json")
		result := httptest.NewRecorder()
		router.ServeHTTP(result, req)
		return result
	}
	initialPassword := "initial-password"
	newPassword := "new-generated-password"
	if result := post("000001", "employee@example.test", initialPassword); result.Code != http.StatusCreated {
		t.Fatalf("first provision: %d %s", result.Code, result.Body.String())
	}
	initial, err := users.GetByLogin(ctx, "employee@example.test")
	if err != nil {
		t.Fatal(err)
	}
	for _, password := range []string{initialPassword, newPassword} {
		result := post("000001", "employee@example.test", password)
		if result.Code != http.StatusOK {
			t.Fatalf("retry: %d %s", result.Code, result.Body.String())
		}
		if strings.Contains(result.Body.String(), password) || strings.Contains(result.Body.String(), initial.PasswordHash) {
			t.Fatal("provision response leaked password")
		}
	}
	existing, err := users.GetByLogin(ctx, "employee@example.test")
	if err != nil {
		t.Fatal(err)
	}
	if existing.ID != initial.ID || existing.PasswordHash != initial.PasswordHash {
		t.Fatal("retry changed account identity or password hash")
	}
	if err := bcrypt.CompareHashAndPassword([]byte(existing.PasswordHash), []byte(initialPassword)); err != nil {
		t.Fatalf("old password stopped working: %v", err)
	}
	if err := bcrypt.CompareHashAndPassword([]byte(existing.PasswordHash), []byte(newPassword)); err == nil {
		t.Fatal("new password silently replaced original")
	}
	for _, conflict := range [][2]string{{"000002", "employee@example.test"}, {"000001", "other@example.test"}} {
		if result := post(conflict[0], conflict[1], newPassword); result.Code != http.StatusConflict {
			t.Fatalf("conflicting identity: %d %s", result.Code, result.Body.String())
		}
	}
}
