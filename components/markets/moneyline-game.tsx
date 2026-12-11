"use client";

import { ArrowDown, ArrowUp, CircleHelp, Minus } from "lucide-react";
import type { BallotState, Market, Score, VoteAction } from "@/lib/domain";
import { DOWNVOTE_LIMIT, UPVOTE_LIMIT } from "@/lib/domain";
import { explainPrice, formatCents } from "@/lib/odds";
import type { Game } from "@/lib/football-week";
import { teamName } from "@/lib/moneylines";

import { VotedMarketLink } from "./voted-market-link";

type Props = {
  markets: Market[];
  game?: Game;
  votes: BallotState["votes"];
  scores: Map<string, Score>;
  disabled: boolean;
  showVoteLinks: boolean;
  onVote: (market: Market, side: "yes", direction: 1 | -1, action?: VoteAction) => void;
  onDetail: (market: Market) => void;
};

export function MoneylineGame({ markets, game, votes, scores, disabled, onVote, onDetail, showVoteLinks }: Props) {
  const first = markets[0];
  const matchup = markets.find(m => m.matchup)?.matchup || markets.map(teamName).join(" vs ");
  const upLeft = UPVOTE_LIMIT - votes.filter(v => v.direction === 1).length;
  const downLeft = DOWNVOTE_LIMIT - votes.filter(v => v.direction === -1).length;
  return <article className="game-card" aria-label={matchup}>
    <header>
      <h3>{matchup}</h3>
      <small className="game-context">{first.league} · {game?.kickoff
        ? <time dateTime={game.kickoff}>{new Date(game.kickoff).toLocaleString("en-US",{weekday:"short",month:"short",day:"numeric",hour:"numeric",minute:"2-digit",timeZoneName:"short"})}</time>
        : <>{game?.day || new Date(first.occurs).toLocaleDateString("en-US",{month:"short",day:"numeric"})} · Kickoff TBD</>}
        {game?.indoor ? <span>Indoor venue</span> : game?.forecast && <span title="Venue forecast from ESPN">Forecast · {game.forecast}</span>}
      </small>
    </header>
    {markets.map(m => {
      const team = teamName(m);
      const price = explainPrice(m.yes);
      const mine = votes.filter(v => v.ticker === m.ticker && v.side === "yes");
      const points = mine.filter(v => v.direction === 1).length;
      const down = mine.some(v => v.direction === -1);
      const net = scores.get(m.ticker + ":yes")?.net || 0;
      const stale = Date.now() - Date.parse(m.fetchedAt) > 90000;
      return <div key={m.ticker} className="game-team">
        <div className="game-outcome">
          <button className="game-detail" onClick={() => onDetail(m)} aria-label={'Odds and rules for ' + m.title}>
            <strong>{team}</strong><CircleHelp size={14}/>
          </button>
          <small>{price ? <><b>{price.americanText}</b> · {formatCents(m.yes)} · {price.probabilityText} implied</> : "YES price unavailable"}</small>
          {showVoteLinks && mine.length > 0 && <VotedMarketLink ticker={m.ticker} side="yes" title={m.title}/>}
          {stale && <small>Price as of {new Date(m.fetchedAt).toLocaleTimeString([], {hour:"numeric",minute:"2-digit"})}</small>}
        </div>
        <div className="game-actions">
          {points > 0 && <button className="game-undo" disabled={disabled} onClick={() => onVote(m,"yes",1,"remove")} aria-label={'Remove one upvote from ' + team}><Minus size={14}/></button>}
          <button className={'game-yes' + (points ? ' voted' : '')} disabled={disabled || upLeft === 0} onClick={() => onVote(m,"yes",1)}
            aria-label={'Vote YES on ' + m.title + (points ? ', ' + points + ' of your upvotes' : '')}>
            <ArrowUp size={15}/> YES{points > 0 && <b>×{points}</b>}
          </button>
          <button className="game-all" disabled={disabled || upLeft===0} onClick={()=>onVote(m,"yes",1,"add-all")}
            aria-label={'Use all '+upLeft+' remaining upvotes on '+m.title}>{upLeft ? `All ${upLeft} ${upLeft === 1 ? "vote" : "votes"}` : "All in"}</button>
          <button className="game-down" aria-label={(down ? 'Remove downvote on ' : 'Downvote ') + m.title} aria-pressed={down}
            disabled={disabled || (!down && downLeft === 0)} onClick={() => onVote(m,"yes",-1)}><ArrowDown size={15}/></button>
          {net !== 0 && <small className="game-net">Group {net > 0 ? "+" : ""}{net}</small>}
        </div>
      </div>;
    })}
  </article>;
}
