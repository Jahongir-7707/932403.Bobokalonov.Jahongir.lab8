import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { openSchedule } from './database.js';

mkdirSync(new URL('./data/', import.meta.url), { recursive: true });
const schedule = openSchedule(fileURLToPath(new URL('./data/schedule.sqlite', import.meta.url)));
const port = Number(process.env.PORT ?? 3000);
const server = createApp(schedule).listen(port, '127.0.0.1', () => {
  console.log(`Расписание открыто по адресу http://127.0.0.1:${server.address().port}`);
});
process.once('SIGINT', () => server.close(() => schedule.close()));
