import type { RemotePlayerSnapshot } from '../types';

export interface MultiplayerCallbacks {
  onStatus: (connected: boolean, selfId: string | null, onlineCount: number) => void;
  onSyncPlayers: (players: RemotePlayerSnapshot[]) => void;
  onPlayerCrash: (id: string, x: number, y: number, z: number, isWater: boolean) => void;
  onCallout: (callsign: string, message: string) => void;
}

export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private callbacks: MultiplayerCallbacks;
  private selfId: string | null = null;
  private room = 'doha-main';
  private callsign = 'QTR-001';
  private aircraftId = 'typhoon_f2k';
  private remoteMap = new Map<string, RemotePlayerSnapshot>();
  private reconnectTimer: number | null = null;
  private closed = false;
  private lastSendAt = 0;

  constructor(callbacks: MultiplayerCallbacks) {
    this.callbacks = callbacks;
  }

  public connect(callsign: string, aircraftId: string, room = 'doha-main'): void {
    this.closed = false;
    this.callsign = callsign;
    this.aircraftId = aircraftId;
    this.room = room;
    this.openSocket();
  }

  private openSocket(): void {
    if (this.closed) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${protocol}//${window.location.host}/ws`;

    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.ws = ws;

    ws.onopen = () => {
      if (this.closed) {
        ws.close();
        return;
      }
      ws.send(
        JSON.stringify({
          type: 'player:join',
          room: this.room,
          callsign: this.callsign,
          aircraftId: this.aircraftId,
        })
      );
    };

    ws.onmessage = (event) => {
      let data: Record<string, unknown>;
      try {
        data = JSON.parse(String(event.data)) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = data.type;
      if (type === 'world:init') {
        this.selfId = typeof data.selfId === 'string' ? data.selfId : null;
        this.remoteMap.clear();
        const list = Array.isArray(data.players) ? (data.players as RemotePlayerSnapshot[]) : [];
        for (const p of list) {
          if (p.id !== this.selfId) this.remoteMap.set(p.id, p);
        }
        this.emitStatus(true);
        this.callbacks.onSyncPlayers(Array.from(this.remoteMap.values()));
      } else if (type === 'player:joined' || type === 'player:updated') {
        const p = data.player as RemotePlayerSnapshot | undefined;
        if (!p || p.id === this.selfId) return;
        this.remoteMap.set(p.id, p);
        this.emitStatus(true);
        this.callbacks.onSyncPlayers(Array.from(this.remoteMap.values()));
      } else if (type === 'player:left') {
        const id = typeof data.id === 'string' ? data.id : null;
        if (id && this.remoteMap.delete(id)) {
          this.emitStatus(true);
          this.callbacks.onSyncPlayers(Array.from(this.remoteMap.values()));
        }
      } else if (type === 'player:crashed') {
        const id = typeof data.id === 'string' ? data.id : '';
        if (id && id !== this.selfId) {
          this.callbacks.onPlayerCrash(
            id,
            Number(data.x) || 0,
            Number(data.y) || 0,
            Number(data.z) || 0,
            Boolean(data.isWater)
          );
        }
      } else if (type === 'player:callout') {
        if (typeof data.callsign === 'string' && typeof data.message === 'string') {
          this.callbacks.onCallout(data.callsign, data.message);
        }
      }
    };

    ws.onclose = () => {
      this.emitStatus(false);
      if (!this.closed) this.scheduleReconnect();
    };

    ws.onerror = () => {
      ws.close();
    };
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer !== null || this.closed) return;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.openSocket();
    }, 3000);
  }

  private emitStatus(connected: boolean): void {
    this.callbacks.onStatus(connected, this.selfId, this.remoteMap.size + (connected ? 1 : 0));
  }

  public setProfile(callsign: string, aircraftId: string, room?: string): void {
    const roomChanged = Boolean(room && room !== this.room);
    this.callsign = callsign;
    this.aircraftId = aircraftId;
    if (room) this.room = room;
    if (this.ws && this.ws.readyState === WebSocket.OPEN && roomChanged) {
      this.ws.send(
        JSON.stringify({
          type: 'player:join',
          room: this.room,
          callsign: this.callsign,
          aircraftId: this.aircraftId,
        })
      );
    }
  }

  public sendState(state: {
    x: number;
    y: number;
    z: number;
    qx: number;
    qy: number;
    qz: number;
    qw: number;
    speedKts: number;
    headingDeg: number;
    afterburner: boolean;
    gearDown: boolean;
    crashed: boolean;
  }): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const now = performance.now();
    if (now - this.lastSendAt < 65) return; // ~15 Hz smooth sync
    this.lastSendAt = now;
    this.ws.send(
      JSON.stringify({
        type: 'player:state',
        callsign: this.callsign,
        aircraftId: this.aircraftId,
        ...state,
      })
    );
  }

  public sendCrash(x: number, y: number, z: number, isWater: boolean): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'player:crash', x, y, z, isWater }));
  }

  public sendCallout(message: string): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'player:callout', message }));
  }

  public dispose(): void {
    this.closed = true;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.ws?.close();
    this.ws = null;
    this.remoteMap.clear();
  }
}
