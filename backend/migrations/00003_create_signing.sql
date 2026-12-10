-- +goose Up
CREATE TABLE signing_challenges (
    id UUID PRIMARY KEY,
    external_id UUID NOT NULL REFERENCES assignments(external_id),
    user_id UUID NOT NULL REFERENCES users(id),
    content TEXT NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL
);
CREATE TABLE confirmations (
    external_id UUID PRIMARY KEY REFERENCES assignments(external_id),
    id UUID NOT NULL UNIQUE,
    user_id UUID NOT NULL REFERENCES users(id),
    challenge_id UUID NOT NULL REFERENCES signing_challenges(id),
    thumbprint TEXT NOT NULL,
    signature BYTEA NOT NULL,
    signed_content TEXT NOT NULL,
    signed_at TIMESTAMPTZ NOT NULL,
    delivered_at TIMESTAMPTZ,
    attempts INTEGER NOT NULL DEFAULT 0,
    next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_error TEXT NOT NULL DEFAULT ''
);
CREATE INDEX confirmations_pending_idx ON confirmations(next_attempt_at) WHERE delivered_at IS NULL;
-- +goose Down
DROP TABLE confirmations;
DROP TABLE signing_challenges;
