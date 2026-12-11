import { state } from "@/lib/group";
import { selectionLink } from "@/lib/kalshi-links";

const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const ticker = params.get("ticker") ?? "";
  const side = params.get("side");
  if (!/^[A-Z0-9_-]{1,160}$/.test(ticker) || (side !== "yes" && side !== "no")) {
    return new Response("Choose a voted line and side in Fourth & Ten.", { status: 400, headers });
  }

  try {
    const group = await state();
    // Group members can open each other's voted selections while the round is open or locked.
    if (!group.scores.some(pick => pick.market.ticker === ticker && pick.side === side)) {
      return new Response("This line and side have no votes in the current round.", { status: 404, headers });
    }
    const url = await selectionLink(ticker, side, request.signal);
    return new Response(null, { status: 303, headers: { ...headers, Location: url } });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Sign in")) {
      return new Response("Sign in to Fourth & Ten with ChatGPT, then open the vote’s Kalshi link again.", { status: 401, headers });
    }
    return new Response(`Kalshi could not confirm a link right now. Try again, or search Kalshi for ${ticker} and select ${side.toUpperCase()}.`, { status: 502, headers });
  }
}
