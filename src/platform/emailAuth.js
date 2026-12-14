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

export function isNativeEmailRecoveryUrl(url) {
  if (!url || url.pathname !== "/auth/password-reset" || url.hash) return false;
  const q = url.searchParams;
  return q.getAll("code").length === 1 && !q.has("error") && !q.has("error_code") &&
    /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(q.get("code") ?? "");
}

// Trust a provider-confirmed recovery event, never a URL or pre-existing session.
export async function observeNativeEmailRecovery(auth, milliseconds = 3000) {
  let resolveEvent;
  const event = new Promise(resolve => { resolveEvent = resolve; });
  const { data: { subscription } } = auth.onAuthStateChange((kind, session) => {
    if (kind === "PASSWORD_RECOVERY" && session?.user?.id) resolveEvent(session);
  });
  let timer;
  try {
    const init = await auth.initialize();
    if (init?.error) return null;
    const session = await Promise.race([event, new Promise(resolve => {
      timer = setTimeout(() => resolve(null), milliseconds);
    })]);
    if (!session) return null;
    const { data, error } = await auth.getUser();
    return !error && data?.user?.id === session.user.id ? session : null;
  } catch { return null; }
  finally { clearTimeout(timer); subscription.unsubscribe(); }
}
