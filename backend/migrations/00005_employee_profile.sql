-- +goose Up
ALTER TABLE users
    ADD COLUMN name TEXT NOT NULL DEFAULT '' CHECK (length(name) <= 150),
    ADD COLUMN department TEXT NOT NULL DEFAULT '' CHECK (length(department) <= 150),
    ADD COLUMN position TEXT NOT NULL DEFAULT '' CHECK (length(position) <= 150);

-- +goose Down
ALTER TABLE users DROP COLUMN position, DROP COLUMN department, DROP COLUMN name;
