interface CommandEventLike extends Event {
  readonly command: string;
  readonly source: HTMLElement | null;
}

const resetTimers = new WeakMap<HTMLButtonElement, number>();
const lastMessages = new WeakMap<HTMLElement, string>();

function extractCopyText(target: HTMLElement): string {
  const codeLines = target.querySelectorAll<HTMLElement>(".code-src");
  if (codeLines.length > 0) {
    return Array.from(codeLines, (line) => line.textContent ?? "").join("\n");
  }
  return (target.textContent ?? "").trim();
}

async function writeClipboard(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }

  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  const ok = document.execCommand("copy");
  document.body.removeChild(textarea);
  if (!ok) {
    throw new Error("Copy command failed");
  }
}

function announceStatus(statusEl: HTMLElement | null, message: string): void {
  if (!statusEl) return;
  const previous = lastMessages.get(statusEl);
  const next = previous === message ? `${message}\u00A0` : message;
  lastMessages.set(statusEl, next);
  statusEl.textContent = next;
  statusEl.dataset.visible = "true";
}

async function handleCopy(btn: HTMLButtonElement, target: HTMLElement): Promise<void> {
  const text = extractCopyText(target);
  if (!text) return;

  const wrapper = btn.closest(".copy-control");
  const statusEl = wrapper?.querySelector<HTMLElement>('[role="status"]') ?? null;
  const labelEl = btn.querySelector<HTMLElement>(".copy-btn__label");

  if (labelEl && !btn.dataset.originalLabel) {
    btn.dataset.originalLabel = labelEl.textContent ?? "";
  }

  const priorTimer = resetTimers.get(btn);
  if (priorTimer !== undefined) {
    window.clearTimeout(priorTimer);
  }

  try {
    await writeClipboard(text);
    btn.dataset.copied = "true";
    if (labelEl) {
      labelEl.textContent = "Copied";
    }
    announceStatus(statusEl, "Copied");
  } catch {
    delete btn.dataset.copied;
    announceStatus(statusEl, "Copy failed");
  }

  const timerId = window.setTimeout(() => {
    delete btn.dataset.copied;
    if (labelEl && btn.dataset.originalLabel !== undefined) {
      labelEl.textContent = btn.dataset.originalLabel;
    }
    if (statusEl) {
      delete statusEl.dataset.visible;
      statusEl.textContent = "";
    }
    resetTimers.delete(btn);
  }, 2000);

  resetTimers.set(btn, timerId);
}

export function initCopyButtons(): void {
  // Native Invoker Commands (capture phase because command events do not bubble)
  document.addEventListener(
    "command",
    (event) => {
      const cmdEvent = event as CommandEventLike;
      if (cmdEvent.command !== "--copy") return;
      const source = cmdEvent.source;
      const target = cmdEvent.target;
      if (source instanceof HTMLButtonElement && target instanceof HTMLElement) {
        void handleCopy(source, target);
      }
    },
    true
  );

  // Fallback for browsers without CommandEvent
  if (!("CommandEvent" in window)) {
    document.addEventListener("click", (event) => {
      if (event.defaultPrevented) return;
      const el = event.target as HTMLElement | null;
      const btn = el?.closest<HTMLButtonElement>('button[command="--copy"]');
      if (!btn) return;
      const targetId = btn.getAttribute("commandfor");
      const target = targetId ? document.getElementById(targetId) : null;
      if (target) {
        void handleCopy(btn, target);
      }
    });
  }
}
