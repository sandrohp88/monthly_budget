"use client";

import * as React from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHead } from "@/components/ui/page-head";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MoneyInput } from "@/components/money-input";
import { Money } from "@/components/money";
import { DateLabel } from "@/components/date-label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tile, TileGrid } from "@/components/ui/tile";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { todayIso } from "@/lib/dates";
import type { AssetRow } from "@/lib/db/schema";
import { useRefreshAfterMutation } from "@/lib/refresh-after-mutation";

const ASSET_CATEGORIES = [
  { value: "real_estate", label: "Real estate" },
  { value: "vehicle", label: "Vehicle" },
  { value: "investment", label: "Investment" },
  { value: "savings", label: "Savings" },
  { value: "retirement", label: "Retirement" },
  { value: "crypto", label: "Crypto" },
  { value: "other", label: "Other" },
] as const;

const CATEGORY_LABEL: Record<string, string> = Object.fromEntries(
  ASSET_CATEGORIES.map((c) => [c.value, c.label]),
);

function categoryLabel(cat: string): string {
  return CATEGORY_LABEL[cat] ?? cat.toUpperCase();
}

export function AssetsClient({
  initialAssets,
  timezone,
}: {
  initialAssets: AssetRow[];
  timezone: string;
}) {
  // Assets feed net worth on /reports (not the sidebar or the projection).
  const refreshAfterMutation = useRefreshAfterMutation();
  const [items, setItems] = React.useState<AssetRow[]>(initialAssets);
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<AssetRow | null>(null);

  const totalCents = items.reduce((s, a) => s + a.valueCents, 0);
  const categoryCount = new Set(items.map((a) => a.category)).size;
  const largest = items.reduce<AssetRow | null>(
    (best, a) => (!best || a.valueCents > best.valueCents ? a : best),
    null,
  );

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
      if (e.key === "n") {
        e.preventDefault();
        setEditing(null);
        setDialogOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const remove = async (id: string) => {
    const prev = items;
    setItems((curr) => curr.filter((a) => a.id !== id));
    try {
      const res = await fetch(`/api/assets/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("delete failed");
      toast.success("Asset archived");
      refreshAfterMutation();
    } catch (err) {
      setItems(prev);
      toast.error((err as Error).message);
    }
  };

  const openEdit = (asset: AssetRow) => {
    setEditing(asset);
    setDialogOpen(true);
  };

  return (
    <div className="space-y-6 fade-in">
      <PageHead
        title="Assets"
        subtitle="Track asset values for net worth calculation"
        actions={
          <Button
            variant="primary"
            onClick={() => {
              setEditing(null);
              setDialogOpen(true);
            }}
          >
            <Plus className="h-3 w-3" /> Add asset
          </Button>
        }
      />

      <TileGrid cols={3}>
        <Tile
          label="Total assets"
          value={<Money cents={totalCents} />}
          delta={`${items.length} asset${items.length === 1 ? "" : "s"}`}
        />
        <Tile
          label="Largest"
          value={
            largest ? (
              <Money cents={largest.valueCents} />
            ) : (
              <span className="text-[var(--text-2)] text-base">&mdash;</span>
            )
          }
          delta={largest ? largest.name : "no assets"}
        />
        <Tile label="Categories" value={categoryCount} delta="distinct" />
      </TileGrid>

      {items.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>No assets tracked</CardTitle>
          </CardHeader>
          <div className="px-4 py-8 text-center">
            <p className="mb-4 text-[11px] tracking-wide text-[var(--text-2)]">
              Add assets like property, vehicles, or investments to track net
              worth.
            </p>
            <Button
              variant="primary"
              onClick={() => {
                setEditing(null);
                setDialogOpen(true);
              }}
            >
              <Plus className="h-3 w-3" /> Add asset
            </Button>
          </div>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <div>
              <CardTitle className="mt-0.5">Tracked assets</CardTitle>
            </div>
          </CardHeader>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Category</TableHead>
                <TableHead>As of</TableHead>
                <TableHead className="text-right">Value</TableHead>
                <TableHead>Notes</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((a) => (
                <TableRow key={a.id}>
                  <TableCell className="font-semibold text-[var(--text-0)]">
                    {a.name}
                  </TableCell>
                  <TableCell>
                    <Badge variant="muted">{categoryLabel(a.category)}</Badge>
                  </TableCell>
                  <TableCell>
                    <DateLabel iso={a.asOfDate} format="short" />
                  </TableCell>
                  <TableCell className="text-right">
                    <Money cents={a.valueCents} />
                  </TableCell>
                  <TableCell className="text-[var(--text-2)]">
                    {a.notes ?? ""}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Edit"
                        onClick={() => openEdit(a)}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Archive"
                        onClick={() => remove(a.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell
                  colSpan={3}
                  className="text-[var(--text-0)]"
                >
                  Total &middot; {items.length} asset
                  {items.length === 1 ? "" : "s"}
                </TableCell>
                <TableCell className="text-right text-[var(--mint)]">
                  <Money cents={totalCents} />
                </TableCell>
                <TableCell colSpan={2} />
              </TableRow>
            </TableFooter>
          </Table>
        </Card>
      )}

      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open);
          if (!open) setEditing(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editing ? "Edit asset" : "Add asset"}
            </DialogTitle>
          </DialogHeader>
          <AssetForm
            initial={editing}
            timezone={timezone}
            onCancel={() => {
              setDialogOpen(false);
              setEditing(null);
            }}
            onSaved={(saved) => {
              if (editing) {
                setItems((prev) =>
                  prev.map((a) => (a.id === saved.id ? saved : a)),
                );
              } else {
                setItems((prev) =>
                  [...prev, saved].sort(
                    (a, b) => b.valueCents - a.valueCents,
                  ),
                );
              }
              setDialogOpen(false);
              setEditing(null);
              refreshAfterMutation();
            }}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}

function AssetForm({
  initial,
  timezone,
  onCancel,
  onSaved,
}: {
  initial: AssetRow | null;
  timezone: string;
  onCancel: () => void;
  onSaved: (a: AssetRow) => void;
}) {
  const today = todayIso(timezone);
  const [name, setName] = React.useState(initial?.name ?? "");
  const [valueCents, setValueCents] = React.useState(
    initial?.valueCents ?? 0,
  );
  const [category, setCategory] = React.useState(
    initial?.category ?? "other",
  );
  const [notes, setNotes] = React.useState(initial?.notes ?? "");
  const [asOfDate, setAsOfDate] = React.useState(
    initial?.asOfDate ?? today,
  );
  const [submitting, setSubmitting] = React.useState(false);
  const categoryId = React.useId();

  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setSubmitting(true);
        try {
          const isEdit = !!initial;
          const url = isEdit
            ? `/api/assets/${initial.id}`
            : "/api/assets";
          const method = isEdit ? "PATCH" : "POST";
          const res = await fetch(url, {
            method,
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              name: name.trim(),
              valueCents,
              category,
              notes: notes.trim() || null,
              asOfDate,
            }),
          });
          const json = await res.json();
          if (!res.ok) throw new Error(json.error ?? "save failed");
          onSaved(json.asset as AssetRow);
          toast.success(isEdit ? "Asset updated" : "Asset added");
        } catch (err) {
          toast.error((err as Error).message);
        } finally {
          setSubmitting(false);
        }
      }}
    >
      <div className="grid grid-cols-2 gap-4">
        <div className="col-span-2 space-y-1.5">
          <Label htmlFor="name">Name</Label>
          <Input
            id="name"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. House, Car, 401(k)"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="value">VALUE ($)</Label>
          <MoneyInput
            id="value"
            valueCents={valueCents}
            onChangeCents={setValueCents}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="asOfDate">As of date</Label>
          <Input
            id="asOfDate"
            type="date"
            required
            value={asOfDate}
            onChange={(e) => setAsOfDate(e.target.value)}
          />
        </div>
        <div className="col-span-2 space-y-1.5">
          <Label htmlFor={categoryId}>Category</Label>
          <Select value={category} onValueChange={setCategory}>
            <SelectTrigger id={categoryId}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ASSET_CATEGORIES.map((c) => (
                <SelectItem key={c.value} value={c.value}>
                  {c.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="col-span-2 space-y-1.5">
          <Label htmlFor="notes">Notes</Label>
          <Input
            id="notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Optional notes"
          />
        </div>
      </div>
      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          onClick={onCancel}
          disabled={submitting}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          variant="primary"
          disabled={submitting || !name.trim()}
        >
          {submitting ? "Saving…" : "Save"}
        </Button>
      </DialogFooter>
    </form>
  );
}
