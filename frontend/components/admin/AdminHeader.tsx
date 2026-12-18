
import Link from "next/link"
import { Wifi } from "lucide-react"
import { ThemeToggle } from "@/components/theme-toggle"

import { ReactNode } from "react"

interface AdminHeaderProps {
  children?: ReactNode
  compact?: boolean
}

const AdminHeader = ({ children, compact = false }: AdminHeaderProps) => (
  <header className="sticky top-0 z-50 w-full border-b border-border bg-card">
    <div className={compact ? "mx-auto max-w-6xl px-3 sm:px-6" : "container mx-auto px-4 sm:px-6 lg:px-8"}>
      <div className={`flex flex-wrap items-center justify-between gap-2 py-1.5 ${compact ? "min-h-12" : "min-h-16"}`}>
        <div className="flex items-center gap-2 sm:gap-4">
          <Link href="/" className="flex items-center space-x-2">
            <div className={`flex items-center justify-center rounded-lg bg-primary ${compact ? "h-8 w-8" : "h-10 w-10"}`}>
              <Wifi className={`text-primary-foreground ${compact ? "h-4 w-4" : "h-6 w-6"}`} />
            </div>
            <div>
              <p className={`font-semibold text-foreground ${compact ? "text-sm" : "text-base sm:text-xl"}`}>FastNet Admin</p>
              {!compact && <p className="text-xs text-muted-foreground">Management Dashboard</p>}
            </div>
          </Link>
        </div>
        <div className="flex items-center gap-2 sm:gap-4">
          <Link href="/" className={`font-medium text-muted-foreground hover:text-foreground transition-colors ${compact ? "text-xs" : "text-sm"}`}>Back to Portal</Link>
          <ThemeToggle />
          {children}
        </div>
      </div>
    </div>
  </header>
)

export default AdminHeader;
