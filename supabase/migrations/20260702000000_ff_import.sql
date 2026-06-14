-- Furnished Finder inbox import: pull every recent FF conversation into the
-- pipeline so the operator never has to open FF. Imported leads are LOAD-ONLY —
-- the AI doesn't message them until the operator engages.

-- Whether the AI may reply on its own. New inquiries default true (auto-handled);
-- imported backlog is set false and stays quiet until the operator clicks Engage.
alter table leads add column if not exists auto_engage boolean not null default true;

-- When this lead first arrived via the inbox import (drives the "Imported" badge).
alter table leads add column if not exists imported_at timestamptz;

notify pgrst, 'reload schema';
