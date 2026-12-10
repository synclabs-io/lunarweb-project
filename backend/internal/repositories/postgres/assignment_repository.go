package postgres_repository

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	params_kafka "github.com/synclabs-io/lunarweb-project/internal/consumers/kafka/params"
	"github.com/synclabs-io/lunarweb-project/internal/database/sqlc"
	"github.com/synclabs-io/lunarweb-project/internal/domain/entities"
	domain_errors "github.com/synclabs-io/lunarweb-project/internal/domain/errors"
)

type AssignmentRepository struct {
	pool    *pgxpool.Pool
	queries *sqlc.Queries
}

func NewAssignmentRepository(pool *pgxpool.Pool) *AssignmentRepository {
	return &AssignmentRepository{pool: pool, queries: sqlc.New(pool)}
}

func (r *AssignmentRepository) Import(ctx context.Context, a entities.Assignment) error {
	externalID, err := uuid.Parse(a.ExternalID)
	if err != nil {
		return domain_errors.ErrInvalidRequest
	}
	revisionID, err := uuid.Parse(a.RevisionID)
	if err != nil {
		return domain_errors.ErrInvalidRequest
	}
	documentID, err := uuid.Parse(a.DocumentID)
	if err != nil {
		return domain_errors.ErrInvalidRequest
	}
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	q := r.queries.WithTx(tx)
	_, err = q.InsertRevision(ctx, sqlc.InsertRevisionParams{
		RevisionID: revisionID, DocumentID: documentID, Revision: a.Revision,
		Title: a.Title, Body: a.Body, PdfName: a.PDFName, PdfData: a.PDFData,
		PdfSha256: a.PDFSHA256, ContentHash: a.ContentHash,
	})
	if err != nil {
		return err
	}
	hash, err := q.GetRevisionHash(ctx, revisionID)
	if err != nil {
		return err
	}
	if hash != a.ContentHash {
		return domain_errors.ErrAssignmentConflict
	}
	_, err = q.InsertAssignment(ctx, sqlc.InsertAssignmentParams{
		ExternalID: externalID, EmployeeNumber: a.EmployeeNumber, RevisionID: revisionID,
		DueDate: pgtype.Date{Time: a.DueDate, Valid: true}, PayloadHash: a.PayloadHash,
	})
	if err != nil {
		return err
	}
	hash, err = q.GetAssignmentHash(ctx, externalID)
	if err != nil {
		return err
	}
	if hash != a.PayloadHash {
		return domain_errors.ErrAssignmentConflict
	}
	return tx.Commit(ctx)
}

func (r *AssignmentRepository) RecordError(ctx context.Context, record params_kafka.Record, reason string) error {
	payload := record.Value
	if payload == nil {
		payload = []byte{}
	}
	return r.queries.RecordIngestionError(ctx, sqlc.RecordIngestionErrorParams{
		Topic: record.Topic, PartitionID: record.Partition, OffsetID: record.Offset,
		Payload: payload, Reason: reason,
	})
}

func (r *AssignmentRepository) Get(ctx context.Context, id string) (entities.Assignment, error) {
	parsed, err := uuid.Parse(id)
	if err != nil {
		return entities.Assignment{}, domain_errors.ErrAssignmentNotFound
	}
	row, err := r.queries.GetAssignment(ctx, parsed)
	if errors.Is(err, pgx.ErrNoRows) {
		return entities.Assignment{}, domain_errors.ErrAssignmentNotFound
	}
	if err != nil {
		return entities.Assignment{}, err
	}
	a := entities.Assignment{
		ExternalID: row.ExternalID.String(), EmployeeNumber: row.EmployeeNumber,
		DocumentID: row.DocumentID.String(), RevisionID: row.RevisionID.String(),
		Revision: row.Revision, Title: row.Title, Body: row.Body, DueDate: row.DueDate.Time,
		PDFName: row.PdfName, PDFData: row.PdfData, PDFSHA256: row.PdfSha256, ContentHash: row.ContentHash,
	}
	if row.SignedAt.Valid {
		a.SignedAt = &row.SignedAt.Time
	}
	return a, nil
}

func (r *AssignmentRepository) List(ctx context.Context, employee string, all bool) ([]entities.Assignment, error) {
	rows, err := r.queries.ListAssignments(ctx, sqlc.ListAssignmentsParams{EmployeeNumber: employee, AllEmployees: all})
	if err != nil {
		return nil, err
	}
	result := make([]entities.Assignment, 0, len(rows))
	for _, row := range rows {
		a := entities.Assignment{
			ExternalID: row.ExternalID.String(), EmployeeNumber: row.EmployeeNumber,
			DocumentID: row.DocumentID.String(), RevisionID: row.RevisionID.String(),
			Revision: row.Revision, Title: row.Title, DueDate: row.DueDate.Time,
		}
		if row.SignedAt.Valid {
			a.SignedAt = &row.SignedAt.Time
		}
		result = append(result, a)
	}
	return result, nil
}

func (r *AssignmentRepository) ListUsers(ctx context.Context, userID string, all bool) ([]entities.User, error) {
	id, err := uuid.Parse(userID)
	if err != nil && !all {
		return nil, domain_errors.ErrForbidden
	}
	rows, err := r.queries.ListUsers(ctx, sqlc.ListUsersParams{UserID: id, AllEmployees: all})
	if err != nil {
		return nil, err
	}
	result := make([]entities.User, 0, len(rows))
	for _, row := range rows {
		result = append(result, entities.User{ID: row.ID.String(), EmployeeID: row.EmployeeID.String, Login: row.Login, Name: row.Name, Department: row.Department, Position: row.Position})
	}
	return result, nil
}

