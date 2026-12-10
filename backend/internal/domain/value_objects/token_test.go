package value_objects_test

import (
	"encoding/hex"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"github.com/synclabs-io/lunarweb-project/internal/domain/value_objects"
)

func TestToken_GenerateRawToken(t *testing.T) {
	t.Run("generate raw token", func(t *testing.T) {
		token, err := value_objects.GenerateRawToken()

		require.NoError(t, err)
		assert.Len(t, token.String(), 64)

		decoded, err := hex.DecodeString(token.String())

		require.NoError(t, err)
		assert.Len(t, decoded, 32)
	})
	t.Run("from raw token", func(t *testing.T) {
		token := value_objects.FromRawToken("test_token_123")

		assert.Equal(t, "test_token_123", token.String())
	})
	t.Run("hash token", func(t *testing.T) {
		token := value_objects.FromRawToken("abc")

		assert.Equal(t, "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", token.Hash())
	})
	t.Run("compare matching hash", func(t *testing.T) {
		token := value_objects.FromRawToken("test_token_123")

		assert.True(t, token.SubtleCompare(token.Hash()))
	})
	t.Run("compare different hash", func(t *testing.T) {
		token := value_objects.FromRawToken("test_token_123")
		otherToken := value_objects.FromRawToken("other_token_123")

		assert.False(t, token.SubtleCompare(otherToken.Hash()))
	})
	t.Run("compare invalid hash", func(t *testing.T) {
		token := value_objects.FromRawToken("test_token_123")

		assert.False(t, token.SubtleCompare("invalid_hash"))
		assert.False(t, token.SubtleCompare(""))
	})
}
