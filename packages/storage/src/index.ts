import { mkdir, readFile, writeFile, rename } from "node:fs/promises";
import path from "node:path";

const ROOT = process.env.UPLOAD_DIR ?? path.resolve(process.cwd(), ".uploads");

function resolveKey(key: string) {
  const full = path.resolve(ROOT, key);
  if (!full.startsWith(path.resolve(ROOT) + path.sep)) {
    throw new Error(`Invalid storage key: ${key}`); // blocks ../ path traversal
  }
  return full;
}

export const storage = {
  async put(key: string, data: Buffer) {
    const full = resolveKey(key);
    await mkdir(path.dirname(full), { recursive: true });
    const tmp = `${full}.tmp-${process.pid}-${Date.now()}`;
    await writeFile(tmp, data);
    await rename(tmp, full); // atomic: readers never see a half-written file
  },

  async get(key: string): Promise<Buffer> {
    return readFile(resolveKey(key));
  },
};
