"use strict";

const $ = id => document.getElementById(id);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

/* ---------- Dates ---------- */
const pad = n => String(n).padStart(2, "0");
const toKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromKey = k => { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const fmt = options => new Intl.DateTimeFormat("en-US", options);
const monthFmt = fmt({ month: "long", year: "numeric" });
const longFmt = fmt({ weekday: "long", month: "long", day: "numeric", year: "numeric" });
const dayFmt = fmt({ weekday: "short", month: "short", day: "numeric", year: "numeric" });
const rangeFmt = fmt({ month: "short", day: "numeric", year: "numeric" });
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function period() {
  const d = state.anchor;
  if (state.view === "day") return [d, d];
  if (state.view === "week") { const s = addDays(d, -d.getDay()); return [s, addDays(s, 6)]; }
  if (state.view === "year") return [new Date(d.getFullYear(), 0, 1), new Date(d.getFullYear(), 11, 31)];
  return [new Date(d.getFullYear(), d.getMonth(), 1), new Date(d.getFullYear(), d.getMonth() + 1, 0)];
}

/* ---------- State and helpers ---------- */
const state = { view: "month", anchor: fromKey(toKey(new Date())), filter: "" };
let editing = null;

const money = cents => new Intl.NumberFormat("en-US", { style: "currency", currency: data.currency, currencyDisplay: "narrowSymbol" }).format(cents / 100);
const shortMoney = cents => new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(cents / 100);
const sum = bills => bills.reduce((t, b) => t + b.cents, 0);
const unpaid = bills => bills.filter(b => !b.paid);
// Totals count only what's still unpaid. They can be hidden on this device.
let totalsHidden = false;
try { totalsHidden = localStorage.getItem(KEY + "-hide-totals") === "1"; } catch { /* blocked storage */ }
const totalText = bills => totalsHidden ? "••••" : money(sum(unpaid(bills)));
const count = n => `${n.toLocaleString("en-US")} ${n === 1 ? "bill" : "bills"}`;
const billerName = id => data.billers.find(b => b.id === id)?.name ?? "";
const sortedSubcategories = () => [...data.subcategories].sort((a, b) => a.name.localeCompare(b.name));
const sortedBillers = () => [...data.billers].sort((a, b) => a.name.localeCompare(b.name));
const cleanName = s => s.trim().replace(/\s+/g, " ");
const findBiller = name => data.billers.find(b => b.name.toLowerCase() === name.toLowerCase());

function parseAmount(text) {
  const t = text.trim();
  if (!/^(\d+|\d{1,3}(,\d{3})+)?(\.\d{1,2})?$/.test(t) || !/\d/.test(t)) return null;
  const cents = Math.round(Number(t.replace(/,/g, "")) * 100);
  return cents > 0 && cents <= MAX_CENTS ? cents : null;
}

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "class") node.className = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else if (k.startsWith("aria-")) node.setAttribute(k, v);
    else node[k] = v;
  }
  node.append(...children);
  return node;
}
const option = (value, label) => el("option", { value, textContent: label });

/* The filter is empty, a biller's id, "kind:" followed by ola, legit or none, or "sub:" followed by a subcategory's id or none. */
const kindOf = billerId => data.billers.find(b => b.id === billerId)?.kind ?? null;
const subcategoryOf = billerId => data.billers.find(b => b.id === billerId)?.subcategoryId ?? null;
const subcategoryName = id => data.subcategories.find(c => c.id === id)?.name ?? "";
const isGroupFilter = filter => /^(kind|sub):/.test(filter);
const inFilter = (billerId, filter = state.filter) => !filter
  || (filter.startsWith("kind:") ? (kindOf(billerId) ?? "none") === filter.slice(5)
    : filter.startsWith("sub:") ? (subcategoryOf(billerId) ?? "none") === filter.slice(4) : billerId === filter);
const filterName = () => state.filter.startsWith("kind:") ? { ola: "OLA billers", legit: "Legit billers", none: "unclassified billers" }[state.filter.slice(5)]
  : state.filter === "sub:none" ? "billers with no subcategory"
  : state.filter.startsWith("sub:") ? subcategoryName(state.filter.slice(4)) : billerName(state.filter);
const kindOptions = () => [option("", "Not classified"), ...Object.entries(KINDS).map(([k, label]) => option(k, label))];

async function changeKind(id, kind) {
  if (kindOf(id) === kind) return "";
  return save(() => send.kind(id, kind), d => ({ ...d, billers: d.billers.map(b => b.id === id ? { ...b, kind } : b) }));
}
const kindSaved = id => `${billerName(id)} is now ${KINDS[kindOf(id)] ?? "not classified"}.`;

