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
