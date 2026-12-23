import React from 'react';
import Dragula from 'dragula';
import 'dragula/dist/dragula.css';
import Swimlane from './Swimlane';
import './Board.css';

const endpoint = (process.env.REACT_APP_API_BASE_URL || '') + '/api/v1/clients';
const lanes = { backlog: 'Backlog', 'in-progress': 'In Progress', complete: 'Complete' };

export default class Board extends React.Component {
  constructor(props) {
    super(props);
    this.state = { clients: [], busy: true, error: null };
    this.columns = Object.keys(lanes).map(() => React.createRef());
  }

  componentDidMount() {
    const containers = this.columns.map(ref => ref.current);
    this.drake = Dragula(containers, {
      revertOnSpill: true,
      moves: () => !this.state.busy && !this.state.error,
    });
    this.drake.on('drag', card => {
      this.originalSibling = card.nextSibling;
    });
    this.drake.on('drop', (card, target, source) => {
      const status = Object.keys(lanes)[containers.indexOf(target)];
      const priority = Array.from(target.children).indexOf(card) + 1;
      // Restore React's tree until the server confirms the new order.
      source.insertBefore(card, this.originalSibling);
      this.sync(card.dataset.id, { status, priority });
    });
    this.sync();
  }

  componentWillUnmount() {
    this.disposed = true;
    this.drake.destroy();
  }

  async sync(id, move) {
    this.setState({ busy: true, error: null });
    try {
      const response = await fetch(id ? endpoint + '/' + id : endpoint, id ? {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(move),
      } : {});
      if (!response.ok) throw new Error('Request failed');
      const clients = await response.json();
      clients.sort((a, b) => a.priority - b.priority);
      if (!this.disposed) this.setState({ clients, busy: false });
    } catch (error) {
      const message = id ? 'Could not confirm the move.' : 'Could not load shipping requests.';
      if (!this.disposed) this.setState({ busy: false, error: message });
    }
  }

  render() {
    const { clients, busy, error } = this.state;
    return (
      <div className="Board" aria-busy={busy}>
        {busy && <div role="status">Syncing shipping requests…</div>}
        {error && <div role="alert">{error} <button onClick={() => this.sync()}>Reload board</button></div>}
        <div className="container-fluid">
          <div className="row">
            {Object.keys(lanes).map((status, i) => (
              <div className="col-md-4" key={status}>
                <Swimlane name={lanes[status]} dragulaRef={this.columns[i]}
                  clients={clients.filter(client => client.status === status)} />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }
}
