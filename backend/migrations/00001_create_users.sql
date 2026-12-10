-- +goose Up
CREATE TABLE users (
    id UUID PRIMARY KEY,
    employee_id TEXT NOT NULL UNIQUE CHECK (length(employee_id) BETWEEN 1 AND 20),
    login TEXT NOT NULL UNIQUE CHECK (length(login) BETWEEN 1 AND 256),
    password_hash TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- +goose Down
DROP TABLE users;