/* ---------- Main screen ---------- */
function render() {
  const [start, end] = period();
  const all = state.view === "all";
  const from = all ? "" : toKey(start), to = all ? "9999" : toKey(end);
  if (state.filter && !filterName()) state.filter = "";
  const inPeriod = data.bills.filter(b => b.date >= from && b.date <= to);
  const shown = inPeriod.filter(b => inFilter(b.billerId));

  $("period").textContent = all ? "All bills" : state.view === "year" ? String(start.getFullYear()) : state.view === "month" ? monthFmt.format(start)
    : state.view === "week" ? rangeFmt.formatRange(start, end) : dayFmt.format(start);
  const periodLabel = all ? "in all" : state.view === "day" ? "on this day" : "this " + state.view;
  $("total").textContent = totalText(shown);
  $("toggle-totals").classList.toggle("is-hiding", totalsHidden);
  $("toggle-totals").setAttribute("aria-label", totalsHidden ? "Show totals" : "Hide totals");
  $("toggle-text").textContent = totalsHidden ? "Show" : "Hide";
  const where = state.filter ? "from " + filterName() : periodLabel;
  const left = unpaid(shown).length;
  $("total-note").textContent = left === shown.length ? `${count(left)} ${where}`
    : left ? `${left.toLocaleString("en-US")} of ${count(shown.length)} left to pay ${where}`
    : `${shown.length > 1 ? "All " : ""}${count(shown.length)} paid ${where}`;
  $("prev").disabled = $("next").disabled = all;
  $("prev").setAttribute("aria-label", `Previous ${state.view}`);
  $("next").setAttribute("aria-label", `Next ${state.view}`);
  document.querySelectorAll("[data-view]").forEach(b => b.setAttribute("aria-pressed", b.dataset.view === state.view));

  const types = el("optgroup", { label: "By type" }, option("kind:ola", "All OLA"), option("kind:legit", "All Legit"), option("kind:none", "Not classified"));
  const subs = el("optgroup", { label: "By subcategory" }, ...sortedSubcategories().map(c => option("sub:" + c.id, c.name)), option("sub:none", "No subcategory"));
  const names = el("optgroup", { label: "By name" }, ...sortedBillers().map(b => option(b.id, b.name)));
  $("filter").replaceChildren(option("", "All billers"), ...(data.billers.length ? [types, ...(data.subcategories.length ? [subs] : []), names] : []));
  $("filter").value = state.filter;
  $("filter").classList.toggle("active", !!state.filter);
  $("currency").value = data.currency;

  $("calendar").replaceChildren(all || state.view === "year" ? renderMonths(shown) : state.view === "day" ? renderDay(shown) : renderGrid(start, end, shown));
  renderKindTotals(inPeriod);
  renderSubcategoryTotals(inPeriod);
  renderBreakdown(isGroupFilter(state.filter) ? shown : inPeriod);
  renderNotes();
}

function renderGrid(start, end, shown) {
  const byDate = new Map();
  for (const b of shown) byDate.has(b.date) ? byDate.get(b.date).push(b) : byDate.set(b.date, [b]);
  const week = state.view === "week";
  const grid = el("div", { class: `grid ${state.view}` });
  WEEKDAYS.forEach((w, i) => grid.append(el("div", { class: "weekday" + (i ? "" : " sunday"), textContent: w })));
  const last = addDays(end, 6 - end.getDay());
  const todayKey = toKey(new Date());
  for (let d = addDays(start, -start.getDay()); d <= last; d = addDays(d, 1)) {
    const key = toKey(d);
    const num = el("span", { class: "num" + (d.getDay() ? "" : " sunday"), textContent: d.getDate() });
    num.dataset.weekday = WEEKDAYS[d.getDay()];
    const head = el("span", { class: "cell-head" }, num);
    if (d < start || d > end) {
      grid.append(el("div", { class: "cell outside", "aria-hidden": "true" }, head));
      continue;
    }
    const bills = byDate.get(key) || [];
    const allPaid = !unpaid(bills).length;
    if (bills.length) head.append(el("span", { class: "cell-total" },
      el("span", { class: "cell-full", textContent: allPaid ? "Paid" : totalsHidden ? "" : totalText(bills) }),
      // Phones don't list the bills, so with totals hidden show how many there are.
      el("span", { class: "cell-short", textContent: allPaid ? "Paid" : totalsHidden ? count(bills.length) : shortMoney(sum(unpaid(bills))) })));
    const limit = week || bills.length <= 3 ? bills.length : 2;
    const cell = el("button", {
      type: "button", class: "cell" + (key === todayKey ? " is-today" : ""),
      "aria-label": `${longFmt.format(d)}, ${bills.length ? daySummary(bills) : "no bills"}`,
      onclick: () => openDay(key),
    }, head, ...bills.slice(0, limit).map(b => el("span", { class: "line" + (b.paid ? " paid" : "") },
      el("span", { textContent: billerName(b.billerId) }), el("span", { textContent: money(b.cents) }))));
    cell.dataset.date = key;
    if (bills.length > limit) cell.append(el("span", { class: "more", textContent: `${bills.length - limit} more` }));
    grid.append(cell);
  }
  return grid;
}

// A row for each month of the year, or in All for each month that has bills, with what's left to pay, what's paid, and both together.
const monthShortFmt = fmt({ month: "short", year: "numeric" });
function renderMonths(bills) {
  const box = el("div", { class: "all-view" });
  const year = state.view === "year" ? state.anchor.getFullYear() : 0;
  if (!year && !bills.length) {
    box.append(el("p", { class: "quiet", textContent: state.filter ? `No bills from ${filterName()}.` : "No bills yet." }));
    return box;
  }
  const months = new Map(year ? Array.from({ length: 12 }, (_, i) => [`${year}-${pad(i + 1)}`, []]) : []);
  for (const b of bills) {
    const key = b.date.slice(0, 7);
    if (!months.has(key)) months.set(key, []);
    months.get(key).push(b);
  }
  const cells = list => [unpaid(list), list.filter(b => b.paid), list]
    .map(part => el("td", { textContent: totalsHidden ? "••••" : money(sum(part)) }));
  const heading = (text, scope) => el("th", { scope, textContent: text });
  box.append(el("table", {},
    el("thead", {}, el("tr", {}, ...["Month", "Left to pay", "Paid", "Total"].map(t => heading(t, "col")))),
    el("tbody", {}, ...[...months].sort(([a], [b]) => a.localeCompare(b)).map(([key, list]) => {
      const first = fromKey(key + "-01");
      return el("tr", {}, el("th", { scope: "row" }, el("button", {
        type: "button", class: "link", textContent: monthShortFmt.format(first), "aria-label": `Open ${monthFmt.format(first)}`,
        onclick: () => { state.view = "month"; state.anchor = first; render(); scrollTo(0, 0); },
      })), ...cells(list));
    })),
    el("tfoot", {}, el("tr", {}, heading(year ? String(year) : "All", "row"), ...cells(bills)))));
  return box;
}

