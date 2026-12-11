import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

try {
  process.loadEnvFile(path.join(__dirname, "../../.env"));
} catch {
  // .env is optional (e.g. Tamil-only offline use)
}

export const env = {
  apiBibleKey: process.env.API_BIBLE_KEY || "",
};
