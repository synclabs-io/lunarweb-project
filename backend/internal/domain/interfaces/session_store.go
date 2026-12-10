package interfaces

import "context"

type SessionStore interface {
	SessionReader
	Delete(context.Context, string) error
}
