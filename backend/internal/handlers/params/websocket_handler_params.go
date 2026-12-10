package params_handler

type WebSocketCommand struct {
	Type        string `json:"type"`
	RequestID   string `json:"request_id"`
	Title       string `json:"title"`
	Description string `json:"description"`
}

type WebSocketEvent struct {
	Type  string          `json:"type"`
	Data  any             `json:"data,omitempty"`
	Error *WebSocketError `json:"error,omitempty"`
}

type WebSocketError struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
}
