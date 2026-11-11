import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { Link } from "wouter";

/**
 * Member's personal referral QR code. The code is created on first load and
 * never changes. Images are served by /api/referral/qr/CODE.(svg|png).
 */
export function ReferralQrCard() {
  const { data, isLoading, isError } = trpc.referral.myPersonalCode.useQuery(undefined, {
    staleTime: Infinity,
    retry: 1,
  });
  const [copied, setCopied] = useState(false);

  const cardStyle = {
    background: "var(--color-surface)",
    border: "1px solid var(--color-border)",
  } as const;

  if (isLoading) {
    return (
      <div className="rounded-2xl p-5" style={cardStyle}>
        <div className="rounded-xl" style={{ width: 200, height: 200, background: "var(--color-border)" }} />
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className="rounded-2xl p-5 text-sm" style={{ ...cardStyle, color: "var(--color-subtle)" }}>
        Could not load your QR code. Refresh to try again.
      </div>
    );
  }

  if (data.status === "suspended") {
    return (
      <div className="rounded-2xl p-5 text-sm" style={{ ...cardStyle, color: "var(--color-subtle)" }}>
        Your invite code is paused. Contact us if you think this is a mistake.{" "}
        <Link href="/feedback" className="underline">Get in touch</Link>
      </div>
    );
  }

  const shortUrl = `munymo.com/r/${data.code}`;
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
  const btn = "inline-block rounded-lg px-3 py-2 text-xs font-semibold";
  const btnStyle = { border: "1px solid var(--color-border)" } as const;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(data.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard unavailable */
    }
  };

  return (
    <div className="rounded-2xl p-5 flex flex-col md:flex-row gap-5" style={cardStyle}>
      <div
        className="shrink-0 self-start rounded-xl"
        style={{ background: "#ffffff", padding: 12 }}
      >
        <img
          src={`/api/referral/qr/${data.code}.svg`}
          width={200}
          height={200}
          alt="Your personal Munymo QR code"
        />
      </div>
      <div className="min-w-0 flex-1">
        <p className="font-semibold mb-1" style={{ color: "var(--color-foreground)" }}>Your personal QR code</p>
        <p className="text-sm mb-3" style={{ color: "var(--color-subtle)" }}>
          This code is yours and never changes. When a friend scans it, they land on Munymo, and if
          they join within 30 days they count as your invite. Save it, share it, or show it on your phone.
        </p>
        <div className="flex items-center gap-2 mb-3 flex-wrap">
          <code className="text-xs break-all" style={{ color: "var(--color-foreground)" }}>{shortUrl}</code>
          <button type="button" onClick={copy} className={btn} style={btnStyle}>
            {copied ? "Copied" : "Copy link"}
          </button>
        </div>
        <div className="flex flex-wrap gap-2 mb-4">
          <a href={`/api/referral/qr/${data.code}.png?download=1`} download className={btn} style={btnStyle}>
            Download PNG
          </a>
          <a href={`/api/referral/qr/${data.code}.svg?download=1`} download className={btn} style={btnStyle}>
            Download SVG (for print)
          </a>
          {canShare && (
            <button
              type="button"
              className={btn}
              style={btnStyle}
              onClick={() => navigator.share({ url: data.url, text: "Play Munymo with me" }).catch(() => {})}
            >
              Share link
            </button>
          )}
        </div>
        <div className="flex gap-8 mb-2">
          <div>
            <div className="text-xl font-bold" style={{ color: "var(--color-foreground)" }}>{data.totalScans}</div>
            <div className="text-xs" style={{ color: "var(--color-subtle)" }}>Scans</div>
          </div>
          <div>
            <div className="text-xl font-bold" style={{ color: "var(--color-foreground)" }}>{data.totalSignups}</div>
            <div className="text-xs" style={{ color: "var(--color-subtle)" }}>Friends joined</div>
          </div>
        </div>
        <p className="text-xs" style={{ color: "var(--color-subtle)" }}>
          We only show you totals. We never show who scanned or joined.
        </p>
      </div>
    </div>
  );
}
