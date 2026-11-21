// Messages printed when the server cannot start. They are built from a few checked characters of
// the error, never from its message: the MongoDB URI can contain credentials (SPEC 6, CLAUDE.md 3).

const SAFE_NAME = /^[A-Za-z]+$/;
const SAFE_CODE = /^[A-Z0-9_]+$/;

export const connectionFailureMessage = (error: unknown): string => {
  const name = error instanceof Error && SAFE_NAME.test(error.name) ? error.name : 'Error';
  return `Could not connect to MongoDB (${name}). Check MONGODB_URI and that the database is running.`;
};

const codeOf = (error: unknown): string => {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const { code } = error as { code: unknown };
    if (typeof code === 'string' && SAFE_CODE.test(code)) {
      return code;
    }
  }
  return 'unknown';
};

export const listenFailureMessage = (error: unknown, port: number): string => {
  const code = codeOf(error);
  if (code === 'EADDRINUSE') {
    return `Port ${port} is already in use. Stop the other process or set a different PORT.`;
  }
  return `Could not start the server on port ${port} (${code}).`;
};
