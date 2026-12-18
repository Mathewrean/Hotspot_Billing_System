"use client"

import { useState, useEffect, useRef } from "react"
import { CheckCircle, Clock, AlertTriangle, Phone, Package, Zap, Shield, Users, Globe, Star } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Header } from "@/components/header"
import { Footer } from "@/components/footer"
import { PaymentSuccessModal } from "@/components/payment-success-modal"
import { ToastProvider } from "@/components/toast-provider"
import { toast } from "sonner"
import { apiClient, type PaymentRequest } from "@/lib/api"
import { useDynamicTitle } from "@/hooks/use-dynamic-title"
import PackageCard from "@/components/PackageCard"
import StatusDisplay from "@/components/StatusDisplay"
import DeviceInfoPanel from "@/components/DeviceInfoPanel"
import InfoPanel from "@/components/InfoPanel"

// --- Constants ---
const packages: {
  label: string;
  value: number;
  price: string;
  speed: string;
  color: "blue" | "purple" | "green" | "yellow";
  popular: boolean;
}[] = [
  { label: "24 Hours", value: 30, price: "Ksh 30", speed: "5 Mbps", color: "blue", popular: true },
  { label: "12 Hours", value: 20, price: "Ksh 20", speed: "4 Mbps", color: "purple", popular: false },
  { label: "4 Hours", value: 15, price: "Ksh 15", speed: "3 Mbps", color: "green", popular: false },
  { label: "1 Hour", value: 10, price: "Ksh 10", speed: "2 Mbps", color: "yellow", popular: false },
]

