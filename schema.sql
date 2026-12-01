CREATE TABLE IF NOT EXISTS schedule (
  id INTEGER PRIMARY KEY,
  subject TEXT NOT NULL CHECK (length(trim(subject)) BETWEEN 1 AND 100),
  teacher TEXT NOT NULL CHECK (length(trim(teacher)) BETWEEN 1 AND 100),
  room TEXT NOT NULL CHECK (length(trim(room)) BETWEEN 1 AND 100),
  day INTEGER NOT NULL CHECK (day BETWEEN 1 AND 7),
  start_time TEXT NOT NULL CHECK (
    start_time GLOB '[0-2][0-9]:[0-5][0-9]' AND start_time < '24:00'
  ),
  end_time TEXT NOT NULL CHECK (
    end_time GLOB '[0-2][0-9]:[0-5][0-9]' AND end_time < '24:00'
  ),
  CHECK (start_time < end_time)
) STRICT;

CREATE INDEX IF NOT EXISTS schedule_day_start ON schedule (day, start_time);
