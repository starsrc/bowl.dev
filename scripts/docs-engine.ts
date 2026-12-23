import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Marked, type Tokens } from "marked";

export type DocsLocale = "en" | "zh";

export const DOCS_LOCALES: DocsLocale[] = ["en", "zh"];

export interface DocsTab {
  id: string;
  label: string;
  firstSlug: string;
}

export interface DocsNavItem {
  slug: string;
  title: string;
  file: string;
}

export interface DocsNavGroup {
  id: string;
  tab: string;
  label: string;
  items: DocsNavItem[];
}

export interface DocsNavManifest {
  defaultSlug: string;
  tabs: DocsTab[];
  groups: DocsNavGroup[];
}

export interface TocEntry {
  level: 2 | 3;
  id: string;
  text: string;
}

export interface SearchIndexEntry {
  title: string;
  section: string;
  url: string;
  headings: string[];
  excerpt: string;
}

interface Frontmatter {
  title?: string;
  description?: string;
  lead?: string;
}

interface FlatPage {
  slug: string;
  title: string;
  file: string;
  groupId: string;
  groupLabel: string;
  tabId: string;
}

interface DocsUiStrings {
  htmlLang: string;
  siteTitleSuffix: string;
  defaultDescSuffix: string;
  skipToContent: string;
  homeAria: string;
  searchTriggerPlaceholder: string;
  searchMobilePlaceholder: string;
  searchDialogPlaceholder: string;
  searchAria: string;
  searchCloseAria: string;
  searchResultsAria: string;
  themeToggleAria: string;
  themeLightLabel: string;
  themeDarkLabel: string;
  themeSystemLabel: string;
  langMenuAria: string;
  mobileCtaLabel: string;
  breadcrumbRoot: string;
  tocHeading: string;
  tocAria: string;
  tocEmpty: string;
  bottomBarDocs: string;
  bottomBarDocsAria: string;
  bottomBarOutlineAria: string;
  navSheetTitle: string;
  navSheetCloseAria: string;
  outlineSheetTitle: string;
  outlineSheetCloseAria: string;
  helpTitle: string;
  helpDesc: string;
  helpIssuesBtn: string;
  helpFaqBtn: string;
  prevLabel: string;
  nextLabel: string;
  copyCodeLabel: string;
  tableRegionLabel: string;
  anchorPrefix: string;
  callouts: Record<string, string>;
}

