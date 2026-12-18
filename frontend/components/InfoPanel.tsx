import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card"
import { Zap, Shield, Globe } from "lucide-react"

const InfoPanel = () => (
  <Card className="border border-border bg-card shadow-sm border-border bg-card">
    <CardHeader>
      <CardTitle className="text-base text-foreground">How It Works</CardTitle>
    </CardHeader>
    <CardContent className="space-y-5 pt-0">
      <div className="flex items-start gap-3">
        <Zap className="mt-1 h-5 w-5 text-primary" />
        <div>
          <h3 className="font-semibold text-foreground">Pay with M-Pesa</h3>
          <p className="text-sm text-muted-foreground">Select a package and pay instantly via M-Pesa STK Push.</p>
        </div>
      </div>
      <div className="flex items-start gap-3">
        <Shield className="mt-1 h-5 w-5 text-primary" />
        <div>
          <h3 className="font-semibold text-foreground">Instant Access</h3>
          <p className="text-sm text-muted-foreground">Your device is whitelisted on the router immediately after payment.</p>
        </div>
      </div>
      <div className="flex items-start gap-3">
        <Globe className="mt-1 h-5 w-5 text-primary" />
        <div>
          <h3 className="font-semibold text-foreground">Auto-Reconnect</h3>
          <p className="text-sm text-muted-foreground">Returning devices with active sessions reconnect automatically.</p>
        </div>
      </div>
    </CardContent>
  </Card>
)

export default InfoPanel
