package value_objects

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"fmt"
)

type Token struct {
	value string
}

func GenerateRawToken() (Token, error) {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		return Token{}, fmt.Errorf("rand read: %w", err)
	}

	return Token{
		value: hex.EncodeToString(b),
	}, nil
}

func FromRawToken(token string) Token {
	return Token{
		value: token,
	}
}

func (t Token) Hash() string {
	hash := sha256.Sum256([]byte(t.value))
	return hex.EncodeToString(hash[:])
}

func (t Token) SubtleCompare(hash string) bool {
	sum := sha256.Sum256([]byte(t.value))
	a := hex.EncodeToString(sum[:])
	b := []byte(hash)

	return subtle.ConstantTimeCompare([]byte(a), b) == 1
}

func (t Token) String() string {
	return t.value
}