function daySummary(bills) {
  const left = unpaid(bills).length;
  if (!left) return `${count(bills.length)}, ${bills.length > 1 ? "all " : ""}paid`;
  if (totalsHidden) return left < bills.length ? `${count(bills.length)}, ${left} left to pay` : count(bills.length);
  return `${count(bills.length)}, ${totalText(bills)} ${left < bills.length ? "left to pay" : "total"}`;
}

function renderDay(bills) {
  const key = toKey(state.anchor);
  const box = el("div", { class: "day-view" });
  if (bills.length) box.append(el("ul", { class: "day-bills" }, ...bills.map(billRow)));
  else box.append(el("p", { class: "quiet", textContent: state.filter ? `No bills from ${filterName()} on this day.` : "No bills on this day." }));
  box.append(el("button", { type: "button", class: "btn", textContent: "Add bill to this day", onclick: () => openDay(key) }));
  return box;
}

function billRow(bill) {
  const name = billerName(bill.billerId);
  const last = seriesOf(bill).reduce((latest, b) => b.date > latest ? b.date : latest, bill.date);
  const choice = (paid, label) => {
    const button = el("button", { type: "button", textContent: label, "aria-pressed": bill.paid === paid, onclick: () => setPaid(bill, paid) });
    button.dataset.paid = `${bill.id}:${paid}`;
    return button;
  };
  return el("li", { class: "bill" + (bill.paid ? " paid" : "") },
    el("span", { class: "bill-name" }, name, ...(last > bill.date ? [el("small", { textContent: `Monthly until ${rangeFmt.format(fromKey(last))}` })] : [])),
    el("span", { class: "bill-amount", textContent: money(bill.cents) }),
    el("div", { class: "bill-tools" },
    el("div", { class: "paid-choice", role: "group", "aria-label": `${name}, ${money(bill.cents)}` }, choice(false, "Unpaid"), choice(true, "Paid")),
    el("button", { type: "button", class: "link", textContent: "Edit", "aria-label": `Edit ${name}, ${money(bill.cents)}`, onclick: () => openDay(bill.date, bill.id) }),
    el("button", { type: "button", class: "link danger", textContent: "Delete", "aria-label": `Delete ${name}, ${money(bill.cents)}`, onclick: () => deleteBill(bill) })));
}

function renderKindTotals(bills) {
  const groups = [["ola", "OLA"], ["legit", "Legit"], ["none", "Not classified"]]
    .map(([key, label]) => ({ filter: "kind:" + key, label, bills: bills.filter(b => inFilter(b.billerId, "kind:" + key)) }));
  // "Not classified" only matters while some bills still need a type.
  $("kind-totals").replaceChildren(...groups.filter(g => g.bills.length || g.filter !== "kind:none").map(totalRow));
}

function renderSubcategoryTotals(bills) {
  const any = data.subcategories.length > 0;
  $("subcategory-period").hidden = !any;
  $("subcategory-range").textContent = $("period").textContent;
  const groups = [...sortedSubcategories().map(c => ({ filter: "sub:" + c.id, label: c.name })), { filter: "sub:none", label: "No subcategory" }]
    .map(g => ({ ...g, bills: bills.filter(b => inFilter(b.billerId, g.filter)) }));
  $("subcategory-totals").replaceChildren(...(any ? groups.filter(g => g.bills.length || g.filter !== "sub:none").map(subcategoryRow) : []));
  $("subcategory-empty").hidden = any;
  $("manage-subcategories").textContent = any ? "Edit subcategories" : "Create a subcategory";
}

// Subcategories whose billers are folded away on this device. The ungrouped billers start folded.
let folded = new Set(["sub:none"]);
try { folded = new Set(JSON.parse(localStorage.getItem(KEY + "-folded")) ?? folded); } catch { /* blocked storage or unreadable */ }

// A subcategory's total, with each of its billers' subtotals underneath.
function subcategoryRow(group) {
  const members = data.billers.filter(b => inFilter(b.id, group.filter))
    .map(b => ({ filter: b.id, label: b.name, bills: group.bills.filter(x => x.billerId === b.id), kind: KINDS[b.kind] }))
    // A named subcategory always lists all its billers, even those with nothing in this period.
    .filter(m => m.bills.length || group.filter !== "sub:none")
    .sort((a, b) => sum(unpaid(b.bills)) - sum(unpaid(a.bills)) || a.label.localeCompare(b.label));
  const list = el("ul", { class: "members", hidden: folded.has(group.filter) }, ...members.map(totalRow));
  const expand = el("button", { type: "button", class: "expand", "aria-label": `Billers in ${group.label}`, "aria-expanded": !list.hidden, onclick: () => {
    list.hidden = !list.hidden;
    expand.setAttribute("aria-expanded", !list.hidden);
    list.hidden ? folded.add(group.filter) : folded.delete(group.filter);
    try { localStorage.setItem(KEY + "-folded", JSON.stringify([...folded])); } catch { /* lasts until the page closes */ }
  } });
  if (!members.length) list.append(el("li", { class: "quiet", textContent: "No billers in this subcategory yet." }));
  const row = totalRow(group);
  return el("li", {}, el("div", { class: "group-head" }, expand, row.firstChild), list);
}

// One line in the side panel. Selecting it filters the calendar; selecting it again clears the filter.
function totalRow({ filter, label, bills, kind }) {
  const paid = bills.length - unpaid(bills).length;
  return el("li", {}, el("button", {
    type: "button", "aria-pressed": state.filter === filter,
    onclick: () => { state.filter = state.filter === filter ? "" : filter; render(); },
  }, el("span", { class: "name" }, label, el("small", { textContent: [kind, count(bills.length), paid && `${paid} paid`].filter(Boolean).join(", ") })),
    el("span", { class: "sum", textContent: totalText(bills) })));
}

