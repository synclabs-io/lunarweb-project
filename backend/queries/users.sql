-- name: CreateUser :one
INSERT INTO users (id, employee_id, login, password_hash)
VALUES ($1, $2, $3, $4)
ON CONFLICT DO NOTHING
RETURNING id, employee_id, login, password_hash, created_at;

-- name: GetUserByLogin :one
SELECT id, employee_id, login, password_hash, created_at
FROM users
WHERE login = $1;
