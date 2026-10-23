import { AppError } from '@note/shared';
import type { ZodTypeAny, z } from 'zod';

/** 解析輸入；失敗一律轉 VALIDATION_ERROR（附錄 B 格式） */
export function parse<S extends ZodTypeAny>(schema: S, data: unknown): z.infer<S> {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new AppError('VALIDATION_ERROR', '輸入格式不正確', {
      issues: result.error.issues.map((i) => ({
        path: i.path.join('.'),
        message: i.message,
      })),
    });
  }
  return result.data;
}

/** LIKE 查詢的字面值轉義（配合 ESCAPE '\'） */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

export function nowIso(): string {
  return new Date().toISOString();
}
