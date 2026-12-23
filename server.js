const express = require('express');
const { DatabaseSync } = require('node:sqlite');

const statuses = ['backlog', 'in-progress', 'complete'];

function createApp(db) {
  const app = express();
  app.use(express.json());
  const list = db.prepare(`SELECT * FROM clients ORDER BY
    CASE status WHEN 'backlog' THEN 1 WHEN 'in-progress' THEN 2 ELSE 3 END,
    priority, id`);
  const find = db.prepare('SELECT * FROM clients WHERE id = ?');
  const update = db.prepare('UPDATE clients SET status = ?, priority = ? WHERE id = ?');

  app.get('/', (req, res) => res.json({ message: 'SHIPTIVITY API. See README for API docs.' }));
  app.get('/api/v1/clients', (req, res) => {
    const { status } = req.query;
    if (status !== undefined && !statuses.includes(status)) {
      return res.status(400).json({ message: 'Invalid status.' });
    }
    res.json(list.all().filter(row => !status || row.status === status));
  });

  app.param('id', (req, res, next, value) => {
    if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) {
      return res.status(400).json({ message: 'Invalid client ID.' });
    }
    req.clientId = Number(value);
    next();
  });

  app.get('/api/v1/clients/:id', (req, res) => {
    const client = find.get(req.clientId);
    if (!client) return res.status(404).json({ message: 'Client not found.' });
    res.json(client);
  });

  function move(id, status, priority) {
    const client = find.get(id);
    if (!client) return null;
    const to = status || client.status;
    if (to === client.status && (priority === undefined || priority === client.priority)) {
      return list.all();
    }

    const others = list.all().filter(row => row.id !== id);
    const destination = others.filter(row => row.status === to);
    // splice clamps oversized positions to the end of the lane.
    destination.splice(priority === undefined ? destination.length : priority - 1, 0, client);

    function save(lane, rows) {
      rows.forEach((row, i) => {
        if (row.status !== lane || row.priority !== i + 1) update.run(lane, i + 1, row.id);
      });
    }
    if (to !== client.status) save(client.status, others.filter(row => row.status === client.status));
    save(to, destination);
    return list.all();
  }

  app.put('/api/v1/clients/:id', (req, res) => {
    const { status, priority } = req.body;
    if (Array.isArray(req.body) || (status !== undefined && !statuses.includes(status))) {
      return res.status(400).json({ message: 'Expected an object with a valid status.' });
    }
    if (priority !== undefined && (!Number.isSafeInteger(priority) || priority < 1)) {
      return res.status(400).json({ message: 'Priority must be a positive integer.' });
    }

    // Acquire the write lock before reading either lane.
    db.exec('BEGIN IMMEDIATE');
    let rows;
    try {
      rows = move(req.clientId, status, priority);
      db.exec('COMMIT');
    } catch (error) {
      if (db.isTransaction) db.exec('ROLLBACK');
      throw error;
    }
    if (!rows) return res.status(404).json({ message: 'Client not found.' });
    res.json(rows);
  });

  return app;
}

module.exports = createApp;

if (require.main === module) {
  const db = new DatabaseSync(process.env.CLIENTS_DB || './clients.db');
  const port = process.env.PORT || 3001;
  const server = createApp(db).listen(port, () => console.log('API listening on port', port));
  const stop = () => server.close(() => db.close());
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
}
