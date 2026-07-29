import { chmod } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const binPath = path.resolve(scriptDirectory, "../dist/index.js");

await chmod(binPath, 0o755);
