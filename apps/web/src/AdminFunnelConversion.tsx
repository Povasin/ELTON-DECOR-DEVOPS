const percent = new Intl.NumberFormat("ru-RU", { style: "percent", maximumFractionDigits: 1 })

export function funnelRatio(value: number | null, base: number | null) {
  return value === null || base === null || base <= 0 ? null : value / base
}

export function AdminFunnelConversion({ label, value, formula }: { label: string; value: number | null; formula?: string }) {
  const text = value === null ? "—" : percent.format(value)
  return <span className="admin-funnel-conversion" aria-label={`${label} ${text}`} title={formula ? `${label} (${formula})` : label}>{text}</span>
}
