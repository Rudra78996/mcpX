import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { protocolMessageSchema } from "../dist/index.js";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const schemaDirectory = path.resolve(scriptDirectory, "../dist/schema");
const schemaPath = path.join(schemaDirectory, "protocol-v1.schema.json");

const schema = z.toJSONSchema(protocolMessageSchema, {
  target: "draft-2020-12",
});

schema.$id = "https://mcpx.dev/schemas/protocol-v1.schema.json";
schema.title = "mcpX protocol version 1";

await mkdir(schemaDirectory, { recursive: true });
await writeFile(schemaPath, `${JSON.stringify(schema, null, 2)}\n`);
