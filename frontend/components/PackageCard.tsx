import { Star } from "lucide-react"

interface Package {
  label: string
  value: number
  price: string
  speed: string
  color: "blue" | "purple" | "green" | "yellow"
  popular: boolean
}

export default function PackageCard({ pkg, isSelected, onSelect }: {
  pkg: Package
  isSelected: boolean
  onSelect: (value: number) => void
}) {
  return (
    <button
      type="button"
      aria-pressed={isSelected}
      className="fastnet-package min-h-28 p-4 text-left"
      onClick={() => onSelect(pkg.value)}
    >
      <div className="text-lg font-bold sm:text-2xl">{pkg.price}</div>
      <div className="mt-2 text-sm font-semibold">{pkg.label}</div>
      <div className="mt-1 text-xs text-muted-foreground">{pkg.speed}</div>
      {pkg.popular && (
        <span className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-primary">
          <Star aria-hidden="true" className="h-3 w-3 fill-current" /> Popular
        </span>
      )}
    </button>
  )
}
