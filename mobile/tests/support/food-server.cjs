// An in-memory stand-in for the food-log endpoints, used by the screen and sheet tests. It
// groups and totals like the server does (unknown stays unknown, an empty day totals 0, a
// request id answers with the original entry) so the real foodStore and screens can be driven
// end to end without a network.
const MEAL_ORDER = ['breakfast', 'lunch', 'dinner', 'snack'];
const FIELDS = ['calories', 'protein_g', 'carbs_g', 'fat_g', 'fiber_g', 'sugar_g', 'saturated_fat_g', 'salt_g'];

const entry = (id, log_date, name, values = {}, extra = {}) => ({
  id,
  meal: 'lunch',
  log_date,
  eaten_at: null,
  name,
  amount: null,
  unit: null,
  kcal_source: 'manual',
  user_food_id: null,
  created_at: '2026-11-23T00:00:00Z',
  ...Object.fromEntries(FIELDS.map((f) => [f, null])),
  ...values,
  ...extra,
});

function totalsOf(entries) {
  const totals = { calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0 };
  for (const e of entries) {
    for (const key of Object.keys(totals)) {
      totals[key] = totals[key] === null || e[key] === null ? null : Math.round((totals[key] + e[key]) * 100) / 100;
    }
  }
  return totals;
}

function foodServer(seed = [], { goals = null } = {}) {
  const rows = new Map(seed.map((e) => [e.id, e]));
  const receipts = new Map();
  const deleted = new Map(); // request_id -> { ids, hash }
  const log = [];
  let next = 1;
  const server = {
    rows: () => [...rows.values()],
    log,
    fail: null, // set to an Error to make the next write throw once
    /** Makes the next write succeed on the server but lose its answer (a dropped connection). */
    loseAnswer: false,
    api: {
      fetchDay: async (date) => {
        log.push(['fetchDay', date]);
        if (server.failReads) throw new Error('offline');
        const entries = [...rows.values()].filter((e) => e.log_date === date);
        const meals = MEAL_ORDER.concat([null])
          .map((meal) => ({ meal, list: entries.filter((e) => e.meal === meal) }))
          .filter((g) => g.list.length)
          .map((g) => ({ meal: g.meal, totals: totalsOf(g.list), entries: g.list }));
        return {
          date,
          entry_count: entries.length,
          totals: totalsOf(entries),
          goals: goals ?? { calorie_goal: null, protein_goal_g: null, carb_goal_g: null, fat_goal_g: null, source: 'none' },
          meals,
        };
      },
      createEntry: async (body) => {
        log.push(['createEntry', body.request_id, body]);
        if (server.fail) {
          const e = server.fail;
          server.fail = null;
          throw e;
        }
        const seen = receipts.get(body.request_id);
        if (seen) {
          const found = seen.ids.map((id) => rows.get(id)).filter(Boolean);
          if (!found.length) throw Object.assign(new Error('That entry was deleted.'), { status: 410 });
          return found[0];
        }
        const e = entry(`e${next++}`, body.log_date, body.name ?? null, Object.fromEntries(FIELDS.map((f) => [f, body[f] ?? null])), {
          meal: body.meal,
          eaten_at: body.eaten_at ?? null,
          amount: body.amount ?? null,
          unit: body.unit ?? null,
          kcal_source: body.kcal_source ?? null,
          user_food_id: body.user_food_id ?? null,
        });
        rows.set(e.id, e);
        receipts.set(body.request_id, { ids: [e.id] });
        if (server.loseAnswer) {
          server.loseAnswer = false;
          throw new Error('Network request failed');
        }
        return e;
      },
      updateEntry: async (id, patch) => {
        log.push(['updateEntry', id, patch]);
        if (server.fail) {
          const e = server.fail;
          server.fail = null;
          throw e;
        }
        if (!rows.has(id)) throw Object.assign(new Error('Food entry not found'), { status: 404 });
        const e = { ...rows.get(id), ...patch };
        rows.set(id, e);
        return e;
      },
      deleteEntry: async (id) => {
        log.push(['deleteEntry', id]);
        if (server.fail) {
          const e = server.fail;
          server.fail = null;
          throw e;
        }
        if (!rows.has(id)) throw Object.assign(new Error('Food entry not found'), { status: 404 });
        deleted.set(id, rows.get(id));
        rows.delete(id);
      },
      restoreEntry: async (id, body) => {
        log.push(['restoreEntry', id, body]);
        const kept = deleted.get(id);
        if (!kept) throw Object.assign(new Error('Entry not found'), { status: 404 });
        deleted.delete(id);
        rows.set(id, kept);
        return kept;
      },
      copyEntry: async (id, body) => {
        log.push(['copyEntry', id, body]);
        const seen = receipts.get(body.request_id);
        if (seen) return rows.get(seen.ids[0]);
        const source = rows.get(id);
        const e = { ...source, id: `e${next++}`, log_date: body.target_date, eaten_at: null };
        rows.set(e.id, e);
        receipts.set(body.request_id, { ids: [e.id] });
        return e;
      },
      repeatMeal: async (body) => {
        log.push(['repeatMeal', body.request_id, body]);
        const seen = receipts.get(body.request_id);
        if (seen) return seen.ids.map((i) => rows.get(i)).filter(Boolean);
        const source = [...rows.values()].filter((e) => e.log_date === body.source_date && e.meal === body.source_meal);
        if (!source.length) throw Object.assign(new Error('Nothing to repeat'), { status: 404 });
        const created = source.map((s) => ({ ...s, id: `e${next++}`, log_date: body.target_date, meal: body.target_meal ?? s.meal, eaten_at: null }));
        created.forEach((e) => rows.set(e.id, e));
        receipts.set(body.request_id, { ids: created.map((e) => e.id) });
        return created;
      },
    },
  };
  return server;
}

module.exports = { foodServer, entry, totalsOf };
