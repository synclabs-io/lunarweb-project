package services

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	params_kafka "github.com/synclabs-io/lunarweb-project/internal/consumers/kafka/params"
	"github.com/synclabs-io/lunarweb-project/internal/domain/entities"
	domain_errors "github.com/synclabs-io/lunarweb-project/internal/domain/errors"
	"github.com/synclabs-io/lunarweb-project/internal/domain/interfaces"
	"github.com/synclabs-io/lunarweb-project/internal/domain/value_objects"
	params_service "github.com/synclabs-io/lunarweb-project/internal/services/params"
)

const MaxPDFBytes = 10 * 1024 * 1024

type AssignmentService struct {
	assignments interfaces.AssignmentRepository
	verifier    interfaces.SignatureVerifier
	logger      *slog.Logger
}

func NewAssignmentService(repo interfaces.AssignmentRepository, verifier interfaces.SignatureVerifier, logger *slog.Logger) *AssignmentService {
	if logger == nil {
		logger = slog.Default()
	}
	return &AssignmentService{assignments: repo, verifier: verifier, logger: logger.With("service", "assignment")}
}

func (s *AssignmentService) Import(ctx context.Context, record params_kafka.Record) error {
	assignment, err := decodeAssignment(record)
	if err == nil {
		err = s.assignments.Import(ctx, assignment)
	}
	if errors.Is(err, domain_errors.ErrInvalidRequest) || errors.Is(err, domain_errors.ErrAssignmentConflict) {
		s.logger.ErrorContext(ctx, "Assignment quarantined", "topic", record.Topic, "partition", record.Partition, "offset", record.Offset, "error", err)
		return s.assignments.RecordError(ctx, record, err.Error())
	}
	if err != nil {
		s.logger.ErrorContext(ctx, "Assignment import failed", "error", err)
		return err
	}
	s.logger.InfoContext(ctx, "Assignment imported", "external_id", assignment.ExternalID)
	return nil
}

func decodeAssignment(record params_kafka.Record) (entities.Assignment, error) {
	var event params_kafka.AssignmentEvent
	invalid := func(reason string) error { return fmt.Errorf("%w: %s", domain_errors.ErrInvalidRequest, reason) }
	if !utf8.Valid(record.Value) || json.Unmarshal(record.Value, &event) != nil {
		return entities.Assignment{}, invalid("invalid assignment JSON")
	}
	externalID, err := uuid.Parse(event.ExternalID)
	if err != nil || externalID == uuid.Nil {
		return entities.Assignment{}, invalid("invalid externalId")
	}
	revisionID, err := uuid.Parse(event.RevisionID)
	if err != nil || revisionID == uuid.Nil {
		return entities.Assignment{}, invalid("invalid revisionId")
	}
	documentID, err := uuid.Parse(event.DocumentID)
	if err != nil || documentID == uuid.Nil {
		return entities.Assignment{}, invalid("invalid documentId")
	}
	if len(record.Key) > 0 {
		key, err := uuid.Parse(string(record.Key))
		if err != nil || key != externalID {
			return entities.Assignment{}, invalid("Kafka key does not match externalId")
		}
	}
	if event.EmployeeNumber == "" || len(event.EmployeeNumber) > 20 || strings.TrimSpace(event.EmployeeNumber) != event.EmployeeNumber || strings.TrimSpace(event.Revision) == "" || utf8.RuneCountInString(event.Revision) > 256 || strings.TrimSpace(event.Title) == "" || utf8.RuneCountInString(event.Title) > 256 || event.Body == "" || utf8.RuneCountInString(event.Body) > 200000 {
		return entities.Assignment{}, invalid("invalid required assignment fields or lengths")
	}
	for _, text := range []string{event.EmployeeNumber, event.Revision, event.Title, event.Body} {
		if strings.ContainsRune(text, 0) {
			return entities.Assignment{}, invalid("assignment text contains NUL")
		}
	}
	due, err := time.Parse("2006-01-02", event.DueDate)
	if err != nil || due.Year() < 1 {
		return entities.Assignment{}, invalid("invalid dueDate")
	}
	a := entities.Assignment{ExternalID: externalID.String(), EmployeeNumber: event.EmployeeNumber,
		DocumentID: documentID.String(), RevisionID: revisionID.String(), Revision: event.Revision,
		Title: event.Title, Body: event.Body, DueDate: due}
	if event.PDF != nil {
		encoded := strings.ReplaceAll(strings.ReplaceAll(event.PDF.Base64, "\r", ""), "\n", "")
		if event.PDF.Name == "" || utf8.RuneCountInString(event.PDF.Name) > 256 || strings.ContainsRune(event.PDF.Name, 0) || len(encoded) > base64.StdEncoding.EncodedLen(MaxPDFBytes) {
			return entities.Assignment{}, invalid("invalid PDF name or encoded size")
		}
		pdf, err := base64.StdEncoding.Strict().DecodeString(encoded)
		if err != nil || len(pdf) == 0 || len(pdf) > MaxPDFBytes {
			return entities.Assignment{}, invalid("invalid PDF Base64 or decoded size")
		}
		hash := sha256.Sum256(pdf)
		if !strings.EqualFold(event.PDF.SHA256, hex.EncodeToString(hash[:])) {
			return entities.Assignment{}, invalid("PDF SHA-256 mismatch")
		}
		a.PDFName, a.PDFData, a.PDFSHA256 = event.PDF.Name, pdf, hex.EncodeToString(hash[:])
	}
	a.ContentHash = fingerprint(a.DocumentID, a.RevisionID, a.Revision, a.Title, a.Body, a.PDFName, a.PDFSHA256)
	a.PayloadHash = fingerprint(a.ExternalID, a.EmployeeNumber, a.RevisionID, event.DueDate, a.ContentHash)
	return a, nil
}