function renderBreakdown(bills) {
  const totals = new Map();
  for (const b of bills) {
    const t = totals.get(b.billerId) || { cents: 0, bills: [] };
    t.cents += b.paid ? 0 : b.cents; t.bills.push(b);
    totals.set(b.billerId, t);
  }
  $("breakdown").replaceChildren(...[...totals].sort((a, b) => b[1].cents - a[1].cents).map(([id, t]) =>
    totalRow({ filter: id, label: billerName(id), bills: t.bills, kind: [KINDS[kindOf(id)], subcategoryName(subcategoryOf(id))].filter(Boolean).join(", ") })));
  $("breakdown-empty").textContent = totals.size ? "" : `No bills ${state.view === "all" ? "yet" : state.view === "day" ? "on this day" : "this " + state.view}. Choose "Add bill" to enter one.`;
}

/* ---------- Day dialog: list, add, edit ---------- */
const NEW = "new";
let dialogDate = "";

function openDay(key, editId = null) {
  dialogDate = key;
  state.anchor = fromKey(key);
  setForm(editId);
  render();
  renderDialog();
  if (!$("day-dialog").open) $("day-dialog").showModal();
  if (editId) { $("amount").focus(); $("amount").select(); }
  else ($("biller").value === NEW ? $("new-biller") : $("biller")).focus();
}

function renderDialog() {
  const bills = data.bills.filter(b => b.date === dialogDate);
  $("day-title").textContent = longFmt.format(fromKey(dialogDate));
  $("day-total").textContent = bills.length ? daySummary(bills) : "No bills yet";
  $("day-bills").replaceChildren(...bills.map(billRow));
}

function setForm(editId = null) {
  const bill = editId && data.bills.find(b => b.id === editId);
  editing = bill ? bill.id : null;
  fillBillers(bill ? bill.billerId : data.billers.length ? "" : NEW);
  $("new-biller").value = "";
  $("amount").value = bill ? (bill.cents / 100).toFixed(2) : "";
  $("date").value = bill ? bill.date : dialogDate;
  $("until").value = "";
  $("until-field").hidden = !!bill;
  $("form-title").textContent = bill ? "Edit bill" : "Add a bill";
  $("submit").textContent = bill ? "Save changes" : "Add bill";
  $("cancel-edit").hidden = !bill;
  clearError();
  toggleNewBiller();
  fillAmounts();
  showRepeat();
}

// Every date from the first to the last, on the same day each month. Shorter months use their last day.
const MAX_REPEATS = 120;
function monthlyDates(first, until) {
  const start = fromKey(first), dates = [];
  for (let i = 0; i <= MAX_REPEATS; i++) {
    const lastDay = new Date(start.getFullYear(), start.getMonth() + i + 1, 0).getDate();
    const key = toKey(new Date(start.getFullYear(), start.getMonth() + i, Math.min(start.getDate(), lastDay)));
    if (key > until) break;
    dates.push(key);
  }
  return dates;
}
function showRepeat() {
  const first = $("date").value, until = $("until").value;
  const dates = !editing && isDate(first) && isDate(until) ? monthlyDates(first, until) : [];
  const day = isDate(first) ? fromKey(first).getDate() : 0;
  const fits = dates.length > 0 && dates.length <= MAX_REPEATS;
  $("until-hint").textContent = !fits ? ""
    : dates.length === 1 ? "Adds 1 bill. Pick a later date to repeat it."
    : `Adds ${count(dates.length)}, on day ${day} of each month${day > 28 ? " or the month's last day" : ""}. The last is ${rangeFmt.format(fromKey(dates.at(-1)))}.`;
  if (!editing) $("submit").textContent = fits && dates.length > 1 ? `Add ${count(dates.length)}` : "Add bill";
}

// Offers the amounts already used for the chosen biller, most recent bill first.
function fillAmounts() {
  const past = [...new Set(data.bills.filter(b => b.billerId === $("biller").value)
    .sort((a, b) => b.date.localeCompare(a.date)).map(b => b.cents))];
  $("amount-choice").replaceChildren(
    option("", "Choose an amount"),
    ...past.map(cents => option(cents, money(cents))),
    option(NEW, "Enter a different amount…"));
  // An amount that's already typed in stays.
  $("amount-choice").value = $("amount").value ? NEW : "";
  $("amount-choice").hidden = !past.length;
  toggleAmount();
}
function toggleAmount() {
  const choosing = !$("amount-choice").hidden;
  $("amount").hidden = choosing && $("amount-choice").value !== NEW;
  $("amount-label").htmlFor = choosing ? "amount-choice" : "amount";
  choosing ? $("amount").setAttribute("aria-label", "Different amount") : $("amount").removeAttribute("aria-label");
}

function fillBillers(selected) {
  $("biller").replaceChildren(
    ...(data.billers.length ? [option("", "Choose a biller")] : []),
    ...sortedBillers().map(b => option(b.id, b.name)),
    option(NEW, "Add a new biller…"));
  $("biller").value = selected;
}
function toggleNewBiller() {
  $("new-biller-field").hidden = $("biller").value !== NEW;
  $("kind-field").hidden = !$("biller").value;
  $("kind").value = kindOf($("biller").value) ?? "";
  closeRename();
}

