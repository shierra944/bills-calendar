"use strict";

/* Signing in and out, and keeping this device up to date. Does nothing while config.js is blank. */
const AUTH_MODES = {
  signin: { title: "Sign in to your bills", submit: "Sign in", email: true, password: "current-password" },
  signup: { title: "Create your account", submit: "Create account", email: true, password: "new-password" },
  forgot: { title: "Reset your password", submit: "Email me a reset link", email: true, password: "" },
  newpass: { title: "Choose a new password", submit: "Save new password", email: false, password: "new-password" },
};
let authMode = "signin";
let synced = false;

function showAuth(mode, message = "") {
  authMode = mode;
  const m = AUTH_MODES[mode];
  document.querySelectorAll("dialog[open]").forEach(d => d.close());
  $("app").hidden = true; $("loading").hidden = true; $("auth").hidden = false;
  $("auth-title").textContent = m.title;
  $("auth-submit").textContent = m.submit;
  $("auth-email-field").hidden = !m.email;
  $("auth-password-field").hidden = !m.password;
  $("auth-password").autocomplete = m.password || "off";
  $("auth-hint").hidden = m.password !== "new-password";
  document.querySelectorAll("[data-auth]").forEach(b => b.hidden = b.dataset.auth === mode || mode === "newpass");
  $("auth-error").textContent = "";
  $("auth-message").textContent = message;
}

function authProblem(error) {
  return {
    invalid_credentials: "That email and password don't match an account.",
    email_not_confirmed: "Confirm your email first, using the link we sent you.",
    user_already_exists: "That email already has an account. Sign in instead.",
    weak_password: "Use a longer password, at least 8 characters.",
    same_password: "Use a password that's different from your current one.",
    over_email_send_rate_limit: "Too many emails were sent. Wait an hour, then try again.",
    over_request_rate_limit: "Too many tries. Wait a few minutes, then try again.",
    email_address_not_authorized: "Emails can only be sent to members of the Supabase project. Use the email address you signed up to Supabase with.",
    email_address_invalid: "Enter a valid email address.",
    signup_disabled: "New accounts are turned off for this calendar.",
  }[error.code] || (error.status ? error.message : "Couldn't connect. Check your internet connection and try again.");
}

async function submitAuth(event) {
  event.preventDefault();
  const email = $("auth-email").value.trim(), password = $("auth-password").value;
  const m = AUTH_MODES[authMode];
  const problem = m.email && !/^\S+@\S+\.\S+$/.test(email) ? ["auth-email", "Enter your email address."]
    : m.password && !password ? ["auth-password", "Enter your password."]
    : m.password === "new-password" && password.length < 8 ? ["auth-password", "Use a password with at least 8 characters."] : null;
  if (problem) { $("auth-error").textContent = problem[1]; $(problem[0]).focus(); return; }

  $("auth-submit").disabled = true;
  $("auth-error").textContent = "";
  let result;
  try {
    if (authMode === "signin") result = await cloud.auth.signInWithPassword({ email, password });
    else if (authMode === "signup") result = await cloud.auth.signUp({ email, password });
    else if (authMode === "forgot") result = await cloud.auth.resetPasswordForEmail(email);
    else result = await cloud.auth.updateUser({ password });
  } catch (error) { result = { error }; }
  $("auth-submit").disabled = false;
  if (result.error) { $("auth-error").textContent = authProblem(result.error); return; }

  $("auth-password").value = "";
  if (authMode === "signup" && !result.data.session) showAuth("signin", `We sent a link to ${email}. Open it to confirm your account, then sign in here.`);
  else if (authMode === "forgot") showAuth("signin", `If ${email} has an account, a reset link is on its way.`);
  else if (authMode === "newpass") { userId = null; signedIn(result.data.user); }
}

async function signedIn(user) {
  if (userId === user.id) return;
  userId = user.id;
  synced = false;
  state.filter = "";
  $("account-email").textContent = user.email;
  $("auth").hidden = true;
  const cached = readBrowser(cacheKey());
  data = cached || emptyData();
  if (cached) showApp();
  else { $("app").hidden = true; $("loading").hidden = false; }
  await sync();
}

function showApp() {
  $("loading").hidden = true; $("app").hidden = false;
  render();
}

async function sync() {
  if (!cloud || !userId) return;
  const who = userId;
  const ok = await pull();
  if (who !== userId || pending) return;
  $("sync-status").textContent = ok ? "Synced to" : "Offline. Showing the last synced bills for";
  if (!ok) { $("loading-text").textContent = "Couldn't load your bills. Check your internet connection."; $("retry").hidden = false; return; }
  if ($("app").hidden && $("auth").hidden) showApp();
  if (!synced) { synced = true; offerUpload(); }
}

// Bills entered in this browser before there was a login.
async function offerUpload() {
  const old = readBrowser(KEY);
  if (!old?.bills.length || data.bills.length || data.billers.length) return;
  if (!confirm(`This browser has ${count(old.bills.length)} from before you had a login. Copy them to your account?`)) return;
  old.notes = [...data.notes, ...old.notes];
  if (!old.subcategories.length) old.subcategories = data.subcategories;
  const problem = await save(() => send.everything(old), () => old);
  if (problem) return toast(problem);
  try { localStorage.setItem(KEY + "-uploaded", JSON.stringify(old)); localStorage.removeItem(KEY); } catch { /* the copy just stays */ }
  render();
  toast(`Copied ${count(old.bills.length)} to your account.`);
}

function signedOut() {
  if (userId) try { localStorage.removeItem(cacheKey()); } catch { /* blocked storage */ }
  userId = null;
  data = emptyData();
  setNoteForm();
  if (authMode !== "signin" || $("auth").hidden) showAuth("signin");
}

if (cloud) {
  $("auth-form").onsubmit = submitAuth;
  document.querySelectorAll("[data-auth]").forEach(b => b.onclick = () => showAuth(b.dataset.auth));
  $("retry").onclick = () => { $("retry").hidden = true; $("loading-text").textContent = "Loading your bills…"; sync(); };
  $("account").hidden = false;
  $("saved-where").hidden = true;
  $("sign-out").onclick = async () => {
    // "local" signs out this device only, and works without a connection.
    await cloud.auth.signOut({ scope: "local" });
  };
  $("loading").hidden = false;

  cloud.auth.onAuthStateChange((event, session) => {
    // Supabase asks that its own calls are not made inside this callback.
    setTimeout(() => {
      if (event === "PASSWORD_RECOVERY") showAuth("newpass");
      else if (event === "INITIAL_SESSION" || event === "SIGNED_IN") {
        if (session && authMode !== "newpass") signedIn(session.user);
        else if (!session) showAuth("signin", new URLSearchParams(location.hash.slice(1)).get("error_description") || "");
      } else if (event === "SIGNED_OUT") signedOut();
    });
  });

  // Catch up whenever this device comes back to the app, and each minute while it's on screen.
  const visibleSync = () => { if (document.visibilityState === "visible") sync(); };
  document.addEventListener("visibilitychange", visibleSync);
  window.addEventListener("focus", visibleSync);
  window.addEventListener("online", visibleSync);
  setInterval(visibleSync, 60_000);
} else {
  showApp();
}
