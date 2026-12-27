export type AiChatBlock =
  | {
      type: 'metric_cards';
      title?: string;
      currency?: 'ARS';
      metrics: {
        key: string;
        label: string;
        value: number | null;
        unit: 'ARS' | 'count' | 'pct';
        changePct?: number | null;
      }[];
      meta: {
        from?: string;
        to?: string;
        timezone: string;
        comparison?: { from: string; to: string };
      };
    }
  | {
      type: 'table';
      title?: string;
      columns: {
        key: string;
        label: string;
        format?: 'text' | 'ARS' | 'number' | 'pct' | 'date' | 'datetime';
      }[];
      rows: Record<string, string | number | null>[];
      truncated?: boolean;
      meta?: { from?: string; to?: string; timezone?: string };
    }
  | {
      type: 'time_series';
      title: string;
      xAxis: { key: 'date'; label: string };
      yAxis: { label: string; unit: 'ARS' | 'count' | 'pct' };
      series: {
        name: string;
        points: { x: string; y: number | null }[];
      }[];
      meta: {
        from: string;
        to: string;
        timezone: string;
        granularity: 'day' | 'week' | 'month';
      };
    }
  | {
      type: 'heatmap';
      title: string;
      weekdays: number[];
      hours: number[];
      cells: { weekday: number; hour: number; count: number }[];
      busiestSlot: { weekday: number; hour: number; count: number } | null;
      meta: { from: string; to: string; timezone: string };
    };

export type AiChatSseEvent =
  | {
      type: 'start';
      data: {
        conversationId: string;
        requestId: string;
        messageId: string;
      };
    }
  | { type: 'text_delta'; data: { text: string } }
  | {
      type: 'tool_started';
      data: { toolUseId: string; name: string; label: string };
    }
  | {
      type: 'tool_result_summary';
      data: {
        toolUseId: string;
        name: string;
        status: 'ok' | 'error';
        summary: string;
        durationMs: number;
        truncated: boolean;
      };
    }
  | { type: 'blocks'; data: { blocks: AiChatBlock[] } }
  | {
      type: 'done';
      data: {
        conversationId: string;
        messageId: string;
        finishReason: 'completed' | 'max_iterations' | 'aborted' | 'error';
        usage?: { inputTokens: number; outputTokens: number } | undefined;
      };
    }
  | {
      type: 'error';
      data: { code: string; message: string; retryable: boolean };
    };