func fingerprint(fields ...string) string {
	data, _ := json.Marshal(fields)
	hash := sha256.Sum256(data)
	return hex.EncodeToString(hash[:])
}

func (s *AssignmentService) List(ctx context.Context, actor params_service.RequestActor) ([]entities.Assignment, error) {
	if actor.UserID == "" || (actor.Role != "user" && actor.Role != "admin") {
		return nil, domain_errors.ErrForbidden
	}
	return s.assignments.List(ctx, actor.EmployeeID, actor.Role == "admin")
}

func (s *AssignmentService) Users(ctx context.Context, actor params_service.RequestActor) ([]entities.User, error) {
	if actor.UserID == "" || (actor.Role != "user" && actor.Role != "admin") {
		return nil, domain_errors.ErrForbidden
	}
	return s.assignments.ListUsers(ctx, actor.UserID, actor.Role == "admin")
}

func (s *AssignmentService) Get(ctx context.Context, actor params_service.RequestActor, id string) (entities.Assignment, error) {
	if actor.UserID == "" {
		return entities.Assignment{}, domain_errors.ErrForbidden
	}
	a, err := s.assignments.Get(ctx, id)
	if err != nil {
		return entities.Assignment{}, err
	}
	if actor.Role != "admin" && (actor.Role != "user" || actor.EmployeeID == "" || actor.EmployeeID != a.EmployeeNumber) {
		return entities.Assignment{}, domain_errors.ErrForbidden
	}
	return a, nil
}

func (s *AssignmentService) CanSign(signer string) bool { return s.verifier.Available(signer) }

func signingAdministrator(actor params_service.RequestActor) bool {
	id, err := uuid.Parse(actor.UserID)
	return actor.Role == "admin" && err == nil && id != uuid.Nil
}

func signingContentSuffix(a entities.Assignment) string {
	content := fmt.Sprintf("\nНазначение 1С: %s\nДокумент 1С: %s\nРедакция: %s (%s)\n\n%s\n\n%s", a.ExternalID, a.DocumentID, a.Revision, a.RevisionID, a.Title, a.Body)
	if a.PDFSHA256 != "" {
		content += "\nPDF: " + a.PDFName + "\nSHA-256: " + strings.ToUpper(a.PDFSHA256)
	}
	return content
}

