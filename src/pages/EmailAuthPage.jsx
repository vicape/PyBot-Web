import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { getSupabase, getNativeEmailRecovery, clearNativeEmailRecovery } from "../supabaseClient.js";
import { emailAuthEnabled, emailAuthTarget, emailRegistrationFields, readEmailAuthToken, safeEmailAuthNext } from "../platform/emailAuth.js";
import "../styles/email-auth.css";

const HOME = "/dashboard/classes";
const ORIGIN = () => window.location.origin;
const MODES = {
  login: { title: "Ingresá a PyClass", button: "Ingresar" },
  signup: { title: "Creá tu cuenta de PyClass", button: "Crear cuenta" },
  resend: { title: "Reenviá la confirmación", button: "Reenviar enlace" },
  forgot: { title: "Recuperá tu contraseña", button: "Enviar enlace" },
};
const CONFIRM_HINT = "Si corresponde, te va a llegar un correo para confirmar tu dirección. Revisá también Spam. Si ya entrás con Google, seguí usando Continuar con Google para acceder a tu cuenta.";
const FAIL = "No pudimos completar el pedido. Probá de nuevo en unos minutos.";

function Shell({ title, children }) {
  return <main className="email-auth">
    <section className="email-auth__card" aria-labelledby="email-auth-title">
      <img src="/branding/pyclass-logo.webp" alt="PyClass" width={150} height={50} />
      <h1 id="email-auth-title">{title}</h1>
      {children}
    </section>
  </main>;
}

function Notice({ error, message }) {
  return <>{error && <p className="email-auth__error" role="alert">{error}</p>}
    {message && <p className="email-auth__message" role="status">{message}</p>}</>;
}

export default function EmailAuthPage() {
  const { search } = useLocation();
  const params = new URLSearchParams(search);
  const mode = Object.hasOwn(MODES, params.get("mode")) ? params.get("mode") : "login";
  if (!emailAuthEnabled() || !getSupabase()) return <Shell title="Ingreso por correo no disponible"><Link to="/login">Volver al ingreso</Link></Shell>;
  return <EmailForm key={mode} mode={mode} next={safeEmailAuthNext(params.get("next"), ORIGIN())} />;
}

function EmailForm({ mode, next }) {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [unconfirmed, setUnconfirmed] = useState(false);
  const lock = useRef(false);
  const path = m => "/login/email?" + new URLSearchParams({mode:m, next});
  const loginPath = "/login?" + new URLSearchParams({next});
  const signup = mode === "signup";
  const login = mode === "login";

  async function submit(e) {
    e.preventDefault();
    if (lock.current) return;
    if (signup && !displayName.trim()) return setError("Escribí un nombre de usuario.");
    lock.current = true;
    setBusy(true); setError(""); setMessage(""); setUnconfirmed(false);
    try {
      const auth = getSupabase().auth;
      if (login) {
        const { data, error: err } = await auth.signInWithPassword({ email: email.trim(), password });
        if (err?.code === "email_not_confirmed") {
          setUnconfirmed(true);
          return setError("Antes de ingresar, confirmá tu correo.");
        }
        if (err || !data?.session) return setError("No pudimos iniciar sesión. Verificá el correo y la contraseña.");
        navigate(next, { replace: true });
        return;
      }
      if (signup) {
        try { sessionStorage.setItem("pyclass-email-next", next); } catch { /* storage unavailable */ }
        const {data, error: err} = await auth.signUp(emailRegistrationFields({ email, displayName, password, origin:ORIGIN() }));
        if (data?.session) {
          await auth.signOut({ scope:"local" });
          return setError("El alta por correo no está disponible en este momento.");
        }
        if (err && !["user_already_exists", "email_exists"].includes(err.code)) return setError(FAIL);
        setPassword("");
        return setMessage(CONFIRM_HINT);
      }
      if (mode === "resend") {
        const {error: err} = await auth.resend({ type:"signup", email:email.trim(), options:{emailRedirectTo:emailAuthTarget(ORIGIN(), "signup")} });
        if (err && !["user_not_found", "user_already_exists"].includes(err.code)) return setError(FAIL);
        return setMessage(CONFIRM_HINT);
      }
      const {error: err} = await auth.resetPasswordForEmail(email.trim(), {redirectTo:emailAuthTarget(ORIGIN(), "recovery")});
      if (err && err.code !== "user_not_found") return setError(FAIL);
      setMessage("Si corresponde, te va a llegar un correo para cambiar tu contraseña.");
    } catch { setError(FAIL); }
    finally { lock.current = false; setBusy(false); }
  }
  return <Shell title={MODES[mode].title}>
    {signup && <p>No necesitás una cuenta de Google ni pertenecer a una institución.</p>}
    <form onSubmit={submit} aria-busy={busy}>
      {signup && <label>Nombre de usuario <input autoComplete="nickname" maxLength={64} required value={displayName} onChange={e=>setDisplayName(e.target.value)} /></label>}
      <label>Correo electrónico <input autoComplete="email" type="email" maxLength={254} required value={email} onChange={e=>setEmail(e.target.value)} /></label>
      {(signup || login) && <label>Contraseña <input type="password" autoComplete={signup ? "new-password" : "current-password"} minLength={signup ? 12 : undefined} maxLength={72} required value={password} onChange={e=>setPassword(e.target.value)} />{signup && <small>Usá al menos 12 caracteres.</small>}</label>}
      <button type="submit" disabled={busy}>{busy ? "Un momento…" : MODES[mode].button}</button>
    </form>
    <Notice error={error} message={message} />
    <nav aria-label="Opciones de ingreso">
      {login ? <><Link to={path("signup")}>Crear cuenta</Link><Link to={path("forgot")}>Olvidé mi contraseña</Link></> : <Link to={path("login")}>Ingresar con correo</Link>}
      {(signup || unconfirmed) && <Link to={path("resend")}>Reenviar confirmación</Link>}
      <Link to={loginPath}>Volver al ingreso</Link>
    </nav>
  </Shell>;
}

