import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { AlertCircle, CheckCircle2, ArrowLeft, Mail } from "lucide-react";
import { AuthLayout } from "../layouts/Layouts";
import { Button, Field, Input, PasswordInput } from "../components/ui";
import { useAuth, useToast } from "../context/AppContext";
import { ApiError, Auth } from "../lib/api";

const emailOk = e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim());
const pwIssue = p =>
  p.length < 8 ? "Use at least 8 characters." : !/[A-Za-z]/.test(p) || !/\d/.test(p) ? "Use letters and at least one number." : undefined;

function fromApi(err) {
  if (err instanceof ApiError) {
    const fields = {};
    for (const [k, v] of Object.entries(err.details || {})) fields[k] = v?.[0];
    return { message: err.message, fields };
  }
  return { message: "Something went wrong. Please try again.", fields: {} };
}

function FormError({ message }) {
  return message ? (
    <div className="alert alert-error" role="alert">
      <AlertCircle />
      <span>{message}</span>
    </div>
  ) : null;
}

const safeNext = n => (n && n.startsWith("/") && !n.startsWith("//") ? n : "/app");

export function SignIn() {
  const { signin } = useAuth();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState();
  const [busy, setBusy] = useState(false);

  const submit = async e => {
    e.preventDefault();
    const errs = {
      email: emailOk(email) ? undefined : "Enter a valid email address.",
      password: password ? undefined : "Enter your password."
    };
    setErrors(errs);
    if (errs.email || errs.password) return;
    setBusy(true);
    setFormError(undefined);
    try {
      await signin(email.trim(), password);
      nav(safeNext(params.get("next")), { replace: true });
    } catch (err) {
      const { message, fields } = fromApi(err);
      setFormError(message);
      setErrors(fields);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout>
      <form className="auth-form" onSubmit={submit} noValidate>
        <div>
          <h1>Welcome back</h1>
          <p className="sub">Sign in to get back to your blueprints.</p>
        </div>
        <FormError message={formError} />
        <Field label="Email" error={errors.email}>
          {id => (
            <Input
              id={id}
              type="email"
              autoComplete="email"
              autoFocus
              value={email}
              onChange={e => setEmail(e.target.value)}
              invalid={!!errors.email}
              placeholder="you@company.com"
            />
          )}
        </Field>
        <Field
          label="Password"
          error={errors.password}
          aside={
            <Link to="/forgot-password" style={{ fontSize: 12 }}>
              Forgot password?
            </Link>
          }
        >
          {id => (
            <PasswordInput
              id={id}
              autoComplete="current-password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              invalid={!!errors.password}
            />
          )}
        </Field>
        <Button type="submit" variant="primary" size="lg" block loading={busy}>
          Sign in
        </Button>
        <p className="muted" style={{ textAlign: "center" }}>
          New to InfraMind? <Link to="/signup">Create an account</Link>
        </p>
        <p className="faint" style={{ textAlign: "center", fontSize: 12 }}>
          Just looking? <Link to="/demo/commerceflow">Open an example</Link>
        </p>
      </form>
    </AuthLayout>
  );
}

export function SignUp() {
  const { signup } = useAuth();
  const toast = useToast();
  const nav = useNavigate();
  const [form, setForm] = useState({ displayName: "", email: "", password: "" });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState();
  const [busy, setBusy] = useState(false);
  const set = k => e => setForm(f => ({ ...f, [k]: e.target.value }));

  const submit = async e => {
    e.preventDefault();
    const errs = { email: emailOk(form.email) ? undefined : "Enter a valid email address.", password: pwIssue(form.password) };
    setErrors(errs);
    if (errs.email || errs.password) return;
    setBusy(true);
    setFormError(undefined);
    try {
      await signup(form.email.trim(), form.password, form.displayName.trim() || undefined);
      toast("success", "Account created", "Welcome to InfraMind.");
      nav("/app", { replace: true });
    } catch (err) {
      const { message, fields } = fromApi(err);
      setFormError(message);
      setErrors(fields);
    } finally {
      setBusy(false);
    }
  };
  const strength = form.password
    ? Math.min(
        4,
        [
          form.password.length >= 8,
          /\d/.test(form.password) && /[A-Za-z]/.test(form.password),
          form.password.length >= 12,
          /[^A-Za-z0-9]/.test(form.password)
        ].filter(Boolean).length
      )
    : 0;

  return (
    <AuthLayout>
      <form className="auth-form" onSubmit={submit} noValidate>
        <div>
          <h1>Create your account</h1>
          <p className="sub">Free, and your blueprints stay private to you.</p>
        </div>
        <FormError message={formError} />
        <Field label="Name" hint="Optional. Shown on versions you save.">
          {id => <Input id={id} autoComplete="name" value={form.displayName} onChange={set("displayName")} placeholder="Ada Lovelace" />}
        </Field>
        <Field label="Email" error={errors.email}>
          {id => (
            <Input
              id={id}
              type="email"
              autoComplete="email"
              value={form.email}
              onChange={set("email")}
              invalid={!!errors.email}
              placeholder="you@company.com"
            />
          )}
        </Field>
        <Field label="Password" error={errors.password} hint="At least 8 characters with letters and a number.">
          {id => (
            <PasswordInput
              id={id}
              autoComplete="new-password"
              value={form.password}
              onChange={set("password")}
              invalid={!!errors.password}
            />
          )}
        </Field>
        {form.password && (
          <div className="row" style={{ gap: 4 }} aria-label={`Password strength ${strength} of 4`}>
            {[0, 1, 2, 3].map(i => (
              <span
                key={i}
                style={{
                  flex: 1,
                  height: 3,
                  borderRadius: 3,
                  background:
                    i < strength ? (strength < 2 ? "var(--error)" : strength < 3 ? "var(--warning)" : "var(--success)") : "var(--surface-2)"
                }}
              />
            ))}
          </div>
        )}
        <Button type="submit" variant="primary" size="lg" block loading={busy}>
          Create account
        </Button>
        <p className="muted" style={{ textAlign: "center" }}>
          Already have an account? <Link to="/signin">Sign in</Link>
        </p>
      </form>
    </AuthLayout>
  );
}

export function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState();
  const [sent, setSent] = useState();
  const [busy, setBusy] = useState(false);
  const submit = async e => {
    e.preventDefault();
    if (!emailOk(email)) return setError("Enter a valid email address.");
    setBusy(true);
    setError(undefined);
    try {
      const r = await Auth.forgot(email.trim());
      setSent(r.message);
    } catch (err) {
      setError(fromApi(err).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <AuthLayout>
      <form className="auth-form" onSubmit={submit} noValidate>
        <Link to="/signin" className="row muted" style={{ gap: 6, fontSize: 13 }}>
          <ArrowLeft width={14} />
          Back to sign in
        </Link>
        <div>
          <h1>Reset your password</h1>
          <p className="sub">We’ll send a one-time link that expires in 30 minutes.</p>
        </div>
        {sent ? (
          <div className="alert alert-success" role="status">
            <Mail />
            <span>
              {sent}
              <br />
              <span className="faint" style={{ fontSize: 12 }}>
                Running locally without an email provider? The link is printed in the API server log.
              </span>
            </span>
          </div>
        ) : (
          <>
            <FormError message={error} />
            <Field label="Email">
              {id => (
                <Input
                  id={id}
                  type="email"
                  autoComplete="email"
                  autoFocus
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  invalid={!!error}
                  placeholder="you@company.com"
                />
              )}
            </Field>
            <Button type="submit" variant="primary" size="lg" block loading={busy}>
              Send reset link
            </Button>
          </>
        )}
      </form>
    </AuthLayout>
  );
}

export function ResetPassword() {
  const [params] = useSearchParams();
  const token = params.get("token") || "";
  const nav = useNavigate();
  const toast = useToast();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState();
  const [busy, setBusy] = useState(false);
  const submit = async e => {
    e.preventDefault();
    const errs = { password: pwIssue(password), confirm: password === confirm ? undefined : "Passwords do not match." };
    setErrors(errs);
    if (errs.password || errs.confirm) return;
    setBusy(true);
    setFormError(undefined);
    try {
      await Auth.reset(token, password);
      toast("success", "Password updated", "Sign in with your new password.");
      nav("/signin");
    } catch (err) {
      const r = fromApi(err);
      setFormError(r.message);
      setErrors(r.fields);
    } finally {
      setBusy(false);
    }
  };
  return (
    <AuthLayout>
      <form className="auth-form" onSubmit={submit} noValidate>
        <div>
          <h1>Choose a new password</h1>
          <p className="sub">All other sessions will be signed out.</p>
        </div>
        {!token && (
          <div className="alert alert-warning">
            <AlertCircle />
            <span>This page needs the link from your reset email.</span>
          </div>
        )}
        <FormError message={formError} />
        <Field label="New password" error={errors.password}>
          {id => (
            <PasswordInput
              id={id}
              autoComplete="new-password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              invalid={!!errors.password}
            />
          )}
        </Field>
        <Field label="Confirm password" error={errors.confirm}>
          {id => (
            <PasswordInput
              id={id}
              autoComplete="new-password"
              value={confirm}
              onChange={e => setConfirm(e.target.value)}
              invalid={!!errors.confirm}
            />
          )}
        </Field>
        <Button type="submit" variant="primary" size="lg" block loading={busy} disabled={!token} icon={<CheckCircle2 />}>
          Update password
        </Button>
      </form>
    </AuthLayout>
  );
}
