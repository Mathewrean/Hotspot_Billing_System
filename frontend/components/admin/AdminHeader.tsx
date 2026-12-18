
import Link from "next/link"
import { Wifi } from "lucide-react"
import { ThemeToggle } from "@/components/theme-toggle"

import { ReactNode } from "react"

interface AdminHeaderProps {
  children?: ReactNode
}

const AdminHeader = ({ children }: AdminHeaderProps) => (
  <header className="sticky top-0 z-50 w-full border-b border-border bg-card">
    <div className="container mx-auto px-4 sm:px-6 lg:px-8">
      <div className="flex min-h-16 flex-wrap items-center justify-between gap-2 py-2">
        <div className="flex items-center gap-2 sm:gap-4">
          <Link href="/" className="flex items-center space-x-2">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary">
              <Wifi className="h-6 w-6 text-primary-foreground" />
            </div>
            <div>
              <h1 className="text-base sm:text-xl font-bold text-foreground">FastNet Admin</h1>
              <p className="text-xs text-muted-foreground">Management Dashboard</p>
            </div>
          </Link>
        </div>
        <div className="flex items-center gap-2 sm:gap-4">
          <Link href="/" className="text-sm font-medium text-muted-foreground hover:text-foreground dark:hover:text-white transition-colors">Back to Portal</Link>
          <ThemeToggle />
          {children}
        </div>
      </div>
    </div>
  </header>
)

export default AdminHeader;
