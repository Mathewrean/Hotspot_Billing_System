require("dotenv").config();

const express = require("express");
const cors = require("cors");
const http = require("http");
const jwt = require("jsonwebtoken");
const socketIo = require("socket.io");
const prisma = require("./config/prismaClient");
const logger = require("./src/logger");
const {
  disconnectAllUsers,
  disconnectByMac,
  getActiveDevices,
  getStatus,
  resolveObservedHotspotMac,
} = require("./config/mikrotik");

const { resolvePaymentClientIp } = require("./services/paymentDeviceIdentity");
const { createAccessProvisioningWorker } = require("./services/accessProvisioning");

const authRoutes = require("./routes/auth");
const adminRoutes = require("./routes/admin");
const loanRoutes = require("./routes/loanRoutes");
const mpesaRoutes = require("./routes/mpesaRoutes");
const mpesaCallback = require("./routes/mpesaCallback");
const supportRoutes = require("./routes/support");
const transactionRoutes = require("./routes/transactions");
const hotspotAuthRoutes = require("./routes/hotspotAuth");

const PORT = Number(process.env.PORT || 5000);
const app = express();

app.set('trust proxy', 1);

app.use(cors());
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true }));

function requireAdmin(req, res, nextMiddleware) {
  const token = req.header("Authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return res.status(401).json({ success: false, error: "No token provided" });

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    if (decoded.role !== "admin") {
      return res.status(403).json({ success: false, error: "Admin access required" });
    }
    req.admin = decoded;
    return nextMiddleware();
  } catch (error) {
    return res.status(401).json({ success: false, error: "Invalid or expired token" });
  }
}

// Legacy dashboard aliases retained for clients that have not yet migrated to
// the /api/admin endpoints. Prisma field names match schema.prisma exactly.
app.get("/admin/payments", requireAdmin, async (req, res) => {
  try {
    const payments = await prisma.payment.findMany({
      orderBy: { timePurchased: "desc" },
      select: { phone: true, amount: true, timePurchased: true, status: true },
    });
    return res.json({ success: true, data: payments });
  } catch (error) {
    logger.error("Database error in admin payments", { error: error.message });
    return res.status(500).json({ success: false, error: "Database error" });
  }
});

app.get("/admin/summary", requireAdmin, async (req, res) => {
  try {
    const [totalUsers, revenue, pendingPayments] = await Promise.all([
      prisma.authUser.count(),
      prisma.payment.aggregate({ _sum: { amount: true }, where: { status: "completed" } }),
      prisma.payment.count({ where: { status: "pending" } }),
    ]);
    return res.json({
      success: true,
      data: { totalUsers, totalRevenue: revenue._sum.amount || 0, activeSessions: 0, pendingPayments },
    });
  } catch (error) {
    logger.error("Database error in admin summary", { error: error.message });
    return res.status(500).json({ success: false, error: "Internal server error" });
  }
});

app.get("/api/users", requireAdmin, async (req, res) => {
  try {
    const { search = "", status = "all", page = 1, limit = 10 } = req.query;
    const pageNumber = Math.max(1, Number(page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(limit) || 10));
    const where = {};
    if (search) where.phone = { contains: String(search), mode: "insensitive" };
    if (status !== "all") where.status = status;

    const [users, total] = await Promise.all([
      prisma.user.findMany({ where, skip: (pageNumber - 1) * pageSize, take: pageSize, orderBy: { lastSeen: "desc" } }),
      prisma.user.count({ where }),
    ]);
    return res.json({ success: true, data: { users, total, page: pageNumber, totalPages: Math.max(1, Math.ceil(total / pageSize)) } });
  } catch (error) {
    logger.error("Database error fetching users", { error: error.message });
    return res.status(500).json({ success: false, error: "Failed to fetch users" });
  }
});

app.post("/api/users/:id/disconnect", requireAdmin, async (req, res) => {
  const paymentId = Number(req.params.id);
  if (!Number.isSafeInteger(paymentId) || paymentId < 1) {
    return res.status(400).json({ success: false, error: "Invalid payment ID" });
  }

  try {
    const payment = await prisma.payment.findUnique({
      where: { id: paymentId },
      select: { macAddress: true },
    });
    if (!payment?.macAddress) return res.json({ success: true, message: "No active device found" });
    const result = await disconnectByMac(payment.macAddress);
    return res.json({ success: result.success, message: result.message });
  } catch (error) {
    logger.error("Error disconnecting user", { error: error.message, paymentId });
    return res.status(500).json({ success: false, error: "Failed to disconnect user" });
  }
});

app.get("/network/devices", requireAdmin, async (req, res) => {
  const result = await getActiveDevices();
  return result.success
    ? res.json({ success: true, data: result.data })
    : res.status(500).json({ success: false, error: result.error });
});

app.post("/network/disconnect-all", requireAdmin, async (req, res) => {
  const result = await disconnectAllUsers();
  return res.json({ success: result.success, message: result.message });
});

app.get("/network/status", requireAdmin, async (req, res) => {
  const result = await getStatus();
  return result.success
    ? res.json({ success: true, data: result.data })
    : res.status(500).json({ success: false, error: result.error });
});

// ============================
// ADMIN DASHBOARD API ROUTES
// ============================

