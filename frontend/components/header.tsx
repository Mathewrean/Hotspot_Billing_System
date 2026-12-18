"use client"

import { useState, useEffect } from "react"
import { Wifi, Menu, X, User, LogOut } from "lucide-react"
import { Button } from "@/components/ui/button"
import { ThemeToggle } from "@/components/theme-toggle"
import { AuthModal } from "@/components/AuthModal"
import { useUserAuth } from "@/hooks/use-user-auth"
import Link from "next/link"
import { usePathname } from "next/navigation"

const navLinks = [
  { href: "/packages", label: "Packages" },
  { href: "/dashboard", label: "Dashboard" },
  { href: "/support", label: "Support" },
]

export function Header() {
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const [showAuthModal, setShowAuthModal] = useState(false)
  const [isAuthenticated, setIsAuthenticated] = useState(false)
  const { logout } = useUserAuth()
  const pathname = usePathname()

  useEffect(() => {
    const token = localStorage.getItem('user_token')
    const userData = localStorage.getItem('user_data')
    if (token && userData) {
      setIsAuthenticated(true)
    }
  }, [])

  const handleAuthSuccess = (user: any, token: string) => {
    setShowAuthModal(false)
    setIsAuthenticated(true)
  }

  const handleLogout = () => {
    logout()
    setIsAuthenticated(false)
  }

  const isActive = (href: string) => pathname === href

  return (
    <header className="sticky top-0 z-50 w-full border-b border-border bg-card">
      <div className="site-container">
        <div className="flex min-h-14 items-center justify-between">
          {/* Brand */}
          <div className="flex items-center space-x-3">
            <Link href="/" className="flex items-center space-x-2">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary">
                <Wifi className="h-5 w-5 text-primary-foreground" />
              </div>
              <div>
                <h1 className="text-lg font-bold text-foreground">FastNet</h1>
                <p className="text-xs text-primary font-medium">WiFi billing</p>
              </div>
            </Link>
          </div>

          {/* Desktop Navigation */}
          <nav className="hidden md:flex items-center gap-4">
            <ThemeToggle />
            {navLinks.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className={`px-4 py-2 text-sm font-medium transition-all ${
                  isActive(link.href)
                    ? "text-primary"
                    : "text-muted-foreground hover:text-primary"
                }`}
                onClick={() => setIsMenuOpen(false)}
              >
                {link.label}
              </Link>
            ))}
            {isAuthenticated ? (
              <Button
                onClick={handleLogout}
                variant="ghost"
                size="sm"
                className="h-auto rounded-none px-4 py-2 text-muted-foreground hover:bg-primary hover:text-primary-foreground hover:shadow-sm transition-all"
              >
                <LogOut className="w-4 h-4 mr-2" />
                Logout
              </Button>
            ) : (
              <Link
                href="/login"
                className="px-4 py-2 text-sm font-semibold text-muted-foreground hover:text-primary"
              >
                Login
              </Link>
            )}
          </nav>

          {/* Mobile navigation toggle */}
          <div className="flex items-center gap-2 md:hidden">
            <ThemeToggle />
            <Button
              variant="ghost"
              size="icon"
              className="rounded-none border-2 border-border text-muted-foreground"
              onClick={() => setIsMenuOpen(!isMenuOpen)}
            >
              {isMenuOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
            </Button>
          </div>
        </div>

        {/* Mobile Navigation - slide out overlay */}
        {isMenuOpen && (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm" onClick={() => setIsMenuOpen(false)} />
        )}
        {isMenuOpen && (
          <div className="fixed inset-y-0 left-0 z-50 w-full sm:w-72 bg-card shadow-2xl transform transition-transform duration-300 translate-x-0 sm:translate-x-0 border-r border-border">
            <div className="p-6 border-b border-border">
              <Link href="/" className="flex items-center space-x-2">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary">
                  <Wifi className="h-5 w-5 text-primary-foreground" />
                </div>
                <div>
                  <h1 className="text-lg font-bold text-foreground">FastNet</h1>
                </div>
              </Link>
            </div>
            <nav className="px-6 space-y-1">
              {navLinks.map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  className={`block px-5 py-3 text-sm font-medium transition-all ${
                    isActive(link.href)
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:bg-sky-600/10 hover:text-primary"
                  }`}
                  onClick={() => setIsMenuOpen(false)}
                >
                  {link.label}
                </Link>
              ))}
              <div className="pt-6 pb-4 border-t border-border">
                {isAuthenticated ? (
                  <Button
                    onClick={() => { handleLogout(); setIsMenuOpen(false) }}
                    variant="ghost"
                    size="sm"
                    className="w-full justify-start rounded-none px-5 py-3 text-muted-foreground hover:bg-primary hover:text-primary-foreground hover:shadow-sm transition-all"
                  >
                    <LogOut className="w-4 h-4 mr-2" />
                    Logout
                  </Button>
                ) : (
                  <Link
                    href="/login"
                    className="block px-5 py-3 text-sm font-semibold text-muted-foreground hover:text-primary"
                    onClick={() => setIsMenuOpen(false)}
                  >
                    Login
                  </Link>
                )}
              </div>
            </nav>
          </div>
        )}

        <AuthModal
          isOpen={showAuthModal}
          onClose={() => setShowAuthModal(false)}
          onAuthSuccess={handleAuthSuccess}
        />
      </div>
    </header>
  )
}