// --- Main Component ---
export default function UserPortal() {
  const { title } = useDynamicTitle("Get Connected Instantly")
  const [phone, setPhone] = useState("")
  const [amount, setAmount] = useState(30)
  const [transactionId, setTransactionId] = useState<string | null>(null)
  const [status, setStatus] = useState<"pending" | "activating" | "unconfirmed" | "expired" | "completed" | "failed" | "">("")
  const [isLoading, setIsLoading] = useState(false)
  const [macAddress, setMacAddress] = useState("Loading...");
  const [showSuccessModal, setShowSuccessModal] = useState(false)
  const [paymentData, setPaymentData] = useState<any>(null)
  const polling = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pollingActive = useRef(false)
  const checkoutContext = useRef<{ amount: number; phone: string; label: string; speed: string } | null>(null)
  useEffect(() => () => {
    pollingActive.current = false
    if (polling.current) clearTimeout(polling.current)
  }, [])

  useEffect(() => {
    // Capture MAC address from captive portal URL (?mac=...&ip=...)
    const urlParams = new URLSearchParams(window.location.search)
    const macFromUrl = urlParams.get("mac")
    if (macFromUrl && /^([0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}$/.test(macFromUrl)) {
      setMacAddress(macFromUrl.toUpperCase())
      console.info("[device-info] MAC captured from captive portal URL", { mac: macFromUrl.toUpperCase() })
    } else {
      fetchDeviceInfo()
    }
  }, [])

  const fetchDeviceInfo = async () => {
    try {
      toast.info("Fetching device information...", { duration: 2000 })

      const response = await apiClient.getDeviceInfo()

      if (response.success && response.data) {
        setMacAddress(response.data.macAddress)
        toast.success("Device information loaded", { duration: 2000 })
      } else {
        throw new Error(response.error || "Failed to fetch device info")
      }
    } catch (error) {
      console.error("Error fetching device info:", error)
      setMacAddress("UNAVAILABLE")
      toast.error("Could not retrieve device information", {
        description: "Please check your network connection and refresh the page",
      })
    }
  }

     // ================= FIX 1 =================
  // Single source of truth for selected package
  const getSelectedPackage = () => {
    const pkg = packages.find((p) => p.value === amount)
    if (!pkg) {
      toast.error("Invalid package selected")
      return null
    }
    return pkg
  }

  const handlePayment = async () => {
    // ================= FIX 2 =================
    // Authentication guard
    const token = localStorage.getItem("user_token")
    if (!token) {
      window.location.href = "/login"
      return
    }

    if (!/^(07|01)\d{8}$/.test(phone)) {
      toast.error("Invalid phone number")
      return
    }

    // ================= FIX 3 =================
    // Correctly resolve selected package
    const selectedPackage = getSelectedPackage()
    if (!selectedPackage) return

    setIsLoading(true)
    setStatus("pending")

    toast.loading("Initiating M-Pesa payment...", {
      description: `${selectedPackage.price} for ${selectedPackage.label}`,
      id: "payment-loading",
    })

    try {
      const payload: PaymentRequest = {
        phone: `+254${phone.substring(1)}`,
        amount,
        package: selectedPackage.label,
        macAddress,
        speed: selectedPackage.speed,
      }

      const response = await apiClient.initiatePayment(payload)

      if (!response.success || !response.data) {
        throw new Error(response.error)
      }

      const checkout = response.data.transactionId
      checkoutContext.current = { amount, phone: `+254${phone.substring(1)}`, label: selectedPackage.label, speed: selectedPackage.speed }
      setTransactionId(checkout)
      setStatus("pending")
      void pollPaymentStatus(checkout)
    } catch (err) {
      setStatus("failed")
      toast.dismiss("payment-loading")
      toast.error("Payment failed")
    } finally {
      setIsLoading(false)
    }
  }

  // ================= FIX 5 =================
const pollPaymentStatus = async (txnId: string) => {
    if (pollingActive.current) return
    pollingActive.current = true
    const purchase = checkoutContext.current
    if (!purchase) { pollingActive.current = false; return }
    let attempts = 0
    let paid = status === "activating"
    const poll = async () => {
      const response = await apiClient.checkPaymentStatus(txnId)
      if (!pollingActive.current) return
      const details = response.success ? response.data : null
      if (details?.status === "completed") {
        paid = true
        if (details.accessStatus === "active") {
          pollingActive.current = false
          setPaymentData({ transactionId: txnId, amount: purchase.amount, package: purchase.label,
            packageLabel: purchase.label, phone: purchase.phone,
            mpesaRef: details.mpesaRef, expiresAt: details.expiresAt, speed: purchase.speed })
          setStatus("completed")
          toast.dismiss("payment-loading")
          toast.success("Wi-Fi access is active")
          setShowSuccessModal(true)
          return
        }
        if (details.accessStatus === "expired" || details.accessStatus === "expiring") {
          pollingActive.current = false
          setStatus("expired")
          toast.dismiss("payment-loading")
          return
        }
        setStatus("activating")
        toast.dismiss("payment-loading")
      } else if (!paid && details?.status === "failed") {
        pollingActive.current = false
        setStatus("failed")
        toast.dismiss("payment-loading")
        toast.error("Payment was not completed.")
        return
      }
      if (++attempts < 6) {
        polling.current = setTimeout(() => { void poll() }, 10_000)
      } else {
        pollingActive.current = false
        setStatus(paid ? "activating" : "unconfirmed")
        toast.dismiss("payment-loading")
        toast.info(paid ? "Payment confirmed; activation still pending" : "Payment is not yet confirmed",
          { description: "Check status again or contact support. Don’t pay again for this purchase." })
      }
    }
    await poll()
  }

  const handlePhoneChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value
    setPhone(value)

    // Real-time validation feedback
    if (value && !/^(07|01)\d{0,8}$/.test(value)) {
      toast.error("Invalid format", {
        description: "Phone number should start with 07 or 01",
        duration: 2000,
      })
    }
  }

  return (
    <>
      <ToastProvider />
      <div className="site-shell">
        <Header />
        <main className="site-container py-8 sm:py-12">
          <div className="mx-auto max-w-6xl">
            {/* Hero Section */}
            <div className="fastnet-panel mb-8 p-6 text-center">
              <p className="section-kicker mb-3 text-primary">FastNet WiFi</p>
              <h1 className="text-4xl font-bold tracking-tight text-foreground sm:text-6xl">Get connected, instantly.</h1>
              <p className="mx-auto mt-4 max-w-2xl text-base text-muted-foreground sm:text-lg">
                Choose your internet package and pay securely with M-Pesa. Fast, reliable, and affordable internet
                access.
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Payment Form */}
              <Card className="fastnet-panel">
                <CardHeader className="px-6 pb-2 pt-6">
                  <CardTitle className="flex text-foreground">
                    <Zap className="mr-2 h-5 w-5 text-primary" />
                    Quick Payment
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-6 px-6 pb-6 pt-4">
                  {/* Phone Input */}
                  <div className="space-y-2">
                    <Label htmlFor="phone" className="flex text-foreground">
                      <Phone className="mr-2 h-4 w-4 text-primary" />
                      M-Pesa Number
                    </Label>
                    <Input
                      id="phone"
                      type="tel"
                      placeholder="0798750585"
                      value={phone}
                      onChange={handlePhoneChange}
                      className="field-input"
                      maxLength={10}
                    />
                  </div>

                  {/* Package Selection */}
                  <div className="space-y-4">
                    <Label className="flex text-foreground">
                      <Package className="mr-2 h-4 w-4 text-primary" />
                      Select Package
                    </Label>
                    <div className="grid grid-cols-2 gap-2">
                      {packages.map((pkg) => (
                        <PackageCard key={pkg.value} pkg={pkg} isSelected={amount === pkg.value} onSelect={setAmount} />
                      ))}
                    </div>
                  </div>

                  {/* Payment Buttons */}
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Button
                      onClick={handlePayment}
                      disabled={isLoading || ["pending", "activating", "unconfirmed"].includes(status) || !phone || phone.length !== 10}
                      className="action-primary w-full"
                    >
                      {isLoading ? (
                        <>
                          <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-primary-foreground mr-2"></div>
                          Processing...
                        </>
                      ) : (
                        <>
                          <Zap className="w-5 h-5 mr-2" />
                          Pay with M-Pesa - {packages.find((p) => p.value === amount)?.price}
                        </>
                      )}
                    </Button>

                    <p className="text-sm text-muted-foreground">Okoa Internet is unavailable during the paid pilot.</p>
                  </div>

                  <StatusDisplay status={status} />
                  {transactionId && ["pending", "activating", "unconfirmed"].includes(status) && (
                    <button type="button" className="underline" onClick={() => { void pollPaymentStatus(transactionId) }}>
                      Check payment and access status
                    </button>
                  )}
                </CardContent>
              </Card>

              {/* Info Panel */}
              <div className="space-y-6">
                <InfoPanel />
                <DeviceInfoPanel macAddress={macAddress} status={status} />
              </div>
            </div>
          </div>
        </main>
        <Footer />
        {/* Success Modal */}
        {paymentData && (
          <PaymentSuccessModal
            isOpen={showSuccessModal}
            onClose={() => setShowSuccessModal(false)}
            paymentData={paymentData}
          />
        )}
      </div>
    </>
  )
}