// Dashboard overview metrics
app.get("/api/admin/dashboard/stats", requireAdmin, async (req, res) => {
  try {
    const [payments, routerStatus, activeDevices] = await Promise.all([
      prisma.payment.aggregate({
        _sum: { amount: true },
        _count: true,
      }),
      getStatus(),
      getActiveDevices(),
    ]);

    const completedPayments = await prisma.payment.count({
      where: { status: "completed" },
    });

    const activeSessions = routerStatus.success ? routerStatus.data.connectedUsers : 0;

    res.json({
      success: true,
      data: {
        totalRevenue: payments._sum.amount || 0,
        totalVouchers: payments._count,
        completedPayments,
        activeSessions,
        routerOnline: routerStatus.success,
        routerStatus: routerStatus.success ? routerStatus.data : null,
        activeDevices: activeDevices.success ? activeDevices.data : [],
      },
    });
  } catch (error) {
    logger.error("Error fetching admin dashboard stats", { error: error.message });
    res.status(500).json({ success: false, error: "Failed to fetch dashboard stats" });
  }
});

// Active sessions from MikroTik
app.get("/api/admin/sessions", requireAdmin, async (req, res) => {
  try {
    const result = await getActiveDevices();
    if (!result.success) {
      return res.status(500).json({ success: false, error: result.error });
    }
    res.json({ success: true, data: result.data });
  } catch (error) {
    logger.error("Error fetching active sessions", { error: error.message });
    res.status(500).json({ success: false, error: "Failed to fetch active sessions" });
  }
});

// Revoke access / disconnect specific MAC
app.post("/api/admin/sessions/:mac/disconnect", requireAdmin, async (req, res) => {
  try {
    const { mac } = req.params;
    if (!mac) {
      return res.status(400).json({ success: false, error: "MAC address is required" });
    }
    const result = await disconnectByMac(mac);
    if (!result.success) {
      return res.status(500).json({ success: false, error: result.message });
    }
    res.json({ success: true, message: result.message });
  } catch (error) {
    logger.error("Error disconnecting session", { error: error.message, mac: req.params.mac });
    res.status(500).json({ success: false, error: "Failed to disconnect session" });
  }
});

// Manual device provisioning - whitelist MAC
// The paid pilot does not open untracked perpetual bypass grants.
app.post("/api/admin/devices/whitelist", requireAdmin, (_req, res) => {
  res.status(503).json({ success: false, error: "Manual provisioning is not enabled in the paid pilot." });
});

app.use("/api/auth", authRoutes);
app.use("/api/admin", adminRoutes);
app.post(["/loans/request", "/api/loans/request", "/loans/repay/initiate/:loanId", "/api/loans/repay/initiate/:loanId"], (_req, res) => {
  res.status(503).json({ success: false, error: "Loan payments are temporarily unavailable. Contact support about existing loan records." });
});
app.use(["/loans", "/api/loans"], loanRoutes);
app.use("/api", mpesaRoutes);
app.use("/api", mpesaCallback);
app.use("/api/support", supportRoutes);
app.use("/api/transactions", transactionRoutes);
app.use("/api/hotspot", hotspotAuthRoutes);

app.get("/api/device/info", async (req, res) => {
  res.set("Cache-Control", "no-store");
  const macAddress = await resolveObservedHotspotMac(resolvePaymentClientIp(req));
  if (!macAddress) return res.status(503).json({ success: false, error: "Connect to the hotspot so we can identify this device before checkout." });
  return res.json({ success: true, data: { macAddress } });
});

app.get("/welcome", (req, res) => res.json({ message: "Welcome to the FastNet WiFi Billing API" }));

async function start() {
  const server = http.createServer(app);
  const io = socketIo(server, { cors: { origin: true, methods: ["GET", "POST"] } });
  global.io = io;
  logger.info("Socket.IO initialized", { transport: "websocket/polling" });
  global.emitLoanEvent = (event, data, userId = null) => {
    if (userId) io.to(`loan_${userId}`).emit(event, data);
    io.to("admin_loans").emit(event, data);
  };
  global.emitSupportEvent = (event, data, phone = null) => {
    if (phone) io.to(`support_${phone}`).emit(event, data);
  };

  io.on("connection", (socket) => {
    logger.info("Socket.IO client connected", { socketId: socket.id, connectedClients: io.engine.clientsCount });
    socket.on("join_loan_room", (userId) => socket.join(`loan_${userId}`));
    socket.on("leave_loan_room", (userId) => socket.leave(`loan_${userId}`));
    socket.on("join_admin_loans", () => socket.join("admin_loans"));
    socket.on("join_support", (phone) => socket.join(`support_${phone}`));
    socket.on("disconnect", (reason) => logger.info("Socket.IO client disconnected", { socketId: socket.id, reason }));
  });

  if (process.env.FASTNET_ACCESS_PROVISIONING_ENABLED === "true") {
    const worker = createAccessProvisioningWorker({ prisma });
    const run = () => void worker.runOnce().catch(() => logger.error("Access provisioning tick could not complete"));
    const timer = setInterval(run, 5000);
    timer.unref();
    server.once("close", () => clearInterval(timer));
    server.once("listening", run);
  }
  server.listen(PORT, "0.0.0.0", () => logger.info(`FastNet listening on port ${PORT}`));
}

start().catch((error) => {
  logger.error("Unable to start FastNet", { error: error.message, stack: error.stack });
  process.exit(1);
});
