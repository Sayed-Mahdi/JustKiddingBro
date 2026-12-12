// The part of Cloudflare D1 this app uses. Local development supplies the same shape over SQLite.
export type Row = Record<string,string | number | null>;
export type Result<T = Row> = { results: T[]; meta: { changes: number } };
export interface Statement {
  bind(...values: (string | number | null)[]): Statement;
  all<T = Row>(): Promise<Result<T>>;
  first<T = Row>(): Promise<T | null>;
  run(): Promise<Result>;
}
export interface Database {
  prepare(sql: string): Statement;
  // Runs every statement in one transaction.
  batch<T = Row>(statements: Statement[]): Promise<Result<T>[]>;
}

let current: Database | undefined;
export const setDatabase = (database: Database) => { current = database; };
export function db() {
  if (!current) throw new Error("No database is connected");
  return current;
}
export const sql = (text: string, ...values: (string | number | null)[]) => {
  const statement = db().prepare(text);
  return values.length ? statement.bind(...values) : statement;
};

export class RequestError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}
