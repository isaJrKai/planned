type SentryEvent = any;

const EMAIL = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const PHONE = /(?<!\w)(?:\+?\d[\d\s().-]{7,}\d)(?!\w)/g;
const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b/gi;

function scrubText(value: unknown): unknown {
  if (typeof value !== "string") return value;
  return value
    .replace(EMAIL, "[email]")
    .replace(PHONE, "[phone]")
    .replace(UUID, "[id]");
}

function scrubUrl(value: unknown): unknown {
  if (typeof value !== "string") return undefined;
  try {
    const url = new URL(value);
    url.search = "";
    url.hash = "";
    url.pathname = url.pathname.replace(UUID, "[id]").replace(/\/\d{4,}(?=\/|$)/g, "/[id]");
    return url.toString();
  } catch {
    return scrubText(value);
  }
}

/**
 * Sentry receives diagnostics, never child profile fields, request bodies,
 * authentication headers, cookie values, user IDs or arbitrary breadcrumb data.
 */
export function scrubSentryEvent(event: SentryEvent): SentryEvent {
  if (!event || typeof event !== "object") return event;

  delete event.user;
  delete event.tags;
  delete event.extra;

  if (event.request) {
    const request: Record<string, unknown> = {};
    if (event.request.method) request.method = event.request.method;
    if (event.request.url) request.url = scrubUrl(event.request.url);
    event.request = request;
  }

  if (event.contexts) {
    const safeContexts: Record<string, unknown> = {};
    for (const key of ["os", "runtime", "browser"]) {
      if (event.contexts[key]) safeContexts[key] = event.contexts[key];
    }
    event.contexts = safeContexts;
  }

  if (Array.isArray(event.breadcrumbs)) {
    event.breadcrumbs = event.breadcrumbs.map((crumb: Record<string, unknown>) => ({
      timestamp: crumb.timestamp,
      type: crumb.type,
      category: crumb.category,
      level: crumb.level,
    }));
  }

  if (typeof event.transaction === "string") {
    event.transaction = scrubText(event.transaction);
  }
  if (typeof event.message === "string") {
    event.message = scrubText(event.message);
  }
  if (event.logentry) {
    event.logentry = { message: scrubText(event.logentry.message) };
  }
  if (event.exception?.values) {
    event.exception.values = event.exception.values.map((value: Record<string, unknown>) => ({
      type: value.type,
      value: scrubText(value.value),
      stacktrace: value.stacktrace,
    }));
  }

  return event;
}