function openRename() {
  const id = $("biller").value, n = data.bills.filter(b => b.billerId === id).length;
  clearError();
  $("rename").value = billerName(id);
  $("rename-hint").textContent = n ? `Changes the name in the dropdown and on ${n === 1 ? "its 1 saved bill" : `all ${count(n)} from this biller`}.` : "Changes the name in the dropdown.";
  $("rename-field").hidden = false; $("rename-open").hidden = true;
  $("rename").focus(); $("rename").select();
}
function closeRename() {
  $("rename-field").hidden = true;
  $("rename-open").hidden = !billerName($("biller").value);
}
// Returns true once the name is saved, or if it didn't change.
async function saveRename() {
  if ($("rename-save").disabled) return false;
  const id = $("biller").value, before = billerName(id);
  $("rename-save").disabled = true;
  const problem = await changeName(id, $("rename").value);
  $("rename-save").disabled = false;
  if (problem) { fail("rename", problem); return false; }
  clearError();
  // Only the biller list is redrawn, so anything already typed in the form stays.
  fillBillers(id);
  closeRename();
  refresh();
  $("biller").focus();
  if (billerName(id) !== before) toast(`Renamed ${before} to ${billerName(id)}.`);
  return true;
}
function clearError() {
  $("form-error").textContent = "";
  ["biller", "rename", "new-biller", "amount-choice", "amount", "date", "until"].forEach(id => $(id).removeAttribute("aria-invalid"));
}
function fail(id, message) {
  clearError();
  $("form-error").textContent = message;
  $(id).setAttribute("aria-invalid", "true");
  $(id).focus();
}

async function submitBill(event) {
  event.preventDefault();
  if ($("submit").disabled) return;
  if (!$("rename-field").hidden && !await saveRename()) return;
  let billerId = $("biller").value;
  let newName = "";
  if (!billerId) return fail("biller", "Choose a biller, or add a new one.");
  if (billerId === NEW) {
    newName = cleanName($("new-biller").value);
    if (!newName) return fail("new-biller", "Enter the biller's name.");
  }
  if ($("amount").hidden && !$("amount-choice").value) return fail("amount-choice", "Choose an amount, or enter a different one.");
  const cents = $("amount").hidden ? Number($("amount-choice").value) : parseAmount($("amount").value);
  if (cents === null) return fail("amount", "Enter an amount above zero, like 1250 or 1,250.50.");
  const date = $("date").value;
  if (!isDate(date)) return fail("date", "Enter a full date.");

  let dates = [date];
  if (!editing && ($("until").value || $("until").validity.badInput)) {
    const until = $("until").value;
    if (!isDate(until)) return fail("until", "Enter a full end date, or clear it.");
    if (until < date) return fail("until", "The end date is before the bill's date.");
    dates = monthlyDates(date, until);
    if (dates.length > MAX_REPEATS) return fail("until", "Choose an end date within 10 years.");
  }

  const wasEditing = editing;
  clearError();
  $("submit").disabled = true;
  let problem = "";
  if (newName) ({ id: billerId, problem } = await ensureBiller(newName, $("kind").value || null));
  const bill = { id: wasEditing, date, billerId, cents };
  const series = uid();
  const added = wasEditing ? [] : dates.map((d, i) => ({ id: dates.length > 1 ? `${series}-${i + 1}` : series, date: d, billerId, cents, paid: false }));
  if (!problem) problem = await save(() => wasEditing ? send.bill(bill) : send.bills(added), d => ({
    ...d, bills: [...d.bills.map(b => b.id === wasEditing ? { ...b, ...bill } : b), ...added],
  }));
  $("submit").disabled = false;
  if (problem) { $("form-error").textContent = problem; pull(); return; }

  const hidden = !inFilter(billerId) ? " It's hidden from the calendar by your biller filter." : "";
  if ($("day-dialog").open) openDay(date); else render();
  if (added.length > 1) toast(`Added ${count(added.length)} from ${billerName(billerId)}, ${money(cents)} each.${hidden}`, () => deleteBills(added));
  else toast(`${wasEditing ? "Saved" : "Added"} ${billerName(billerId)}, ${money(cents)}.${hidden}`);
}

// Finds the saved biller with this name, or saves a new one.
async function ensureBiller(name, kind = null, subcategoryId = null) {
  const existing = findBiller(name);
  if (existing) return { id: existing.id, problem: kind ? await changeKind(existing.id, kind) : "" };
  const biller = { id: uid(), name, kind, subcategoryId: subcategoryName(subcategoryId) ? subcategoryId : null };
  const problem = await save(() => send.biller(biller), d => ({ ...d, billers: [...d.billers, biller] }));
  if (problem !== "DUPLICATE") return { id: biller.id, problem };
  // Another device saved the same name first, so use that one.
  await pull();
  const theirs = findBiller(name);
  return theirs ? { id: theirs.id, problem: "" } : { id: "", problem: "Not saved. Try again." };
}

async function setPaid(bill, paid) {
  if (bill.paid === paid) return;
  const problem = await save(() => send.paid(bill.id, paid), d => ({ ...d, bills: d.bills.map(b => b.id === bill.id ? { ...b, paid } : b) }));
  if (problem) return toast(problem);
  refresh();
  // The row was redrawn, so put focus back on the same button.
  [...document.querySelectorAll("[data-paid]")].filter(b => b.dataset.paid === `${bill.id}:${paid}`).pop()?.focus();
  toast(`Marked ${billerName(bill.billerId)}, ${money(bill.cents)} as ${paid ? "paid" : "unpaid"}.`);
}

// Repeating bills share the part of their id before the "-".
const seriesOf = bill => bill.id.includes("-") ? data.bills.filter(b => b.id.startsWith(bill.id.split("-")[0] + "-")) : [bill];

