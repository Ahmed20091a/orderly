export function whatsappDigits(raw: string): string | null {
  let d = (raw ?? "").replace(/[^0-9]/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (/^01[0-9]{9}$/.test(d)) d = "2" + d;
  return d.length >= 10 && d.length <= 15 ? d : null;
}

export function supportWhatsappLink(raw: string, text: string): string | null {
  const digits = whatsappDigits(raw);
  return digits ? `https://wa.me/${digits}?text=${encodeURIComponent(text)}` : null;
}
