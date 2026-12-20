"use strict";

/* Where bills are kept.
   With config.js filled in: in the account's online database, with a copy in this browser for quick opening.
   With config.js blank: only in this browser.
   Data shape: { billers: [{id, name, kind: "ola" | "legit" | null, subcategoryId}], subcategories: [{id, name}], bills: [{id, date: "YYYY-MM-DD", billerId, cents, paid}], notes: [{id, body}], currency } */
const KEY = "bill-calendar";
const CURRENCIES = ["PHP", "USD", "EUR", "GBP", "INR", "AUD", "CAD", "NZD", "SGD", "MYR", "HKD", "ZAR", "AED", "BRL", "MXN"];
const DEFAULT_CURRENCY = "PHP";
const KINDS = { ola: "OLA", legit: "Legit" };
const MAX_CENTS = 99_999_999_999;

const { supabaseUrl, supabaseKey } = window.BILL_CALENDAR_CONFIG || {};
if (supabaseKey?.startsWith("sb_secret_")) throw new Error("config.js has a secret key. Replace it with the publishable key, and revoke the secret one in Supabase.");
const cloud = supabaseUrl && supabaseKey ? window.supabase.createClient(supabaseUrl, supabaseKey) : null;

let data = cloud ? emptyData() : readBrowser(KEY) || emptyData();
let userId = null;
let pending = 0;   // saves in progress
let saves = 0;     // saves ever started, to spot replies that are older than a save
let pulling = false;

function emptyData() {
  return { billers: [], bills: [], subcategories: [], notes: [], currency: DEFAULT_CURRENCY };
}

function isDate(k) {
  if (typeof k !== "string" || !/^(19|2\d)\d\d-\d\d-\d\d$/.test(k)) return false;
  const d = new Date(k + "T00:00:00Z");
  return !isNaN(d) && d.toISOString().startsWith(k);
}

// Returns clean data, or null when the input isn't a bill calendar.
function validate(raw) {
  if (!raw || !Array.isArray(raw.billers) || !Array.isArray(raw.bills)) return null;
  const ids = new Set(), names = new Set();
  for (const b of raw.billers) {
    if (!b || typeof b.id !== "string" || !b.id || b.id.length > 64 || ids.has(b.id)) return null;
    if (typeof b.name !== "string" || !b.name.trim() || b.name.length > 60 || names.has(b.name.toLowerCase())) return null;
    ids.add(b.id); names.add(b.name.toLowerCase());
  }
  const billIds = new Set();
  for (const b of raw.bills) {
    if (!b || typeof b.id !== "string" || !b.id || b.id.length > 64 || billIds.has(b.id) || !ids.has(b.billerId) || !isDate(b.date)
      || !Number.isSafeInteger(b.cents) || b.cents <= 0 || b.cents > MAX_CENTS) return null;
    billIds.add(b.id);
  }
  // Data saved before subcategories existed has none.
  const subs = raw.subcategories ?? [], subIds = new Set(), subNames = new Set();
  if (!Array.isArray(subs)) return null;
  for (const c of subs) {
    if (!c || typeof c.id !== "string" || !c.id || c.id.length > 64 || subIds.has(c.id)) return null;
    if (typeof c.name !== "string" || !c.name.trim() || c.name.length > 60 || subNames.has(c.name.toLowerCase())) return null;
    subIds.add(c.id); subNames.add(c.name.toLowerCase());
  }
  // Data saved before notes existed has none.
  const notes = raw.notes ?? [], noteIds = new Set();
  if (!Array.isArray(notes)) return null;
  for (const n of notes) {
    if (!n || typeof n.id !== "string" || !n.id || n.id.length > 64 || noteIds.has(n.id)
      || typeof n.body !== "string" || !n.body.trim() || n.body.length > 2000) return null;
    noteIds.add(n.id);
  }
  return {
    billers: raw.billers.map(({ id, name, kind, subcategoryId }) => ({
      id, name, kind: Object.hasOwn(KINDS, kind) ? kind : null, subcategoryId: subIds.has(subcategoryId) ? subcategoryId : null,
    })),
    subcategories: subs.map(({ id, name }) => ({ id, name })),
    bills: raw.bills.map(({ id, date, billerId, cents, paid }) => ({ id, date, billerId, cents, paid: paid === true })),
    notes: notes.map(({ id, body }) => ({ id, body })),
    currency: CURRENCIES.includes(raw.currency) ? raw.currency : DEFAULT_CURRENCY,
  };
}

