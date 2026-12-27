import type { Response } from 'express';
import type { AiChatSseEvent } from '../dto/ai-chat-sse-event.type';

export class SseWriter {
  private ended = false;

  constructor(private readonly res: Response) {}

  start(): void {
    if (this.ended) return;
    this.res.status(200);
    this.res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    this.res.setHeader('Cache-Control', 'no-cache, no-transform');
    this.res.setHeader('Connection', 'keep-alive');
    this.res.setHeader('X-Accel-Buffering', 'no');
    if (typeof this.res.flushHeaders === 'function') {
      this.res.flushHeaders();
    }
  }

  write(event: AiChatSseEvent): void {
    if (this.ended || this.res.writableEnded || this.res.destroyed) {
      return;
    }
    this.res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
  }

  writePing(): void {
    if (this.ended || this.res.writableEnded || this.res.destroyed) {
      return;
    }
    this.res.write(': ping\n\n');
  }

  end(): void {
    if (this.ended) return;
    this.ended = true;
    if (!this.res.writableEnded && !this.res.destroyed) {
      this.res.end();
    }
  }

  get isEnded(): boolean {
    return this.ended;
  }
}
