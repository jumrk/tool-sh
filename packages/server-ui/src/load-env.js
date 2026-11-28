import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Loads KEY=VALUE pairs from a .env file without overriding existing process.env.
 * @param {string} [explicitPath]
 * @returns {string|null} path loaded
 */
export function loadDotEnv(explicitPath) {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = explicitPath
    ? [explicitPath]
    : [
        path.resolve(process.cwd(), '.env'),
        path.resolve(here, '../../../.env'),
        path.resolve(here, '../.env'),
      ];

  for (const filePath of candidates) {
    if (!filePath || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) continue;
    const text = fs.readFileSync(filePath, 'utf8');
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq < 1) continue;
      const key = trimmed.slice(0, eq).trim();
      let value = trimmed.slice(eq + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      if (process.env[key] === undefined) {
        process.env[key] = value;
      }
    }
    return filePath;
  }
  return null;
}
