import { Match } from '../shared/match.js';
import type { ClassId, InputState, Snapshot, TeamChoice } from '../shared/types.js';

export interface Session {
  mode: 'online' | 'solo';
  code: string;
  playerId: number;
  sendClass(cls: ClassId): void;
  sendInput(input: InputState): void;
  setBots(count: number): void;
  close(): void;
}

type SnapHandler = (snap: Snapshot) => void;

export class LocalSession implements Session {
  mode = 'solo' as const;
  code = 'SOLO';
  playerId = 0;
  private match: Match;
  private timer: number;
  private onSnap: SnapHandler;

  constructor(name: string, team: TeamChoice, bots: number, onSnap: SnapHandler) {
    this.match = new Match({ botsPerTeam: bots, code: 'SOLO' });
    const player = this.match.addHuman(name, team);
    this.playerId = player.id;
    this.onSnap = onSnap;
    this.timer = window.setInterval(() => {
      this.match.tick(1 / 30);
      this.onSnap(this.match.view());
    }, 1000 / 30);
    this.onSnap(this.match.view());
  }

  sendClass(cls: ClassId): void {
    this.match.sim.setClass(this.playerId, cls);
  }

  sendInput(input: InputState): void {
    this.match.sim.setInput(this.playerId, input);
  }

  setBots(count: number): void {
    this.match.setBots(count, this.playerId);
    this.onSnap(this.match.view());
  }

  close(): void {
    window.clearInterval(this.timer);
  }
}

export class OnlineSession implements Session {
  mode = 'online' as const;
  code = '';
  playerId = 0;
  private ws: WebSocket;

  private constructor(ws: WebSocket) {
    this.ws = ws;
  }

  static connect(
    hello: Record<string, unknown>,
    onSnap: SnapHandler,
    onError: (message: string) => void,
  ): Promise<OnlineSession> {
    return new Promise((resolve, reject) => {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      const ws = new WebSocket(`${proto}://${location.host}/ws`);
      const session = new OnlineSession(ws);
      const timer = window.setTimeout(() => {
        ws.close();
        reject(new Error('Game server did not answer.'));
      }, 2500);
      ws.addEventListener('open', () => ws.send(JSON.stringify(hello)));
      ws.addEventListener('message', (ev) => {
        const msg = JSON.parse(String(ev.data)) as { t: string; id?: number; code?: string; message?: string; snap?: Snapshot };
        if (msg.t === 'joined' && typeof msg.id === 'number' && msg.code) {
          window.clearTimeout(timer);
          session.playerId = msg.id;
          session.code = msg.code;
          resolve(session);
        } else if (msg.t === 'snap' && msg.snap) {
          onSnap(msg.snap);
        } else if (msg.t === 'error') {
          window.clearTimeout(timer);
          onError(msg.message || 'Could not join');
          if (!session.playerId) reject(new Error(msg.message || 'Could not join'));
        }
      });
      ws.addEventListener('error', () => {
        window.clearTimeout(timer);
        reject(new Error('Could not reach the game server.'));
      });
    });
  }

  sendClass(cls: ClassId): void {
    this.ws.send(JSON.stringify({ t: 'class', cls }));
  }

  sendInput(input: InputState): void {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ t: 'input', input }));
  }

  setBots(count: number): void {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ t: 'bots', count }));
  }

  close(): void {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ t: 'leave' }));
    this.ws.close();
  }
}
