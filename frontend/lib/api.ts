// API configuration optimized for Node.js/Express backend
// Keeping this relative by default lets the integrated production server and
// local development use the same origin.  A separately hosted API can still
// be configured explicitly with NEXT_PUBLIC_API_BASE_URL.
export const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL || process.env.NEXT_PUBLIC_API_URL || ""

// Daraja Mpesa API base URL
export const DARAJA_API_BASE_URL = "http://localhost:3000"

// Socket.IO import for real-time updates
import { io, Socket } from 'socket.io-client'

export interface ApiResponse<T = any> {
  success: boolean
  data?: T
  message?: string
  error?: string
}

export interface NetworkNode {
  id: string
  label: string
  kind: "router" | "ap" | "endpoint" | "neighbor"
  status: "online" | "observed"
  uploadBytes: string | null
  downloadBytes: string | null
  interfaceRxBytes?: string | null
  interfaceTxBytes?: string | null
  liveUploadBps?: string | null
  liveDownloadBps?: string | null
  planAdvertisedMbps?: number | null
  sessionUploadBytes?: string | null
  sessionDownloadBytes?: string | null
  lifetimeUploadBytes?: string | null
  lifetimeDownloadBytes?: string | null
  paidTransactionUploadBytes?: string | null
  paidTransactionDownloadBytes?: string | null
}

export interface NetworkOverview {
  wan?: {
    interface: string | null
    sampleWindowSeconds: number | null
    uploadBps: string | null
    downloadBps: string | null
    uploadBytes: string | null
    downloadBytes: string | null
    plannedUploadBps: string | null
    plannedDownloadBps: string | null
  }
  accountedNetwork?: { uploadBytes: string; downloadBytes: string; latestRecordAt: string } | null
  observedAt: string
  nodes: NetworkNode[]
  links: { from: string; to: string; kind: "neighbor" | "associated" | "gateway" }[]
  warnings: string[]
}

export interface PaymentRequest {
  phone: string
  amount: number
  package: string
  macAddress: string
  speed: string
}

export interface PaymentResponse {
  transactionId: string
  mpesaRef?: string | null
  status: "pending" | "completed" | "failed"
  accessStatus?: "pending" | "active" | "expiring" | "expired" | null
  expiresAt: string | null
}

export interface User {
  id: number
  phone: string
  macAddress: string
  status: "active" | "expired" | "blocked"
  currentPackage?: string
  expiresAt?: string
  totalSpent: number
  sessionsCount: number
  lastSeen: string
}

export interface Transaction {
  id: string
  phone: string
  amount: number
  package: string
  status: "completed" | "failed" | "pending" | "refunded"
  timestamp: string
  mpesaRef: string
  mpesaReceipt?: string
  expiresAt?: string | null
}

export interface SystemStats {
  totalUsers: number
  activeUsers: number
  todayRevenue: number
  successRate: number
  pendingPayments: number
  blockedUsers: number
}

export interface LoanEligibility {
  eligible: boolean
  loanAmount?: number
  reason?: string
  recentPurchases?: number
  mostFrequentAmount?: number
}

export interface Loan {
  id: number
  userId: number
  amount: number
  status: 'active' | 'repaid' | 'overdue' | 'defaulted'
  borrowedAt: string
  dueAt: string
  repaidAt?: string
  repaymentAmount?: number
  interestRate: number
  createdAt: string
  updatedAt: string
  user: {
    username: string
    phone: string
  }
}

class ApiClient {
  private async request<T>(endpoint: string, options: RequestInit = {}): Promise<ApiResponse<T>> {
    try {
      // Get auth token for protected routes - check both admin and user tokens
      const adminToken = typeof window !== 'undefined' ? localStorage.getItem('admin_token') : null
      const userToken = typeof window !== 'undefined' ? localStorage.getItem('user_token') : null
      const token = adminToken || userToken
      const authHeaders: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {}

      const response = await fetch(`${API_BASE_URL}${endpoint}`, {
        headers: {
          "Content-Type": "application/json",
          ...authHeaders,
          ...options.headers,
        },
        ...options,
      })

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.message || data.error || "API request failed")
      }

