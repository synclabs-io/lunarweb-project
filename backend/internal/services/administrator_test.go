package services

import (
	"context"
	"encoding/base64"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/synclabs-io/lunarweb-project/internal/domain/entities"
	domain_errors "github.com/synclabs-io/lunarweb-project/internal/domain/errors"
	"github.com/synclabs-io/lunarweb-project/internal/domain/interfaces"
	params_session "github.com/synclabs-io/lunarweb-project/internal/repositories/cache/params"
	params_service "github.com/synclabs-io/lunarweb-project/internal/services/params"
)

type signingRepository struct {
	interfaces.AssignmentRepository
	assignment   entities.Assignment
	challenge    entities.SigningChallenge
	confirmation *entities.Confirmation
}

func (r *signingRepository) Get(context.Context, string) (entities.Assignment, error) {
	return r.assignment, nil
}
func (r *signingRepository) CreateChallenge(_ context.Context, c entities.SigningChallenge) error {
	r.challenge = c
	return nil
}
func (r *signingRepository) GetChallenge(context.Context, string) (entities.SigningChallenge, error) {
	return r.challenge, nil
}
func (r *signingRepository) GetConfirmation(context.Context, string) (entities.Confirmation, error) {
	if r.confirmation == nil {
		return entities.Confirmation{}, domain_errors.ErrAssignmentNotFound
	}
	return *r.confirmation, nil
}
func (r *signingRepository) SaveConfirmation(_ context.Context, c entities.Confirmation) (entities.Confirmation, error) {
	r.confirmation = &c
	return c, nil
}

type administratorVerifier struct {
	available bool
	verified  *params_service.SignatureVerifyParams
}

func (v *administratorVerifier) Available(signer string) bool {
	return v.available && signer == params_service.AdministratorSigner
}
func (v *administratorVerifier) Verify(_ context.Context, p params_service.SignatureVerifyParams) error {
	if !v.Available(p.SignerID) {
		return domain_errors.ErrSignatureUnavailable
	}
	v.verified = &p
	return nil
}

func signingFixture() (*AssignmentService, *signingRepository, *administratorVerifier, params_service.RequestActor) {
	r := &signingRepository{assignment: entities.Assignment{
		ExternalID: uuid.NewString(), EmployeeNumber: "000001", DocumentID: uuid.NewString(),
		RevisionID: uuid.NewString(), Revision: "1", Title: "Инструкция", Body: "Материал",
	}}
	v := &administratorVerifier{available: true}
	return NewAssignmentService(r, v, nil), r, v, params_service.RequestActor{UserID: uuid.NewString(), Role: "admin"}
}

func TestAdministratorSignsEmployeeAssignment(t *testing.T) {
	s, repo, verifier, admin := signingFixture()
	ctx := context.Background()
	c, err := s.Challenge(ctx, admin, repo.assignment.ExternalID)
	if err != nil {
		t.Fatal(err)
	}
	if c.UserID != admin.UserID || !strings.Contains(c.Content, "Администратор: "+admin.UserID) || !strings.Contains(c.Content, "Сотрудник: 000001") {
		t.Fatalf("signer and employee were not recorded separately: %+v", c)
	}
	proof := params_service.SignatureProof{ChallengeID: c.ID, SignedContent: c.Content,
		Thumbprint: strings.Repeat("a", 40), SignatureBase64: base64.StdEncoding.EncodeToString([]byte("test-signature"))}
	result, err := s.Sign(ctx, admin, repo.assignment.ExternalID, proof)
	if err != nil {
		t.Fatal(err)
	}
	if result.Status != "signed" || repo.confirmation.UserID != admin.UserID || verifier.verified.SignerID != "admin" {
		t.Fatalf("wrong signer: %+v, %+v", repo.confirmation, verifier.verified)
	}
	if _, err := s.Sign(ctx, admin, repo.assignment.ExternalID, proof); err != nil {
		t.Fatalf("retry: %v", err)
	}
}

