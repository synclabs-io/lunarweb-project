package params_service

import "time"

type SignatureProof struct {
	ChallengeID     string `json:"challengeId"`
	SignatureBase64 string `json:"signatureBase64"`
	Thumbprint      string `json:"thumbprint"`
	SignedContent   string `json:"signedContent"`
}

type SignatureVerifyParams struct {
	EmployeeNumber string
	Thumbprint     string
	Signature      []byte
	Content        string
}

type SigningReceipt struct {
	Status       string    `json:"status"`
	AssignmentID string    `json:"assignmentId"`
	SignedAt     time.Time `json:"signedAt"`
}