      return data
    } catch (error) {
      console.error("API Error:", error)
      return {
        success: false,
        error: error instanceof Error ? error.message : "Unknown error occurred",
      }
    }
  }

  getAdminNetworkOverview(signal?: AbortSignal): Promise<ApiResponse<NetworkOverview>> {
    return this.request("/api/admin/network/overview", { signal })
  }

  // Device & Network APIs
  async getDeviceInfo(): Promise<ApiResponse<{ macAddress: string; ipAddress: string; deviceId: string }>> {
    return this.request("/api/device/info")
  }

  async registerDevice(macAddress: string): Promise<ApiResponse<{ deviceId: string }>> {
    return this.request("/api/device/register", {
      method: "POST",
      body: JSON.stringify({ macAddress }),
    })
  }

  // Payment APIs
  async initiatePayment(paymentData: PaymentRequest): Promise<ApiResponse<PaymentResponse>> {
    // Use the backend API instead of Daraja directly
    try {
      const response = await fetch(`${API_BASE_URL}/api/payments/initiate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(paymentData),
      })

      const data = await response.json()

      console.info("[payment-flow] STK initiation response received", {
        httpStatus: response.status,
        transactionId: data.data?.transactionId,
        checkoutId: data.data?.mpesaRef,
        status: data.data?.status,
      })

      if (!response.ok) {
        throw new Error(data.error || "Payment initiation failed")
      }

      // Transform response to match expected format
      return {
        success: true,
        data: {
          transactionId: data.data?.transactionId,
          mpesaRef: data.data?.mpesaRef || null,
          status: data.data?.status || "pending",
          expiresAt: data.data?.expiresAt || null,
        },
        message: data.message || "STK Push sent!",
      }
    } catch (error) {
      console.error("Payment API Error:", error)
      return {
        success: false,
        error: error instanceof Error ? error.message : "Unknown error occurred",
      }
    }
  }

  async checkPaymentStatus(transactionId: string): Promise<ApiResponse<PaymentResponse>> {
    return this.request(`/api/payments/status/${transactionId}`)
  }

  async getPaymentHistory(phone: string): Promise<ApiResponse<Transaction[]>> {
    // Optional: can be implemented later via /api/transactions?search=phone
    const resp = await this.getTransactions({ search: phone, limit: 100 })
    if (!resp.success || !resp.data) return { success: false, error: resp.error }
    return { success: true, data: resp.data.transactions }
  }

  // User Management APIs
  async getUsers(params?: {
    search?: string
    status?: string
    page?: number
    limit?: number
  }): Promise<ApiResponse<{ users: User[]; total: number; page: number; totalPages: number }>> {
    const queryParams = new URLSearchParams()
    if (params?.search) queryParams.append("search", params.search)
    if (params?.status && params.status !== "all") queryParams.append("status", params.status)
    if (params?.page) queryParams.append("page", params.page.toString())
    if (params?.limit) queryParams.append("limit", params.limit.toString())
    return this.request(`/api/users?${queryParams.toString()}`)
  }

  async getUserDetails(userId: number): Promise<ApiResponse<User & { transactions: Transaction[] }>> {
    return this.request(`/api/users/${userId}`)
  }

  async blockUser(userId: number): Promise<ApiResponse> {
    return this.request(`/api/users/${userId}/block`, { method: "POST" })
  }

  async unblockUser(userId: number): Promise<ApiResponse> {
    return this.request(`/api/users/${userId}/unblock`, { method: "POST" })
  }

  async deleteUser(userId: number): Promise<ApiResponse> {
    return this.request(`/api/users/${userId}`, { method: "DELETE" })
  }

  async disconnectUser(userId: number): Promise<ApiResponse> {
    return this.request(`/api/users/${userId}/disconnect`, { method: "POST" })
  }

  // Transaction APIs
  async getTransactions(params?: {
    search?: string
    status?: string
    page?: number
    limit?: number
    startDate?: string
    endDate?: string
  }): Promise<ApiResponse<{ transactions: Transaction[]; total: number; page: number; totalPages: number }>> {
    const queryParams = new URLSearchParams()
    if (params?.search) queryParams.append("search", params.search)
    if (params?.status && params.status !== "all") queryParams.append("status", params.status)
    if (params?.page) queryParams.append("page", params.page.toString())
    if (params?.limit) queryParams.append("limit", params.limit.toString())
    if (params?.startDate) queryParams.append("startDate", params.startDate)
    if (params?.endDate) queryParams.append("endDate", params.endDate)
    return this.request(`/api/transactions?${queryParams.toString()}`)
  }

  async refundTransaction(transactionId: string, reason?: string): Promise<ApiResponse> {
    return this.request(`/api/transactions/${transactionId}/refund`, { method: "POST", body: JSON.stringify({ reason }) })
  }

  async downloadReceipt(transactionId: string): Promise<ApiResponse<{ receiptUrl: string }>> {
    return this.request(`/api/transactions/${transactionId}/receipt`)
  }

  // Auth APIs
  async register(data: {
    username: string
    email?: string
    phone: string
    password: string
  }): Promise<ApiResponse<{
    user: { id: number; username: string; email: string | null; phone: string }
    token: string
  }>> {
    return this.request("/api/auth/register", {
      method: "POST",
      body: JSON.stringify(data),
    })
  }

  async login(data: { username: string; password: string }): Promise<ApiResponse<{
    user: { id: number; username: string; email: string | null; phone: string }
    token: string
  }>> {
    return this.request("/api/auth/login", {
      method: "POST",
      body: JSON.stringify(data),
    })
  }

  // Support APIs
  async submitSupportRequest(data: {
    name: string
    phone: string
    transactionCode: string
    message: string
  }): Promise<ApiResponse> {
    return this.request("/api/support/submit", {
      method: "POST",
      body: JSON.stringify(data),
    })
  }

  async getSupportRequests(params?: {
    status?: string
    page?: number
    limit?: number
    search?: string
  }): Promise<ApiResponse<{ requests: any[]; total: number; page: number; totalPages: number }>> {
    const queryParams = new URLSearchParams()
    if (params?.status) queryParams.append("status", params.status)
    if (params?.page) queryParams.append("page", params.page.toString())
    if (params?.limit) queryParams.append("limit", params.limit.toString())
    if (params?.search) queryParams.append("search", params.search)
    return this.request(`/api/support/requests?${queryParams.toString()}`)
  }

  async updateSupportRequestStatus(id: number, status: string): Promise<ApiResponse> {
    return this.request(`/api/support/requests/${id}/status`, {
      method: "PUT",
      body: JSON.stringify({ status }),
    })
  }

  async getSupportRequest(id: number): Promise<ApiResponse<any>> {
    return this.request(`/api/support/requests/${id}`)
  }

  async getUserSupportRequests(phone: string): Promise<ApiResponse<any[]>> {
    return this.request(`/api/support/user/requests?phone=${encodeURIComponent(phone)}`)
  }

  // System APIs
  async getSystemStats(): Promise<ApiResponse<SystemStats>> {
    const resp = await this.request<any>("/api/admin/summary")
    if (!resp.success || !resp.data) {
      return { success: false, error: resp.error || "Failed to load stats" }
    }
    const data = resp.data as any
    const mapped: SystemStats = {
      totalUsers: Number(data.totalUsers) || 0,
      activeUsers: Number(data.activeSessions) || 0,
      todayRevenue: Number(data.totalRevenue) || 0,
      successRate: 0,
      pendingPayments: Number(data.pendingPayments) || 0,
      blockedUsers: 0,
    }
    return { success: true, data: mapped }
  }

  async getSystemSettings(): Promise<ApiResponse<any>> {
    return { success: true, data: { } }
  }

  async updateSystemSettings(settings: any): Promise<ApiResponse> {
    return { success: true }
  }

  async restartNetworkService(): Promise<ApiResponse> {
    return { success: false, error: "Not implemented" }
  }

  async backupDatabase(): Promise<ApiResponse<{ backupFile: string }>> {
    return { success: false, error: "Not implemented" }
  }

  async getSystemLogs(params?: { level?: string; limit?: number }): Promise<ApiResponse<any[]>> {
    const queryParams = new URLSearchParams()
    if (params?.level) queryParams.append("level", params.level)
    if (params?.limit) queryParams.append("limit", params.limit.toString())
    return this.request(`/api/system/logs?${queryParams.toString()}`)
  }

  // ============================
  // ADMIN DASHBOARD API METHODS
  // ============================

  async getAdminDashboardStats(): Promise<ApiResponse<{
    totalRevenue: number
    totalVouchers: number
    completedPayments: number
    activeSessions: number
    routerOnline: boolean
    routerStatus: any
    activeDevices: any[]
  }>> {
    return this.request("/api/admin/dashboard/stats")
  }

  async getActiveSessions(): Promise<ApiResponse<any[]>> {
    return this.request("/api/admin/sessions")
  }

  async disconnectSession(macAddress: string): Promise<ApiResponse> {
    return this.request(`/api/admin/sessions/${encodeURIComponent(macAddress)}/disconnect`, {
      method: "POST",
    })
  }

  async manualWhitelistDevice(macAddress: string, durationLabel: string): Promise<ApiResponse> {
    return this.request("/api/admin/devices/whitelist", {
      method: "POST",
      body: JSON.stringify({ macAddress, durationLabel }),
    })
  }

  // Network Management APIs
  async getConnectedDevices(): Promise<ApiResponse<any[]>> {
    return this.request("/api/network/devices")
  }

  async disconnectAllUsers(): Promise<ApiResponse> {
    return this.request("/api/network/disconnect-all", { method: "POST" })
  }

  async getNetworkStatus(): Promise<ApiResponse<{ status: string; uptime: number; connectedUsers: number }>> {
    return this.request("/api/network/status")
  }

  // Loan APIs
  async checkLoanEligibility(): Promise<ApiResponse<LoanEligibility>> {
    return this.request("/api/loans/eligibility")
  }

  async requestLoan(amount: number): Promise<ApiResponse<Loan>> {
    return this.request("/api/loans/request", {
      method: "POST",
      body: JSON.stringify({ amount }),
    })
  }

  async repayLoan(loanId: number, amount: number, macAddress?: string): Promise<ApiResponse<Loan>> {
    return this.request(`/api/loans/repay/${loanId}`, {
      method: "POST",
      body: JSON.stringify({ amount, macAddress }),
    })
  }

  async initiateLoanRepayment(loanId: number, macAddress?: string): Promise<ApiResponse<{
    transactionId: string
    mpesaRef: string
    amount: number
    status: string
    willGrantWifiAccess: boolean
  }>> {
    return this.request(`/api/loans/repay/initiate/${loanId}`, {
      method: "POST",
      body: JSON.stringify({ macAddress }),
    })
  }

  async getUserLoans(): Promise<ApiResponse<Loan[]>> {
    return this.request("/api/loans/status")
  }

  // Admin Loan APIs
  async getAllLoans(params?: {
    status?: string
    userId?: number
  }): Promise<ApiResponse<Loan[]>> {
    const queryParams = new URLSearchParams()
    if (params?.status) queryParams.append("status", params.status)
    if (params?.userId) queryParams.append("userId", params.userId.toString())
    return this.request(`/api/loans/admin/all?${queryParams.toString()}`)
  }

  async createBypassLoan(userId: number, amount: number): Promise<ApiResponse<Loan>> {
    return this.request("/api/loans/admin/bypass", {
      method: "POST",
      body: JSON.stringify({ userId, amount }),
    })
  }

  async updateLoanStatus(loanId: number, status: string): Promise<ApiResponse<Loan>> {
    return this.request(`/api/loans/admin/${loanId}/status`, {
      method: "PUT",
      body: JSON.stringify({ status }),
    })
  }
}

export const apiClient = new ApiClient()

// WebSocket connection for real-time updates using Socket.IO
export class WebSocketClient {
  private socket: Socket | null = null
  private reconnectAttempts = 0
  private maxReconnectAttempts = 5
  private reconnectInterval = 5000
  private userId: number | null = null
  private userPhone: string | null = null
  private shouldReconnect = false

  connect(userId?: number, userPhone?: string) {
    // Clean up existing connection first
    if (this.socket) {
      this.shouldReconnect = false
      console.log("Cleaning up existing Socket.IO connection")
      this.socket.disconnect()
      this.socket = null
    }

    this.shouldReconnect = true
    this.userId = userId || null
    this.userPhone = userPhone || null
    const wsUrl = API_BASE_URL

    try {
      console.log("Creating new Socket.IO connection to:", wsUrl)
      this.socket = io(wsUrl, {
        transports: ['websocket', 'polling'],
        timeout: 20000,
      })

      this.socket.on('connect', () => {
        console.info("[payment-flow] WebSocket connected", { socketId: this.socket?.id })
        this.reconnectAttempts = 0
        // Emit connection status event
        window.dispatchEvent(new CustomEvent("websocket_connected", { detail: { connected: true } }))
        // Join user-specific room for loan updates
        if (this.userId) {
          this.socket?.emit('join_loan_room', this.userId)
        }
        // Join support room with phone number
        if (this.userPhone) {
          this.socket?.emit('join_support', this.userPhone)
        }
      })

      this.socket.on('disconnect', () => {
        console.warn("[payment-flow] WebSocket disconnected")
        // Emit disconnection status event
        window.dispatchEvent(new CustomEvent("websocket_connected", { detail: { connected: false } }))
        if (this.shouldReconnect) this.reconnect()
      })

      this.socket.on('connect_error', (error) => {
        console.error('[payment-flow] WebSocket connection error:', error)
        if (this.shouldReconnect) this.reconnect()
      })

      // Listen for loan events
      this.socket.on('loan_created', (data: any) => {
        console.log('Loan created event:', data)
        window.dispatchEvent(new CustomEvent('loan_created', { detail: data }))
      })

      this.socket.on('loan_repaid', (data: any) => {
        console.log('Loan repaid event:', data)
        window.dispatchEvent(new CustomEvent('loan_repaid', { detail: data }))
      })

      this.socket.on('loan_overdue', (data: any) => {
        console.log('Loan overdue event:', data)
        window.dispatchEvent(new CustomEvent('loan_overdue', { detail: data }))
      })

      this.socket.on('user_balanceUpdated', (data: any) => {
        console.log('Balance updated event:', data)
        window.dispatchEvent(new CustomEvent('user_balanceUpdated', { detail: data }))
      })

      this.socket.on('user_eligibilityUpdate', (data: any) => {
        console.log('Eligibility updated event:', data)
        window.dispatchEvent(new CustomEvent('user_eligibilityUpdate', { detail: data }))
      })

      // Listen for support request events
      this.socket.on('support_status_update', (data: any) => {
        console.log('Support status update event:', data)
        window.dispatchEvent(new CustomEvent('support_request_update', { detail: data }))
      })

      this.socket.on('support_request_created', (data: any) => {
        console.log('Support request created event:', data)
        window.dispatchEvent(new CustomEvent('support_request_update', { detail: data }))
      })

      // Listen for payment completion events
      this.socket.on('payment_completed', (data: any) => {
        console.info('[payment-flow] WebSocket payment_completed received', data)
        window.dispatchEvent(new CustomEvent('payment_completed', { detail: data }))
      })

      this.socket.on('payment_failed', (data: any) => {
        console.warn('[payment-flow] WebSocket payment_failed received', data)
        window.dispatchEvent(new CustomEvent('payment_failed', { detail: data }))
      })

    } catch (error) {
      console.error("Failed to create Socket.IO connection:", error)
    }
  }

  private reconnect() {
    if (this.shouldReconnect && this.reconnectAttempts < this.maxReconnectAttempts) {
      this.reconnectAttempts++
      setTimeout(() => {
        console.log(`Attempting to reconnect Socket.IO (${this.reconnectAttempts}/${this.maxReconnectAttempts})`)
        if (this.shouldReconnect) this.connect(this.userId || undefined, this.userPhone || undefined)
      }, this.reconnectInterval)
    }
  }

  disconnect() {
    this.shouldReconnect = false
    if (this.socket) {
      if (this.userId) {
        this.socket.emit('leave_loan_room', this.userId)
      }
      this.socket.disconnect()
      this.socket = null
    }
  }

  send(event: string, data: any) {
    if (this.socket && this.socket.connected) {
      this.socket.emit(event, data)
    }
  }
}

export const wsClient = new WebSocketClient()