const DOCS_UI_STRINGS: Record<DocsLocale, DocsUiStrings> = {
  en: {
    htmlLang: "en",
    siteTitleSuffix: "Bowl Docs",
    defaultDescSuffix: "Bowl documentation for sandboxes and durable disks.",
    skipToContent: "Skip to main content",
    homeAria: "Bowl.dev home",
    searchTriggerPlaceholder: "Search docs…",
    searchMobilePlaceholder: "Search docs",
    searchDialogPlaceholder: "Search Bowl docs…",
    searchAria: "Search documentation",
    searchCloseAria: "Close search",
    searchResultsAria: "Search results",
    themeToggleAria: "Change theme",
    themeLightLabel: "Light",
    themeDarkLabel: "Dark",
    themeSystemLabel: "System",
    langMenuAria: "Change language",
    mobileCtaLabel: "Get started",
    breadcrumbRoot: "Docs",
    tocHeading: "ON THIS PAGE",
    tocAria: "On this page",
    tocEmpty: "No subsections on this page.",
    bottomBarDocs: "Docs",
    bottomBarDocsAria: "Open documentation navigation",
    bottomBarOutlineAria: "Open page outline",
    navSheetTitle: "Documentation",
    navSheetCloseAria: "Close navigation",
    outlineSheetTitle: "On this page",
    outlineSheetCloseAria: "Close outline",
    helpTitle: "Still stuck?",
    helpDesc: "Check the FAQ and troubleshooting guide or open an issue on GitHub.",
    helpIssuesBtn: "GitHub Issues",
    helpFaqBtn: "FAQ & Troubleshooting",
    prevLabel: "← Previous",
    nextLabel: "Next →",
    copyCodeLabel: "Copy code",
    tableRegionLabel: "Data table",
    anchorPrefix: "Link to",
    callouts: {
      note: "Note",
      tip: "Tip",
      important: "Important",
      warning: "Warning",
      caution: "Caution",
    },
  },
  zh: {
    htmlLang: "zh-CN",
    siteTitleSuffix: "Bowl 文档",
    defaultDescSuffix: "Bowl 沙箱与持久化数据卷用户文档。",
    skipToContent: "跳到正文内容",
    homeAria: "返回 Bowl.dev 首页",
    searchTriggerPlaceholder: "搜索文档…",
    searchMobilePlaceholder: "搜索文档…",
    searchDialogPlaceholder: "搜索文档…",
    searchAria: "搜索文档",
    searchCloseAria: "关闭搜索",
    searchResultsAria: "搜索结果",
    themeToggleAria: "切换主题",
    themeLightLabel: "浅色",
    themeDarkLabel: "深色",
    themeSystemLabel: "跟随系统",
    langMenuAria: "切换语言",
    mobileCtaLabel: "开始使用",
    breadcrumbRoot: "文档",
    tocHeading: "本页大纲",
    tocAria: "本页大纲",
    tocEmpty: "本页没有子章节。",
    bottomBarDocs: "目录",
    bottomBarDocsAria: "打开文档目录",
    bottomBarOutlineAria: "打开本页大纲",
    navSheetTitle: "文档目录",
    navSheetCloseAria: "关闭文档目录",
    outlineSheetTitle: "本页大纲",
    outlineSheetCloseAria: "关闭本页大纲",
    helpTitle: "仍然遇到问题？",
    helpDesc: "查看常见问题与排查指南，或在 GitHub 提交 Issue。",
    helpIssuesBtn: "GitHub Issues",
    helpFaqBtn: "常见问题与排查",
    prevLabel: "← 上一篇",
    nextLabel: "下一篇 →",
    copyCodeLabel: "复制代码",
    tableRegionLabel: "数据表格",
    anchorPrefix: "跳转到",
    callouts: {
      note: "说明",
      tip: "提示",
      important: "重要",
      warning: "注意",
      caution: "警告",
    },
  },
};

const COMMENT_HASH_LANGS = new Set([
  "",
  "sh",
  "bash",
  "zsh",
  "shell",
  "yaml",
  "yml",
  "toml",
  "ini",
  "conf",
  "python",
  "py",
  "dockerfile",
  "systemd",
]);

const COMMENT_SLASH_LANGS = new Set([
  "go",
  "js",
  "ts",
  "javascript",
  "typescript",
  "jsonc",
  "c",
  "cpp",
  "rust",
  "css",
]);

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function unescapeHtmlEntities(value: string): string {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function stripTags(html: string): string {
  return unescapeHtmlEntities(html.replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeBase(base: string): string {
  if (!base || base === "/") return "/";
  const withLeading = base.startsWith("/") ? base : `/${base}`;
  return withLeading.endsWith("/") ? withLeading : `${withLeading}/`;
}

export function localeRoutePrefix(locale: DocsLocale): string {
  return locale === "zh" ? "zh/docs" : "docs";
}

export function docUrl(
  base: string,
  slug: string,
  locale: DocsLocale = "en"
): string {
  const cleanBase = normalizeBase(base);
  const prefix = localeRoutePrefix(locale);
  const cleanSlug = slug.replace(/^\/+|\/+$/g, "");
  return cleanSlug ? `${cleanBase}${prefix}/${cleanSlug}/` : `${cleanBase}${prefix}/`;
}

export function searchIndexUrl(base: string, locale: DocsLocale): string {
  const cleanBase = normalizeBase(base);
  return `${cleanBase}${localeRoutePrefix(locale)}/search-index.json`;
}

export function loadNavManifest(
  rootDir: string,
  locale: DocsLocale = "en"
): DocsNavManifest {
  const navPath = resolve(rootDir, "content/docs", locale, "nav.json");
  const raw = readFileSync(navPath, "utf-8");
  return JSON.parse(raw) as DocsNavManifest;
}

export function flattenPages(manifest: DocsNavManifest): FlatPage[] {
  const pages: FlatPage[] = [];
  for (const group of manifest.groups) {
    for (const item of group.items) {
      pages.push({
        slug: item.slug,
        title: item.title,
        file: item.file,
        groupId: group.id,
        groupLabel: group.label,
        tabId: group.tab,
      });
    }
  }
  return pages;
}

function parseFrontmatter(raw: string): { data: Frontmatter; body: string } {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) {
    return { data: {}, body: raw };
  }

  const [, yamlBlock, body] = match;
  const data: Frontmatter = {};
  const lines = yamlBlock.split(/\r?\n/);

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const kv = line.match(/^(title|description|lead)\s*:\s*(.*)$/);
    if (!kv) continue;

    const key = kv[1] as keyof Frontmatter;
    let val = kv[2].trim();

    if (val === ">" || val === "|") {
      const folded: string[] = [];
      while (i + 1 < lines.length && /^\s+/.test(lines[i + 1])) {
        i += 1;
        folded.push(lines[i].trim());
      }
      val = folded.join(" ").trim();
    } else if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1).replace(/\\"/g, '"');
    }

    data[key] = val;
  }

  return { data, body };
}

