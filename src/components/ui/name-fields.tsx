"use client";

import { FieldError, Input, Label } from "./field";

export const joinName = (first: string, last: string) => `${first.trim()} ${last.trim()}`.trim();

export function splitName(full: string): { first: string; last: string } {
  const parts = full.trim().split(/\s+/).filter(Boolean);
  return { first: parts[0] ?? "", last: parts.slice(1).join(" ") };
}

export function nameError(first: string, last: string): string {
  return first.trim().length < 2 || last.trim().length < 1 ? "اكتب الاسم الأول واسم العيلة" : "";
}

export function NameFields({
  first,
  last,
  onFirst,
  onLast,
  error,
  idPrefix,
}: {
  first: string;
  last: string;
  onFirst: (v: string) => void;
  onLast: (v: string) => void;
  error?: string;
  idPrefix: string;
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div>
        <Label htmlFor={`${idPrefix}-first`} required>
          الاسم الأول
        </Label>
        <Input id={`${idPrefix}-first`} autoComplete="given-name" maxLength={40} value={first} onChange={(e) => onFirst(e.target.value)} />
      </div>
      <div>
        <Label htmlFor={`${idPrefix}-last`} required>
          اسم العيلة
        </Label>
        <Input id={`${idPrefix}-last`} autoComplete="family-name" maxLength={40} value={last} onChange={(e) => onLast(e.target.value)} />
      </div>
      {error ? (
        <div className="sm:col-span-2">
          <FieldError>{error}</FieldError>
        </div>
      ) : null}
    </div>
  );
}
