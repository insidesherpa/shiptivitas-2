import express from 'express';
import Database from 'better-sqlite3';

const app = express();

app.use(express.json());

app.get('/', (req, res) => {
  return res.status(200).send({'message': 'SHIPTIVITY API. Read documentation to see API docs'});
});

// We are keeping one connection alive for the rest of the life application for simplicity
const db = new Database('./clients.db');

// Don't forget to close connection when server gets terminated
const closeDb = () => db.close();
process.on('SIGTERM', closeDb);
process.on('SIGINT', closeDb);

/**
 * Validate id input
 * @param {any} id
 */
const validateId = (id) => {
  if (!Number.isInteger(id) || id <= 0) {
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
  return { valid: true };
};

/**
 * Validate priority input. Priority 1 is the top of a swimlane.
 * @param {any} priority
 */
const validatePriority = (priority) => {
  if (!Number.isInteger(priority) || priority < 1) {
    return {
      valid: false,
      messageObj: {
        'message': 'Invalid priority provided.',
        'long_message': 'Priority can only be a positive integer.',
      },
    };
  }
  return { valid: true };
};

/**
 * Get all of the clients. Optional filter 'status'
 * GET /api/v1/clients?status={status}
 */
app.get('/api/v1/clients', (req, res) => {
  const status = req.query.status;
  if (status) {
    if (!['backlog', 'in-progress', 'complete'].includes(status)) {
      return res.status(400).send({
        'message': 'Invalid status provided.',
        'long_message': 'Status can only be one of the following: [backlog | in-progress | complete].',
      });
    }
    const clients = db.prepare('select * from clients where status = ? order by priority asc').all(status);
    return res.status(200).send(clients);
  }
  const clients = db.prepare('select * from clients order by status asc, priority asc').all();
  return res.status(200).send(clients);
});

/**
 * Get a client based on the id provided.
 * GET /api/v1/clients/{client_id}
 */
app.get('/api/v1/clients/:id', (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  const { valid, messageObj } = validateId(id);
  if (!valid) {
    return res.status(400).send(messageObj);
  }
  return res.status(200).send(db.prepare('select * from clients where id = ?').get(id));
});

/**
 * Update a client's swimlane and/or priority.
 * PUT /api/v1/clients/{client_id}
 * Body: { status?: 'backlog' | 'in-progress' | 'complete', priority?: positive integer }
 */
app.put('/api/v1/clients/:id', (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  const { valid, messageObj } = validateId(id);
  if (!valid) {
    return res.status(400).send(messageObj);
  }

  const { status, priority } = req.body;
  const validStatuses = ['backlog', 'in-progress', 'complete'];

  if (status !== undefined && !validStatuses.includes(status)) {
    return res.status(400).send({
      message: 'Invalid status provided.',
      long_message: 'Status can only be one of the following: [backlog | in-progress | complete].',
    });
  }

  if (priority !== undefined) {
    const priorityValidation = validatePriority(priority);
    if (!priorityValidation.valid) {
      return res.status(400).send(priorityValidation.messageObj);
    }
  }

  if (status === undefined && priority === undefined) {
    return res.status(400).send({
      message: 'No update provided.',
      long_message: 'Provide a status, a priority, or both.',
    });
  }

  const updateClient = db.transaction(() => {
    const currentClient = db.prepare('select * from clients where id = ?').get(id);
    const oldStatus = currentClient.status;
    const newStatus = status === undefined ? oldStatus : status;

    const oldLane = db.prepare(
      'select * from clients where status = ? order by priority asc, id asc'
    ).all(oldStatus).filter(item => item.id !== id);

    const destinationLane = oldStatus === newStatus
      ? oldLane
      : db.prepare(
          'select * from clients where status = ? order by priority asc, id asc'
        ).all(newStatus);

    // A status-only move goes to the bottom of the destination lane.
    // A priority-only update reorders the card in its current lane.
    const requestedPosition = priority === undefined
      ? (oldStatus === newStatus ? currentClient.priority : destinationLane.length + 1)
      : Math.min(priority, destinationLane.length + 1);

    const reorderedDestination = destinationLane.slice();
    reorderedDestination.splice(requestedPosition - 1, 0, {
      ...currentClient,
      status: newStatus,
    });

    const updatePosition = db.prepare(
      'update clients set status = ?, priority = ? where id = ?'
    );

    // Compact the source lane after a card leaves it.
    if (oldStatus !== newStatus) {
      oldLane.forEach((item, index) => {
        updatePosition.run(oldStatus, index + 1, item.id);
      });
    }

    // Save the destination lane with unique, consecutive priorities.
    reorderedDestination.forEach((item, index) => {
      updatePosition.run(newStatus, index + 1, item.id);
    });

    return db.prepare(
      'select * from clients order by status asc, priority asc'
    ).all();
  });

  try {
    const clients = updateClient();
    return res.status(200).send(clients);
  } catch (error) {
    return res.status(500).send({
      message: 'Unable to update client.',
      long_message: error.message,
    });
  }
});

app.listen(3001);
console.log('app running on port ', 3001);
