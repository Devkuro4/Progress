CREATE TABLE IF NOT EXISTS progress_state (
  id integer PRIMARY KEY CHECK (id = 1),
  version integer NOT NULL DEFAULT 0,
  data jsonb NOT NULL
);
INSERT INTO progress_state (id, data) VALUES (1, '{}') ON CONFLICT DO NOTHING;
