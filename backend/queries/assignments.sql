-- name: InsertRevision :execrows
INSERT INTO document_revisions (revision_id, document_id, revision, title, body, pdf_name, pdf_data, pdf_sha256, content_hash)
VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING;

-- name: GetRevisionHash :one
SELECT content_hash FROM document_revisions WHERE revision_id=$1;

-- name: InsertAssignment :execrows
INSERT INTO assignments (external_id, employee_number, revision_id, due_date, payload_hash)
VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING;

-- name: GetAssignmentHash :one
SELECT payload_hash FROM assignments WHERE external_id=$1;

-- name: RecordIngestionError :exec
INSERT INTO ingestion_errors (topic, partition_id, offset_id, payload, reason)
VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING;

-- name: GetAssignment :one
SELECT a.external_id, a.employee_number, a.due_date, r.*, c.signed_at
FROM assignments a JOIN document_revisions r ON r.revision_id=a.revision_id
LEFT JOIN confirmations c ON c.external_id=a.external_id WHERE a.external_id=$1;

-- name: ListAssignments :many
SELECT a.external_id, a.employee_number, a.due_date, r.document_id, r.revision_id, r.revision, r.title, c.signed_at
FROM assignments a JOIN document_revisions r ON r.revision_id=a.revision_id
LEFT JOIN confirmations c ON c.external_id=a.external_id
WHERE sqlc.arg(all_employees)::boolean OR a.employee_number=sqlc.arg(employee_number)::text
ORDER BY a.created_at, a.external_id;

-- name: ListUsers :many
SELECT id, employee_id, login, name, department, position FROM users
WHERE role = 'user' AND (sqlc.arg(all_employees)::boolean OR id=sqlc.arg(user_id)::uuid) ORDER BY login;

-- name: LockAssignment :one
SELECT external_id FROM assignments WHERE external_id=$1 FOR UPDATE;