func TestPDFChallengeMatchesOneCAndPreservesSignedContent(t *testing.T) {
	s, repo, verifier, admin := signingFixture()
	a := &repo.assignment
	a.PDFName = "Инструкция.pdf"
	a.PDFSHA256 = strings.Repeat("a1b2c3d4", 8)
	c, err := s.Challenge(context.Background(), admin, a.ExternalID)
	if err != nil {
		t.Fatal(err)
	}
	expected := "\nНазначение 1С: " + a.ExternalID + "\nДокумент 1С: " + a.DocumentID +
		"\nРедакция: 1 (" + a.RevisionID + ")\n\nИнструкция\n\nМатериал\nPDF: Инструкция.pdf\nSHA-256: " + strings.ToUpper(a.PDFSHA256)
	if !strings.HasSuffix(c.Content, expected) || strings.Contains(c.Content, "SHA-256 PDF:") || strings.Count(c.Content, "\nPDF:") != 1 {
		t.Fatalf("incompatible PDF content: %q", c.Content)
	}
	proof := params_service.SignatureProof{ChallengeID: c.ID, SignedContent: c.Content, Thumbprint: strings.Repeat("a", 40), SignatureBase64: "c2ln"}
	if _, err := s.Sign(context.Background(), admin, a.ExternalID, proof); err != nil {
		t.Fatal(err)
	}
	if verifier.verified.Content != c.Content || repo.confirmation.SignedContent != c.Content {
		t.Fatal("signed text was rewritten")
	}
}

func TestLegacyPDFChallengeRequiresNewSigningRequest(t *testing.T) {
	s, repo, verifier, admin := signingFixture()
	a := &repo.assignment
	a.PDFName, a.PDFSHA256 = "Инструкция.pdf", strings.Repeat("ab", 32)
	c, err := s.Challenge(context.Background(), admin, a.ExternalID)
	if err != nil {
		t.Fatal(err)
	}
	for _, content := range []string{
		strings.TrimSuffix(c.Content, "\nPDF: Инструкция.pdf\nSHA-256: "+strings.ToUpper(a.PDFSHA256)),
		strings.Replace(c.Content, "SHA-256:", "SHA-256 PDF:", 1),
		strings.Replace(c.Content, strings.ToUpper(a.PDFSHA256), a.PDFSHA256, 1),
	} {
		repo.challenge.Content = content
		proof := params_service.SignatureProof{ChallengeID: c.ID, SignedContent: content, Thumbprint: strings.Repeat("a", 40), SignatureBase64: "c2ln"}
		if _, err := s.Sign(context.Background(), admin, a.ExternalID, proof); !errors.Is(err, domain_errors.ErrChallengeExpired) {
			t.Fatalf("legacy content accepted: %v", err)
		}
	}
	if verifier.verified != nil || repo.confirmation != nil {
		t.Fatal("incompatible content reached signing")
	}
}

func TestSigningRejectsEmployeesAndInvalidAdministratorIDs(t *testing.T) {
	for _, actor := range []params_service.RequestActor{
		{UserID: uuid.NewString(), EmployeeID: "000001", Role: "user"},
		{UserID: uuid.NewString(), Role: "specialist"},
		{UserID: "0", Role: "admin"}, {UserID: uuid.Nil.String(), Role: "admin"}, {},
	} {
		t.Run(actor.Role+actor.UserID, func(t *testing.T) {
			s, repo, verifier, _ := signingFixture()
			if _, err := s.Challenge(context.Background(), actor, repo.assignment.ExternalID); !errors.Is(err, domain_errors.ErrForbidden) {
				t.Fatalf("challenge: %v", err)
			}
			if _, err := s.Sign(context.Background(), actor, repo.assignment.ExternalID, params_service.SignatureProof{}); !errors.Is(err, domain_errors.ErrForbidden) {
				t.Fatalf("sign: %v", err)
			}
			if repo.challenge.ID != "" || verifier.verified != nil {
				t.Fatal("unauthorized signing had side effects")
			}
		})
	}
}

