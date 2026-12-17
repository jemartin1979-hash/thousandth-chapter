import React, { useState, useEffect, useRef } from "react";
import { Body, Card, Field, Button, Label, Toggle } from "./ui";
const modes = {
  closed: "Registration is closed. Existing members can sign in.",
  invite:
    "Create and verify your account. If you are not already approved, your access request will go to the administrator.",
  approval: "Create and verify your account to request beta access.",
  open: "Create and verify your account to start your library.",
};
export function usableEmail(value) {
  return (
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()) &&
    value.trim().length <= 254
  );
}
export function passwordHint(password, confirmation) {
  if (password.length < 8) return "Use at least 8 characters.";
  if (!confirmation) return "Confirm your password.";
  return password === confirmation
    ? "Passwords match."
    : "Passwords do not match.";
}
export async function enrollmentStatus(service, account) {
  if (!account?.emailVerified || !account.email) return "verify";
  const approval = await service.approval(account);
  if (approval !== null)
    return approval?.enabled === true
      ? "accepted"
      : approval?.enabled === false
        ? "suspended"
        : "unavailable";
  const mode = await service.registration();
  if (!Object.hasOwn(modes, mode)) return "unavailable";
  if (mode === "closed") return "closed";
  if (mode === "open") {
    const grant = await service.joinOpen(account);
    return grant?.enabled === true
      ? "accepted"
      : grant?.enabled === false
        ? "suspended"
        : "unavailable";
  }
  const result = await service.claim(account);
  if (result === "unlisted" && mode === "approval") {
    const request = await service.request(account);
    return request === "pending" || request === "declined"
      ? request
      : "unavailable";
  }
  return [
    "verify",
    "accepted",
    "pending",
    "suspended",
    "declined",
    "closed",
    "unlisted",
  ].includes(result)
    ? result
    : "unavailable";
}
const states = {
  verify: [
    "Verify Your Email",
    "Confirm your email before opening your library.",
  ],
  pending: [
    "Approval Pending",
    "Your verified account is awaiting approval by the administrator.",
  ],
  suspended: ["Access Disabled", "Contact support for assistance."],
  declined: ["Request Declined", "Contact support for assistance."],
  closed: ["Registration Closed", "Existing members can still sign in."],
  unlisted: [
    "Invitation Required",
    "Sign in with the email address on your invitation.",
  ],
  unavailable: ["Unable To Check Access", "Reconnect and try again."],
  owner: [
    "Owner Account Required",
    "Sign in with your existing owner account to use this private build.",
  ],
  premium: [
    "Premium Access Required",
    "Private review requires active Premium access.",
  ],
};
export function StatusCard({
  status,
  account,
  check,
  logout,
  resend,
  busy,
  notice,
}) {
  const [title, body] = states[status] || states.unavailable;
  return (
    <Card title={title}>
      <Label>{account?.email}</Label>
      <Label>{body}</Label>
      {!!notice && <Label>{notice}</Label>}
      {status === "verify" && resend && (
        <Button disabled={busy} onPress={resend}>
          Resend Verification Email
        </Button>
      )}
      {status !== "owner" && (
        <Button disabled={busy} onPress={check}>
          {status === "verify"
            ? "I’ve verified my email"
            : status === "pending"
              ? "Check Approval Status"
              : "Retry"}
        </Button>
      )}
      <Button disabled={busy} tone="soft" onPress={logout}>
        Sign Out
      </Button>
    </Card>
  );
}
// Enrollment mutations are injected only by a service that supports them.
// The owner review entry supplies no mutation service.
export function Enrollment({
  service,
  initial = "register",
  address = "",
  account,
  code,
  close,
  accepted,
}) {
  const [page, go] = useState(initial),
    [mode, availability] = useState(""),
    [notice, notify] = useState(""),
    [busy, wait] = useState(false);
  const [email, type] = useState(address),
    [password, secret] = useState(""),
    [confirm, repeat] = useState(""),
    [visible, show] = useState(false);
  const [current, identify] = useState(account);
  const sending = useRef(false),
    live = useRef(true);
  const valid = usableEmail(email),
    match = password.length >= 8 && password === confirm;
  const normalized = email.trim().toLowerCase();
  async function run(work) {
    if (sending.current) return;
    sending.current = true;
    wait(true);
    notify("");
    try {
      await work();
    } catch (e) {
      if (live.current)
        notify(
          e.code === "auth/email-already-in-use"
            ? "An account already exists. Sign in instead."
            : ["auth/admin-restricted-operation","auth/blocking-function-error-response"].includes(e?.code)
              ? "Account creation is restricted during the beta. Use your approved email or contact TTC support if the problem continues."
              : "Unable to complete this request. Check your connection and try again.",
        );
    } finally {
      sending.current = false;
      if (live.current) wait(false);
    }
  }
  useEffect(() => {
    live.current = true;
    let active = true;
    async function load() {
      if (initial === "register") {
        const result = await service.registration();
        if (active)
          availability(Object.hasOwn(modes, result) ? result : "unavailable");
      } else if (initial === "reset" || initial === "verifyLink") {
        if (!code) throw Error();
        if (initial === "reset") await service.verifyReset(code);
        else await service.verifyLink(code);
        if (active) {
          availability("ready");
          if (initial === "verifyLink") {
            go("done");
            notify("Email verified. Return to sign in.");
          }
        }
      }
    }
    if (service)
      load().catch(() => {
        if (active) availability("unavailable");
      });
    return () => {
      active = false;
      live.current = false;
    };
  }, [service, initial, code]);
  if (!service)
    return (
      <Body>
        <Card
          title={
            initial === "recover" ? "Reset Your Password" : "Create Account"
          }
        >
          <Label>
            Use the current TTC app for account creation or password recovery.
            Private review cannot change a live account or send email.
          </Label>
          <Button onPress={close}>Return to Sign In</Button>
        </Card>
      </Body>
    );
  async function check() {
    const user = await service.refresh(current);
    if (!live.current) return;
    if (!user?.uid || user.uid !== current?.uid) throw Error("Account changed");
    identify(user);
    const state = await enrollmentStatus(service, user);
    if (!live.current) return;
    if (state === "accepted") return accepted(user);
    go(state);
    if (state === page)
      notify(
        state === "pending"
          ? "Your approval is still pending."
          : state === "verify"
            ? "Your email is not yet verified."
            : "Please try again later.",
      );
  }
  if (Object.hasOwn(states, page))
    return (
      <Body>
        <StatusCard
          status={page}
          account={current}
          check={() => run(check)}
          busy={busy}
          notice={notice}
          logout={() =>
            run(async () => {
              await service.signOut();
              if (live.current) close();
            })
          }
          resend={() =>
            run(async () => {
              await service.verify(current);
              notify(
                "Verification email requested. Check your inbox and spam folder.",
              );
            })
          }
        />
      </Body>
    );
  const register = page === "register",
    recover = page === "recover",
    reset = page === "reset";
  const ready = register
    ? !!mode && mode !== "closed" && mode !== "unavailable"
    : reset
      ? mode === "ready"
      : recover;
  async function submit() {
    if (!ready || (!reset && !valid) || (!recover && !match)) return;
    if (recover) {
      await service.recover(normalized);
      go("done");
      notify(
        "If this email has an account, check your inbox and spam folder for reset instructions.",
      );
      return;
    }
    if (reset) {
      await service.reset(code, password);
      secret("");
      repeat("");
      go("done");
      notify("Password updated. Return to sign in.");
      return;
    }
    const user = await service.create(normalized, password);
    secret("");
    repeat("");
    identify(user);
    go("verify");
    try {
      await service.verify(user);
      notify("Verification email requested.");
    } catch {
      notify("Account created. Use Resend Verification Email to try again.");
    }
  }
  return (
    <Body>
      <Card
        title={
          register
            ? "Create Account"
            : recover || reset
              ? "Reset Your Password"
              : "Account"
        }
      >
        {register && (
          <Label>
            {modes[mode] ||
              (!mode
                ? "Checking registration availability…"
                : "Unable to check registration.")}
          </Label>
        )}
        {!register && mode === "unavailable" && (
          <Label>
            This account link is invalid or expired. Request a new email.
          </Label>
        )}
        {ready && (
          <>
            {!reset && (
              <Field
                title="Email Address"
                value={email}
                set={type}
                autoCapitalize="none"
                keyboardType="email-address"
                maxLength={254}
              />
            )}
            {!recover && (
              <>
                <Field
                  title="New Password"
                  secureTextEntry={!visible}
                  autoComplete="new-password"
                  autoCapitalize="none"
                  value={password}
                  set={secret}
                />
                <Field
                  title="Confirm Password"
                  secureTextEntry={!visible}
                  autoComplete="new-password"
                  autoCapitalize="none"
                  value={confirm}
                  set={repeat}
                />
                <Toggle title="Show passwords" on={visible} set={show} />
                <Label>{passwordHint(password, confirm)}</Label>
              </>
            )}
            <Button
              disabled={busy || (!reset && !valid) || (!recover && !match)}
              tone="save"
              onPress={() => run(submit)}
            >
              {recover
                ? "Request Password Reset"
                : reset
                  ? "Reset Password"
                  : "Create Account"}
            </Button>
          </>
        )}
        {!!notice && <Label>{notice}</Label>}
        <Button disabled={busy} tone="soft" onPress={close}>
          Return to Sign In
        </Button>
      </Card>
    </Body>
  );
}
