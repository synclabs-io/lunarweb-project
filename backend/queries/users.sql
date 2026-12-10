-- name: CreateUser :one
INSERT INTO users (id, employee_id, login, password_hash)
VALUES ($1, $2, $3, $4)
ON CONFLICT DO NOTHING
RETURNING id, employee_id, login, password_hash, created_at, role;

-- name: GetUserByLogin :one
SELECT id, employee_id, login, password_hash, created_at, role
FROM users
WHERE login = $1 AND role = 'user';

-- name: GetUserByEmployeeID :one
SELECT id, employee_id, login FROM users
WHERE employee_id = $1 AND role = 'user';

-- name: EnsureAdmin :one
INSERT INTO users (id, employee_id, login, password_hash, role)
VALUES ($1, NULL, $2, $3, 'admin')
ON CONFLICT (role) WHERE role = 'admin'
DO UPDATE SET login = EXCLUDED.login, password_hash = EXCLUDED.password_hash
RETURNING id;