export function EmailAuthLinkPage({ intent }) {
  const navigate = useNavigate();
  const { hash, search } = useLocation();
  const verification = useRef(null);
  const [status, setStatus] = useState("checking");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const recovery = intent === "recovery";
  useEffect(() => {
    let live = true;
    const callback = `${search}${hash}`;
    const query = new URLSearchParams(search);
    const code = query.get("code");
    const nativeSignup = !recovery && emailAuthEnabled() && !hash &&
      query.getAll("code").length === 1 && !query.has("error") && !query.has("error_code") &&
      /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(code ?? "");
    if (nativeSignup) {
      // The provider may already have verified the email, even on a different device.
      // A URL code alone never grants access; use normal password sign-in.
      const sb = getSupabase();
      const finish = () => {
        if (!live) return;
        if (new URLSearchParams(window.location.search).get("code") === code) {
          window.history.replaceState(window.history.state, "", window.location.pathname);
        }
        setStatus(sb ? "signin" : "invalid");
      };
      if (sb) sb.auth.getSession().then(finish, finish);
      else finish();
      return () => { live = false; };
    }
    if (verification.current?.callback !== callback) {
      setStatus("checking");
      const tokenHash = readEmailAuthToken(hash);
      const sb = emailAuthEnabled() && getSupabase();
      let promise = Promise.resolve(null);
      if (sb && tokenHash) {
        window.history.replaceState(window.history.state, "", window.location.pathname);
        promise = sb.auth.verifyOtp({ token_hash:tokenHash, type:recovery ? "recovery" : "signup" })
          .then(({data,error}) => error ? null : data?.session ?? null).catch(() => null);
      } else if (sb && recovery) {
        promise = getNativeEmailRecovery().then(session => {
          if (window.location.pathname === "/auth/password-reset") {
            window.history.replaceState(window.history.state, "", window.location.pathname);
          }
          return session;
        });
      }
      verification.current = {callback, promise};
    }
    verification.current.promise.then(session => {
      if (!live) return;
      if (!session) return setStatus("invalid");
      if (!recovery) {
        let next = HOME;
        try {
          next = safeEmailAuthNext(sessionStorage.getItem("pyclass-email-next"), ORIGIN());
          sessionStorage.removeItem("pyclass-email-next");
        } catch { /* storage unavailable */ }
        navigate(next, { replace:true });
        return;
      }
      setStatus("ready");
    });
    return () => { live = false; };
  }, [navigate, recovery, hash, search]);

  async function replacePassword(e) {
    e.preventDefault();
    if (status !== "ready" || lock.current) return;
    const verified = await verification.current?.promise;
    if (!verified?.user?.id || lock.current) return;
    lock.current = true;
    setBusy(true); setError("");
    try {
      const auth = getSupabase().auth;
      const {data} = await auth.getSession();
      if (data?.session?.user?.id !== verified.user.id) {
        setStatus("invalid");
        return;
      }
      const {error: err} = await auth.updateUser({password});
      if (err) return setError("No pudimos cambiar la contraseña. Probá otra contraseña de al menos 12 caracteres.");
      clearNativeEmailRecovery();
      navigate(HOME, {replace:true});
    } catch { setError(FAIL); }
    finally { lock.current = false; setBusy(false); }
  }

  return <Shell title={recovery ? "Elegí una contraseña nueva" : "Confirmá tu correo"}>
    {status === "checking" && <p role="status">Verificando el enlace…</p>}
    {status === "invalid" && <p role="alert">El enlace no es válido o venció. Pedí uno nuevo.</p>}
    {status === "signin" && <p role="status">Si confirmaste tu correo, ya podés <Link to="/login/email">ingresar con correo y contraseña</Link>.</p>}
    {status === "ready" && recovery && <form onSubmit={replacePassword} aria-busy={busy}>
      <label>Nueva contraseña <input type="password" autoComplete="new-password" minLength={12} maxLength={72} required value={password} onChange={e=>setPassword(e.target.value)} /></label>
      <button type="submit" disabled={busy}>{busy ? "Un momento…" : "Guardar contraseña"}</button>
    </form>}
    <Notice error={error} />
    <nav aria-label="Opciones de ingreso"><Link to={"/login/email?mode=" + (recovery ? "forgot" : "resend")}>Pedir un enlace nuevo</Link><Link to="/login">Volver al ingreso</Link></nav>
  </Shell>;
}
