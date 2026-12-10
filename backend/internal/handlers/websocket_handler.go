package handlers

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"sync"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/gorilla/websocket"
	"github.com/synclabs-io/lunarweb-project/internal/domain/entities"
	domain_errors "github.com/synclabs-io/lunarweb-project/internal/domain/errors"
	"github.com/synclabs-io/lunarweb-project/internal/domain/interfaces"
	"github.com/synclabs-io/lunarweb-project/internal/handlers/error_mapper"
	params_handler "github.com/synclabs-io/lunarweb-project/internal/handlers/params"
	"github.com/synclabs-io/lunarweb-project/internal/handlers/response"
	params_service "github.com/synclabs-io/lunarweb-project/internal/services/params"
)

const webSocketOperationTimeout = 5 * time.Second

type WebSocketHandler struct {
	requests interfaces.RequestService
	sessions interfaces.SessionReader
	logger   *slog.Logger
	upgrader websocket.Upgrader
	// Serialize snapshots, state changes and notifications to preserve event order.
	mu      sync.Mutex
	clients map[*webSocketClient]struct{}
	closed  bool
}

func NewWebSocketHandler(requests interfaces.RequestService, sessions interfaces.SessionReader, logger *slog.Logger) *WebSocketHandler {
	if logger == nil {
		logger = slog.Default()
	}
	return &WebSocketHandler{
		requests: requests,
		sessions: sessions,
		logger:   logger.With("handler", "websocket"),
		upgrader: websocket.Upgrader{HandshakeTimeout: webSocketOperationTimeout},
		clients:  make(map[*webSocketClient]struct{}),
	}
}

func (h *WebSocketHandler) RegisterRoutes(router chi.Router) {
	router.Get("/ws", h.Connect)
}

func (h *WebSocketHandler) Close() {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.closed = true
	for client := range h.clients {
		client.close()
	}
}

func (h *WebSocketHandler) Connect(w http.ResponseWriter, r *http.Request) {
	cookie, err := r.Cookie("session_token")
	if err != nil {
		error_mapper.SendError(w, domain_errors.ErrUnauthenticated)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), webSocketOperationTimeout)
	defer cancel()
	session, err := h.sessions.Get(ctx, cookie.Value)
	if err != nil {
		h.logger.DebugContext(ctx, "WebSocket authentication failed", "error", err)
		error_mapper.SendError(w, err)
		return
	}
	actor := params_service.RequestActor{
		UserID:     session.UserID,
		EmployeeID: session.EmployeeID,
		Role:       session.Role,
	}

	// Register the connection and queue its snapshot before publishing later events.
	h.mu.Lock()
	if h.closed {
		h.mu.Unlock()
		response.SendError(w, http.StatusServiceUnavailable, "server is shutting down")
		return
	}
	requests, err := h.requests.List(ctx, actor)
	if err != nil {
		h.mu.Unlock()
		error_mapper.SendError(w, err)
		return
	}
	if !time.Now().Before(session.ExpiresAt) {
		h.mu.Unlock()
		error_mapper.SendError(w, domain_errors.ErrUnauthenticated)
		return
	}
	conn, err := h.upgrader.Upgrade(w, r, nil)
	if err != nil {
		h.mu.Unlock()
		return
	}
	client := &webSocketClient{
		conn:    conn,
		session: session,
		send:    make(chan params_handler.WebSocketEvent, 64),
		done:    make(chan struct{}),
	}
	h.clients[client] = struct{}{}
	client.offer(params_handler.WebSocketEvent{Type: "requests.list", Data: requests})
	h.mu.Unlock()
	cancel()

	defer func() {
		client.close()
		h.mu.Lock()
		delete(h.clients, client)
		h.mu.Unlock()
	}()
	conn.SetReadLimit(64 << 10)
	if err := conn.SetReadDeadline(time.Now().Add(webSocketPongTimeout)); err != nil {
		return
	}
	conn.SetPongHandler(func(string) error {
		return conn.SetReadDeadline(time.Now().Add(webSocketPongTimeout))
	})
	go client.writeLoop()
	h.logger.InfoContext(r.Context(), "WebSocket connected", "user_id", session.UserID, "role", session.Role)

	for {
		messageType, data, err := conn.ReadMessage()
		if err != nil {
			return
		}
		var command params_handler.WebSocketCommand
		if messageType != websocket.TextMessage || json.Unmarshal(data, &command) != nil {
			h.sendError(client, domain_errors.ErrInvalidRequest)
			continue
		}
		if !h.handleCommand(r.Context(), client, cookie.Value, command) {
			return
		}
	}
}

func (h *WebSocketHandler) handleCommand(parent context.Context, client *webSocketClient, token string, command params_handler.WebSocketCommand) bool {
	ctx, cancel := context.WithTimeout(parent, webSocketOperationTimeout)
	defer cancel()
	session, err := h.sessions.Get(ctx, token)
	if err != nil {
		if errors.Is(err, domain_errors.ErrUnauthenticated) {
			_ = client.conn.WriteControl(websocket.CloseMessage,
				websocket.FormatCloseMessage(websocket.ClosePolicyViolation, "session expired"),
				time.Now().Add(webSocketWriteTimeout))
			return false
		}
		h.sendError(client, err)
		return true
	}
	actor := params_service.RequestActor{
		UserID:     session.UserID,
		EmployeeID: session.EmployeeID,
		Role:       session.Role,
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.closed || !time.Now().Before(session.ExpiresAt) {
		return false
	}

	switch command.Type {
	case "request.create":
		request, err := h.requests.Create(ctx, params_service.CreateRequestParams{
			Actor:       actor,
			Title:       command.Title,
			Description: command.Description,
		})
		if err != nil {
			h.sendError(client, err)
			return true
		}
		h.broadcast("request.created", request)
	case "request.complete":
		request, err := h.requests.Complete(ctx, params_service.CompleteRequestParams{Actor: actor, ID: command.RequestID})
		if err != nil {
			h.sendError(client, err)
			return true
		}
		h.broadcast("request.updated", request)
	case "requests.list":
		requests, err := h.requests.List(ctx, actor)
		if err != nil {
			h.sendError(client, err)
			return true
		}
		client.offer(params_handler.WebSocketEvent{Type: "requests.list", Data: requests})
	default:
		h.sendError(client, domain_errors.ErrInvalidRequest)
	}
	return true
}

// broadcast is called while mu is held, after the request has been persisted.
func (h *WebSocketHandler) broadcast(eventType string, request entities.Request) {
	for client := range h.clients {
		if client.session.Role == "admin" || client.session.UserID == request.UserID {
			client.offer(params_handler.WebSocketEvent{Type: eventType, Data: request})
		}
	}
}

func (h *WebSocketHandler) sendError(client *webSocketClient, err error) {
	status, message := error_mapper.Map(err)
	if status == 0 {
		return
	}
	client.offer(params_handler.WebSocketEvent{
		Type:  "error",
		Error: &params_handler.WebSocketError{Code: status, Message: message},
	})
}
