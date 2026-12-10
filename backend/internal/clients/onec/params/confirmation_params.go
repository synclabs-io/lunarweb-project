package params_client

import "time"

type ConfirmationParams struct {
	ExternalID      string    `json:"externalId"`
	Status          string    `json:"status"`
	ConfirmationID  string    `json:"confirmationId"`
	Thumbprint      string    `json:"thumbprint"`
	SignatureBase64 string    `json:"signatureBase64"`
	SignedContent   string    `json:"signedContent"`
	SignedAt        time.Time `json:"signedAt"`
}
