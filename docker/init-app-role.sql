-- Runs once, when the local database volume is created (docker compose up -d).
-- The application role must NOT be a superuser: superusers bypass row-level security.
-- CREATEDB lets `prisma migrate dev` create its shadow database.
CREATE ROLE filrouge LOGIN PASSWORD 'filrouge' NOSUPERUSER CREATEDB;
CREATE DATABASE filrouge OWNER filrouge;
