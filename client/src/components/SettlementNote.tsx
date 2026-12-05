import { closeCallText, type SettlementPrices } from "@shared/settlement";

/**
 * One sentence explaining a result whose two percentages display the same
 * figure: either rounding hid a real difference, or it was a dead heat.
 * Renders nothing on an ordinary day. The text comes from the same shared
 * function the server settles with, so it cannot disagree with the outcome.
 */
export function SettlementNote({
  game,
  className = "",
}: {
  game: SettlementPrices & { companyATicker: string; companyBTicker: string };
  className?: string;
}) {
  const text = closeCallText(game);
  if (!text) return null;
  return (
    <p
      className={`text-xs rounded-lg px-3 py-2.5 text-left ${className}`}
      style={{
        color: "var(--color-foreground)",
        background: "var(--color-surface-raised)",
        border: "1px solid var(--color-border)",
        lineHeight: 1.55,
      }}
    >
      <span className="font-semibold">How this one was settled. </span>
      {text}
    </p>
  );
}
