package params_client

type VerifyUserParams struct {
	EmployeeID string `json:"employee_id"`
}

type VerifyUserResult struct {
	EmployeeID string `json:"employee_id"`
	Exists     bool   `json:"exists"`
	Active     bool   `json:"active"`
}
