import { ExternalLink } from "lucide-react";

export function VotedMarketLink({ ticker, side, title }: { ticker: string; side: "yes" | "no"; title: string }) {
  const outcome = side.toUpperCase();
  return <a className="text-button voted-market-link" href={`/api/vote/link?${new URLSearchParams({ ticker, side })}`}
    target="_blank" rel="noreferrer" aria-label={`Open ${outcome} on Kalshi for ${title}`}>
    <ExternalLink size={14} aria-hidden="true"/>Open {outcome} on Kalshi
  </a>;
}
