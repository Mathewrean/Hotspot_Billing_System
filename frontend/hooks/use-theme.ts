"use client"

import { useTheme as useNextTheme } from "next-themes"

export function useTheme() {
  const { theme, resolvedTheme, setTheme } = useNextTheme()
  return { theme: resolvedTheme === "dark" ? "dark" as const : "light" as const, preference: theme, setTheme }
}