function slugifyHeading(text: string, counts: Map<string, number>): string {
  const baseSlug =
    text
      .toLowerCase()
      .normalize("NFKC")
      .replace(/[^\p{L}\p{N}\s-]/gu, "")
      .trim()
      .replace(/[\s_-]+/g, "-")
      .replace(/^-+|-+$/g, "") || "section";

  const seen = counts.get(baseSlug) ?? 0;
  counts.set(baseSlug, seen + 1);
  return seen === 0 ? baseSlug : `${baseSlug}-${seen + 1}`;
}

function highlightCode(text: string, lang: string): string {
  const cleanLang = lang.trim().toLowerCase().split(/\s+/)[0] ?? "";
  const useHash = COMMENT_HASH_LANGS.has(cleanLang);
  const useSlash = COMMENT_SLASH_LANGS.has(cleanLang);

  return text
    .split("\n")
    .map((line) => {
      const escaped = escapeHtml(line);
      if (useHash && /^\s*#/.test(line)) {
        return `<span class="tok-cmt">${escaped}</span>`;
      }
      if (useSlash && /^\s*\/\//.test(line)) {
        return `<span class="tok-cmt">${escaped}</span>`;
      }
      return escaped;
    })
    .join("\n");
}

function rewriteHref(href: string, base: string): string {
  if (!href) return "";
  if (
    href.startsWith("/docs/") ||
    href === "/docs" ||
    href.startsWith("/zh/docs/") ||
    href === "/zh/docs"
  ) {
    const cleanBase = normalizeBase(base);
    return `${cleanBase}${href.slice(1)}`;
  }
  return href;
}

