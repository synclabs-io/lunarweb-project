package middleware

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"net/http"
	"net/url"
	"time"

	domain_errors "github.com/synclabs-io/lunarweb-project/internal/domain/errors"
	"github.com/synclabs-io/lunarweb-project/internal/domain/interfaces"
	"github.com/synclabs-io/lunarweb-project/internal/handlers/error_mapper"
	"github.com/synclabs-io/lunarweb-project/internal/handlers/response"
	params_repository "github.com/synclabs-io/lunarweb-project/internal/repositories/cache/params"
)

type sessionKey struct{}
type authenticated struct {
	session params_repository.SessionParams
	token   string
}

func Current(ctx context.Context) params_repository.SessionParams {
	value, _ := ctx.Value(sessionKey{}).(authenticated)
	return value.session
}
func Token(ctx context.Context) string {
	value, _ := ctx.Value(sessionKey{}).(authenticated)
	return value.token
}

func CSRFToken(token string) string {
	hash := sha256.Sum256([]byte("lunarweb-csrf:" + token))
	return hex.EncodeToString(hash[:])
}

func Session(sessions interfaces.SessionReader) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			cookie, err := r.Cookie("session_token")
			if err != nil {
				error_mapper.SendError(w, domain_errors.ErrUnauthenticated)
				return
			}
			ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
			session, err := sessions.Get(ctx, cookie.Value)
			cancel()
			if err != nil {
				error_mapper.SendError(w, err)
				return
			}
			next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), sessionKey{}, authenticated{session: session, token: cookie.Value})))
		})
	}
}

func CSRF(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			expected := CSRFToken(Token(r.Context()))
			if subtle.ConstantTimeCompare([]byte(expected), []byte(r.Header.Get("X-CSRF-Token"))) != 1 {
				response.SendError(w, http.StatusForbidden, "invalid CSRF token")
				return
			}
		}
		next.ServeHTTP(w, r)
	})
}

func OriginProtection(allowed []string) func(http.Handler) http.Handler {
	origins := make(map[string]bool, len(allowed))
	for _, origin := range allowed {
		origins[origin] = true
	}
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Cache-Control", "no-store")
			if r.Method != http.MethodGet && r.Method != http.MethodHead {
				origin := r.Header.Get("Origin")
				if origin != "" {
					parsed, err := url.Parse(origin)
					scheme := "http"
					if r.TLS != nil {
						scheme = "https"
					}
					sameOrigin := err == nil && parsed.Scheme == scheme && parsed.Host == r.Host && parsed.Path == "" && parsed.User == nil
					if !sameOrigin && !origins[origin] {
						response.SendError(w, http.StatusForbidden, "origin not allowed")
						return
					}
				}
			}
			next.ServeHTTP(w, r)
		})
	}
}
