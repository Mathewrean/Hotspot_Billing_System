"use client"

import { useEffect, useState } from "react"
import { useTheme } from "@/hooks/use-theme"

export function ThemeToggle() {
  const { preference, setTheme } = useTheme()
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])

  return (
    <label className="fastnet-theme-control">
      <span className="sr-only">Color theme</span>
      <select value={mounted ? (preference ?? "system") : "system"} disabled={!mounted}
        onChange={(event) => setTheme(event.target.value)}>
        <option value="system">System</option>
        <option value="light">Light</option>
        <option value="dark">Dark</option>
      </select>
    </label>
  )
}
