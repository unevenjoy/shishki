import { table, integer, text, json, boolean, index, sql } from 'sdk/db';

/** Столы. Одна строка — одна партия; игроки хранятся рядом с полем. */
export const rooms = table(
  'rooms',
  {
    code: text('code').primaryKey(),
    status: text('status').notNull().default('waiting'),
    rows: json('rows').notNull(),
    turn: integer('turn').notNull().default(0),
    winner: integer('winner'),
    taken: json('taken').notNull(),
    wins: json('wins').notNull().default([0, 0]),
    lastMove: json('last_move'),
    moveCount: integer('move_count').notNull().default(0),
    round: integer('round').notNull().default(0),
    revision: integer('revision').notNull().default(0),
    rematch0: boolean('rematch0').notNull().default(false),
    rematch1: boolean('rematch1').notNull().default(false),
    p0Id: integer('p0_id').notNull(),
    p0Name: text('p0_name').notNull(),
    p0Photo: text('p0_photo'),
    p1Id: integer('p1_id'),
    p1Name: text('p1_name'),
    p1Photo: text('p1_photo'),
    closeReason: text('close_reason'),
    createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull(),
  },
  (t) => ({
    byP0: index('idx_rooms_p0').on(t.p0Id),
    byP1: index('idx_rooms_p1').on(t.p1Id),
    byUpdated: index('idx_rooms_updated').on(t.updatedAt),
  }),
);

/** Очередь случайного подбора. */
export const queue = table(
  'queue',
  {
    userId: integer('user_id').primaryKey(),
    name: text('name').notNull(),
    photo: text('photo'),
    since: integer('since', { mode: 'timestamp' }).notNull(),
  },
  (t) => ({
    bySince: index('idx_queue_since').on(t.since),
  }),
);
