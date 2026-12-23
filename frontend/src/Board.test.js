import React from 'react';
import ReactDOM from 'react-dom';
import Board from './Board';

let root, board, lanes;
const initial = [
  { id: 2, status: 'backlog', priority: 2 },
  { id: 1, status: 'backlog', priority: 1 },
];
const reply = rows => Promise.resolve({ ok: true, json: () => Promise.resolve(rows) });
const flush = () => new Promise(resolve => setTimeout(resolve, 0));
const originalFetch = global.fetch;

beforeEach(async () => {
  global.fetch = jest.fn().mockReturnValueOnce(reply(initial.slice()));
  root = document.body.appendChild(document.createElement('div'));
  board = ReactDOM.render(<Board />, root);
  lanes = root.querySelectorAll('.Swimlane-dragColumn');
  await flush();
});

afterEach(() => {
  ReactDOM.unmountComponentAtNode(root);
  document.body.removeChild(root);
  global.fetch = originalFetch;
});

function move(target) {
  const card = lanes[0].firstChild;
  board.drake.emit('drag', card, lanes[0]);
  target.appendChild(card);
  board.drake.emit('drop', card, target, lanes[0]);
}

it('sorts by priority and renders the server-confirmed transfer', async () => {
  expect(lanes.length).toBe(3);
  expect(lanes[0].firstChild.dataset.id).toBe('1');
  fetch.mockReturnValueOnce(reply([
    { id: 2, status: 'backlog', priority: 1 },
    { id: 1, status: 'in-progress', priority: 1 },
  ]));
  move(lanes[1]);
  expect(lanes[1].children.length).toBe(0);
  expect(fetch.mock.calls[1][0]).toBe('/api/v1/clients/1');
  expect(fetch.mock.calls[1][1].method).toBe('PUT');
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ status: 'in-progress', priority: 1 });
  await flush();
  expect(lanes[1].firstChild.classList.contains('Card-blue')).toBe(true);
  expect(lanes[0].firstChild.dataset.id).toBe('2');
});

it('restores the last confirmed order on failure and reloads', async () => {
  fetch.mockReturnValueOnce(Promise.resolve({ ok: false }));
  move(lanes[0]);
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ status: 'backlog', priority: 2 });
  await flush();
  expect(lanes[0].firstChild.dataset.id).toBe('1');
  expect(root.querySelector('[role="alert"]')).toBeTruthy();
  fetch.mockReturnValueOnce(reply(initial.slice()));
  root.querySelector('button').click();
  await flush();
  expect(root.querySelector('[role="alert"]')).toBeNull();
});