function renderMarkdown(
  body: string,
  base: string,
  strings: DocsUiStrings
): { html: string; toc: TocEntry[]; plainText: string } {
  const toc: TocEntry[] = [];
  const slugCounts = new Map<string, number>();
  let codeCounter = 0;

  const instance = new Marked({
    gfm: true,
    breaks: false,
  });

  instance.use({
    renderer: {
      heading({ tokens, depth }: Tokens.Heading): string {
        const innerHtml = this.parser.parseInline(tokens);
        const plain = stripTags(innerHtml);
        const id = slugifyHeading(plain, slugCounts);

        if (depth === 2 || depth === 3) {
          toc.push({ level: depth, id, text: plain });
        }

        const anchor =
          depth >= 2 && depth <= 4
            ? `<a class="docs-anchor" href="#${id}" aria-label="${escapeHtml(`${strings.anchorPrefix} ${plain}`)}">#</a>`
            : "";

        return `<h${depth} id="${id}" tabindex="-1">${innerHtml}${anchor}</h${depth}>\n`;
      },

      code({ text, lang }: Tokens.Code): string {
        codeCounter += 1;
        const codeId = `docs-code-${codeCounter}`;
        const cleanLang = (lang ?? "").trim().toLowerCase().split(/\s+/)[0] ?? "";
        const highlighted = highlightCode(text.replace(/\n$/, ""), cleanLang);
        const langAttr = cleanLang ? ` data-lang="${escapeHtml(cleanLang)}"` : "";
        const copyLabel =
          strings.htmlLang === "en" && cleanLang
            ? `Copy ${cleanLang} code`
            : strings.copyCodeLabel;

        return [
          `<div class="docs-code copyable"${langAttr}>`,
          `  <div class="docs-code__copy copy-control">`,
          `    <button type="button" class="docs-copy-btn copy-btn" command="--copy" commandfor="${codeId}" aria-label="${escapeHtml(copyLabel)}">`,
          `      <svg class="copy-btn__icon copy-btn__icon--copy" width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">`,
          `        <rect x="5" y="5" width="8.5" height="8.5" rx="1.5" stroke="currentColor" stroke-width="1.4" />`,
          `        <path d="M3 10.5H2.5C1.95 10.5 1.5 10.05 1.5 9.5V3C1.5 2.45 1.95 2 2.5 2H9C9.55 2 10 2.45 10 3V3.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />`,
          `      </svg>`,
          `      <svg class="copy-btn__icon copy-btn__icon--check" width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">`,
          `        <path d="M3.2 8.4L6.4 11.6L13 4.6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />`,
          `      </svg>`,
          `    </button>`,
          `    <span class="copy-status copy-status--dark" role="status"></span>`,
          `  </div>`,
          `  <pre class="docs-code__pre" tabindex="0"><code id="${codeId}">${highlighted}</code></pre>`,
          `</div>\n`,
        ].join("\n");
      },

      table(token: Tokens.Table): string {
        const headerCells = token.header
          .map((cell) => {
            const align = cell.align ? ` style="text-align:${cell.align}"` : "";
            return `<th scope="col"${align}>${this.parser.parseInline(cell.tokens)}</th>`;
          })
          .join("");

        const bodyRows = token.rows
          .map((row) => {
            const cells = row
              .map((cell) => {
                const align = cell.align ? ` style="text-align:${cell.align}"` : "";
                return `<td${align}>${this.parser.parseInline(cell.tokens)}</td>`;
              })
              .join("");
            return `<tr>${cells}</tr>`;
          })
          .join("\n");

        return [
          `<div class="docs-table-wrap" tabindex="0" role="region" aria-label="${escapeHtml(strings.tableRegionLabel)}">`,
          `  <table>`,
          `    <thead><tr>${headerCells}</tr></thead>`,
          `    <tbody>${bodyRows}</tbody>`,
          `  </table>`,
          `</div>\n`,
        ].join("\n");
      },

      blockquote({ tokens }: Tokens.Blockquote): string {
        const firstToken = tokens[0];
        if (firstToken && firstToken.type === "paragraph") {
          const para = firstToken as Tokens.Paragraph;
          const markerMatch = para.text.match(
            /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:\r?\n|\s+|$)/i
          );
          if (markerMatch) {
            const kind = markerMatch[1].toLowerCase();
            const label = strings.callouts[kind] ?? strings.callouts.note;
            const remainder = para.text.slice(markerMatch[0].length);
            const restTokens = tokens.slice(1);
            const parts: string[] = [];
            if (remainder.trim()) {
              parts.push(`<p>${instance.parseInline(remainder, { async: false })}</p>`);
            }
            if (restTokens.length > 0) {
              parts.push(this.parser.parse(restTokens));
            }
            return [
              `<aside class="docs-callout docs-callout--${kind}" aria-label="${escapeHtml(label)}">`,
              `  <p class="docs-callout__title">${escapeHtml(label)}</p>`,
              `  <div class="docs-callout__body">${parts.join("\n")}</div>`,
              `</aside>\n`,
            ].join("\n");
          }
        }
        return `<blockquote>${this.parser.parse(tokens)}</blockquote>\n`;
      },

      link({ href, title, tokens }: Tokens.Link): string {
        const resolvedHref = rewriteHref(href ?? "", base);
        const text = this.parser.parseInline(tokens);
        const titleAttr = title ? ` title="${escapeHtml(title)}"` : "";
        const isExternal = /^https?:\/\//i.test(resolvedHref);
        const extAttrs = isExternal ? ` target="_blank" rel="noopener noreferrer"` : "";
        return `<a href="${escapeHtml(resolvedHref)}"${titleAttr}${extAttrs}>${text}</a>`;
      },
    },
  });

  const html = instance.parse(body, { async: false });
  const plainText = stripTags(html);
  return { html, toc, plainText };
}

