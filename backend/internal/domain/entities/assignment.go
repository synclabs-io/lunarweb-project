package entities

import (
	"bytes"
	"time"
)

type Assignment struct {
	ExternalID     string
	EmployeeNumber string
	DocumentID     string
	RevisionID     string
	Revision       string
	Title          string
	Body           string
	DueDate        time.Time
	PDFName        string
	PDFData        []byte
	PDFSHA256      string
	ContentHash    string
	PayloadHash    string
	SignedAt       *time.Time
}

type SigningChallenge struct {
	ID         string
	ExternalID string
	UserID     string
	Content    string
	ExpiresAt  time.Time
}

type Confirmation struct {
	ExternalID    string
	ID            string
	UserID        string
	ChallengeID   string
	Thumbprint    string
	Signature     []byte
	SignedContent string
	SignedAt      time.Time
}

func (c Confirmation) Matches(other Confirmation) bool {
	return c.ExternalID == other.ExternalID && c.UserID == other.UserID &&
		c.ChallengeID == other.ChallengeID && c.Thumbprint == other.Thumbprint &&
		c.SignedContent == other.SignedContent && bytes.Equal(c.Signature, other.Signature)
}
