package postgres_repository

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/synclabs-io/lunarweb-project/internal/domain/interfaces"
	"github.com/synclabs-io/lunarweb-project/internal/handlers"
	params_handler "github.com/synclabs-io/lunarweb-project/internal/handlers/params"
	params_session "github.com/synclabs-io/lunarweb-project/internal/repositories/cache/params"
	"github.com/synclabs-io/lunarweb-project/internal/services"
	params_service "github.com/synclabs-io/lunarweb-project/internal/services/params"
	"golang.org/x/crypto/bcrypt"
)

type profileSessions struct {
	interfaces.SessionStore
	adminID string
}

func (s profileSessions) Get(context.Context, string) (params_session.SessionParams, error) {
	return params_session.SessionParams{UserID: s.adminID, Role: "admin"}, nil
}

func TestOneCEmployeeProfileReachesDashboardAndUpdatesWithoutPasswordReset(t *testing.T) {
	ctx := context.Background()
	pool := administratorTestDatabase(t)
	users := NewUserRepository(pool)
	adminID, err := users.EnsureAdmin(ctx, "admin", "admin-hash")
	if err != nil {
		t.Fatal(err)
	}
	service := services.NewUserService(nil, nil, users, params_service.UserServiceOptions{}, nil)
	assignments := services.NewAssignmentService(NewAssignmentRepository(pool), nil, nil)
	router := chi.NewRouter()
	token := strings.Repeat("t", 32)
	handlers.NewIntegrationHandler(service, token).RegisterRoutes(router)
	handlers.NewPortalHandler(service, profileSessions{adminID: adminID}, assignments, params_handler.UserHandlerOptions{}, nil).RegisterRoutes(router)
	post := func(profile map[string]any, expectedCode int) {
		t.Helper()
		payload, err := json.Marshal(profile)
		if err != nil {
			t.Fatal(err)
		}
		req := httptest.NewRequest(http.MethodPost, "/integrations/1c/v1/employees", strings.NewReader(string(payload)))
		req.Header.Set("Authorization", "Bearer "+token)
		result := httptest.NewRecorder()
		router.ServeHTTP(result, req)
		if result.Code != expectedCode {
			t.Fatalf("provision: %d %s", result.Code, result.Body.String())
		}
	}
	dashboardPerson := func() params_handler.PersonSummary {
		t.Helper()
		req := httptest.NewRequest(http.MethodGet, "/api/v1/dashboard", nil)
		req.AddCookie(&http.Cookie{Name: "session_token", Value: "test-session"})
		result := httptest.NewRecorder()
		router.ServeHTTP(result, req)
		var dashboard params_handler.Dashboard
		if err := json.Unmarshal(result.Body.Bytes(), &dashboard); err != nil {
			t.Fatal(err)
		}
		if result.Code != http.StatusOK || len(dashboard.People) != 1 {
			t.Fatalf("dashboard: %d %s", result.Code, result.Body.String())
		}
		return dashboard.People[0]
	}
	profile := map[string]any{"employeeNumber": "000001", "email": "employee@example.test", "password": "original-password", "name": "  Иванов Иван Иванович  ", "department": "  Охрана труда  ", "position": "Инженер"}
	post(profile, http.StatusCreated)
	initial, err := users.GetByLogin(ctx, "employee@example.test")
	if err != nil {
		t.Fatal(err)
	}
	person := dashboardPerson()
	if person.Name != "Иванов Иван Иванович" || person.Department != "Охрана труда" || person.Position != "Инженер" || person.EmployeeNumber != "000001" || person.Login != "employee@example.test" {
		t.Fatalf("profile lost: %+v", person)
	}
	profile["password"], profile["name"], profile["department"], profile["position"] = "new-password", "Иванов Иван Петрович", "Пожарная безопасность", "Специалист"
	post(profile, http.StatusOK)
	person = dashboardPerson()
	if person.Name != profile["name"] || person.Department != profile["department"] || person.Position != profile["position"] {
		t.Fatalf("profile not updated: %+v", person)
	}
	legacy := map[string]any{"employeeNumber": "000001", "email": "employee@example.test", "password": "third-password"}
	post(legacy, http.StatusOK)
	if preserved := dashboardPerson(); preserved != person {
		t.Fatalf("omitted fields cleared saved profile: %+v", preserved)
	}
	legacy["department"] = ""
	post(legacy, http.StatusOK)
	person = dashboardPerson()
	if person.Department != "" || person.Name != profile["name"] || person.Position != profile["position"] {
		t.Fatalf("clear department: %+v", person)
	}
	for _, patch := range []map[string]any{
		{"name": " "}, {"name": strings.Repeat("Я", 151)}, {"position": strings.Repeat("Я", 151)}, {"department": "bad\x00value"},
	} {
		input := map[string]any{"employeeNumber": "000001", "email": "employee@example.test", "password": "new-password"}
		for key, value := range patch {
			input[key] = value
		}
		post(input, http.StatusBadRequest)
		if after := dashboardPerson(); after != person {
			t.Fatal("invalid request changed profile")
		}
	}
	for _, identity := range [][2]string{{"000002", "employee@example.test"}, {"000001", "another@example.test"}} {
		post(map[string]any{"employeeNumber": identity[0], "email": identity[1], "password": "new-password", "name": "Чужое имя"}, http.StatusConflict)
		if after := dashboardPerson(); after != person {
			t.Fatal("conflicting identity changed profile")
		}
	}
	legacy["name"] = strings.Repeat("Я", 150)
	post(legacy, http.StatusOK)
	if dashboardPerson().Name != legacy["name"] {
		t.Fatal("150-character Cyrillic name was rejected")
	}
	existing, err := users.GetByLogin(ctx, "employee@example.test")
	if err != nil {
		t.Fatal(err)
	}
	if existing.ID != initial.ID || existing.PasswordHash != initial.PasswordHash {
		t.Fatal("profile update changed UUID or password")
	}
	if bcrypt.CompareHashAndPassword([]byte(existing.PasswordHash), []byte("original-password")) != nil || bcrypt.CompareHashAndPassword([]byte(existing.PasswordHash), []byte("new-password")) == nil {
		t.Fatal("profile update replaced password")
	}
}
