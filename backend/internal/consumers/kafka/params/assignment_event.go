package params_kafka

type AssignmentEvent struct {
	ExternalID     string      `json:"externalId"`
	EmployeeNumber string      `json:"employeeNumber"`
	DocumentID     string      `json:"documentId"`
	RevisionID     string      `json:"revisionId"`
	Revision       string      `json:"revision"`
	Title          string      `json:"title"`
	Body           string      `json:"body"`
	DueDate        string      `json:"dueDate"`
	PDF            *PDFPayload `json:"pdf,omitempty"`
}

type PDFPayload struct {
	Name   string `json:"name"`
	Base64 string `json:"base64"`
	SHA256 string `json:"sha256"`
}

type Record struct {
	Topic     string
	Partition int32
	Offset    int64
	Key       []byte
	Value     []byte
}

type Options struct {
	Brokers  []string
	Topic    string
	Group    string
	MaxBytes int32
}
