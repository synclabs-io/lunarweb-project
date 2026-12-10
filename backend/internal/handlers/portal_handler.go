package handlers

import (
	"bytes"
	"context"
	"encoding/json"
	"mime"
	"net"
	"net/http"
	"slices"
	"time"

	"github.com/go-chi/chi/v5"
	domain_errors "github.com/synclabs-io/lunarweb-project/internal/domain/errors"
	"github.com/synclabs-io/lunarweb-project/internal/domain/interfaces"
	"github.com/synclabs-io/lunarweb-project/internal/handlers/error_mapper"
	params_handler "github.com/synclabs-io/lunarweb-project/internal/handlers/params"
	"github.com/synclabs-io/lunarweb-project/internal/handlers/response"
	auth "github.com/synclabs-io/lunarweb-project/internal/middleware"
	params_service "github.com/synclabs-io/lunarweb-project/internal/services/params"
)

type PortalHandler struct {
	users          interfaces.UserService
	sessions       interfaces.SessionStore
	assignments    interfaces.AssignmentService
	opts           params_handler.UserHandlerOptions
	allowedOrigins []string
}

func NewPortalHandler(users interfaces.UserService, sessions interfaces.SessionStore, assignments interfaces.AssignmentService, opts params_handler.UserHandlerOptions, origins []string) *PortalHandler {
	return &PortalHandler{users: users, sessions: sessions, assignments: assignments, opts: opts, allowedOrigins: origins}
}

func (h *PortalHandler) RegisterRoutes(router chi.Router) {
	router.Route("/api/v1", func(r chi.Router) {
		r.Use(auth.OriginProtection(h.allowedOrigins))
		r.Post("/auth/login", h.Login)
		r.Group(func(r chi.Router) {
			r.Use(auth.Session(h.sessions), auth.CSRF)
			r.Get("/session", h.Session)
			r.Post("/auth/logout", h.Logout)
			r.Get("/dashboard", h.Dashboard)
			r.Get("/assignments/{id}/document", h.Document)
			r.Get("/assignments/{id}/file", h.File)
			r.Get("/assignments/{id}/signing-payload", h.Challenge)
			r.Post("/assignments/{id}/acknowledgments", h.Sign)
		})
	})
}

func (h *PortalHandler) portalSession(role, userID, token string) params_handler.PortalSession {
	result := params_handler.PortalSession{Role: role, Person: userID, CSRFToken: auth.CSRFToken(token), CanSign: role == "admin" && h.assignments.CanSign(params_service.AdministratorSigner)}
	if role == "user" {
		result.Role = "employee"
	}
	return result
}

func (h *PortalHandler) Login(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, 64<<10)
	defer r.Body.Close()
	var params params_handler.LoginRequest
	if err := json.NewDecoder(r.Body).Decode(&params); err != nil {
		error_mapper.SendRequestError(w, err)
		return
	}
	ip, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		ip = r.RemoteAddr
	}
	ctx, cancel := context.WithTimeout(r.Context(), 10*time.Second)
	defer cancel()
	result, err := h.users.Login(ctx, params_service.LoginParams{Login: params.Login, Password: params.Password, UserAgent: r.UserAgent(), IP: ip})
	if err != nil {
		error_mapper.SendError(w, err)
		return
	}
	response.SetSessionCookie(w, result.Token, h.opts.SessionTTL, h.opts.CookieSecure)
	response.SendJSON(w, http.StatusOK, h.portalSession(result.Role, result.UserID, result.Token))
}

func (h *PortalHandler) Session(w http.ResponseWriter, r *http.Request) {
	session := auth.Current(r.Context())
	response.SendJSON(w, http.StatusOK, h.portalSession(session.Role, session.UserID, auth.Token(r.Context())))
}

func (h *PortalHandler) Logout(w http.ResponseWriter, r *http.Request) {
	if err := h.sessions.Delete(r.Context(), auth.Token(r.Context())); err != nil {
		error_mapper.SendError(w, err)
		return
	}
	response.ClearSessionCookie(w, h.opts.CookieSecure)
	w.WriteHeader(http.StatusNoContent)
}

func actor(r *http.Request) params_service.RequestActor {
	session := auth.Current(r.Context())
	return params_service.RequestActor{UserID: session.UserID, EmployeeID: session.EmployeeID, Role: session.Role}
}

