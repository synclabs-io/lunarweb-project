package response

import (
	"encoding/json"
	"net/http"

	params_handler "github.com/synclabs-io/lunarweb-project/internal/handlers/params"
)

func SendJSON(w http.ResponseWriter, status int, body any) {
	data, err := json.Marshal(body)
	if err != nil {
		status = http.StatusInternalServerError
		data = []byte(`{"error":"failed to encode response"}`)
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_, _ = w.Write(data)
}

func SendError(w http.ResponseWriter, status int, message string) {
	SendJSON(w, status, params_handler.ErrorResponse{Error: message})
}
