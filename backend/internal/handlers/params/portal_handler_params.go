package params_handler

type PortalSession struct {
	Role      string `json:"role"`
	Person    string `json:"person,omitempty"`
	CSRFToken string `json:"csrfToken"`
	CanSign   bool   `json:"canSign"`
}

type PersonSummary struct {
	ID             string `json:"id"`
	EmployeeNumber string `json:"employeeNumber"`
	Name           string `json:"name"`
	Login          string `json:"login"`
	Department     string `json:"department"`
	Position       string `json:"position"`
	Certificate    bool   `json:"certificate"`
}

type DocumentSummary struct {
	ID        string   `json:"id"`
	Code      string   `json:"code"`
	Area      string   `json:"area"`
	Title     string   `json:"title"`
	Revisions []string `json:"revisions"`
}

type AssignmentSummary struct {
	ID       string `json:"id"`
	Person   string `json:"person"`
	Document string `json:"document"`
	Revision string `json:"revision"`
	Due      string `json:"due"`
	Signed   string `json:"signed,omitempty"`
}

type Dashboard struct {
	Today       string              `json:"today"`
	People      []PersonSummary     `json:"people"`
	Documents   []DocumentSummary   `json:"documents"`
	Assignments []AssignmentSummary `json:"assignments"`
}

type DocumentMaterial struct {
	AssignmentID string      `json:"assignmentId"`
	DocumentID   string      `json:"documentId"`
	Revision     string      `json:"revision"`
	Title        string      `json:"title"`
	Sections     [][2]string `json:"sections"`
	HasFile      bool        `json:"hasFile"`
}