function renderTopTabs(
  manifest: DocsNavManifest,
  activeTabId: string,
  base: string,
  locale: DocsLocale
): string {
  return manifest.tabs
    .map((tab) => {
      const active = tab.id === activeTabId;
      const href = docUrl(base, tab.firstSlug, locale);
      const cls = active ? "docs-tab is-active" : "docs-tab";
      const aria = active ? ' aria-current="true"' : "";
      return `<a class="${cls}" href="${escapeHtml(href)}"${aria}>${escapeHtml(tab.label)}</a>`;
    })
    .join("\n");
}

function renderSidebarGroups(
  manifest: DocsNavManifest,
  activeSlug: string,
  base: string,
  locale: DocsLocale,
  variant: "desktop" | "mobile"
): string {
  const groupCls = variant === "desktop" ? "docs-nav-group" : "docs-sheet-group";
  const labelCls =
    variant === "desktop" ? "docs-nav-group__label" : "docs-sheet-group__label";
  const linkCls = variant === "desktop" ? "docs-nav-link" : "docs-sheet-link";

  return manifest.groups
    .map((group) => {
      const itemsHtml = group.items
        .map((item) => {
          const active = item.slug === activeSlug;
          const href = docUrl(base, item.slug, locale);
          const aria = active ? ' aria-current="page"' : "";
          const activeCls = active ? " is-active" : "";
          return `<li><a class="${linkCls}${activeCls}" href="${escapeHtml(href)}"${aria}>${escapeHtml(item.title)}</a></li>`;
        })
        .join("\n");

      return [
        `<div class="${groupCls}">`,
        `  <p class="${labelCls}">${escapeHtml(group.label)}</p>`,
        `  <ul class="docs-nav-group__list" role="list">`,
        itemsHtml,
        `  </ul>`,
        `</div>`,
      ].join("\n");
    })
    .join("\n");
}

function renderBreadcrumbs(
  page: FlatPage,
  manifest: DocsNavManifest,
  base: string,
  locale: DocsLocale,
  strings: DocsUiStrings
): string {
  const docsHome = docUrl(base, manifest.defaultSlug, locale);
  const group = manifest.groups.find((g) => g.id === page.groupId);
  const groupFirstSlug = group?.items[0]?.slug ?? page.slug;
  const groupUrl = docUrl(base, groupFirstSlug, locale);

  const items: string[] = [
    `<li><a href="${escapeHtml(docsHome)}">${escapeHtml(strings.breadcrumbRoot)}</a></li>`,
    `<li class="docs-breadcrumbs__sep" aria-hidden="true">/</li>`,
  ];

  if (page.groupLabel.toLowerCase() !== page.title.toLowerCase()) {
    items.push(
      `<li><a href="${escapeHtml(groupUrl)}">${escapeHtml(page.groupLabel)}</a></li>`,
      `<li class="docs-breadcrumbs__sep" aria-hidden="true">/</li>`
    );
  }

  items.push(`<li><span aria-current="page">${escapeHtml(page.title)}</span></li>`);
  return items.join("\n");
}

function renderTocLinks(toc: TocEntry[], variant: "desktop" | "mobile"): string {
  if (toc.length === 0) return "";
  return toc
    .map((entry, idx) => {
      const levelCls = entry.level === 3 ? " is-nested" : "";
      const initialCls = variant === "mobile" && idx === 0 ? " target-current" : "";
      const aria = idx === 0 ? ' aria-current="true"' : "";
      const cls =
        variant === "desktop"
          ? `docs-toc__link${levelCls}`
          : `docs-sheet-link docs-outline-link${levelCls}${initialCls}`;
      return `<a class="${cls}" href="#${escapeHtml(entry.id)}"${aria}>${escapeHtml(entry.text)}</a>`;
    })
    .join("\n");
}

