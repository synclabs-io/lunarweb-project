-- +goose Up
CREATE TABLE document_revisions (
    revision_id UUID PRIMARY KEY,
    document_id UUID NOT NULL,
    revision TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    pdf_name TEXT NOT NULL DEFAULT '',
    pdf_data BYTEA,
    pdf_sha256 TEXT NOT NULL DEFAULT '',
    content_hash TEXT NOT NULL
);
CREATE TABLE assignments (
    external_id UUID PRIMARY KEY,
    employee_number TEXT NOT NULL,
    revision_id UUID NOT NULL REFERENCES document_revisions(revision_id),
    due_date DATE NOT NULL,
    payload_hash TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX assignments_employee_number_idx ON assignments(employee_number);
CREATE TABLE ingestion_errors (
    topic TEXT NOT NULL,
    partition_id INTEGER NOT NULL,
    offset_id BIGINT NOT NULL,
    payload BYTEA NOT NULL,
    reason TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (topic, partition_id, offset_id)
);
-- +goose Down
DROP TABLE ingestion_errors;
DROP TABLE assignments;
DROP TABLE document_revisions;
