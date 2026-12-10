package params_service

type LoginParams struct {
	Login     string
	Password  string
	UserAgent string
	IP        string
}

type LoginResult struct {
	UserID string
	Token  string
	Role   string
}

type AdminCredentials struct {
	Login    string
	Password string
}

type UserServiceOptions struct {
	Admin         AdminCredentials
	CheckEmployee bool
}

type ProvisionUserParams struct {
	EmployeeID string
	Login      string
	Password   string
	Name       *string
	Department *string
	Position   *string
}

type ProvisionUserResult struct {
	UserID     string
	EmployeeID string
	Login      string
	Created    bool
}

type EmployeeAccount struct {
	EmployeeNumber string
	Email          string
}
