import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const backendEnvPath = fileURLToPath(new URL("../../.env", import.meta.url));
dotenv.config({ quiet: true, ...(existsSync(backendEnvPath) ? { path: backendEnvPath } : {}) });
