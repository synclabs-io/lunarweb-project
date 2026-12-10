package params_service

type RequestActor struct {
	UserID     string
	EmployeeID string
	Role       string
}

type CreateRequestParams struct {
	Actor       RequestActor
	Title       string
	Description string
}

type CompleteRequestParams struct {
	Actor RequestActor
	ID    string
}
