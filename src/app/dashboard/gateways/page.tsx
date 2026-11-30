"use client";

import { PageSkeleton } from "@/components/dashboard/page-skeleton";
import { useCallback, useEffect, useState } from "react";
import { ExternalLink, Lock, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { useApi } from "@/lib/api";
import { AVAILABLE_GATEWAY_IDS, EMPTY_GATEWAY, GATEWAY_IDS, GATEWAYS, type GatewayId, type GatewayMode, type GatewayState } from "@/lib/gateways/catalog";

type Drafts = Record<GatewayId, { mode: GatewayMode; values: Record<string, string> }>;

const blankDrafts = () =>
  Object.fromEntries(GATEWAY_IDS.map((id) => [id, { mode: "test" as GatewayMode, values: {} }])) as Drafts;

export default function GatewaysPage() {
  const api = useApi();
  const toast = useToast();
  const [states, setStates] = useState<Record<GatewayId, GatewayState> | null>(null);
  const [drafts, setDrafts] = useState<Drafts>(blankDrafts);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<GatewayId | null>(null);

  const load = useCallback(async () => {
    const r = await api.getGateways();
    if (!r.ok) {
      setError(r.error);
      return;
    }
    setStates(r.data);
    setDrafts((prev) => {
      const next = { ...prev };
      for (const id of GATEWAY_IDS) next[id] = { mode: r.data[id].mode, values: { ...r.data[id].fields } };
      return next;
    });
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  async function save(id: GatewayId) {
    const info = GATEWAYS[id];
    const current = states?.[id] ?? EMPTY_GATEWAY;
    const draft = drafts[id];
    const typedSecrets = info.fields.filter((f) => f.secret).some((f) => (draft.values[f.key] ?? "").trim() !== "");
    setBusy(id);
    try {
      let fields = current.fields;
      let sealed: string | undefined;
      if (typedSecrets || !current.hasSecret) {
        const res = await fetch("/api/gateways/seal", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ gateway: id, fields: draft.values }),
        });
        const body = await res.json();
        if (!res.ok) {
          toast.push(body.error ?? "تعذر الحفظ", "error");
          return;
        }
        sealed = body.sealed;
        fields = body.fields;
      } else {
        fields = Object.fromEntries(info.fields.filter((f) => !f.secret).map((f) => [f.key, (draft.values[f.key] ?? "").trim()]));
      }
      const r = await api.saveGateway(id, { mode: draft.mode, fields, sealed });
      if (!r.ok) {
        toast.push(r.error, "error");
        return;
      }
      toast.push("تم حفظ بيانات الربط", "success");
      setDrafts((p) => ({ ...p, [id]: { ...p[id], values: Object.fromEntries(Object.entries(p[id].values).filter(([k]) => !info.fields.find((f) => f.key === k)?.secret)) } }));
      await load();
    } finally {
      setBusy(null);
    }
  }

  async function toggle(id: GatewayId, enabled: boolean) {
    setBusy(id);
    const r = await api.setGatewayEnabled(id, enabled);
    setBusy(null);
    if (!r.ok) {
      toast.push(r.error, "error");
      return;
    }
    toast.push(enabled ? "تم التفعيل" : "تم الإيقاف", "success");
    await load();
  }

  if (error) return <p className="surface p-5 text-[13px] text-ink-soft">{error}</p>;
  if (!states) return <PageSkeleton />;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-extrabold text-ink">بوابات الدفع</h1>
        <p className="mt-1 max-w-2xl text-[13px] leading-6 text-ink-mute">
          فعّل البوابة اللي عايزها وادخل بياناتها من حسابك عند الشركة. الدفع بيروح مباشرة لحسابك عند البوابة، ورسوم البوابة عليك أنت. أورديرلي مبتاخدش أي نسبة. الدفع عند الاستلام شغال دايمًا.
        </p>
      </div>

      {AVAILABLE_GATEWAY_IDS.map((id) => {
        const info = GATEWAYS[id];
        const state = states[id];
        const draft = drafts[id];
        return (
          <Card key={id}>
            <CardHeader>
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle>{info.label}</CardTitle>
                <Badge tone={state.enabled ? "bg-brand-50 text-brand-700 ring-brand-200" : undefined}>{state.enabled ? "مفعّلة" : "متوقفة"}</Badge>
                {state.hasSecret ? <Badge tone="bg-slate-100 text-slate-600 ring-slate-200">المفاتيح محفوظة</Badge> : null}
              </div>
              <CardDescription>
                {info.summary}. {info.flow}.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label htmlFor={`${id}-mode`}>البيئة</Label>
                  <Select id={`${id}-mode`} value={draft.mode} onChange={(e) => setDrafts({ ...drafts, [id]: { ...draft, mode: e.target.value as GatewayMode } })}>
                    <option value="test">تجريبية (Test)</option>
                    <option value="live">فعلية (Live)</option>
                  </Select>
                </div>
                {info.fields.map((f) => (
                  <div key={f.key}>
                    <Label htmlFor={`${id}-${f.key}`} hint={f.hint}>
                      {f.label}
                    </Label>
                    <Input
                      id={`${id}-${f.key}`}
                      dir="ltr"
                      type={f.secret ? "password" : "text"}
                      autoComplete="off"
                      maxLength={300}
                      placeholder={f.secret && state.hasSecret ? "محفوظ، اكتب قيمة جديدة للتغيير" : ""}
                      value={draft.values[f.key] ?? ""}
                      onChange={(e) => setDrafts({ ...drafts, [id]: { ...draft, values: { ...draft.values, [f.key]: e.target.value } } })}
                    />
                  </div>
                ))}
              </div>
              <ol className="list-decimal space-y-1 pr-5 text-[12.5px] leading-6 text-ink-soft">
                {info.steps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
              <p className="flex items-center gap-1.5 text-[12px] text-ink-mute">
                <Lock className="h-3.5 w-3.5" />
                المفاتيح السرية بتتشفر على الخادم ومبتظهرش في المتصفح بعد الحفظ.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Button onClick={() => void save(id)} disabled={busy === id}>
                  حفظ البيانات
                </Button>
                <Button variant="outline" disabled={busy === id || !state.hasSecret} onClick={() => void toggle(id, !state.enabled)}>
                  <ShieldCheck className="h-4 w-4" />
                  {state.enabled ? "إيقاف" : "تفعيل في المتجر"}
                </Button>
                <a href={info.docs} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-brand-700 hover:underline">
                  توثيق {info.label} (اختياري، ممكن مايفتحش من بعض الشبكات)
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            </CardContent>
          </Card>
        );
      })}

      <p className="max-w-2xl text-[12.5px] leading-6 text-ink-mute">
        بعد الدفع الأونلاين الطلب بيفضل «غير مدفوع» لحد ما تأكد الدفع بنفسك من لوحة البوابة وتغيّر حالة الدفع في صفحة الطلب.
      </p>
    </div>
  );
}
