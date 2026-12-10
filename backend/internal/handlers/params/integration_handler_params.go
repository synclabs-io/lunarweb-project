package params_handler

type ProvisionUserRequest struct {
	EmployeeNumber string  `json:"employeeNumber"`
	Login          string  `json:"login"`
	Email          string  `json:"email"`
	Password       string  `json:"password"`
	Name           *string `json:"name"`
	Department     *string `json:"department"`
	Position       *string `json:"position"`
}

type ProvisionUserResponse struct {
	ID         string `json:"id"`
	EmployeeID string `json:"employee_id"`
	Login      string `json:"login"`
}

type EmployeeAccountResponse struct {
	EmployeeNumber string `json:"employeeNumber"`
	Email          string `json:"email"`
}
