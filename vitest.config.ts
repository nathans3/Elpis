import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { join } from "node:path";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "server-only": fileURLToPath(new URL("./tests/helpers/server-only.ts", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    include: ["tests/unit/**/*.test.ts", "tests/integration/**/*.test.ts"],
    globals: true,
    // Tests use their own demo store, never the one in .data/.
    env: { ELPIS_DEMO_DIR: join(tmpdir(), `elpis-test-store-${process.pid}`), LOGO_LOOKUP: "off", OPENALEX_PROVIDER: "off", FULLTEXT_LOOKUP: "off", NCBI_LOOKUP: "off", DOC_READER: "rules" },
  },
});