function deleteBill(bill) {
  const later = seriesOf(bill).filter(b => b.date >= bill.date);
  if (later.length < 2) return deleteBills([bill]);
  $("series-text").textContent = `${billerName(bill.billerId)}, ${money(bill.cents)} on ${rangeFmt.format(fromKey(bill.date))} has ${later.length - 1} later ${later.length === 2 ? "bill" : "bills"} in its series.`;
  $("delete-later").textContent = `Delete this and later (${later.length})`;
  const choose = bills => () => { $("series-dialog").close(); deleteBills(bills); };
  $("delete-one").onclick = choose([bill]);
  $("delete-later").onclick = choose(later);
  $("series-dialog").showModal();
}

async function deleteBills(bills) {
  const name = billerName(bills[0].billerId), kind = kindOf(bills[0].billerId), subcategoryId = subcategoryOf(bills[0].billerId), ids = new Set(bills.map(b => b.id));
  const problem = await save(() => send.removeBills([...ids]), d => ({ ...d, bills: d.bills.filter(b => !ids.has(b.id)) }));
  if (problem) return toast(problem);
  refresh();
  // Deleting removes the focused button, so put focus somewhere useful.
  ($("day-dialog").open ? $("biller") : $("calendar").querySelector(".day-view > .btn"))?.focus();
  toast(`Deleted ${bills.length > 1 ? `${count(bills.length)} from ${name}` : `${name}, ${money(bills[0].cents)}`}.`, async () => {
    // The biller may have been removed since the bills were deleted.
    const restored = [];
    let problem = "";
    for (const b of bills) {
      let billerId = b.billerId;
      if (!billerName(billerId)) ({ id: billerId, problem } = await ensureBiller(name, kind, subcategoryId));
      if (problem) return toast(problem);
      restored.push({ ...b, billerId });
    }
    problem = await save(() => send.bills(restored), d => ({ ...d, bills: [...d.bills, ...restored] }));
    if (problem) return toast(problem);
    refresh();
  });
}

// Redraws after the data changed, without losing the keyboard's place in the calendar.
function refresh() {
  const focusedDay = document.activeElement?.dataset?.date;
  render();
  if (focusedDay) $("calendar").querySelector(`[data-date="${focusedDay}"]`)?.focus();
  if (!$("day-dialog").open) return;
  renderDialog();
  if (editing && !data.bills.some(b => b.id === editing)) setForm();
}

/* ---------- Notes ---------- */
let editingNote = null;

function renderNotes() {
  $("note-list").hidden = !data.notes.length;
  $("note-list").replaceChildren(...[...data.notes].reverse().map(note => el("li", {},
    el("p", { textContent: note.body }),
    el("button", { type: "button", class: "link", textContent: "Edit", "aria-label": `Edit note: ${note.body.slice(0, 40)}`, onclick: () => setNoteForm(note) }),
    el("button", { type: "button", class: "link danger", textContent: "Delete", "aria-label": `Delete note: ${note.body.slice(0, 40)}`, onclick: () => deleteNote(note) }))));
}

function setNoteForm(note = null) {
  editingNote = note?.id ?? null;
  $("note").value = note?.body ?? "";
  $("note-submit").textContent = note ? "Save note" : "Add note";
  $("note-cancel").hidden = !note;
  if (note) $("note").focus();
}

async function submitNote(event) {
  event.preventDefault();
  const body = $("note").value.trim();
  if (!body) return $("note").focus();
  if ($("note-submit").disabled) return;
  const note = { id: editingNote || uid(), body };
  $("note-submit").disabled = true;
  const problem = await save(() => send.note(note), d => ({
    ...d, notes: d.notes.some(n => n.id === note.id) ? d.notes.map(n => n.id === note.id ? note : n) : [...d.notes, note],
  }));
  $("note-submit").disabled = false;
  if (problem) return toast(problem);
  setNoteForm();
  renderNotes();
}

async function deleteNote(note) {
  const problem = await save(() => send.removeNote(note.id), d => ({ ...d, notes: d.notes.filter(n => n.id !== note.id) }));
  if (problem) return toast(problem);
  if (editingNote === note.id) setNoteForm();
  renderNotes();
  $("note").focus();
  toast("Deleted the note.", async () => {
    const failed = await save(() => send.note(note), d => ({ ...d, notes: [...d.notes, note] }));
    if (failed) return toast(failed);
    renderNotes();
  });
}

/* ---------- Manage billers ---------- */
function renderBillers() {
  $("biller-error").textContent = "";
  $("billers-note").textContent = data.billers.length
    ? "Changing a name or type updates every bill from that biller. A biller can be removed once it has no bills."
    : "No billers saved yet. They're saved here the first time you add a bill.";
  $("biller-list").replaceChildren(...sortedBillers().map(b => {
    const n = data.bills.filter(x => x.billerId === b.id).length;
    const kind = el("select", { "aria-label": `Type of ${b.name}`, onchange: async () => {
      $("biller-error").textContent = await changeKind(b.id, kind.value || null);
      kind.value = kindOf(b.id) ?? "";
      render();
    } }, ...kindOptions());
    kind.value = b.kind ?? "";
    return el("li", {},
      el("input", { value: b.name, maxLength: 60, "aria-label": `Name of ${b.name}`, onchange: e => renameBiller(b.id, e.target) }),
      kind,
      n ? el("span", { class: "quiet", textContent: count(n) }) : el("button", {
        type: "button", class: "link danger", textContent: "Remove", "aria-label": `Remove ${b.name}`,
        onclick: async () => {
          const problem = await save(() => send.removeBiller(b.id), d => ({ ...d, billers: d.billers.filter(x => x.id !== b.id) }));
          if (problem) await pull();
          renderBillers(); render();
          $("biller-error").textContent = problem;
        },
      }));
  }));
}

