import { CheckCircle, Clock, AlertTriangle } from "lucide-react"

const StatusDisplay = ({ status }: { status: "pending" | "activating" | "unconfirmed" | "expired" | "completed" | "failed" | "" }) => {
  if (!status) return null

  const statusConfig = {
    pending: {
      icon: Clock,
      className: "fastnet-status-warning",
      text: "Processing payment...",
      iconClass: "animate-pulse",
    },
    activating: {
      icon: Clock,
      className: "fastnet-status-warning",
      text: "Payment confirmed. Wi-Fi activation is pending. Don’t pay again.",
      iconClass: "",
    },
    unconfirmed: {
      icon: AlertTriangle,
      className: "fastnet-status-warning",
      text: "Payment status is unconfirmed. Check again before making another payment.",
      iconClass: "",
    },
    expired: {
      icon: Clock,
      className: "fastnet-status-info",
      text: "The paid window ended. If access never activated, contact support with your M-Pesa receipt.",
      iconClass: "",
    },
    completed: {
      icon: CheckCircle,
      className: "fastnet-status-success",
      text: "Wi-Fi access is active.",
      iconClass: "",
    },
    failed: {
      icon: AlertTriangle,
      className: "fastnet-status-error",
      text: "Payment failed. Please try again.",
      iconClass: "",
    },
  }

  const config = statusConfig[status]
  if (!config) return null
  const Icon = config.icon

  return (
    <div role="status"
      className={`flex items-center justify-center p-4 rounded-lg border transition-all duration-300 ${config.className}`}
    >
      <Icon className={`w-5 h-5 mr-3 ${config.iconClass}`} />
      <span className="font-medium">{config.text}</span>
    </div>
  )
}

export default StatusDisplay
