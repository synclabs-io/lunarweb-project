-- +goose Up
ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin'));
ALTER TABLE users ALTER COLUMN employee_id DROP NOT NULL;
ALTER TABLE users ADD CONSTRAINT users_role_employee_check CHECK (
    (role = 'user' AND employee_id IS NOT NULL) OR
    (role = 'admin' AND employee_id IS NULL)
);
CREATE UNIQUE INDEX users_single_admin_idx ON users(role) WHERE role = 'admin';

-- +goose Down
DELETE FROM users WHERE role = 'admin';
DROP INDEX users_single_admin_idx;
ALTER TABLE users DROP CONSTRAINT users_role_employee_check;
ALTER TABLE users ALTER COLUMN employee_id SET NOT NULL;
ALTER TABLE users DROP COLUMN role;
