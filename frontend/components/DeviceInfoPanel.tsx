import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"

const DeviceInfoPanel = ({ macAddress, status }: { macAddress: string; status: string }) => (
  <Card className="border-0 bg-card shadow-sm overflow-hidden">
    <CardHeader className="pb-3">
      <CardTitle className="text-base font-bold text-foreground">Device Information</CardTitle>
    </CardHeader>
    <CardContent className="pt-0">
      <div className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
        <div className="rounded bg-muted p-3">
          <p className="font-medium text-foreground">MAC Address</p>
          <p className="mt-1 font-mono text-xs text-primary">{macAddress}</p>
        </div>
        <div className="rounded bg-muted p-3">
          <p className="font-medium text-foreground">Status</p>
          <div className="mt-1">
          <Badge
            variant="outline"
            className={
              status === "completed"
                ? "rounded-none border-primary text-primary"
                : "rounded-none border-slate-400 text-muted-foreground"
            }
          >
            {status === "completed" ? "Connected" : "Not Connected"}
          </Badge>
        </div>
        </div>
      </div>
    </CardContent>
  </Card>
)

export default DeviceInfoPanel
