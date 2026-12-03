"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Copy, Download, QrCode } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { INBOX_LIMITS } from "@/lib/inbox/settings";
import { waDigits, waLink } from "@/lib/inbox/whatsapp-button";

/**
 * "Share this number" on a WhatsApp number in Settings › Customer inbox (owner's inbox plan, Phase 1): its wa.me link,
 * with a message ready to send if wanted, to copy, and as a QR code to print or post — PNG or SVG. All drawn here in the
 * browser; nothing is kept, and the message only changes the link.
 */
export function WhatsAppShare({ name, displayPhone, onCopy }: { name: string; displayPhone: string | null; onCopy: (text: string) => void }) {
  const digits = waDigits(displayPhone);
  const [text, setText] = useState("");
  const [qr, setQr] = useState<string | null>(null);
  const link = digits ? waLink(digits, text) : null;

  useEffect(() => {
    if (!link) return;
    let live = true;
    QRCode.toDataURL(link, { errorCorrectionLevel: "M", margin: 2, width: 240 })
      .then((url) => live && setQr(url))
      .catch(() => live && setQr(null));
    return () => {
      live = false;
    };
  }, [link]);

  if (!digits) {
    return <p className="mt-3 text-xs text-muted">Add the number with its country code (+91 98765 43210) to share it as a link or a QR code.</p>;
  }

  /** Saves a file the browser made, without sending it anywhere. */
  const save = (href: string, file: string) => {
    const a = document.createElement("a");
    a.href = href;
    a.download = file;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };
  const file = `whatsapp-${digits}`;
  const downloadPng = () => {
    if (!link) return;
    void QRCode.toDataURL(link, { errorCorrectionLevel: "M", margin: 4, width: 1024 })
      .then((url) => save(url, `${file}.png`))
      .catch(() => {});
  };
  const downloadSvg = () => {
    if (!link) return;
    void QRCode.toString(link, { type: "svg", errorCorrectionLevel: "M", margin: 4 })
      .then((svg) => {
        const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
        save(url, `${file}.svg`);
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
      })
      .catch(() => {});
  };

  return (
    <details className="mt-3 rounded-base border border-line p-3">
      <summary className="flex cursor-pointer items-center gap-1.5 text-sm font-medium text-text">
        <QrCode aria-hidden="true" className="h-4 w-4 text-success" />
        Share this number
      </summary>
      <div className="mt-3 flex flex-wrap gap-4">
        <div className="min-w-0 flex-1 space-y-3">
          <p className="text-xs text-muted">Put the link on your website, emails or social profiles: it opens a WhatsApp chat with {name}. The QR code does the same from a phone&apos;s camera.</p>
          <div>
            <Label htmlFor={`wa-share-${digits}`}>Message, ready to send (optional)</Label>
            <Input id={`wa-share-${digits}`} className="mt-1" value={text} maxLength={INBOX_LIMITS.whatsappText} placeholder="Hi, I'd like to know more" onChange={(e) => setText(e.target.value)} />
          </div>
          <div className="flex items-start gap-2">
            <code className="min-w-0 flex-1 break-all rounded-base bg-surface-sunken px-2 py-1.5 text-xs text-text">{link}</code>
            <Button size="sm" variant="secondary" aria-label="Copy the link" onClick={() => link && onCopy(link)}>
              <Copy className="h-3.5 w-3.5" />
            </Button>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={downloadPng}>
              <Download aria-hidden="true" className="h-3.5 w-3.5" />
              QR code as PNG
            </Button>
            <Button size="sm" variant="secondary" onClick={downloadSvg}>
              <Download aria-hidden="true" className="h-3.5 w-3.5" />
              As SVG
            </Button>
          </div>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element -- a QR code drawn here as a data URL; nothing to optimise */}
        {qr ? <img src={qr} alt={`QR code for ${name}'s WhatsApp link`} width={160} height={160} className="rounded-base border border-line bg-white" /> : <div className="h-40 w-40" />}
      </div>
    </details>
  );
}
