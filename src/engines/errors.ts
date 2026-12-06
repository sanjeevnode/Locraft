export type ErrorCode = 'unsupported_format' | 'too_large' | 'password_protected' | 'damaged_file' | 'invalid_input' | 'unknown';

export class ToolError extends Error {
  constructor(public code: ErrorCode, message: string) { super(message); }
}

export function messageFor(err: unknown): { code: ErrorCode; message: string } {
  if (err instanceof ToolError) return { code: err.code, message: err.message };
  return { code: 'unknown', message: 'Something went wrong with this file. Try again, or try a different file.' };
}
