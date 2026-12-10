package params_repository

type CreateUserParams struct {
	ID           string
	EmployeeID   string
	Login        string
	PasswordHash string
}
