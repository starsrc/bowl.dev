import { resolve } from "node:path";
import type { Plugin, ResolvedConfig } from "vite";
import {
  DOCS_LOCALES,
  buildSearchIndex,
  flattenPages,
  loadNavManifest,
  localeRoutePrefix,
  normalizeBase,
  renderDocPageHtml,
  validateDocsFiles,
  type DocsLocale,
} from "./docs-engine";

interface VirtualDocEntry {
  virtualPath: string;
  inputKey: string;
  locale: DocsLocale;
  slug: string;
  isRootIndex: boolean;
}

function buildVirtualEntries(rootDir: string): Map<string, VirtualDocEntry> {
  const entries = new Map<string, VirtualDocEntry>();

  for (const locale of DOCS_LOCALES) {
    const manifest = loadNavManifest(rootDir, locale);
    const pages = flattenPages(manifest);
    const prefix = localeRoutePrefix(locale);

    const rootEntryPath = resolve(rootDir, prefix, "index.html");
    entries.set(rootEntryPath, {
      virtualPath: rootEntryPath,
      inputKey: `${prefix}/index`,
      locale,
      slug: manifest.defaultSlug,
      isRootIndex: true,
    });

    for (const page of pages) {
      const entryPath = resolve(rootDir, prefix, page.slug, "index.html");
      entries.set(entryPath, {
        virtualPath: entryPath,
        inputKey: `${prefix}/${page.slug}/index`,
        locale,
        slug: page.slug,
        isRootIndex: false,
      });
    }
  }

  return entries;
}

function matchLocaleRoute(
  pathname: string
): { locale: DocsLocale; prefix: string } | null {
  if (pathname === "/zh/docs" || pathname.startsWith("/zh/docs/")) {
    return { locale: "zh", prefix: "/zh/docs" };
  }
  if (pathname === "/docs" || pathname.startsWith("/docs/")) {
    return { locale: "en", prefix: "/docs" };
  }
  return null;
}

export function docsPlugin(): Plugin {
  const rootDir = resolve(__dirname, "..");
  const contentDir = resolve(rootDir, "content/docs");
  const templateFile = resolve(rootDir, "src/docs/template.html");

  let resolvedBase = "/";
  let isBuild = false;
  let virtualEntries = new Map<string, VirtualDocEntry>();

  return {
    name: "bowl-static-docs",
    enforce: "pre",

    config(userConfig, env) {
      isBuild = env.command === "build";
      virtualEntries = buildVirtualEntries(rootDir);

      const existingInput = userConfig.build?.rollupOptions?.input;
      const inputMap: Record<string, string> =
        typeof existingInput === "object" &&
        existingInput !== null &&
        !Array.isArray(existingInput)
          ? { ...existingInput }
          : { main: resolve(rootDir, "index.html") };

      for (const entry of virtualEntries.values()) {
        inputMap[entry.inputKey] = entry.virtualPath;
      }

      return {
        build: {
          rollupOptions: {
            input: inputMap,
          },
        },
      };
    },

    configResolved(config: ResolvedConfig) {
      resolvedBase = normalizeBase(config.base);
    },

    buildStart() {
      if (isBuild) {
        for (const locale of DOCS_LOCALES) {
          validateDocsFiles(rootDir, locale);
        }
      }
    },

    resolveId(source) {
      const normalized = source.startsWith("/")
        ? resolve(source)
        : resolve(rootDir, source);
      if (virtualEntries.has(normalized)) {
        return normalized;
      }
      return null;
    },

    load(id) {
      const entry = virtualEntries.get(id);
      if (!entry) return null;

      return renderDocPageHtml({
        rootDir,
        base: resolvedBase,
        locale: entry.locale,
        slug: entry.slug,
        isRootIndex: entry.isRootIndex,
        strict: isBuild,
      });
    },

    generateBundle() {
      for (const locale of DOCS_LOCALES) {
        const index = buildSearchIndex({
          rootDir,
          base: resolvedBase,
          locale,
          strict: true,
        });
        this.emitFile({
          type: "asset",
          fileName: `${localeRoutePrefix(locale)}/search-index.json`,
          source: JSON.stringify(index),
        });
      }
    },

    configureServer(server) {
      server.watcher.add([contentDir, templateFile]);

      server.middlewares.use(async (req, res, next) => {
        const rawUrl = req.url;
        if (!rawUrl || (req.method && req.method !== "GET" && req.method !== "HEAD")) {
          next();
          return;
        }

        const parsed = new URL(rawUrl, "http://localhost");
        let pathname = decodeURIComponent(parsed.pathname);

        if (resolvedBase !== "/" && pathname.startsWith(resolvedBase)) {
          pathname = `/${pathname.slice(resolvedBase.length)}`;
        }

        const matched = matchLocaleRoute(pathname);
        if (!matched) {
          next();
          return;
        }

        const { locale, prefix } = matched;

        if (pathname === `${prefix}/search-index.json`) {
          try {
            const index = buildSearchIndex({
              rootDir,
              base: resolvedBase,
              locale,
              strict: false,
            });
            res.statusCode = 200;
            res.setHeader("Content-Type", "application/json; charset=utf-8");
            res.end(JSON.stringify(index));
          } catch (err) {
            next(err);
          }
          return;
        }

        if (pathname === prefix) {
          res.statusCode = 302;
          res.setHeader(
            "Location",
            `${resolvedBase}${prefix.slice(1)}/${parsed.search}`
          );
          res.end();
          return;
        }

        const lastSegment = pathname.split("/").pop() ?? "";
        if (lastSegment.includes(".") && lastSegment !== "index.html") {
          next();
          return;
        }

        const manifest = loadNavManifest(rootDir, locale);
        const pages = flattenPages(manifest);
        const slugSet = new Set(pages.map((p) => p.slug));

        const cleanPath = pathname.replace(/\/index\.html$/, "/");
        if (!cleanPath.endsWith("/")) {
          const candidateSlug = cleanPath.slice(`${prefix}/`.length);
          if (slugSet.has(candidateSlug)) {
            res.statusCode = 302;
            res.setHeader(
              "Location",
              `${resolvedBase}${prefix.slice(1)}/${candidateSlug}/${parsed.search}`
            );
            res.end();
            return;
          }
        }

        const relSlug = cleanPath
          .slice(`${prefix}/`.length)
          .replace(/\/+$/, "");

        const isRootIndex = relSlug === "";
        const targetSlug = isRootIndex ? manifest.defaultSlug : relSlug;

        if (!slugSet.has(targetSlug)) {
          next();
          return;
        }

        try {
          const html = renderDocPageHtml({
            rootDir,
            base: resolvedBase,
            locale,
            slug: targetSlug,
            isRootIndex,
            strict: false,
          });
          const transformed = await server.transformIndexHtml(rawUrl, html);
          res.statusCode = 200;
          res.setHeader("Content-Type", "text/html; charset=utf-8");
          res.end(transformed);
        } catch (err) {
          next(err);
        }
      });
    },

    handleHotUpdate({ file, server }) {
      if (file.startsWith(contentDir) || file === templateFile) {
        virtualEntries = buildVirtualEntries(rootDir);
        server.ws.send({ type: "full-reload" });
        return [];
      }
      return undefined;
    },
  };
}