func TestEmployeeCanReadOnlyOwnAssignments(t *testing.T) {
	s, repo, _, _ := signingFixture()
	actor := params_service.RequestActor{UserID: uuid.NewString(), EmployeeID: "000001", Role: "user"}
	if _, err := s.Get(context.Background(), actor, repo.assignment.ExternalID); err != nil {
		t.Fatal(err)
	}
	actor.EmployeeID = "000002"
	if _, err := s.Get(context.Background(), actor, repo.assignment.ExternalID); !errors.Is(err, domain_errors.ErrForbidden) {
		t.Fatalf("read another employee: %v", err)
	}
}

func TestAdministratorNeedsConfiguredCertificateAndOwnUnexpiredChallenge(t *testing.T) {
	s, repo, verifier, admin := signingFixture()
	verifier.available = false
	if _, err := s.Challenge(context.Background(), admin, repo.assignment.ExternalID); !errors.Is(err, domain_errors.ErrSignatureUnavailable) {
		t.Fatal(err)
	}
	verifier.available = true
	c, err := s.Challenge(context.Background(), admin, repo.assignment.ExternalID)
	if err != nil {
		t.Fatal(err)
	}
	proof := params_service.SignatureProof{ChallengeID: c.ID, SignedContent: c.Content, Thumbprint: strings.Repeat("a", 40), SignatureBase64: "c2ln"}
	for _, change := range []func(){
		func() { repo.challenge.UserID = uuid.NewString() },
		func() { repo.challenge.ExpiresAt = time.Now().Add(-time.Minute) },
		func() { repo.challenge.Content = "changed" },
	} {
		repo.challenge = c
		change()
		if _, err := s.Sign(context.Background(), admin, repo.assignment.ExternalID, proof); !errors.Is(err, domain_errors.ErrChallengeExpired) {
			t.Fatalf("changed challenge: %v", err)
		}
	}
	if verifier.verified != nil {
		t.Fatal("invalid challenge reached signature verification")
	}
}

type adminUsers struct {
	interfaces.UserRepository
	id           string
	passwordHash string
	err          error
	calls        int
}

func (r *adminUsers) EnsureAdmin(_ context.Context, login, passwordHash string) (string, error) {
	r.calls++
	r.passwordHash = passwordHash
	return r.id, r.err
}

type capturedSessions struct {
	saved []*params_session.SaveSessionParams
}

func (s *capturedSessions) Save(_ context.Context, p *params_session.SaveSessionParams) (string, error) {
	s.saved = append(s.saved, p)
	return "session-token", nil
}

func TestAdministratorLoginPersistsStableUUIDBeforeCreatingSession(t *testing.T) {
	users := &adminUsers{id: uuid.NewString()}
	sessions := &capturedSessions{}
	s := NewUserService(nil, sessions, users, params_service.UserServiceOptions{Admin: params_service.AdminCredentials{Login: "admin", Password: "password"}}, nil)
	for range 2 {
		result, err := s.Login(context.Background(), params_service.LoginParams{Login: "admin", Password: "password"})
		if err != nil {
			t.Fatal(err)
		}
		if result.UserID != users.id || result.Role != "admin" {
			t.Fatalf("wrong administrator: %+v", result)
		}
	}
	if users.calls != 2 || users.passwordHash == "password" || sessions.saved[0].UserID != users.id || sessions.saved[1].UserID != users.id || sessions.saved[0].EmployeeID != "" {
		t.Fatal("administrator persistence or session identity is incorrect")
	}
	if _, err := s.Login(context.Background(), params_service.LoginParams{Login: "admin", Password: "wrong"}); !errors.Is(err, domain_errors.ErrInvalidCredentials) {
		t.Fatal(err)
	}
	if users.calls != 2 {
		t.Fatal("invalid password persisted administrator")
	}
	users.err = errors.New("database unavailable")
	if _, err := s.Login(context.Background(), params_service.LoginParams{Login: "admin", Password: "password"}); err == nil {
		t.Fatal("login ignored database failure")
	}
	if len(sessions.saved) != 2 {
		t.Fatal("session created without persisted administrator")
	}
}
