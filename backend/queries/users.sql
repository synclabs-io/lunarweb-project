-- name: CreateUser :one
INSERT INTO users (id, employee_id, login, password_hash, name, department, position)
VALUES ($1, $2, $3, $4, COALESCE(sqlc.narg(name)::text, ''), COALESCE(sqlc.narg(department)::text, ''), COALESCE(sqlc.narg(position)::text, ''))
ON CONFLICT DO NOTHING
RETURNING id, employee_id, login, password_hash, created_at, role, name, department, position;

-- name: GetUserByLogin :one
SELECT id, employee_id, login, password_hash, created_at, role, name, department, position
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

-- name: UpdateUserProfile :one
UPDATE users
SET name = COALESCE(sqlc.narg(name)::text, name),
    department = COALESCE(sqlc.narg(department)::text, department),
    position = COALESCE(sqlc.narg(position)::text, position)
WHERE id = sqlc.arg(id)::uuid AND employee_id = sqlc.arg(employee_id)::text
    AND login = sqlc.arg(login)::text AND role = 'user'
RETURNING id, employee_id, login, password_hash, created_at, role, name, department, position;
