const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');
const createApp = require('./server');

let dir, file, db, server, url;

beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'ship-'));
  file = path.join(dir, 'test.db');
  db = new DatabaseSync(file);
  db.exec(fs.readFileSync('clients.sql', 'utf8').replace('DROP TABLE clients;', '')
    .replace(/"/g, "'"));
  server = createApp(db).set('env', 'test').listen(0, '127.0.0.1');
  await require('node:events').once(server, 'listening');
  url = 'http://127.0.0.1:' + server.address().port + '/api/v1/clients';
});

afterEach(async () => {
  await new Promise(resolve => server.close(resolve));
  db.close();
  fs.rmSync(dir, { recursive: true });
});

async function request(suffix = '', body, code = 200) {
  const response = await fetch(url + suffix, body === undefined ? {} : {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  assert.equal(response.status, code);
  if (code !== 200) return response.text();
  const result = await response.json();
  if (body) {
    assert.equal(new Set(result.map(row => row.id)).size, 20);
    for (const status of ['backlog', 'in-progress', 'complete']) {
      const lane = result.filter(row => row.status === status);
      lane.forEach((row, i) => assert.equal(row.priority, i + 1));
    }
  }
  return result;
}

test('reads all clients, one lane and one client', async () => {
  const rows = await request();
  assert.equal(rows.length, 20);
  assert.deepEqual(await request('?status=backlog'), rows.filter(row => row.status === 'backlog'));
  assert.deepEqual(await request('/1'), rows.find(row => row.id === 1));
});

test('transfers into position, closes the source gap and persists on disk', async () => {
  const rows = await request('/4', { status: 'complete', priority: 3 });
  const ids = status => rows.filter(row => row.status === status).map(row => row.id);
  assert.deepEqual(ids('in-progress'), [1, 5, 15, 16]);
  assert.deepEqual(ids('complete'), [2, 11, 4, 13, 17]);
  const reader = new DatabaseSync(file, { readOnly: true });
  try {
    assert.deepEqual(reader.prepare('SELECT * FROM clients ORDER BY id').all().map(r => ({ ...r })),
      rows.sort((a, b) => a.id - b.id));
  } finally {
    reader.close();
  }
});

test('appends on status change and preserves no-op requests', async () => {
  const rows = await request();
  assert.deepEqual(await request('/1', {}), rows);
  assert.deepEqual(await request('/1', { status: 'in-progress' }), rows);
  await request('/1', { status: 'complete' });
  assert.equal((await request('/1')).priority, 5);
});

test('reorders within a lane and clamps oversized positions', async () => {
  await request('/17', { priority: 1 });
  assert.equal((await request('/17')).priority, 1);
  assert.equal((await request('/2')).priority, 2);
  await request('/17', { priority: 999 });
  assert.equal((await request('/17')).priority, 4);
});

test('rejects invalid requests without changing the board', async () => {
  const rows = await request();
  for (const id of ['1x', '1.2', '-1', '0', '9007199254740992']) {
    await request('/' + id, undefined, 400);
    await request('/' + id, { priority: 2 }, 400);
  }
  await request('/999', undefined, 404);
  await request('/999', { priority: 1 }, 404);
  await request('?status=bad', undefined, 400);
  await request('/1', { status: 'bad' }, 400);
  for (const priority of [null, 0, -1, 1.2, '2', true]) {
    await request('/1', { priority }, 400);
  }
  assert.deepEqual(await request(), rows);
});

test('rolls back source changes if the destination write fails', async () => {
  const rows = await request();
  db.exec("CREATE TRIGGER fail BEFORE UPDATE ON clients WHEN NEW.id = 1 BEGIN SELECT RAISE(ABORT, 'test'); END");
  await request('/1', { status: 'complete' }, 500);
  assert.deepEqual(await request(), rows);
  assert.equal(db.isTransaction, false);
});