// Renames a saved biller everywhere. Returns "" when done, or the reason it wasn't.
async function changeName(id, text) {
  const name = cleanName(text);
  if (!name) return "A biller needs a name.";
  if (name === billerName(id)) return "";
  const taken = `"${name}" is already saved. Use a different name.`;
  const clash = findBiller(name);
  if (clash && clash.id !== id) return taken;
  const problem = await save(() => send.biller({ id, name }), d => ({ ...d, billers: d.billers.map(b => b.id === id ? { ...b, name } : b) }));
  return problem === "DUPLICATE" ? taken : problem;
}

async function renameBiller(id, input) {
  $("biller-error").textContent = await changeName(id, input.value);
  input.value = billerName(id);
  render();
}

/* ---------- Subcategories ---------- */
const openSubcategories = new Set();

function renderSubcategories() {
  $("subcategory-list").replaceChildren(...sortedSubcategories().map(c => {
    const members = data.billers.filter(b => b.subcategoryId === c.id).length;
    const box = el("details", { class: "subcategory", open: openSubcategories.has(c.id) },
      el("summary", {}, el("strong", { textContent: c.name }), el("span", { class: "quiet", textContent: `${members} ${members === 1 ? "biller" : "billers"}` })),
      el("div", { class: "subcategory-body" },
        el("div", { class: "field" }, el("label", { htmlFor: "sub-name-" + c.id, textContent: "Name" }),
          el("input", { id: "sub-name-" + c.id, value: c.name, maxLength: 60, autocomplete: "off", onchange: e => renameSubcategory(c.id, e.target.value) })),
        el("fieldset", {}, el("legend", { textContent: data.billers.length ? "Billers in this subcategory" : "No billers saved yet. Add a bill first." }),
          ...sortedBillers().map(b => {
            const tick = el("input", { type: "checkbox", checked: b.subcategoryId === c.id, onchange: () => moveBiller(b.id, tick.checked ? c.id : null, tick.dataset.tick) });
            tick.dataset.tick = `${c.id}/${b.id}`;
            const other = b.subcategoryId !== c.id && subcategoryName(b.subcategoryId);
            return el("label", {}, tick, el("span", {}, b.name, ...(other ? [" ", el("small", { textContent: `(now in ${other})` })] : [])));
          })),
        el("button", { type: "button", class: "link danger", textContent: "Delete subcategory", "aria-label": `Delete subcategory ${c.name}`, onclick: () => deleteSubcategory(c, members) })));
    box.ontoggle = () => box.open ? openSubcategories.add(c.id) : openSubcategories.delete(c.id);
    return box;
  }));
}

// Shows the outcome of a change: redraws everything, or explains why it wasn't saved.
function subcategoriesChanged(problem) {
  renderSubcategories();
  refresh();
  $("subcategory-error").textContent = problem;
}

// Returns why a name can't be used, or "".
function subcategoryNameProblem(name, id) {
  if (!name) return "Enter a name for the subcategory.";
  return data.subcategories.some(c => c.id !== id && c.name.toLowerCase() === name.toLowerCase()) ? `You already have a subcategory called "${name}".` : "";
}

async function saveSubcategory(id, text) {
  const name = cleanName(text);
  let problem = subcategoryNameProblem(name, id);
  if (problem) return problem;
  problem = await save(() => send.subcategory({ id, name }), d => ({
    ...d, subcategories: d.subcategories.some(c => c.id === id) ? d.subcategories.map(c => c.id === id ? { id, name } : c) : [...d.subcategories, { id, name }],
  }));
  if (problem !== "DUPLICATE") return problem;
  await pull();
  return `You already have a subcategory called "${name}".`;
}

async function createSubcategory(event) {
  event.preventDefault();
  const id = uid();
  const problem = await saveSubcategory(id, $("subcategory-name").value);
  if (!problem) { $("subcategory-name").value = ""; openSubcategories.clear(); openSubcategories.add(id); }
  subcategoriesChanged(problem);
  if (problem) $("subcategory-name").focus();
  else $("sub-name-" + id).closest("details").querySelector("input[type=checkbox]")?.focus();
}

async function renameSubcategory(id, text) {
  subcategoriesChanged(await saveSubcategory(id, text));
}

async function moveBiller(id, subcategoryId, tick) {
  const problem = await save(() => send.billerSubcategory(id, subcategoryId), d => ({ ...d, billers: d.billers.map(b => b.id === id ? { ...b, subcategoryId } : b) }));
  subcategoriesChanged(problem);
  document.querySelector(`[data-tick="${tick}"]`)?.focus();
}

async function deleteSubcategory(c, members) {
  if (!confirm(`Delete the subcategory "${c.name}"?${members ? " Its billers and their bills are kept." : ""}`)) return;
  subcategoriesChanged(await save(() => send.removeSubcategory(c.id), d => ({
    ...d, subcategories: d.subcategories.filter(x => x.id !== c.id), billers: d.billers.map(b => b.subcategoryId === c.id ? { ...b, subcategoryId: null } : b),
  })));
  $("subcategory-name").focus();
}

