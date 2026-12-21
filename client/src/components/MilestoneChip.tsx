/** Small outlined mono number beside a player's name: the milestone they've reached. */
export default function MilestoneChip({ milestone }: { milestone: number }) {
  return (
    <span
      className="inline-block flex-shrink-0 rounded-full px-2 py-0.5 text-xs font-mono font-semibold leading-none align-middle"
      style={{ color: "var(--color-brand)", border: "1px solid var(--color-brand)" }}
      aria-label={`${milestone} games milestone`}
      title={`${milestone} games`}
    >
      {milestone}
    </span>
  );
}
