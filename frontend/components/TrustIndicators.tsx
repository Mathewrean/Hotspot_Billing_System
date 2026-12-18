import { Shield, Users, Globe } from "lucide-react"

const TrustIndicators = () => (
  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-8">
    <div className="flex items-center gap-3 p-4 rounded bg-card border border-border shadow-sm">
      <Shield className="h-6 w-6 text-primary" />
      <div>
        <p className="text-sm font-semibold text-foreground">Secure Payment</p>
        <p className="text-xs text-muted-foreground">M-Pesa protected</p>
      </div>
    </div>
    <div className="flex items-center gap-3 p-4 rounded bg-card border border-border shadow-sm">
      <Users className="h-6 w-6 text-primary" />
      <div>
        <p className="text-sm font-semibold text-foreground">10,000+ Users</p>
        <p className="text-xs text-muted-foreground">Trusted daily</p>
      </div>
    </div>
    <div className="flex items-center gap-3 p-4 rounded bg-card border border-border shadow-sm">
      <Globe className="h-6 w-6 text-primary" />
      <div>
        <p className="text-sm font-semibold text-foreground">99.9% Uptime</p>
        <p className="text-xs text-muted-foreground">Reliable connection</p>
      </div>
    </div>
  </div>
)

export default TrustIndicators