function renderPagination(
  pages: FlatPage[],
  index: number,
  base: string,
  locale: DocsLocale,
  strings: DocsUiStrings
): string {
  const prev = index > 0 ? pages[index - 1] : null;
  const next = index < pages.length - 1 ? pages[index + 1] : null;
  if (!prev && !next) return "";

  const prevHtml = prev
    ? `<a class="docs-page-card docs-page-card--prev" href="${escapeHtml(docUrl(base, prev.slug, locale))}">
        <span class="docs-page-card__dir">${escapeHtml(strings.prevLabel)}</span>
        <span class="docs-page-card__title">${escapeHtml(prev.title)}</span>
      </a>`
    : `<div class="docs-page-card--spacer" aria-hidden="true"></div>`;

  const nextHtml = next
    ? `<a class="docs-page-card docs-page-card--next" href="${escapeHtml(docUrl(base, next.slug, locale))}">
        <span class="docs-page-card__dir">${escapeHtml(strings.nextLabel)}</span>
        <span class="docs-page-card__title">${escapeHtml(next.title)}</span>
      </a>`
    : "";

  return `<nav class="docs-pagination" aria-label="Pagination">\n${prevHtml}\n${nextHtml}\n</nav>`;
}

function readMarkdownForPage(
  rootDir: string,
  locale: DocsLocale,
  page: FlatPage,
  strict: boolean
): { data: Frontmatter; body: string } {
  const mdPath = resolve(rootDir, "content/docs", locale, page.file);
  if (!existsSync(mdPath)) {
    if (strict) {
      throw new Error(
        `[bowl-docs] Missing markdown file referenced by nav.json: content/docs/${locale}/${page.file}`
      );
    }
    return {
      data: {
        title: page.title,
        description:
          locale === "zh"
            ? `${page.title} 文档页面。`
            : `Documentation page for ${page.title}.`,
        lead:
          locale === "zh"
            ? "该文档页面正在编写中。"
            : "This documentation page is being written.",
      },
      body: `> [!NOTE]\n> Content for \`content/docs/${locale}/${page.file}\` has not been created yet.\n`,
    };
  }
  return parseFrontmatter(readFileSync(mdPath, "utf-8"));
}

export function validateDocsFiles(
  rootDir: string,
  locale: DocsLocale = "en"
): void {
  const manifest = loadNavManifest(rootDir, locale);
  const pages = flattenPages(manifest);
  const missing: string[] = [];

  for (const page of pages) {
    const mdPath = resolve(rootDir, "content/docs", locale, page.file);
    if (!existsSync(mdPath)) {
      missing.push(`content/docs/${locale}/${page.file}`);
    }
  }

  if (missing.length > 0) {
    throw new Error(
      `[bowl-docs] Cannot build ${locale} docs: missing ${missing.length} markdown file(s) declared in content/docs/${locale}/nav.json:\n  - ${missing.join("\n  - ")}`
    );
  }
}