func (s *AssignmentService) Challenge(ctx context.Context, actor params_service.RequestActor, id string) (entities.SigningChallenge, error) {
	if !signingAdministrator(actor) {
		return entities.SigningChallenge{}, domain_errors.ErrForbidden
	}
	a, err := s.Get(ctx, actor, id)
	if err != nil {
		return entities.SigningChallenge{}, err
	}
	if a.SignedAt != nil {
		return entities.SigningChallenge{}, domain_errors.ErrAssignmentConflict
	}
	if !s.verifier.Available(params_service.AdministratorSigner) {
		return entities.SigningChallenge{}, domain_errors.ErrSignatureUnavailable
	}
	challengeID := value_objects.GenerateIDv7().String()
	content := "Подписание документа\nАдминистратор: " + actor.UserID + "\nСотрудник: " + a.EmployeeNumber + "\nЗапрос подписания: " + challengeID
	content += signingContentSuffix(a)
	if utf8.RuneCountInString(content) > 210000 {
		return entities.SigningChallenge{}, domain_errors.ErrInvalidRequest
	}
	challenge := entities.SigningChallenge{ID: challengeID, ExternalID: a.ExternalID,
		UserID: actor.UserID, Content: content, ExpiresAt: time.Now().UTC().Add(10 * time.Minute)}
	if err := s.assignments.CreateChallenge(ctx, challenge); err != nil {
		return entities.SigningChallenge{}, err
	}
	s.logger.InfoContext(ctx, "Signing challenge created", "external_id", a.ExternalID, "user_id", actor.UserID)
	return challenge, nil
}

func (s *AssignmentService) Sign(ctx context.Context, actor params_service.RequestActor, id string, proof params_service.SignatureProof) (params_service.SigningReceipt, error) {
	if !signingAdministrator(actor) {
		return params_service.SigningReceipt{}, domain_errors.ErrForbidden
	}
	a, err := s.Get(ctx, actor, id)
	if err != nil {
		return params_service.SigningReceipt{}, err
	}
	thumb := strings.ToLower(proof.Thumbprint)
	thumbBytes, err := hex.DecodeString(thumb)
	if err != nil || len(thumbBytes) != 20 || len(proof.SignatureBase64) > 350000 {
		return params_service.SigningReceipt{}, domain_errors.ErrInvalidSignature
	}
	signature, err := base64.StdEncoding.Strict().DecodeString(proof.SignatureBase64)
	if err != nil || len(signature) == 0 {
		return params_service.SigningReceipt{}, domain_errors.ErrInvalidSignature
	}
	c := entities.Confirmation{ExternalID: a.ExternalID, UserID: actor.UserID, ChallengeID: proof.ChallengeID,
		Thumbprint: thumb, Signature: signature, SignedContent: proof.SignedContent}
	existing, err := s.assignments.GetConfirmation(ctx, a.ExternalID)
	if err == nil {
		if !existing.Matches(c) {
			return params_service.SigningReceipt{}, domain_errors.ErrAssignmentConflict
		}
		return receipt(existing), nil
	}
	if !errors.Is(err, domain_errors.ErrAssignmentNotFound) {
		return params_service.SigningReceipt{}, err
	}
	challenge, err := s.assignments.GetChallenge(ctx, proof.ChallengeID)
	if err != nil {
		return params_service.SigningReceipt{}, err
	}
	if challenge.ExternalID != a.ExternalID || challenge.UserID != actor.UserID || !challenge.ExpiresAt.After(time.Now()) || challenge.Content != proof.SignedContent || !strings.HasSuffix(challenge.Content, signingContentSuffix(a)) {
		return params_service.SigningReceipt{}, domain_errors.ErrChallengeExpired
	}
	if err := s.verifier.Verify(ctx, params_service.SignatureVerifyParams{SignerID: params_service.AdministratorSigner, Thumbprint: thumb, Signature: signature, Content: challenge.Content}); err != nil {
		s.logger.WarnContext(ctx, "Signature rejected", "external_id", a.ExternalID, "error", err)
		return params_service.SigningReceipt{}, err
	}
	c.ID, c.SignedAt = value_objects.GenerateIDv7().String(), time.Now().UTC().Truncate(time.Microsecond)
	saved, err := s.assignments.SaveConfirmation(ctx, c)
	if err != nil {
		return params_service.SigningReceipt{}, err
	}
	s.logger.InfoContext(ctx, "Assignment signed", "external_id", a.ExternalID, "confirmation_id", saved.ID)
	return receipt(saved), nil
}

func receipt(c entities.Confirmation) params_service.SigningReceipt {
	return params_service.SigningReceipt{Status: "signed", AssignmentID: c.ExternalID, SignedAt: c.SignedAt}
}
