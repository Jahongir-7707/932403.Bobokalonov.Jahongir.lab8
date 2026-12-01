import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function openSchedule(filename) {
  const db = new DatabaseSync(filename);
  db.exec('PRAGMA busy_timeout = 2000');
  db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));

  const week = db.prepare('SELECT * FROM schedule ORDER BY day, start_time, id');
  const byDay = db.prepare('SELECT * FROM schedule WHERE day = ? ORDER BY start_time, id');
  const byId = db.prepare('SELECT * FROM schedule WHERE id = ?');
  const overlap = db.prepare(`
    SELECT * FROM schedule
    WHERE day = ? AND start_time < ? AND end_time > ?
      AND id IS NOT ?
    ORDER BY start_time LIMIT 1
  `);
  const insert = db.prepare(`
    INSERT INTO schedule (subject, teacher, room, day, start_time, end_time)
    VALUES (?, ?, ?, ?, ?, ?) RETURNING *
  `);
  const update = db.prepare(`
    UPDATE schedule SET subject = ?, teacher = ?, room = ?, day = ?,
      start_time = ?, end_time = ? WHERE id = ? RETURNING *
  `);
  const remove = db.prepare('DELETE FROM schedule WHERE id = ?');

  function get(id) {
    const row = byId.get(id);
    if (!row) throw new HttpError(404, 'Занятие не найдено.');
    return row;
  }

  function save(lesson, id = null) {
    const { subject, teacher, room, day, start_time, end_time } = lesson;
    const values = [subject, teacher, room, day, start_time, end_time];

    // Получаем право на запись до проверки, чтобы другой запрос не вставил конфликт.
    db.exec('BEGIN IMMEDIATE');
    try {
      if (id !== null) get(id);
      const conflict = overlap.get(day, end_time, start_time, id);
      if (conflict) {
        throw new HttpError(409, `Пересечение с занятием «${conflict.subject}» (${conflict.start_time}–${conflict.end_time}).`);
      }
      const row = id === null ? insert.get(...values) : update.get(...values, id);
      db.exec('COMMIT');
      return row;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  return {
    list: day => day === undefined ? week.all() : byDay.all(day),
    get,
    save,
    delete(id) {
      if (remove.run(id).changes === 0) throw new HttpError(404, 'Занятие не найдено.');
    },
    close: () => db.close(),
  };
}
