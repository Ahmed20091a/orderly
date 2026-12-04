"use client";

import { SPAM_HINT } from "@/lib/spam-hint";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { FieldError, Input, Label } from "@/components/ui/field";
import { resendSignupCodeAction, verifySignupCodeAction } from "@/app/actions/auth";
import { useCooldown } from "@/lib/use-cooldown";
import type { Session } from "@/lib/types";

const RESEND_WAIT = 10;

/** The six digit step shown inside the same form after sign-up (or after a sign-in to an unconfirmed account). */
export function CodeStep({
  email,
  password,
  audience,
  autoSend = false,
  onDone,
  onChangeEmail,
}: {
  email: string;
  password: string;
  audience: "seller" | "customer" | "any";
  autoSend?: boolean;
  onDone: (session: Session) => void;
  onChangeEmail: () => void;
}) {
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState(autoSend ? "" : `بعتنا كود من 6 أرقام على بريدك. ممكن يتأخر دقيقة. ${SPAM_HINT}`);
  const [busy, setBusy] = useState(false);
  const wait = useCooldown();
  const started = useRef(false);

  async function send() {
    setError("");
    setBusy(true);
    const result = await resendSignupCodeAction({ email });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      wait.fromError(result.error);
      return;
    }
    setInfo(`بعتنا كود جديد على بريدك. ${SPAM_HINT}`);
    wait.start(RESEND_WAIT);
  }

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (autoSend) void send();
    else wait.start(RESEND_WAIT);
    // runs once when the step opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function verify(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setBusy(true);
    const result = await verifySignupCodeAction({ email, password, code, audience });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      wait.fromError(result.error);
      return;
    }
    onDone(result.data);
  }

  return (
    <form onSubmit={verify} className="space-y-4" noValidate>
      <div>
        <p className="text-[13.5px] font-bold text-ink">اكتب الكود اللي وصلك</p>
        <p className="mt-2 text-[12.5px] text-ink-mute">بعتنا الكود على العنوان ده:</p>
        <p className="mt-1 break-all rounded-lg bg-slate-100 px-3 py-2 text-[15px] font-bold text-ink" dir="ltr">
          {email}
        </p>
        <p className="mt-1 text-[12px] text-ink-mute">
          العنوان غلط؟{" "}
          <button type="button" onClick={onChangeEmail} className="font-semibold text-brand-700 hover:underline">
            غيّره من هنا
          </button>
        </p>
      </div>
      <div>
        <Label htmlFor="code" required>
          كود التفعيل
        </Label>
        <Input
          id="code"
          dir="ltr"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
          placeholder="123456"
        />
      </div>
      {info && !error ? <p role="status" className="text-[12.5px] text-brand-700">{info}</p> : null}
      <FieldError>{wait.left > 0 && error.includes("ثانية") ? `جرب تاني بعد ${wait.left} ثانية` : error}</FieldError>
      <Button type="submit" className="w-full" size="lg" loading={busy} disabled={code.length !== 6}>
        تفعيل الحساب
      </Button>
      <div className="flex items-center justify-between text-[12.5px]">
        <button type="button" onClick={send} disabled={busy || wait.left > 0} className="font-semibold text-brand-700 hover:underline disabled:cursor-not-allowed disabled:text-ink-mute disabled:no-underline">
          {wait.left > 0 ? `ابعت الكود تاني بعد ${wait.left} ثانية` : "ابعت الكود تاني"}
        </button>
        <button type="button" onClick={onChangeEmail} className="font-semibold text-ink-soft hover:text-ink">
          غيّر البريد الإلكتروني
        </button>
      </div>
    </form>
  );
}
