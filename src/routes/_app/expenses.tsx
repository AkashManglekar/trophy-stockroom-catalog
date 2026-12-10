import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Repeat, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { inr } from "@/lib/domain";
import { errMsg, useInvalidate } from "@/lib/data";
import {
  EXPENSE_CATEGORIES,
  RECURRENCE,
  amountInMonth,
  expensesByMonth,
  isActiveRecurring,
  monthlyRunRate,
  type Expense,
} from "@/lib/expenses";
import { useExpenses } from "@/lib/expenses-data";
import {
  Card,
  CardTitle,
  Empty,
  Field,
  Notice,
  PageHead,
  Pill,
  Select,
  TextInput,
} from "@/components/kit";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_app/expenses")({
  head: () => ({ meta: [{ title: "Expenses · Sportagon Stockroom" }] }),
  component: ExpensesPage,
});

const today = () => new Date().toISOString().slice(0, 10);
const blank = () => ({
  title: "",
  category: "Rent",
  amount: "",
  expense_date: today(),
  recurrence: "monthly",
  end_date: "",
  paid_via: "",
  notes: "",
});
const monthLabel = (ym: string) =>
  new Date(`${ym}-01T00:00:00`).toLocaleString("en-IN", { month: "long", year: "numeric" });

function ExpensesPage() {
  const { isOwner } = useAuth();
  const list = useExpenses(isOwner);
  const inv = useInvalidate();
  const [form, setForm] = useState(blank());
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [month, setMonth] = useState(today().slice(0, 7));

  const months = useMemo(() => {
    const out: string[] = [];
    const d = new Date();
    for (let i = 0; i < 12; i++) {
      const x = new Date(d.getFullYear(), d.getMonth() - i, 1);
      out.push(`${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}`);
    }
    return out;
  }, []);

  if (!isOwner)
    return (
      <>
        <PageHead title="Expenses" />
        <Notice>Expenses are visible to the Super Admin only.</Notice>
      </>
    );
  const all = list.data ?? [];
  const recurring = all.filter((e) => e.recurrence !== "none");
  const oneOff = all.filter((e) => e.recurrence === "none");
  const inMonth = all
    .map((e) => ({ e, v: amountInMonth(e, month) }))
    .filter((x) => x.v > 0)
    .sort((a, b) => b.v - a.v);
  const monthTotal = inMonth.reduce((a, x) => a + x.v, 0);
  const runRate = monthlyRunRate(all, today().slice(0, 7));
  const byCat = expensesByMonth(all, [month]).byCat;

  async function save() {
    const amount = Number(form.amount);
    if (!form.title.trim() || !(amount > 0)) {
      toast.error("Add a name and an amount");
      return;
    }
    setBusy(true);
    const row = {
      title: form.title.trim(),
      category: form.category,
      amount,
      expense_date: form.expense_date || today(),
      recurrence: form.recurrence,
      end_date: form.recurrence !== "none" && form.end_date ? form.end_date : null,
      paid_via: form.paid_via.trim() || null,
      notes: form.notes.trim() || null,
      updated_at: new Date().toISOString(),
    };
    const { error } = editing
      ? await supabase.from("expenses").update(row).eq("id", editing)
      : await supabase.from("expenses").insert(row);
    setBusy(false);
    if (error) {
      toast.error(errMsg(error));
      return;
    }
    toast.success(editing ? "Expense updated" : "Expense added");
    setForm(blank());
    setEditing(null);
    await inv("expenses");
  }
  async function remove(e: Expense) {
    const { error } = await supabase.from("expenses").delete().eq("id", e.id);
    if (error) toast.error(errMsg(error));
    else {
      toast.success(`Deleted ${e.title}`);
      await inv("expenses");
    }
  }
  async function stop(e: Expense) {
    const end = today();
    const { error } = await supabase
      .from("expenses")
      .update({
        end_date: end < e.expense_date ? e.expense_date : end,
        updated_at: new Date().toISOString(),
      })
      .eq("id", e.id);
    if (error) toast.error(errMsg(error));
    else {
      toast.success(`${e.title} stops after this month`);
      await inv("expenses");
    }
  }
  const edit = (e: Expense) => {
    setEditing(e.id);
    setForm({
      title: e.title,
      category: e.category,
      amount: String(e.amount),
      expense_date: e.expense_date,
      recurrence: e.recurrence,
      end_date: e.end_date ?? "",
      paid_via: e.paid_via ?? "",
      notes: e.notes ?? "",
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const set = (k: keyof ReturnType<typeof blank>) => (ev: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [k]: ev.target.value }));

  return (
    <>
      <PageHead
        title="Expenses"
        lede="Running costs of the centre — salaries, rent, electricity and the rest. Recurring ones repeat on their own. They feed the founder's dashboard (net profit and margin)."
      />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <Card>
          <CardTitle>{editing ? "Edit expense" : "Add an expense"}</CardTitle>
          <div className="grid grid-cols-2 gap-3">
            <Field label="What" className="col-span-2">
              <TextInput
                placeholder="e.g. Shop rent, Ramesh salary"
                value={form.title}
                onChange={set("title")}
              />
            </Field>
            <Field label="Category">
              <Select value={form.category} onChange={set("category")}>
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </Select>
            </Field>
            <Field label="Amount ₹">
              <TextInput inputMode="decimal" value={form.amount} onChange={set("amount")} />
            </Field>
            <Field label="Repeats">
              <Select value={form.recurrence} onChange={set("recurrence")}>
                {RECURRENCE.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={form.recurrence === "none" ? "Date" : "Starts"}>
              <TextInput type="date" value={form.expense_date} onChange={set("expense_date")} />
            </Field>
            {form.recurrence !== "none" && (
              <Field label="Ends (blank = ongoing)">
                <TextInput type="date" value={form.end_date} onChange={set("end_date")} />
              </Field>
            )}
            <Field label="Paid via (optional)">
              <TextInput
                placeholder="Bank, cash, UPI…"
                value={form.paid_via}
                onChange={set("paid_via")}
              />
            </Field>
            <Field label="Notes (optional)" className="col-span-2">
              <TextInput value={form.notes} onChange={set("notes")} />
            </Field>
          </div>
          <div className="flex gap-2">
            <Button disabled={busy} onClick={() => void save()}>
              {busy ? "Saving…" : editing ? "Save changes" : "Add expense"}
            </Button>
            {editing && (
              <Button
                variant="ghost"
                onClick={() => {
                  setEditing(null);
                  setForm(blank());
                }}
              >
                Cancel
              </Button>
            )}
          </div>
        </Card>

        <Card>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle>Booked in a month</CardTitle>
            <Select
              aria-label="Month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              className="w-auto"
            >
              {months.map((m) => (
                <option key={m} value={m}>
                  {monthLabel(m)}
                </option>
              ))}
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-xl bg-muted/60 p-3">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                {monthLabel(month)}
              </span>
              <b className="block text-2xl tabular-nums">{inr(Math.round(monthTotal))}</b>
            </div>
            <div className="rounded-xl bg-muted/60 p-3">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Recurring, per month
              </span>
              <b className="block text-2xl tabular-nums">{inr(Math.round(runRate))}</b>
              <span className="text-xs text-muted-foreground">quarterly ÷ 3, yearly ÷ 12</span>
            </div>
          </div>
          {byCat.size > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {[...byCat.entries()]
                .sort((a, b) => b[1] - a[1])
                .map(([c, v]) => (
                  <Pill key={c}>
                    {c} {inr(Math.round(v))}
                  </Pill>
                ))}
            </div>
          )}
          {list.isLoading ? (
            <Empty>Loading…</Empty>
          ) : inMonth.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing booked in {monthLabel(month)}.</p>
          ) : (
            <div className="grid gap-1">
              {inMonth.map(({ e, v }) => (
                <div
                  key={e.id}
                  className="flex items-center justify-between gap-2 border-t py-1.5 text-sm"
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    {e.recurrence !== "none" && (
                      <Repeat className="size-3.5 shrink-0 text-muted-foreground" />
                    )}
                    <span className="truncate">{e.title}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">{e.category}</span>
                  </span>
                  <b className="tabular-nums">{inr(v)}</b>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <Card>
        <CardTitle>Recurring · {recurring.length}</CardTitle>
        <ExpenseTable rows={recurring} onEdit={edit} onDelete={remove} onStop={stop} />
      </Card>
      <Card>
        <CardTitle>One-off · {oneOff.length}</CardTitle>
        <ExpenseTable rows={oneOff} onEdit={edit} onDelete={remove} />
      </Card>
    </>
  );
}

function ExpenseTable({
  rows,
  onEdit,
  onDelete,
  onStop,
}: {
  rows: Expense[];
  onEdit: (e: Expense) => void;
  onDelete: (e: Expense) => Promise<void>;
  onStop?: (e: Expense) => Promise<void>;
}) {
  const [confirm, setConfirm] = useState<string | null>(null);
  const nowM = new Date().toISOString().slice(0, 7);
  if (!rows.length) return <p className="text-sm text-muted-foreground">None yet.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-muted-foreground">
          <tr>
            <th className="p-2">Expense</th>
            <th className="p-2">Category</th>
            <th className="p-2 text-right">Amount</th>
            <th className="p-2">{onStop ? "Repeats" : "Date"}</th>
            <th className="p-2" />
          </tr>
        </thead>
        <tbody>
          {rows.map((e) => {
            const active = isActiveRecurring(e, nowM);
            return (
              <tr key={e.id} className={cn("border-t", onStop && !active && "opacity-60")}>
                <td className="p-2">
                  <b>{e.title}</b>
                  {e.notes && (
                    <span className="block text-xs text-muted-foreground">{e.notes}</span>
                  )}
                </td>
                <td className="p-2">{e.category}</td>
                <td className="p-2 text-right tabular-nums">{inr(Number(e.amount))}</td>
                <td className="whitespace-nowrap p-2 text-xs">
                  {onStop ? (
                    <>
                      {RECURRENCE.find(([v]) => v === e.recurrence)?.[1]} from {e.expense_date}
                      {e.end_date ? ` to ${e.end_date}` : ""}
                      {!active && <Pill className="ml-1">ended</Pill>}
                    </>
                  ) : (
                    e.expense_date
                  )}
                </td>
                <td className="whitespace-nowrap p-2 text-right">
                  <Button size="sm" variant="ghost" onClick={() => onEdit(e)}>
                    Edit
                  </Button>
                  {onStop && active && (
                    <Button size="sm" variant="ghost" onClick={() => void onStop(e)}>
                      Stop
                    </Button>
                  )}
                  {confirm === e.id ? (
                    <Button size="sm" variant="destructive" onClick={() => void onDelete(e)}>
                      Delete?
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`Delete ${e.title}`}
                      onClick={() => setConfirm(e.id)}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
