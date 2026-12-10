package handlers

import (
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/synclabs-io/lunarweb-project/internal/domain/interfaces"
	"github.com/synclabs-io/lunarweb-project/internal/handlers/error_mapper"
	params_handler "github.com/synclabs-io/lunarweb-project/internal/handlers/params"
	"github.com/synclabs-io/lunarweb-project/internal/handlers/response"
	params_service "github.com/synclabs-io/lunarweb-project/internal/services/params"
)

type UserHandler struct {
	service interfaces.UserService
	opts    params_handler.UserHandlerOptions
}

func NewUserHandler(service interfaces.UserService, opts params_handler.UserHandlerOptions) (*UserHandler, error) {
	if opts.SessionTTL < time.Second {
		return nil, fmt.Errorf("session TTL must be at least one second")
	}
	return &UserHandler{service: service, opts: opts}, nil
}

func (h *UserHandler) RegisterRoutes(router chi.Router) {
	router.Post("/auth/login", h.Login)
}

func (h *UserHandler) Login(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	r.Body = http.MaxBytesReader(w, r.Body, 64<<10)
	defer r.Body.Close()

	var params params_handler.LoginRequest
	if err := json.NewDecoder(r.Body).Decode(&params); err != nil {
		error_mapper.SendRequestError(w, err)
		return
	}
	if strings.TrimSpace(params.Login) == "" || params.Password == "" {
		response.SendError(w, http.StatusBadRequest, "login and password are required")
		return
	}

	// RemoteAddr is provided by the HTTP server. Forwarded headers need trusted proxy configuration.
	ip, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		ip = r.RemoteAddr
	}
	result, err := h.service.Login(r.Context(), params_service.LoginParams{
		Login:     params.Login,
		Password:  params.Password,
		UserAgent: r.UserAgent(),
		IP:        ip,
	})
	if err != nil {
		error_mapper.SendError(w, err)
		return
	}

	http.SetCookie(w, &http.Cookie{
		Name:     "session_token",
		Value:    result.Token,
		Path:     "/",
		HttpOnly: true,
		Secure:   h.opts.CookieSecure,
		SameSite: http.SameSiteLaxMode,
		MaxAge:   int(h.opts.SessionTTL / time.Second),
		Expires:  time.Now().Add(h.opts.SessionTTL),
	})
	response.SendJSON(w, http.StatusOK, params_handler.LoginResponse{UserID: result.UserID, Role: result.Role})
}
