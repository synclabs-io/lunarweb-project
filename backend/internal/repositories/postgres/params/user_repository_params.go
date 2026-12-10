package params_repository

type CreateUserParams struct {
	ID           string
	EmployeeID   string
	Login        string
	PasswordHash string
	Name         *string
	Department   *string
	Position     *string
}

type UpdateUserProfileParams struct {
	ID         string
	EmployeeID string
	Login      string
	Name       *string
	Department *string
	Position   *string
}
