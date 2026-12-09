import { sqliteTable, text, integer, primaryKey } from "drizzle-orm/sqlite-core";

export const groups = sqliteTable("groups", {
  id: text("id").primaryKey(),
  owner: text("owner").notNull(),
  name: text("name").notNull(),
  budget: integer("budget").notNull(),
  topN: integer("top_n").notNull(),
  round: text("round").notNull(),
  deadline: text("deadline").notNull(),
  lockedWeek: text("locked_week"),
  locked: integer("locked").notNull().default(0),
});
export const ballots = sqliteTable("ballots", {
  user: text("user").notNull(),
  round: text("round").notNull(),
  name: text("name").notNull(),
  votes: text("votes").notNull().default("[]"),
  revision: integer("revision").notNull().default(0),
  updated: text("updated").notNull(),
}, (t) => [primaryKey({ columns: [t.user, t.round] })]);

// Public settlement metadata only; vote-time prices remain in each ballot entry.
export const marketSettlements = sqliteTable("market_settlements", {
  ticker: text("ticker").primaryKey(),
  data: text("data"),
  checkedAt: text("checked_at"),
  attemptedAt: text("attempted_at").notNull(),
  failed: integer("failed").notNull().default(0),
});

export const kalshiConnections = sqliteTable("kalshi_connections", {
  userId: text("user_id").primaryKey(),
  revision: text("revision").notNull(),
  encrypted: text("encrypted"),
});
