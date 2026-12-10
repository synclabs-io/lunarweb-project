package postgres_repository

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/synclabs-io/lunarweb-project/internal/domain/entities"
	domain_errors "github.com/synclabs-io/lunarweb-project/internal/domain/errors"
	params_repository "github.com/synclabs-io/lunarweb-project/internal/repositories/postgres/params"
)

func administratorTestDatabase(t *testing.T) *pgxpool.Pool {
	t.Helper()
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("TEST_DATABASE_URL is not set")
	}
	ctx := context.Background()
	root, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	schema := pgx.Identifier{"admin_test_" + strings.ReplaceAll(uuid.NewString(), "-", "")}.Sanitize()
	if _, err := root.Exec(ctx, "CREATE SCHEMA "+schema); err != nil {
		root.Close()
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_, err := root.Exec(context.Background(), "DROP SCHEMA "+schema+" CASCADE")
		if err != nil {
			t.Error(err)
		}
		root.Close()
	})
	cfg, err := pgxpool.ParseConfig(url)
	if err != nil {
		t.Fatal(err)
	}
	cfg.ConnConfig.RuntimeParams["search_path"] = schema
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	files, err := filepath.Glob("../../../migrations/*.sql")
	if err != nil || len(files) == 0 {
		t.Fatalf("migrations: %v", err)
	}
	for _, file := range files {
		data, err := os.ReadFile(file)
		if err != nil {
			t.Fatal(err)
		}
		up := strings.SplitN(string(data), "-- +goose Down", 2)[0]
		if _, err := pool.Exec(ctx, up); err != nil {
			t.Fatalf("apply %s: %v", file, err)
		}
	}
	return pool
}

func TestAdministratorPersistenceAndSigningForeignKeys(t *testing.T) {
	pool := administratorTestDatabase(t)
	ctx := context.Background()
	users := NewUserRepository(pool)
	employee, err := users.Create(ctx, params_repository.CreateUserParams{ID: uuid.NewString(), EmployeeID: "000001", Login: "employee@example.test", PasswordHash: "test-hash"})
	if err != nil {
		t.Fatal(err)
	}
	admin, err := users.EnsureAdmin(ctx, "admin", "first-hash")
	if err != nil {
		t.Fatal(err)
	}
	if id, err := uuid.Parse(admin); err != nil || id == uuid.Nil {
		t.Fatalf("invalid administrator UUID: %q", admin)
	}
	for range 2 {
		repeated, err := users.EnsureAdmin(ctx, "admin", "updated-hash")
		if err != nil || repeated != admin {
			t.Fatalf("administrator ID changed: %q %v", repeated, err)
		}
	}
	if _, err := users.GetByLogin(ctx, "admin"); !errors.Is(err, domain_errors.ErrUserNotFound) {
		t.Fatalf("administrator exposed as employee: %v", err)
	}
	assignments := NewAssignmentRepository(pool)
	people, err := assignments.ListUsers(ctx, admin, true)
	if err != nil || len(people) != 1 || people[0].ID != employee.ID {
		t.Fatalf("employee list contains administrator: %+v %v", people, err)
	}
	a := entities.Assignment{ExternalID: uuid.NewString(), EmployeeNumber: "000001", DocumentID: uuid.NewString(), RevisionID: uuid.NewString(), Revision: "1", Title: "Документ", Body: "Материал", DueDate: time.Now(), ContentHash: "content", PayloadHash: "payload"}
	if err := assignments.Import(ctx, a); err != nil {
		t.Fatal(err)
	}
	challenge := entities.SigningChallenge{ID: uuid.NewString(), ExternalID: a.ExternalID, UserID: admin, Content: "signed-by-admin", ExpiresAt: time.Now().Add(time.Minute)}
	if err := assignments.CreateChallenge(ctx, challenge); err != nil {
		t.Fatalf("administrator challenge FK: %v", err)
	}
	c := entities.Confirmation{ID: uuid.NewString(), ExternalID: a.ExternalID, UserID: admin, ChallengeID: challenge.ID, Thumbprint: strings.Repeat("a", 40), Signature: []byte("test-signature"), SignedContent: challenge.Content, SignedAt: time.Now().UTC().Truncate(time.Microsecond)}
	saved, err := assignments.SaveConfirmation(ctx, c)
	if err != nil || saved.UserID != admin {
		t.Fatalf("administrator confirmation FK: %+v %v", saved, err)
	}
	loaded, err := assignments.Get(ctx, a.ExternalID)
	if err != nil || loaded.EmployeeNumber != employee.EmployeeID || loaded.SignedAt == nil {
		t.Fatalf("recipient changed or signature missing: %+v %v", loaded, err)
	}
	if _, err := assignments.SaveConfirmation(ctx, c); err != nil {
		t.Fatalf("retry: %v", err)
	}
}

func TestAdministratorCannotTakeOverExistingEmployeeLogin(t *testing.T) {
	users := NewUserRepository(administratorTestDatabase(t))
	ctx := context.Background()
	_, err := users.Create(ctx, params_repository.CreateUserParams{ID: uuid.NewString(), EmployeeID: "000001", Login: "admin", PasswordHash: "employee-hash"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := users.EnsureAdmin(ctx, "admin", "administrator-hash"); err == nil {
		t.Fatal("administrator overwrote an employee account")
	}
	employee, err := users.GetByLogin(ctx, "admin")
	if err != nil || employee.PasswordHash != "employee-hash" {
		t.Fatalf("employee credentials changed: %+v %v", employee, err)
	}
}

func TestEmployeeAccountLookupUsesExactNumberAndDoesNotReadPassword(t *testing.T) {
	users := NewUserRepository(administratorTestDatabase(t))
	ctx := context.Background()
	_, err := users.Create(ctx, params_repository.CreateUserParams{ID: uuid.NewString(), EmployeeID: "000001", Login: "employee@example.test", PasswordHash: "private-hash"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := users.EnsureAdmin(ctx, "admin", "private-admin-hash"); err != nil {
		t.Fatal(err)
	}
	account, err := users.GetByEmployeeID(ctx, "000001")
	if err != nil || account.EmployeeID != "000001" || account.Login != "employee@example.test" || account.PasswordHash != "" {
		t.Fatalf("wrong account: %+v %v", account, err)
	}
	for _, missing := range []string{"1", "000002", ""} {
		if _, err := users.GetByEmployeeID(ctx, missing); !errors.Is(err, domain_errors.ErrUserNotFound) {
			t.Fatalf("lookup %q: %v", missing, err)
		}
	}
}
