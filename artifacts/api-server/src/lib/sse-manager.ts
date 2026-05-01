import type { Response } from "express";

interface LogEvento {
  nivel: string;
  mensagem: string;
  dossieId?: number | null;
  ts: string;
}

class SSEManager {
  private clients: Set<Response> = new Set();

  addClient(res: Response): void {
    this.clients.add(res);
  }

  removeClient(res: Response): void {
    this.clients.delete(res);
  }

  broadcast(evento: LogEvento): void {
    if (this.clients.size === 0) return;
    const data = `data: ${JSON.stringify(evento)}\n\n`;
    for (const client of this.clients) {
      try {
        client.write(data);
      } catch {
        this.clients.delete(client);
      }
    }
  }

  get total(): number {
    return this.clients.size;
  }
}

export const sseManager = new SSEManager();
