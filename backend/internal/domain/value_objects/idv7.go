package value_objects

import (
	"fmt"

	"github.com/google/uuid"
)

type IDv7 struct {
	value uuid.UUID
}

func GenerateIDv7() IDv7 {
	return IDv7{
		value: uuid.Must(uuid.NewV7()),
	}
}

func FromIDv7(id string) (IDv7, error) {
	parsedID, err := uuid.Parse(id)
	if err != nil {
		return IDv7{}, fmt.Errorf("parse id: %w", err)
	}

	return IDv7{
		value: parsedID,
	}, nil
}

func (i IDv7) String() string {
	return i.value.String()
}

func (i IDv7) UUID() uuid.UUID {
	return i.value
}

func (i IDv7) NotNil() bool {
	return i.value != uuid.Nil
}
