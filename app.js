import { fileURLToPath } from 'node:url';
import express from 'express';
import { HttpError } from './database.js';

function parseId(value) {
  const id = Number(value);
  if (!/^[1-9][0-9]*$/.test(value) || !Number.isSafeInteger(id)) {
    throw new HttpError(400, 'Идентификатор должен быть положительным целым числом.');
  }
  return id;
}

function validateLesson(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'Передайте данные занятия в формате JSON.');
  }
  const fields = { subject: 'Предмет', teacher: 'Преподаватель', room: 'Аудитория' };
  const lesson = {};
  for (const [field, label] of Object.entries(fields)) {
    const value = typeof body[field] === 'string' ? body[field].trim() : '';
    if (!value || value.length > 100) {
      throw new HttpError(400, `Поле «${label}» должно содержать от 1 до 100 символов.`);
    }
    lesson[field] = value;
  }
  if (!Number.isInteger(body.day) || body.day < 1 || body.day > 7) {
    throw new HttpError(400, 'День недели должен быть целым числом от 1 до 7.');
  }
  const time = /^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/;
  const { day, start_time, end_time } = body;
  if (![start_time, end_time].every(value => typeof value === 'string' && time.test(value) && value.length === 5)) {
    throw new HttpError(400, 'Укажите время в формате ЧЧ:ММ.');
  }
  if (start_time >= end_time) {
    throw new HttpError(400, 'Начало занятия должно быть раньше окончания.');
  }
  return { ...lesson, day, start_time, end_time };
}

export function createApp(schedule) {
  const app = express();
  app.disable('x-powered-by');
  app.use('/api', express.json({ limit: '16kb' }));
  app.get('/api/schedule', (req, res) => {
    const { day } = req.query;
    if (day !== undefined && (typeof day !== 'string' || day.length !== 1 || !/^[1-7]$/.test(day))) {
      throw new HttpError(400, 'Фильтр day должен быть числом от 1 до 7.');
    }
    res.json(schedule.list(day === undefined ? undefined : Number(day)));
  });
  app.get('/api/schedule/:id', (req, res) => res.json(schedule.get(parseId(req.params.id))));
  app.post('/api/schedule', (req, res) => {
    const row = schedule.save(validateLesson(req.body));
    res.location(`/api/schedule/${row.id}`).status(201).json(row);
  });
  app.put('/api/schedule/:id', (req, res) => {
    res.json(schedule.save(validateLesson(req.body), parseId(req.params.id)));
  });
  app.delete('/api/schedule/:id', (req, res) => {
    schedule.delete(parseId(req.params.id));
    res.status(204).end();
  });
  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Маршрут не найден.')));
  app.use(express.static(fileURLToPath(new URL('./public', import.meta.url))));
  app.use((error, _req, res, _next) => {
    if (error instanceof HttpError) return res.status(error.status).json({ error: error.message });
    if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'Некорректный JSON.' });
    if (error.status >= 400 && error.status < 500) {
      return res.status(error.status).json({ error: 'Не удалось прочитать тело запроса.' });
    }
    if (error.errcode === 5) return res.status(503).json({ error: 'База данных занята. Повторите запрос.' });
    console.error(error);
    res.status(500).json({ error: 'Внутренняя ошибка сервера.' });
  });
  return app;
}
