package params_client

type VerifyUserParams struct {
	Login    string `json:"login"`
	Password string `json:"password"`
}

type VerifyUserResult struct {
	EmployeeID string `json:"employee_id"`
	Exists     bool   `json:"exists"`
	Active     bool   `json:"active"`
}
