export class ToolInputError extends Error {
  constructor(
    message: string,
    public readonly code = 'INVALID_TOOL_INPUT',
  ) {
    super(message);
    this.name = 'ToolInputError';
  }
}

export class ToolNotFoundError extends ToolInputError {
  constructor(name: string) {
    super(`La herramienta "${name}" no existe.`, 'UNKNOWN_TOOL');
    this.name = 'ToolNotFoundError';
  }
}

export class ToolExecutionError extends Error {
  constructor(
    message: string,
    public readonly code = 'TOOL_ERROR',
  ) {
    super(message);
    this.name = 'ToolExecutionError';
  }
}
