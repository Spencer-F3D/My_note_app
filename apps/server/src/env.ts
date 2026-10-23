export interface Env {
  DB: D1Database;
  KV: KVNamespace;
  BACKUP: R2Bucket;
  /** 逗號分隔的允許來源 */
  ALLOWED_ORIGINS: string;
  /** token 存活秒數（預設 30 天） */
  TOKEN_TTL_SECONDS?: string;
  PBKDF2_ITERATIONS?: string;
}

export interface Session {
  userId: string;
  username: string;
}

export type AppEnv = {
  Bindings: Env;
  Variables: {
    userId: string;
    username: string;
  };
};
