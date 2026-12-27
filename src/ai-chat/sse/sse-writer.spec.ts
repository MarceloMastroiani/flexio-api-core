import type { Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { SseWriter } from './sse-writer';

function mockResponse() {
  const res = {
    status: vi.fn().mockReturnThis(),
    setHeader: vi.fn(),
    flushHeaders: vi.fn(),
    write: vi.fn(),
    end: vi.fn(),
    writableEnded: false,
    destroyed: false,
  };
  return res;
}

describe('SseWriter', () => {
  it('escribe headers SSE y eventos con JSON en una línea', () => {
    const res = mockResponse();
    const writer = new SseWriter(res as unknown as Response);
    writer.start();
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.setHeader).toHaveBeenCalledWith(
      'Content-Type',
      'text/event-stream; charset=utf-8',
    );
    expect(res.setHeader).toHaveBeenCalledWith('X-Accel-Buffering', 'no');

    writer.write({ type: 'text_delta', data: { text: 'hola\nmundo' } });
    expect(res.write).toHaveBeenCalledTimes(1);
    const chunk = res.write.mock.calls[0]?.[0] as string;
    expect(chunk.startsWith('event: text_delta\ndata: ')).toBe(true);
    expect(chunk.endsWith('\n\n')).toBe(true);
    const jsonLine = chunk.split('\n')[1]?.replace(/^data: /, '') ?? '';
    expect(jsonLine.includes('\n')).toBe(false);
    expect(JSON.parse(jsonLine)).toEqual({
      type: 'text_delta',
      data: { text: 'hola\nmundo' },
    });
  });

  it('escribe ping y no escribe luego de cerrar', () => {
    const res = mockResponse();
    const writer = new SseWriter(res as unknown as Response);
    writer.start();
    writer.writePing();
    expect(res.write).toHaveBeenCalledWith(': ping\n\n');
    writer.end();
    expect(writer.isEnded).toBe(true);
    writer.write({ type: 'text_delta', data: { text: 'x' } });
    writer.writePing();
    writer.end();
    expect(res.write).toHaveBeenCalledTimes(1);
    expect(res.end).toHaveBeenCalledTimes(1);
  });

  it('no falla si la respuesta ya terminó', () => {
    const res = mockResponse();
    res.writableEnded = true;
    const writer = new SseWriter(res as unknown as Response);
    writer.start();
    writer.write({ type: 'text_delta', data: { text: 'x' } });
    expect(res.write).not.toHaveBeenCalled();
  });
});