/* ---------- This browser ---------- */
function readBrowser(key) {
  let text = null;
  try { text = localStorage.getItem(key); } catch { return null; }
  if (text === null) return null;
  let parsed = null;
  try { parsed = validate(JSON.parse(text)); } catch { /* handled below */ }
  // Keep unreadable data aside rather than overwriting it on the next save.
  if (!parsed) try { localStorage.setItem(key + "-unreadable-" + Date.now(), text); } catch { /* storage full */ }
  return parsed;
}
function writeBrowser(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}
const cacheKey = () => `${KEY}:${userId}`;

/* ---------- Online database ---------- */
async function ask(query) {
  const { data: result, error } = await query;
  if (error) throw error;
  return result;
}
const send = {
  // Leaving out the type or subcategory keeps whatever the database has.
  biller: b => ask(cloud.from("billers").upsert({ id: b.id, name: b.name, kind: b.kind || undefined, subcategory_id: b.subcategoryId || undefined })),
  kind: (id, kind) => ask(cloud.from("billers").update({ kind }).eq("id", id)),
  billerSubcategory: (id, subcategoryId) => ask(cloud.from("billers").update({ subcategory_id: subcategoryId }).eq("id", id)),
  subcategory: ({ id, name }) => ask(cloud.from("subcategories").upsert({ id, name })),
  removeSubcategory: id => ask(cloud.from("subcategories").delete().eq("id", id)),
  removeBiller: id => ask(cloud.from("billers").delete().eq("id", id)),
  // Leaving out `paid` keeps whatever the database has.
  bill: b => ask(cloud.from("bills").upsert({ id: b.id, due: b.date, biller_id: b.billerId, cents: b.cents, paid: b.paid })),
  paid: (id, paid) => ask(cloud.from("bills").update({ paid }).eq("id", id)),
  note: ({ id, body }) => ask(cloud.from("notes").upsert({ id, body })),
  removeNote: id => ask(cloud.from("notes").delete().eq("id", id)),
  // All in one request, so either every bill is saved or none is.
  bills: list => ask(cloud.from("bills").upsert(list.map(b => ({ id: b.id, due: b.date, biller_id: b.billerId, cents: b.cents, paid: b.paid })))),
  removeBills: ids => ask(cloud.from("bills").delete().in("id", ids)),
  currency: currency => ask(cloud.from("settings").upsert({ currency })),
  everything: calendar => ask(cloud.rpc("replace_calendar", { calendar })),
};

// Saves one change, then shows it. `online` sends it to the database; `apply` turns the current data into the new data.
// Returns "" when saved, or the reason it wasn't.
async function save(online, apply) {
  if (!cloud) {
    const next = apply(data);
    if (!writeBrowser(KEY, next)) return "Not saved. This browser's storage is full or blocked.";
    data = next;
    return "";
  }
  const who = userId;
  pending++; saves++;
  try { await online(); }
  catch (error) {
    if (error.code === "23505") return "DUPLICATE";
    if (error.code === "23503") return "Not saved. Something it needs was changed on another device. Try again.";
    if (error.code) return `Not saved. The database refused it (${error.code}).`;
    return "Not saved. Check your internet connection and try again.";
  }
  finally { pending--; }
  if (who !== userId) return "You were signed out.";
  data = apply(data);
  writeBrowser(cacheKey(), data);
  return "";
}

// Fetches the account's bills. Returns true if it got an up-to-date copy.
async function pull() {
  if (!cloud || !userId || pulling || pending) return false;
  pulling = true;
  const who = userId, before = saves;
  try {
    const fresh = validate(await ask(cloud.rpc("load_calendar")));
    // A save made meanwhile is newer than this reply; the next pull will pick up both.
    if (!fresh || who !== userId || before !== saves) return false;
    const changed = JSON.stringify(fresh) !== JSON.stringify(data);
    data = fresh;
    writeBrowser(cacheKey(), data);
    if (changed) refresh();
    return true;
  } catch { return false; }
  finally { pulling = false; }
}