/* ---------- Backup ---------- */
function exportBackup() {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  el("a", { href: url, download: `bill-calendar-${toKey(new Date())}.json` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function importBackup(event) {
  const file = event.target.files[0];
  if (!file) return;
  let next = null;
  try {
    const raw = JSON.parse(await file.text());
    next = validate(raw);
    // Backups from before notes or subcategories existed leave those alone.
    if (next && !raw.notes) next.notes = data.notes;
    if (next && !raw.subcategories) next.subcategories = data.subcategories;
  } catch { /* handled below */ }
  $("import-file").value = "";
  if (!next) return toast("That file isn't a bill calendar backup. Nothing was changed.");
  if (data.bills.length && !confirm(`Replace your ${count(data.bills.length)} with the ${count(next.bills.length)} in this backup?`)) return;
  const problem = await save(() => send.everything(next), () => next);
  if (problem) return toast(problem);
  render();
  toast(`Restored ${count(next.bills.length)}.`);
}

/* ---------- Toast ---------- */
let toastTimer;
function toast(message, undo) {
  const box = $("toast");
  clearTimeout(toastTimer);
  // Inside an open modal dialog the toast must live in that dialog to be clickable.
  if (box.matches(":popover-open")) box.hidePopover();
  (document.querySelector("dialog[open]") || document.body).append(box);
  $("toast-text").textContent = message;
  $("undo").hidden = !undo;
  $("undo").onclick = () => { hideToast(); undo?.(); };
  box.showPopover();
  toastTimer = setTimeout(hideToast, undo ? 8000 : 4000);
}
function hideToast() {
  if ($("toast").matches(":popover-open")) $("toast").hidePopover();
}

/* ---------- Wiring ---------- */
function move(step) {
  const d = state.anchor;
  if (state.view === "month" || state.view === "year") {
    const months = state.view === "year" ? step * 12 : step;
    const lastDay = new Date(d.getFullYear(), d.getMonth() + months + 1, 0).getDate();
    state.anchor = new Date(d.getFullYear(), d.getMonth() + months, Math.min(d.getDate(), lastDay));
  } else state.anchor = addDays(d, step * (state.view === "week" ? 7 : 1));
  render();
}
$("prev").onclick = () => move(-1);
$("next").onclick = () => move(1);
$("today").onclick = () => { if (state.view === "all") state.view = "month"; state.anchor = fromKey(toKey(new Date())); render(); };
document.querySelectorAll("[data-view]").forEach(b => b.onclick = () => {
  // The calendar changes height, so keep the tapped button where it was on screen.
  const top = b.getBoundingClientRect().top;
  state.view = b.dataset.view;
  render();
  scrollBy(0, b.getBoundingClientRect().top - top);
});
// On phones the biller filter and Add bill sit below the frozen part, so it doesn't fill the screen.
const phone = matchMedia("(max-width: 760px), (max-height: 500px)");
const placeBillBar = () => phone.matches ? document.querySelector(".frozen").after($("bill-bar")) : document.querySelector(".toolbar").append($("bill-bar"));
phone.onchange = placeBillBar;
placeBillBar();
$("filter").onchange = e => { state.filter = e.target.value; render(); };
$("add").onclick = () => openDay(toKey(state.anchor));

$("toggle-totals").onclick = () => {
  totalsHidden = !totalsHidden;
  try { localStorage.setItem(KEY + "-hide-totals", totalsHidden ? "1" : "0"); } catch { /* lasts until the page closes */ }
  render();
};
$("note-form").onsubmit = submitNote;
$("note-cancel").onclick = () => setNoteForm();

$("bill-form").onsubmit = submitBill;
$("amount-choice").onchange = () => { clearError(); toggleAmount(); if ($("amount-choice").value === NEW) $("amount").focus(); else $("amount").value = ""; };
$("kind").append(...kindOptions());
// A saved biller's type is saved straight away. A new biller's is saved with its first bill.
$("kind").onchange = async () => {
  const id = $("biller").value;
  if (id === NEW) return;
  const problem = await changeKind(id, $("kind").value || null);
  if ($("biller").value === id) $("kind").value = kindOf(id) ?? "";
  if (problem) return toast(problem);
  refresh();
  toast(kindSaved(id));
};
// Each device remembers which side panels are open.
for (const id of ["subtotals", "subcategory-panel"]) {
  const panel = $(id), key = `${KEY}-${id}`;
  panel.open = true;
  try { panel.open = localStorage.getItem(key) !== "closed"; } catch { /* blocked storage */ }
  panel.ontoggle = () => { try { localStorage.setItem(key, panel.open ? "open" : "closed"); } catch { /* lasts until the page closes */ } };
}
$("manage-subcategories").onclick = () => {
  $("subcategory-error").textContent = "";
  renderSubcategories();
  $("subcategories-dialog").showModal();
};
$("subcategory-form").onsubmit = createSubcategory;
$("rename-open").onclick = openRename;
$("rename-save").onclick = saveRename;
$("rename-cancel").onclick = () => { clearError(); closeRename(); $("biller").focus(); };
// Enter saves the name instead of adding the bill.
$("rename").onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); saveRename(); } };
$("biller").onchange = () => { clearError(); toggleNewBiller(); fillAmounts(); if ($("biller").value === NEW) $("new-biller").focus(); };
$("until").onchange = () => { clearError(); showRepeat(); };
$("date").onchange = e => {
  showRepeat();
  if (editing || !isDate(e.target.value)) return;
  dialogDate = e.target.value;
  state.anchor = fromKey(dialogDate);
  render(); renderDialog();
};
$("cancel-edit").onclick = () => setForm();
document.querySelectorAll("[data-close]").forEach(b => b.onclick = () => b.closest("dialog").close());
// The grid is rebuilt while the dialog is open, so return focus to the day by date.
$("day-dialog").onclose = () => ($("calendar").querySelector(`[data-date="${dialogDate}"]`) || $("add")).focus();

$("manage").onclick = () => { renderBillers(); $("billers-dialog").showModal(); };
$("export").onclick = exportBackup;
$("import").onclick = () => $("import-file").click();
$("import-file").onchange = importBackup;
$("currency").append(...CURRENCIES.map(c => option(c, c)));
$("currency").onchange = async e => {
  const currency = e.target.value;
  const problem = await save(() => send.currency(currency), d => ({ ...d, currency }));
  render();
  if (problem) toast(problem);
};

// Keep other open tabs in step.
window.addEventListener("storage", e => {
  if (!cloud && (e.key === KEY || e.key === null)) { data = readBrowser(KEY) || emptyData(); refresh(); }
});
