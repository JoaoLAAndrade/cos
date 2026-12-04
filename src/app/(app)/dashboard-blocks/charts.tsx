"use client";

import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

// Labels and numbers arrive ready from the server; this file only draws them.
const full = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const short = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 1 });
const money = (cents: unknown) => full.format(Number(cents) / 100);
const axis = (cents: number) => short.format(cents / 100);

const tick = { fill: "var(--muted-foreground)", fontSize: 12 };
const tooltip = {
  contentStyle: { background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, color: "var(--popover-foreground)" },
  itemStyle: { color: "var(--popover-foreground)" },
  cursor: { fill: "var(--muted)", opacity: 0.6 },
  formatter: money,
};

export function CollectedChart({ data, name }: { data: { label: string; cents: number }[]; name: string }) {
  return (
    <ResponsiveContainer width="100%" height={240}>
      <BarChart data={data} margin={{ top: 8, right: 0, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--border)" />
        <XAxis dataKey="label" tick={tick} tickLine={false} axisLine={{ stroke: "var(--input)" }} />
        <YAxis tickFormatter={axis} tick={tick} tickLine={false} axisLine={false} width={52} />
        <Tooltip {...tooltip} />
        <Bar dataKey="cents" name={name} fill="var(--chart-1)" radius={[4, 4, 0, 0]} maxBarSize={44} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}

const clip = (text: string) => (text.length > 14 ? `${text.slice(0, 13).trimEnd()}…` : text);

export function CostsChart({ data, planned, spent }: { data: { name: string; planned: number; spent: number }[]; planned: string; spent: string }) {
  return (
    <ResponsiveContainer width="100%" height={data.length * 56 + 72}>
      <BarChart data={data} layout="vertical" margin={{ top: 0, right: 12, bottom: 0, left: 0 }} barGap={2}>
        <CartesianGrid horizontal={false} stroke="var(--border)" />
        <XAxis type="number" tickFormatter={axis} tick={tick} tickLine={false} axisLine={false} />
        <YAxis type="category" dataKey="name" tickFormatter={clip} tick={tick} tickLine={false} axisLine={{ stroke: "var(--input)" }} width={124} />
        <Tooltip {...tooltip} />
        <Legend iconType="square" formatter={(value) => <span className="text-sm text-foreground">{value}</span>} />
        <Bar dataKey="planned" name={planned} fill="var(--chart-1)" radius={[0, 4, 4, 0]} barSize={14} isAnimationActive={false} />
        <Bar dataKey="spent" name={spent} fill="var(--chart-2)" radius={[0, 4, 4, 0]} barSize={14} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}
