import express from 'express';
import Database from 'better-sqlite3';

const app = express();

app.use(express.json());

// Allow the React frontend (localhost:3000) to call this API (CORS)
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, PUT, POST, DELETE, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(204);
  }
  next();
});

app.get('/', (req, res) => {
  return res.status(200).send({'message': 'SHIPTIVITY API. Read documentation to see API docs'});
});

// We are keeping one connection alive for the rest of the life application for simplicity
const db = new Database('./clients.db');

// Close the connection and exit when server gets terminated
const closeDb = () => {
  db.close();
  process.exit(0);
};
process.on('SIGTERM', closeDb);
process.on('SIGINT', closeDb);

/**
 * Validate id input
 * @param {any} id
 */
const validateId = (id) => {
  if (Number.isNaN(id)) {
    return {
      valid: false,
      messageObj: {
      'message': 'Invalid id provided.',
      'long_message': 'Id can only be integer.',
      },
    };
  }
  const client = db.prepare('select * from clients where id = ? limit 1').get(id);
  if (!client) {
    return {
      valid: false,
      messageObj: {
      'message': 'Invalid id provided.',
      'long_message': 'Cannot find client with that id.',
      },
    };
  }
  return {
    valid: true,
  };
}

/**
 * Get all of the clients. Optional filter 'status'
 * GET /api/v1/clients?status={status} - list all clients, optional parameter status: 'backlog' | 'in-progress' | 'complete'
 */
app.get('/api/v1/clients', (req, res) => {
  const status = req.query.status;
  if (status) {
    // status can only be either 'backlog' | 'in-progress' | 'complete'
    if (status !== 'backlog' && status !== 'in-progress' && status !== 'complete') {
      return res.status(400).send({
        'message': 'Invalid status provided.',
        'long_message': 'Status can only be one of the following: [backlog | in-progress | complete].',
      });
    }
    const clients = db.prepare('select * from clients where status = ?').all(status);
    return res.status(200).send(clients);
  }
  const clients = db.prepare('select * from clients').all();
  return res.status(200).send(clients);
});

/**
 * Get a client based on the id provided.
 * GET /api/v1/clients/{client_id} - get client by id
 */
app.get('/api/v1/clients/:id', (req, res) => {
  const id = parseInt(req.params.id , 10);
  const { valid, messageObj } = validateId(id);
  if (!valid) {
    return res.status(400).send(messageObj);
  }
  return res.status(200).send(db.prepare('select * from clients where id = ?').get(id));
});

/**
 * Update client information based on the parameters provided.
 * When status is provided, the client status will be changed
 * When priority is provided, the client priority will be changed with the rest of the clients accordingly
 * Note that priority = 1 means it has the highest priority (should be on top of the swimlane).
 * No client on the same status should not have the same priority.
 * This API should return list of clients on success
 *
 * PUT /api/v1/clients/{client_id} - change the status of a client
 *    Data:
 *      status (optional): 'backlog' | 'in-progress' | 'complete',
 *      priority (optional): integer,
 *
 */
app.put('/api/v1/clients/:id', (req, res) => {
  const id = parseInt(req.params.id , 10);
  const { valid, messageObj } = validateId(id);
  if (!valid) {
    return res.status(400).send(messageObj);
  }

  let { status, priority } = req.body;
  let clients = db.prepare('select * from clients').all();
  const client = clients.find(client => client.id === id);

  /* ---------- Update code below ----------*/

  const validStatuses = ['backlog', 'in-progress', 'complete'];

  // Validate status (optional)
  if (status !== undefined && !validStatuses.includes(status)) {
    return res.status(400).send({
      'message': 'Invalid status provided.',
      'long_message': 'Status can only be one of the following: [backlog | in-progress | complete].',
    });
  }

  // Validate priority (optional) - must be a positive integer
  if (priority !== undefined) {
    priority = Number(priority);
    if (!Number.isInteger(priority) || priority < 1) {
      return res.status(400).send({
        'message': 'Invalid priority provided.',
        'long_message': 'Priority can only be positive integer.',
      });
    }
  }

  const oldStatus = client.status;
  const oldPriority = client.priority;
  const newStatus = status === undefined ? oldStatus : status;

  // Nothing to change: same status and no priority given (or same priority)
  if (newStatus === oldStatus && (priority === undefined || priority === oldPriority)) {
    return res.status(200).send(clients);
  }

  const moveClient = db.transaction(() => {
    // 1. Close the gap left behind in the old swimlane
    db.prepare('update clients set priority = priority - 1 where status = ? and priority > ?')
      .run(oldStatus, oldPriority);

    // 2. Work out the final position in the target swimlane
    const { count } = db.prepare('select count(*) as count from clients where status = ? and id != ?')
      .get(newStatus, id);
    const newPriority = priority === undefined ? count + 1 : Math.min(priority, count + 1);

    // 3. Make room in the target swimlane
    db.prepare('update clients set priority = priority + 1 where status = ? and priority >= ? and id != ?')
      .run(newStatus, newPriority, id);

    // 4. Put the client in its new place
    db.prepare('update clients set status = ?, priority = ? where id = ?')
      .run(newStatus, newPriority, id);
  });
  moveClient();

  // Return the updated list of clients, ordered by swimlane then priority
  clients = db.prepare('select * from clients order by status, priority').all();

  return res.status(200).send(clients);
});

app.listen(3001);
console.log('app running on port ', 3001);
