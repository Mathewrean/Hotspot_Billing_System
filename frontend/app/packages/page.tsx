"use client"

import { useState, useEffect, useRef } from "react"
import { useRouter } from "next/navigation"
import { CheckCircle, Clock, AlertTriangle, Phone, Package, Zap, Shield, Users, Globe, Star, CreditCard, Wifi } from "lucide-react"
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
import TrustIndicators from "@/components/TrustIndicators"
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
export default function PackagesPage() {
  const { title } = useDynamicTitle("Internet Packages")
  const [phone, setPhone] = useState("")
  const [amount, setAmount] = useState(30)
  const [transactionId, setTransactionId] = useState<string | null>(null)
  const [status, setStatus] = useState<"pending" | "activating" | "unconfirmed" | "expired" | "completed" | "failed" | "">("")
  const [isLoading, setIsLoading] = useState(false)
  const [macAddress, setMacAddress] = useState("Loading...")
  const [showSuccessModal, setShowSuccessModal] = useState(false)
  const [paymentData, setPaymentData] = useState<any>(null)
  const [isAuthenticated, setIsAuthenticated] = useState(false)
  const polling = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pollingActive = useRef(false)
  const checkoutContext = useRef<{ amount: number; phone: string; label: string; speed: string } | null>(null)
  useEffect(() => () => {
    pollingActive.current = false
    if (polling.current) clearTimeout(polling.current)
  }, [])
  const router = useRouter()

  useEffect(() => {
    // Check authentication
    const token = localStorage.getItem('user_token')
    if (!token) {
      router.push('/login')
      return
    }
    setIsAuthenticated(true)

    // Capture MAC address from captive portal URL (?mac=...&ip=...)
    const urlParams = new URLSearchParams(window.location.search)
    const macFromUrl = urlParams.get("mac")
    if (macFromUrl && /^([0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}$/.test(macFromUrl)) {
      setMacAddress(macFromUrl.toUpperCase())
      console.info("[device-info] MAC captured from captive portal URL", { mac: macFromUrl.toUpperCase() })
    } else {
      fetchDeviceInfo()
    }
  }, [router])

  const fetchDeviceInfo = async () => {
    try {
      const response = await apiClient.getDeviceInfo()

      if (response.success && response.data) {
        setMacAddress(response.data.macAddress)
      } else {
        setMacAddress("UNAVAILABLE")
      }
    } catch (error) {
      console.error("Error fetching device info:", error)
      setMacAddress("UNAVAILABLE")
    }
  }

  const handlePayment = async () => {
    // Validation
    if (!/^(07|01)\d{8}$/.test(phone)) {
      toast.error("Invalid phone number", {
        description: "Please enter a valid 10-digit phone number starting with 07 or 01",
      })
      return
    }

    if (!amount) {
      toast.error("No package selected", {
        description: "Please select a package before proceeding",
      })
      return
    }

    const selectedPackage = packages.find((p) => p.value === amount)
    if (!selectedPackage) {
      toast.error("Invalid package selected")
      setIsLoading(false)
      return
    }

    setIsLoading(true)
    setStatus("pending")

    toast.loading("Initiating M-Pesa payment...", {
      description: `${selectedPackage.price} for ${selectedPackage.label}`,
      id: "payment-loading",
    })

    try {
      const paymentPayload: PaymentRequest = {
        phone: `+254${phone.substring(1)}`,
        amount,
        package: selectedPackage.label,
        macAddress,
        speed: selectedPackage.speed,
      }


      const response = await apiClient.initiatePayment(paymentPayload)

      if (response.success && response.data) {
        const checkout = response.data.transactionId
        checkoutContext.current = { amount, phone: `+254${phone.substring(1)}`, label: selectedPackage.label, speed: selectedPackage.speed }
        setTransactionId(checkout)
        setStatus("pending")
        void pollPaymentStatus(checkout)
      } else {
        throw new Error(response.error || "Payment initiation failed")
      }
    } catch (error) {
      setStatus("failed")
      toast.dismiss("payment-loading")
      const errMsg = error instanceof Error ? error.message : String(error)
      toast.error("Payment error", {
        description: errMsg || "An unexpected error occurred. Please try again.",
        duration: 4000,
      })
    } finally {
      setIsLoading(false)
    }
  }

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

  if (!isAuthenticated) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
      </div>
    )
  }

  return (
    <>
      <ToastProvider />
      <div className="site-shell min-h-screen">
        <Header />
        <main className="site-container py-8 lg:py-14">
          <div className="max-w-6xl mx-auto">
            {/* Hero Section */}
            <div className="text-center mb-12">
              <div className="mx-auto w-16 h-16 rounded-2xl bg-primary shadow-sm flex items-center justify-center mb-6">
                <Package className="w-10 h-10 text-primary-foreground" />
              </div>
              <h1 className="text-4xl lg:text-5xl font-bold text-foreground mb-4">
                Choose Your
                <span className="block text-primary">
                  Internet Package
                </span>
              </h1>
              <p className="text-lg text-muted-foreground max-w-2xl mx-auto">
                Select the perfect package for your internet needs. Fast, reliable, and affordable connectivity.
              </p>
            </div>

            <TrustIndicators />

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 lg:gap-8">
              {/* Package Selection */}
              <div className="space-y-6">
                <Card className="fastnet-panel">
                  <CardHeader>
                    <CardTitle className="text-foreground flex items-center">
                      <Package className="w-5 h-5 mr-2 text-primary" />
                      Available Packages
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="grid grid-cols-2 gap-3">
                      {packages.map((pkg) => (
                        <PackageCard key={pkg.value} pkg={pkg} isSelected={amount === pkg.value} onSelect={setAmount} />
                      ))}
                    </div>
                  </CardContent>
                </Card>

                {/* Payment Form */}
                <Card className="fastnet-panel">
                  <CardHeader>
                    <CardTitle className="text-foreground flex items-center">
                      <Zap className="w-5 h-5 mr-2 text-primary" />
                      Payment Details
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-6">
                    {/* Phone Input */}
                    <div className="space-y-2">
                      <Label htmlFor="phone" className="text-muted-foreground flex items-center">
                        <Phone className="w-4 h-4 mr-2" />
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

                    {/* Payment Button */}
                    <Button
                      onClick={handlePayment}
                      disabled={isLoading || ["pending", "activating", "unconfirmed"].includes(status) || !phone || phone.length !== 10}
                      className="action-primary w-full h-12 disabled:opacity-50"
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

                    <StatusDisplay status={status} />
                  {transactionId && ["pending", "activating", "unconfirmed"].includes(status) && (
                    <button type="button" className="underline" onClick={() => { void pollPaymentStatus(transactionId) }}>
                      Check payment and access status
                    </button>
                  )}
                  </CardContent>
                </Card>
              </div>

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
