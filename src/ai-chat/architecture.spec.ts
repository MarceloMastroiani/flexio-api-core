import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

function listTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...listTsFiles(full));
    } else if (entry.endsWith('.ts') && !entry.endsWith('.spec.ts')) {
      out.push(full);
    }
  }
  return out;
}

describe('borde de arquitectura del add-on AI Chat', () => {
  it('solo el composition root importa el add-on desde fuera de src/ai-chat', () => {
    const srcRoot = join(process.cwd(), 'src');
    const offenders: string[] = [];
    for (const file of listTsFiles(srcRoot)) {
      const rel = relative(srcRoot, file).replaceAll('\\', '/');
      if (rel.startsWith('ai-chat/')) continue;
      const content = readFileSync(file, 'utf8');
      if (/from\s+['"][^'"]*ai-chat/.test(content)) {
        if (rel !== 'app-features.ts') offenders.push(rel);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('el composition root registra aiChatFeature y el descriptor usa el kernel', () => {
    const appFeatures = readFileSync(
      join(process.cwd(), 'src/app-features.ts'),
      'utf8',
    );
    expect(appFeatures).toContain('aiChatFeature');
    expect(appFeatures).toContain('APP_FEATURES');
  });

  it('no existen tools de escritura ni SQL crudo en tools del add-on', () => {
    const toolsDir = join(process.cwd(), 'src/ai-chat/tools');
    for (const file of listTsFiles(toolsDir)) {
      const content = readFileSync(file, 'utf8');
      expect(content).not.toMatch(
        /\$executeRaw|\$queryRaw|create\(|update\(|delete\(/,
      );
    }
  });
});
