package value_objects_test

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"github.com/synclabs-io/lunarweb-project/internal/domain/value_objects"
)

func TestIDv7_GenerateIDv7(t *testing.T) {
	t.Run("generate idv7", func(t *testing.T) {
		id := value_objects.GenerateIDv7()

		require.True(t, id.NotNil())
	})
	t.Run("from idv7", func(t *testing.T) {
		id := value_objects.GenerateIDv7()

		parsedID, err := value_objects.FromIDv7(id.String())

		require.NoError(t, err)
		assert.Equal(t, id.UUID(), parsedID.UUID())
		assert.True(t, parsedID.NotNil())
	})
	t.Run("from idv7 not parsed id", func(t *testing.T) {
		parsedID, err := value_objects.FromIDv7("test_id_123")

		require.Error(t, err)
		assert.False(t, parsedID.NotNil())
	})
}