func (h *PortalHandler) Dashboard(w http.ResponseWriter, r *http.Request) {
	who := actor(r)
	users, err := h.assignments.Users(r.Context(), who)
	if err != nil {
		error_mapper.SendError(w, err)
		return
	}
	assignments, err := h.assignments.List(r.Context(), who)
	if err != nil {
		error_mapper.SendError(w, err)
		return
	}
	result := params_handler.Dashboard{Today: time.Now().UTC().Format("2006-01-02"), People: []params_handler.PersonSummary{}, Documents: []params_handler.DocumentSummary{}, Assignments: []params_handler.AssignmentSummary{}}
	people := make(map[string]string)
	for _, user := range users {
		people[user.EmployeeID] = user.ID
		name := user.Name
		if name == "" {
			name = user.Login
		}
		result.People = append(result.People, params_handler.PersonSummary{ID: user.ID, EmployeeNumber: user.EmployeeID, Name: name, Login: user.Login, Department: user.Department, Position: user.Position})
	}
	documents := make(map[string]int)
	for _, a := range assignments {
		person, ok := people[a.EmployeeNumber]
		if !ok {
			continue
		}
		index, exists := documents[a.DocumentID]
		if !exists {
			index = len(result.Documents)
			documents[a.DocumentID] = index
			result.Documents = append(result.Documents, params_handler.DocumentSummary{ID: a.DocumentID, Code: a.DocumentID, Title: a.Title, Revisions: []string{}})
		}
		if !slices.Contains(result.Documents[index].Revisions, a.Revision) {
			result.Documents[index].Revisions = append(result.Documents[index].Revisions, a.Revision)
		}
		item := params_handler.AssignmentSummary{ID: a.ExternalID, Person: person, Document: a.DocumentID, Revision: a.Revision, Due: a.DueDate.Format("2006-01-02")}
		if a.SignedAt != nil {
			item.Signed = a.SignedAt.UTC().Format(time.RFC3339Nano)
		}
		result.Assignments = append(result.Assignments, item)
	}
	response.SendJSON(w, http.StatusOK, result)
}

func (h *PortalHandler) Document(w http.ResponseWriter, r *http.Request) {
	a, err := h.assignments.Get(r.Context(), actor(r), chi.URLParam(r, "id"))
	if err != nil {
		error_mapper.SendError(w, err)
		return
	}
	response.SendJSON(w, http.StatusOK, params_handler.DocumentMaterial{AssignmentID: a.ExternalID, DocumentID: a.DocumentID, Revision: a.Revision, Title: a.Title, Sections: [][2]string{{"", a.Body}}, HasFile: len(a.PDFData) > 0})
}

func (h *PortalHandler) File(w http.ResponseWriter, r *http.Request) {
	a, err := h.assignments.Get(r.Context(), actor(r), chi.URLParam(r, "id"))
	if err != nil {
		error_mapper.SendError(w, err)
		return
	}
	if len(a.PDFData) == 0 {
		error_mapper.SendError(w, domain_errors.ErrAssignmentNotFound)
		return
	}
	w.Header().Set("Content-Type", "application/pdf")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Disposition", mime.FormatMediaType("inline", map[string]string{"filename": a.PDFName}))
	http.ServeContent(w, r, a.PDFName, time.Time{}, bytes.NewReader(a.PDFData))
}

func (h *PortalHandler) Challenge(w http.ResponseWriter, r *http.Request) {
	c, err := h.assignments.Challenge(r.Context(), actor(r), chi.URLParam(r, "id"))
	if err != nil {
		error_mapper.SendError(w, err)
		return
	}
	response.SendJSON(w, http.StatusOK, map[string]string{"challengeId": c.ID, "content": c.Content})
}

func (h *PortalHandler) Sign(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, 2<<20)
	defer r.Body.Close()
	var proof params_service.SignatureProof
	if err := json.NewDecoder(r.Body).Decode(&proof); err != nil {
		error_mapper.SendRequestError(w, err)
		return
	}
	result, err := h.assignments.Sign(r.Context(), actor(r), chi.URLParam(r, "id"), proof)
	if err != nil {
		error_mapper.SendError(w, err)
		return
	}
	response.SendJSON(w, http.StatusOK, result)
}
