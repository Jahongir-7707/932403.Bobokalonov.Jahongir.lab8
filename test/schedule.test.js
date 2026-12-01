import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { test } from 'node:test';
import { createApp } from '../app.js';
import { openSchedule } from '../database.js';

const lesson = {
  subject: 'Веб-технологии', teacher: 'Иван Иванов', room: '301',
  day: 1, start_time: '09:00', end_time: '10:30',
};

async function requestFixture(t) {
  const db = openSchedule(':memory:');
  const server = createApp(db).listen(0, '127.0.0.1');
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    db.close();
  });
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  return async (path = '', method = 'GET', body) => {
    const response = await fetch(origin + '/api/schedule' + path, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
    return {
      status: response.status,
      location: response.headers.get('location'),
      data: response.status === 204 ? undefined : await response.json(),
    };
  };
}

test('CRUD: create, read, edit in place, delete and return 404', async t => {
  const request = await requestFixture(t);
  const created = await request('', 'POST', lesson);
  assert.equal(created.status, 201);
  const path = '/' + created.data.id;
  assert.equal(created.location, '/api/schedule' + path);
  assert.deepEqual((await request(path)).data, { id: created.data.id, ...lesson });
  const updated = await request(path, 'PUT', { ...lesson, room: '302' });
  assert.equal(updated.status, 200);
  assert.equal(updated.data.room, '302');
  assert.equal(updated.data.id, created.data.id);
  assert.equal((await request(path, 'DELETE')).status, 204);
  assert.equal((await request(path)).status, 404);
  assert.equal((await request(path, 'PUT', lesson)).status, 404);
  assert.equal((await request(path, 'DELETE')).status, 404);
});

test('filter and sort by weekday and start time', async t => {
  const request = await requestFixture(t);
  await request('', 'POST', { ...lesson, day: 2 });
  await request('', 'POST', { ...lesson, start_time: '11:00', end_time: '12:30' });
  await request('', 'POST', lesson);
  assert.deepEqual((await request()).data.map(row => [row.day, row.start_time]),
    [[1, '09:00'], [1, '11:00'], [2, '09:00']]);
  assert.deepEqual((await request('?day=2')).data.map(row => row.day), [2]);
  assert.deepEqual((await request('?day=7')).data, []);
  for (const query of ['?day=0', '?day=8', '?day=1&day=2', '?day=']) {
    assert.equal((await request(query)).status, 400, query);
  }
});

test('validate time format, order, day, required fields, JSON and ID', async t => {
  const request = await requestFixture(t);
  for (const patch of [
    { start_time: '9:00' }, { end_time: '24:00' }, { end_time: '10:60' },
    { end_time: '09:00' }, { end_time: '08:50' }, { day: '1' },
    { day: 8 }, { subject: '   ' }, { teacher: 'a'.repeat(101) }, { room: 301 },
  ]) {
    assert.equal((await request('', 'POST', { ...lesson, ...patch })).status, 400, JSON.stringify(patch));
  }
  assert.equal((await request('', 'POST', '{')).status, 400);
  assert.equal((await request('/0')).status, 400);
  assert.deepEqual((await request()).data, []);
});

test('reject overlaps, keep adjacent intervals and roll back a conflicting edit', async t => {
  const request = await requestFixture(t);
  await request('', 'POST', lesson);
  for (const [start_time, end_time] of [
    ['08:30', '09:30'], ['10:00', '11:00'], ['09:15', '10:00'],
    ['08:30', '11:00'], ['09:00', '10:30'],
  ]) {
    assert.equal((await request('', 'POST', { ...lesson, start_time, end_time })).status, 409);
  }
  assert.equal((await request()).data.length, 1);
  const next = await request('', 'POST', { ...lesson, start_time: '10:30', end_time: '12:00' });
  assert.equal(next.status, 201);
  assert.equal((await request('', 'POST', { ...lesson, start_time: '08:00', end_time: '09:00' })).status, 201);
  assert.equal((await request('', 'POST', { ...lesson, day: 2 })).status, 201);
  const path = '/' + next.data.id;
  assert.equal((await request(path, 'PUT', { ...lesson, start_time: '10:00' })).status, 409);
  assert.deepEqual((await request(path)).data, next.data);
  assert.equal((await request(path, 'PUT', { ...lesson, day: 3 })).status, 200);
});

test('two concurrent HTTP writes for the same interval create only one row', async t => {
  const request = await requestFixture(t);
  const results = await Promise.all([request('', 'POST', lesson), request('', 'POST', lesson)]);
  assert.deepEqual(results.map(result => result.status).sort(), [201, 409]);
  assert.equal((await request()).data.length, 1);
});

test('file database preserves lessons after reopening', t => {
  const folder = mkdtempSync(join(tmpdir(), 'lab8-'));
  t.after(() => rmSync(folder, { recursive: true }));
  const filename = join(folder, 'schedule.sqlite');
  let db = openSchedule(filename);
  try {
    db.save(lesson);
  } finally {
    db.close();
  }
  db = openSchedule(filename);
  try {
    assert.deepEqual(db.list().map(row => ({ ...row })), [{ id: 1, ...lesson }]);
  } finally {
    db.close();
  }
});