func (r *AssignmentRepository) CreateChallenge(ctx context.Context, c entities.SigningChallenge) error {
	id, err := uuid.Parse(c.ID)
	if err != nil {
		return domain_errors.ErrInvalidRequest
	}
	externalID, err := uuid.Parse(c.ExternalID)
	if err != nil {
		return domain_errors.ErrInvalidRequest
	}
	userID, err := uuid.Parse(c.UserID)
	if err != nil {
		return domain_errors.ErrInvalidRequest
	}
	return r.queries.CreateSigningChallenge(ctx, sqlc.CreateSigningChallengeParams{
		ID: id, ExternalID: externalID, UserID: userID, Content: c.Content,
		ExpiresAt: pgtype.Timestamptz{Time: c.ExpiresAt, Valid: true},
	})
}

func (r *AssignmentRepository) GetChallenge(ctx context.Context, id string) (entities.SigningChallenge, error) {
	parsed, err := uuid.Parse(id)
	if err != nil {
		return entities.SigningChallenge{}, domain_errors.ErrChallengeExpired
	}
	row, err := r.queries.GetSigningChallenge(ctx, parsed)
	if errors.Is(err, pgx.ErrNoRows) {
		return entities.SigningChallenge{}, domain_errors.ErrChallengeExpired
	}
	if err != nil {
		return entities.SigningChallenge{}, err
	}
	return entities.SigningChallenge{ID: row.ID.String(), ExternalID: row.ExternalID.String(), UserID: row.UserID.String(), Content: row.Content, ExpiresAt: row.ExpiresAt.Time}, nil
}

func (r *AssignmentRepository) GetConfirmation(ctx context.Context, id string) (entities.Confirmation, error) {
	parsed, err := uuid.Parse(id)
	if err != nil {
		return entities.Confirmation{}, domain_errors.ErrAssignmentNotFound
	}
	row, err := r.queries.GetConfirmation(ctx, parsed)
	if errors.Is(err, pgx.ErrNoRows) {
		return entities.Confirmation{}, domain_errors.ErrAssignmentNotFound
	}
	return confirmation(row), err
}

func (r *AssignmentRepository) SaveConfirmation(ctx context.Context, c entities.Confirmation) (entities.Confirmation, error) {
	externalID, err := uuid.Parse(c.ExternalID)
	if err != nil {
		return entities.Confirmation{}, domain_errors.ErrInvalidRequest
	}
	id, err := uuid.Parse(c.ID)
	if err != nil {
		return entities.Confirmation{}, domain_errors.ErrInvalidRequest
	}
	userID, err := uuid.Parse(c.UserID)
	if err != nil {
		return entities.Confirmation{}, domain_errors.ErrInvalidRequest
	}
	challengeID, err := uuid.Parse(c.ChallengeID)
	if err != nil {
		return entities.Confirmation{}, domain_errors.ErrInvalidRequest
	}
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return entities.Confirmation{}, err
	}
	defer tx.Rollback(ctx)
	q := r.queries.WithTx(tx)
	if _, err := q.LockAssignment(ctx, externalID); err != nil {
		return entities.Confirmation{}, err
	}
	existing, err := q.GetConfirmation(ctx, externalID)
	if err == nil {
		saved := confirmation(existing)
		if !saved.Matches(c) {
			return entities.Confirmation{}, domain_errors.ErrAssignmentConflict
		}
		return saved, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return entities.Confirmation{}, err
	}
	challenge, err := q.GetSigningChallenge(ctx, challengeID)
	if err != nil {
		return entities.Confirmation{}, err
	}
	if challenge.UserID != userID || challenge.ExternalID != externalID || challenge.Content != c.SignedContent || !challenge.ExpiresAt.Time.After(time.Now()) {
		return entities.Confirmation{}, domain_errors.ErrChallengeExpired
	}
	row, err := q.CreateConfirmation(ctx, sqlc.CreateConfirmationParams{
		ExternalID: externalID, ID: id, UserID: userID, ChallengeID: challengeID,
		Thumbprint: c.Thumbprint, Signature: c.Signature, SignedContent: c.SignedContent,
		SignedAt: pgtype.Timestamptz{Time: c.SignedAt, Valid: true},
	})
	if err != nil {
		return entities.Confirmation{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return entities.Confirmation{}, err
	}
	return confirmation(row), nil
}

func (r *AssignmentRepository) PendingConfirmations(ctx context.Context) ([]entities.Confirmation, error) {
	rows, err := r.queries.ListPendingConfirmations(ctx)
	if err != nil {
		return nil, err
	}
	result := make([]entities.Confirmation, 0, len(rows))
	for _, row := range rows {
		result = append(result, confirmation(row))
	}
	return result, nil
}

func (r *AssignmentRepository) MarkDelivered(ctx context.Context, id string) error {
	parsed, err := uuid.Parse(id)
	if err != nil {
		return err
	}
	return r.queries.MarkConfirmationDelivered(ctx, parsed)
}

func (r *AssignmentRepository) MarkFailed(ctx context.Context, id string, message string) error {
	parsed, err := uuid.Parse(id)
	if err != nil {
		return err
	}
	return r.queries.MarkConfirmationFailed(ctx, sqlc.MarkConfirmationFailedParams{ExternalID: parsed, LastError: message})
}

func confirmation(row sqlc.Confirmation) entities.Confirmation {
	return entities.Confirmation{
		ExternalID: row.ExternalID.String(), ID: row.ID.String(), UserID: row.UserID.String(),
		ChallengeID: row.ChallengeID.String(), Thumbprint: row.Thumbprint, Signature: row.Signature,
		SignedContent: row.SignedContent, SignedAt: row.SignedAt.Time,
	}
}
