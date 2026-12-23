import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";
import { docsPlugin } from "./scripts/vite-docs-plugin";

function htmlPartialsPlugin(): Plugin {
  const rootDir = __dirname;
  const partialsDir = resolve(rootDir, "src/partials");
  const includePattern = /<!--\s*@include\s+([^\s]+)\s*-->/g;

  return {
    name: "bowl-html-partials",
    transformIndexHtml(html) {
      return html.replace(includePattern, (_match, relPath: string) => {
        const fullPath = resolve(rootDir, relPath);
        if (!existsSync(fullPath)) {
          return "";
        }
        return readFileSync(fullPath, "utf-8");
      });
    },
    configureServer(server) {
      server.watcher.add(partialsDir);
    },
    handleHotUpdate({ file, server }) {
      if (file.startsWith(partialsDir) && file.endsWith(".html")) {
        server.ws.send({ type: "full-reload" });
        return [];
      }
    },
  };
}

export default defineConfig({
  base: process.env.GITHUB_PAGES_BASE || "/",
  plugins: [htmlPartialsPlugin(), docsPlugin()],
  build: {
    target: "es2022",
  },
});
