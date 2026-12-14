export function emailAuthEnabled(env = import.meta.env) {
  return env?.VITE_PYCLASS_EMAIL_AUTH === "true";
}

export function safeEmailAuthNext(value, origin) {
  const fallback = "/dashboard/classes";
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") ||
      /[\\\u0000-\u0020\u007f]/u.test(value)) return fallback;
  try {
    const url = new URL(value, origin);
    if (url.origin !== origin || /^\/(?:login|auth)(?:\/|$)/i.test(url.pathname)) return fallback;
    return url.pathname + url.search + url.hash;
  } catch {
    return fallback;
  }
}

export function emailAuthTarget(origin, intent) {
  return new URL(intent === "recovery" ? "/auth/password-reset" : "/auth/email-confirm", origin).href;
}

export function emailRegistrationFields({ email, displayName, password, origin }) {
  return {
    email: email.trim(),
    password,
    options: {
      emailRedirectTo: emailAuthTarget(origin, "signup"),
      data: { full_name: displayName.trim() },
    },
  };
}

export function readEmailAuthToken(hash) {
  const tokenHash = new URLSearchParams(hash.replace(/^#/, "")).get("token_hash");
  return typeof tokenHash === "string" && /^[A-Za-z0-9_-]{32,256}$/.test(tokenHash) ? tokenHash : null;
}