export function renderDocPageHtml(options: {
  rootDir: string;
  base: string;
  locale: DocsLocale;
  slug: string;
  isRootIndex?: boolean;
  strict: boolean;
}): string {
  const { rootDir, locale, slug, isRootIndex = false, strict } = options;
  const base = normalizeBase(options.base);
  const strings = DOCS_UI_STRINGS[locale];
  const manifest = loadNavManifest(rootDir, locale);
  const pages = flattenPages(manifest);
  const resolvedSlug = slug || manifest.defaultSlug;
  const pageIdx = pages.findIndex((p) => p.slug === resolvedSlug);

  if (pageIdx === -1) {
    throw new Error(`[bowl-docs] Unknown ${locale} doc slug: "${resolvedSlug}"`);
  }

  const page = pages[pageIdx];
  const { data, body } = readMarkdownForPage(rootDir, locale, page, strict);
  const title = data.title || page.title;
  const description = data.description || `${title} — ${strings.defaultDescSuffix}`;
  const lead = data.lead || "";
  const { html: articleHtml, toc } = renderMarkdown(body, base, strings);

  const templatePath = resolve(rootDir, "src/docs/template.html");
  const template = readFileSync(templatePath, "utf-8");

  const leadBlock = lead
    ? `<p class="docs-lead">${escapeHtml(lead)}</p>\n<hr class="docs-lead-divider" />`
    : `<hr class="docs-lead-divider" />`;

  const tocDesktop = renderTocLinks(toc, "desktop");
  const tocMobile = renderTocLinks(toc, "mobile");
  const hasToc = toc.length > 0;
  const initialHeading = toc[0]?.text ?? title;

  const enAlternateUrl = docUrl(base, page.slug, "en");
  const zhAlternateUrl = docUrl(base, page.slug, "zh");
  const enSwitchUrl = isRootIndex ? docUrl(base, "", "en") : enAlternateUrl;
  const zhSwitchUrl = isRootIndex ? docUrl(base, "", "zh") : zhAlternateUrl;
  const canonicalUrl = docUrl(base, page.slug, locale);

  const headLinks = [
    isRootIndex
      ? `<link rel="canonical" href="${escapeHtml(canonicalUrl)}" />`
      : "",
    `<link rel="alternate" hreflang="en" href="${escapeHtml(enAlternateUrl)}" />`,
    `<link rel="alternate" hreflang="zh-Hans" href="${escapeHtml(zhAlternateUrl)}" />`,
  ]
    .filter(Boolean)
    .join("\n    ");

  const replacements: Record<string, string> = {
    "{{HTML_LANG}}": escapeHtml(strings.htmlLang),
    "{{LOCALE}}": escapeHtml(locale),
    "{{BASE}}": escapeHtml(base),
    "{{SEARCH_INDEX_URL}}": escapeHtml(searchIndexUrl(base, locale)),
    "{{PAGE_TITLE}}": escapeHtml(`${title} — ${strings.siteTitleSuffix}`),
    "{{META_DESCRIPTION}}": escapeHtml(description),
    "{{HEAD_LINKS}}": headLinks,
    "{{SKIP_TO_CONTENT}}": escapeHtml(strings.skipToContent),
    "{{HOME_URL}}": escapeHtml(base),
    "{{HOME_ARIA}}": escapeHtml(strings.homeAria),
    "{{QUICKSTART_URL}}": escapeHtml(docUrl(base, "quickstart", locale)),
    "{{FAQ_URL}}": escapeHtml(docUrl(base, "faq", locale)),
    "{{SEARCH_ARIA}}": escapeHtml(strings.searchAria),
    "{{SEARCH_PLACEHOLDER}}": escapeHtml(strings.searchTriggerPlaceholder),
    "{{SEARCH_MOBILE_PLACEHOLDER}}": escapeHtml(strings.searchMobilePlaceholder),
    "{{SEARCH_DIALOG_PLACEHOLDER}}": escapeHtml(strings.searchDialogPlaceholder),
    "{{SEARCH_CLOSE_ARIA}}": escapeHtml(strings.searchCloseAria),
    "{{SEARCH_RESULTS_ARIA}}": escapeHtml(strings.searchResultsAria),
    "{{THEME_TOGGLE_ARIA}}": escapeHtml(strings.themeToggleAria),
    "{{THEME_LIGHT_LABEL}}": escapeHtml(strings.themeLightLabel),
    "{{THEME_DARK_LABEL}}": escapeHtml(strings.themeDarkLabel),
    "{{THEME_SYSTEM_LABEL}}": escapeHtml(strings.themeSystemLabel),
    "{{LANG_MENU_ARIA}}": escapeHtml(strings.langMenuAria),
    "{{EN_URL}}": escapeHtml(enSwitchUrl),
    "{{ZH_URL}}": escapeHtml(zhSwitchUrl),
    "{{EN_CHECKED}}": locale === "en" ? "true" : "false",
    "{{ZH_CHECKED}}": locale === "zh" ? "true" : "false",
    "{{MOBILE_CTA_LABEL}}": escapeHtml(strings.mobileCtaLabel),
    "{{TOP_TABS}}": renderTopTabs(manifest, page.tabId, base, locale),
    "{{SIDEBAR_DESKTOP}}": renderSidebarGroups(
      manifest,
      page.slug,
      base,
      locale,
      "desktop"
    ),
    "{{SIDEBAR_MOBILE}}": renderSidebarGroups(
      manifest,
      page.slug,
      base,
      locale,
      "mobile"
    ),
    "{{BREADCRUMBS}}": renderBreadcrumbs(page, manifest, base, locale, strings),
    "{{H1_TITLE}}": escapeHtml(title),
    "{{LEAD_BLOCK}}": leadBlock,
    "{{ARTICLE_HTML}}": articleHtml,
    "{{HELP_TITLE}}": escapeHtml(strings.helpTitle),
    "{{HELP_DESC}}": escapeHtml(strings.helpDesc),
    "{{HELP_ISSUES_BTN}}": escapeHtml(strings.helpIssuesBtn),
    "{{HELP_FAQ_BTN}}": escapeHtml(strings.helpFaqBtn),
    "{{PAGINATION_HTML}}": renderPagination(pages, pageIdx, base, locale, strings),
    "{{TOC_CLASS}}": hasToc ? "docs-toc" : "docs-toc is-empty",
    "{{TOC_HEADING}}": escapeHtml(strings.tocHeading),
    "{{TOC_ARIA}}": escapeHtml(strings.tocAria),
    "{{TOC_DESKTOP}}": tocDesktop,
    "{{TOC_MOBILE}}":
      tocMobile || `<p class="docs-sheet__empty">${escapeHtml(strings.tocEmpty)}</p>`,
    "{{CURRENT_HEADING}}": escapeHtml(initialHeading),
    "{{OUTLINE_BTN_DISABLED}}": hasToc ? "" : " hidden",
    "{{BOTTOM_BAR_DOCS}}": escapeHtml(strings.bottomBarDocs),
    "{{BOTTOM_BAR_DOCS_ARIA}}": escapeHtml(strings.bottomBarDocsAria),
    "{{BOTTOM_BAR_OUTLINE_ARIA}}": escapeHtml(strings.bottomBarOutlineAria),
    "{{NAV_SHEET_TITLE}}": escapeHtml(strings.navSheetTitle),
    "{{NAV_SHEET_CLOSE_ARIA}}": escapeHtml(strings.navSheetCloseAria),
    "{{OUTLINE_SHEET_TITLE}}": escapeHtml(strings.outlineSheetTitle),
    "{{OUTLINE_SHEET_CLOSE_ARIA}}": escapeHtml(strings.outlineSheetCloseAria),
  };

  let output = template;
  for (const [token, value] of Object.entries(replacements)) {
    output = output.split(token).join(value);
  }
  return output;
}

export function buildSearchIndex(options: {
  rootDir: string;
  base: string;
  locale: DocsLocale;
  strict: boolean;
}): SearchIndexEntry[] {
  const { rootDir, locale, strict } = options;
  const base = normalizeBase(options.base);
  const strings = DOCS_UI_STRINGS[locale];
  const manifest = loadNavManifest(rootDir, locale);
  const pages = flattenPages(manifest);

  return pages.map((page) => {
    const { data, body } = readMarkdownForPage(rootDir, locale, page, strict);
    const title = data.title || page.title;
    const { toc, plainText } = renderMarkdown(body, base, strings);
    const excerptSource = data.description || data.lead || plainText;
    const excerpt =
      excerptSource.length > 180
        ? `${excerptSource.slice(0, 177).trimEnd()}…`
        : excerptSource;

    return {
      title,
      section: page.groupLabel,
      url: docUrl(base, page.slug, locale),
      headings: toc.map((h) => h.text),
      excerpt,
    };
  });
}
